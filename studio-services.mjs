import { exportPage } from './studio-backup.mjs';
import { randomUUID } from 'node:crypto';
import { HttpsError } from './api-errors.mjs';
import { check, validId } from './commerce.js';
import { canAction, validPermission, operations, permissions } from './admin-permissions.js';
import { requirePermission, requireSuper, audit } from './admin-access.mjs';
import { dateRange, metrics } from './studio-metrics.js';
const plain = v => v && typeof v.toMillis === 'function' ? {seconds:v.seconds,nanoseconds:v.nanoseconds} :
  Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k,x])=>[k,plain(x)])) : v;
const row = s => ({...plain(s.data()),id:s.id});
const list = async (query, max=10000) => {
  const s = await query.limit(max+1).get();
  check(s.size <= max,'Too many records for this report. Narrow the scope or use a database export.');
  return s.docs.map(row);
};
export const studioActions = new Set(['studioBackupPage','studioSecurity','studioRevokeSessions','studioOrderNotes','studioAddOrderNote','studioProductExport','studioBulkProducts','studioSearch','studioAnalytics','studioInventory','studioAdjustStock','studioStockHistory','studioRoles','studioSaveRole','studioDeleteRole','studioNotifications','studioReadNotification','studioNotificationPrefs']);
export async function studioAction(d, uid, {db,ref,stamp,auth}) {
  if(d.action==='studioBackupPage') return exportPage(d,uid,{db,ref,stamp});
  const profile = (await ref('users',uid).get()).data();
  const permission = (p,op='view')=>requirePermission(profile,p,op);
  const transaction = async (action,target,fn) => db.runTransaction(async tx=>{
    const current = (await tx.get(ref('users',uid))).data();
    const need = (p,op='view')=>requirePermission(current,p,op);
    const result = await fn(tx,need,current);
    audit(tx,db,stamp,uid,action,target);
    return result;
  });
  if (d.action==='studioSecurity' || d.action==='studioRevokeSessions') {
    requireSuper(profile);
    if(d.action==='studioSecurity') {
      const staff=await db.collection('users').where('role','in',['admin','super_admin']).limit(100).get();
      const accounts=staff.empty?[]:(await auth.getUsers(staff.docs.map(x=>({uid:x.id})))).users;
      return accounts.map(u=>({id:u.uid,email:u.email || '',role:staff.docs.find(x=>x.id===u.uid).data().role,
        disabled:u.disabled,mfa:!!u.multiFactor?.enrolledFactors?.length}));
    }
    check(d.confirm===true && validId(d.id) && d.id!==uid,'Confirm session revocation.');
    const target=(await ref('users',d.id).get()).data();
    check(target?.role==='admin','Only regular administrator sessions can be revoked here.');
    await auth.revokeRefreshTokens(d.id);
    await db.collection('_adminAudit').add({actor:uid,action:'security.sessions.revoke',target:d.id,createdAt:stamp()});
    return {ok:true};
  }
  if (d.action==='studioOrderNotes') {
    permission('orders');
    check(validId(d.id),'Invalid order.');
    return (await db.collection('_orderNotes').where('orderId','==',d.id).limit(100).get()).docs.map(row);
  }
  if (d.action==='studioAddOrderNote') {
    permission('orders','edit');
    check(validId(d.id) && typeof d.note==='string' && d.note.trim().length>=2 && d.note.length<=2000,'Enter a note.');
    return transaction('order.note',d.id,async(tx,need)=>{
      need('orders','edit');
      check((await tx.get(ref('orders',d.id))).exists,'Order unavailable.');
      tx.create(db.collection('_orderNotes').doc(),{orderId:d.id,note:d.note.trim(),actor:uid,createdAt:stamp()});
      return {ok:true};
    });
  }
  if (d.action === 'studioProductExport') {
    permission('products','export');
    return list(db.collection('products').select('title','categorySlug','price','discountPercent','stock','sku','barcode','hsn','gstPercent','lowStockThreshold'));
  }
  if (d.action === 'studioBulkProducts') {
    check(d.confirm===true && Array.isArray(d.rows) && d.rows.length>0 && d.rows.length<=100,'Import 1 to 100 rows.');
    const allowed=['title','categorySlug','price','discountPercent','stock','sku','barcode','hsn','gstPercent','lowStockThreshold'];
    const ids=new Set();
    for (const entry of d.rows) {
      permission('products',entry.id?'edit':'create');
      check(entry && (!entry.id || validId(entry.id)) && (!entry.id || !ids.has(entry.id)),'Duplicate or invalid product ID.');
      if(entry.id) ids.add(entry.id);
      const v=entry.data;
      check(v && Object.keys(v).every(k=>allowed.includes(k)) && typeof v.title==='string' && v.title.trim().length>0 && v.title.length<=150 &&
        typeof v.categorySlug==='string' && /^[\p{L}\d][\p{L}\d_-]*$/u.test(v.categorySlug) &&
        Number.isFinite(v.price) && v.price>0 && v.price<=10000000 && Number.isInteger(v.stock) && v.stock>=0 && v.stock<=10000000 &&
        (v.discountPercent==null || Number.isFinite(v.discountPercent) && v.discountPercent>=0 && v.discountPercent<=99) &&
        (v.gstPercent==null || Number.isFinite(v.gstPercent) && v.gstPercent>=0 && v.gstPercent<=100) &&
        (v.lowStockThreshold==null || Number.isInteger(v.lowStockThreshold) && v.lowStockThreshold>=0 && v.lowStockThreshold<=10000000) &&
        ['sku','barcode','hsn'].every(k=>v[k]==null || typeof v[k]==='string' && v[k].length<=100),'Invalid product row.');
      if(entry.id) check(Number.isInteger(entry.expectedStock) && Number.isFinite(entry.expectedPrice),'Missing product version.');
    }
    return transaction('products.bulkImport','products',async(tx,need)=>{
      for(const entry of d.rows) need('products',entry.id?'edit':'create');
      const cats=await tx.get(db.collection('categories').limit(1001));
      check(cats.size<=1000,'Too many categories.');
      const active=new Set(cats.docs.filter(x=>!x.data().archived).map(x=>x.data().slug));
      const refs=d.rows.map(x=>ref('products',x.id || randomUUID()));
      const existing=await tx.getAll(...refs);
      for(let i=0;i<d.rows.length;i++) {
        const entry=d.rows[i], old=existing[i].data(), v=entry.data;
        check(active.has(v.categorySlug),'Choose an active category.');
        check(entry.id ? old && old.stock===entry.expectedStock && old.price===entry.expectedPrice : !old,'Product changed. Reload before importing.');
        if(old?.stockVariants?.length) check(v.stock===old.stock,'Adjust variant quantities in the product editor.');
      }
      for(let i=0;i<d.rows.length;i++) {
        const entry=d.rows[i], old=existing[i].data(), v=entry.data, r=refs[i];
        if(old) {
          const cat=cats.docs.find(x=>x.data().slug===v.categorySlug).data();
          tx.update(r,{...v,categoryName:cat.name,updatedAt:stamp()});
          if(old.stock!==v.stock) tx.create(db.collection('_stockMovements').doc(),{productId:r.id,title:v.title,before:old.stock,after:v.stock,delta:v.stock-old.stock,reason:'CSV import',actor:uid,createdAt:stamp()});
        } else {
          const cat=cats.docs.find(x=>x.data().slug===v.categorySlug).data();
          tx.create(r,{...v,slug:'product-'+r.id,categoryName:cat.name,images:[],createdAt:stamp(),updatedAt:stamp()});
        }
      }
      return {ok:true,count:d.rows.length};
    });
  }
  if (d.action === 'studioSearch') {
    check(typeof d.q==='string' && d.q.trim().length>=2 && d.q.length<=100,'Enter at least two characters.');
    const q=d.q.trim().toLowerCase(), results=[];
    const matches=(...values)=>values.join(' ').toLowerCase().includes(q);
    if (canAction(profile,'products','view')) for (const p of await list(db.collection('products').select('title','sku','archived'))) {
      if (!p.archived && matches(p.id,p.title,p.sku)) results.push({label:p.title,route:'products',query:p.id});
      if (results.length>=15) break;
    }
    if (canAction(profile,'orders','view') && results.length<15) for (const o of await list(db.collection('orders').select('userEmail'))) {
      if (matches(o.id,o.userEmail)) results.push({label:'Order '+o.id,route:'orders',query:o.id});
      if (results.length>=15) break;
    }
    if (canAction(profile,'customers','view') && results.length<15) for (const u of await list(db.collection('users').where('role','==','customer').select('name','email'))) {
      if (matches(u.id,u.name,u.email)) results.push({label:u.name || u.email,route:'customers',query:u.email});
      if (results.length>=15) break;
    }
    return results;
  }
  if (d.action === 'studioAnalytics') {
    permission('dashboard');
    const range = dateRange(d.range,d.from,d.to);
    const [orders,products,users] = await Promise.all([
      list(db.collection('orders').select('createdAt','refundedAt','status','paymentStatus','paymentMethod','totalAmount','subtotal','discount','items','userId')),
      list(db.collection('products').select('title','stock','archived','publicationStatus','lowStockThreshold')),
      list(db.collection('users').select('role','createdAt','name'))
    ]);
    if (canAction(profile,'finance','view')) {
      const costDocs = await list(db.collection('_orderCosts'));
      const costs = new Map(costDocs.map(x=>[x.id,x.items]));
      for (const order of orders) if (costs.has(order.id)) order.items=(order.items || []).map((i,n)=>{
        const c=costs.get(order.id)?.[n];
        return c?.productId===i.productId && Number.isFinite(c.unitCost) ? {...i,unitCost:c.unitCost} : i;
      });
    }
    const result = metrics(orders,products,users,range);
    if (!canAction(profile,'orders','view')) result.recent=[];
    if (!canAction(profile,'customers','view')) result.registrations=[];
    if (!canAction(profile,'products','view') && !canAction(profile,'inventory','view')) result.low=[];
    if (!canAction(profile,'finance','view')) { result.grossProfit=null; result.netProfit=null; }
    return result;
  }
  if (d.action === 'studioInventory') {
    permission('inventory');
    const [products,costs]=await Promise.all([
      list(db.collection('products').select('title','stock','archived','price','lowStockThreshold','stockVariants','sku'),10000),
      (canAction(profile,'finance','view') || canAction(profile,'products','edit')) ? list(db.collection('_productCosts').select('costPrice'),10000) : []
    ]);
    const values=new Map(costs.map(x=>[x.id,x.costPrice]));
    return products.filter(p=>!p.archived).map(p=>({...p,costPrice:values.get(p.id) ?? null}));
  }
  if (d.action === 'studioStockHistory') {
    permission('inventory');
    return (await db.collection('_stockMovements').orderBy('createdAt','desc').limit(200).get()).docs.map(row);
  }
  if (d.action === 'studioAdjustStock') {
    permission('inventory','edit');
    check(d.confirm === true && validId(d.id) && Number.isInteger(d.stock) && d.stock>=0 && d.stock<=10000000 &&
      Number.isInteger(d.expected) && typeof d.reason==='string' && d.reason.trim().length>=3 && d.reason.length<=500,'Check adjustment details.');
    return transaction('inventory.adjust',d.id,async(tx,need)=>{
      need('inventory','edit');
      const r=ref('products',d.id), p=(await tx.get(r)).data();
      check(p && !p.archived && Number(p.stock)===d.expected,'Stock changed. Reload before adjusting.');
      check(!p.stockVariants?.length,'Adjust variant stock in the product editor.');
      tx.update(r,{stock:d.stock,updatedAt:stamp()});
      tx.create(db.collection('_stockMovements').doc(),{productId:d.id,title:p.title,before:d.expected,after:d.stock,
        delta:d.stock-d.expected,reason:d.reason.trim(),actor:uid,createdAt:stamp()});
      return {ok:true};
    });
  }
  if (['studioRoles','studioSaveRole','studioDeleteRole'].includes(d.action)) {
    requireSuper(profile);
    if (d.action==='studioRoles') return list(db.collection('_studioRoles'),200);
    check(d.confirm===true,'Confirm role change.');
    const id=d.id || randomUUID();
    check(validId(id),'Invalid role.');
    if (d.action==='studioSaveRole') check(typeof d.name==='string' && d.name.trim().length>=2 && d.name.length<=80 &&
      Array.isArray(d.permissions) && d.permissions.length<=150 && d.permissions.every(validPermission),'Check role details.');
    return transaction(d.action==='studioSaveRole'?'role.save':'role.delete',id,async(tx,need,current)=>{
      requireSuper(current);
      const r=ref('_studioRoles',id), old=(await tx.get(r)).data();
      const assigned=await tx.get(db.collection('users').where('studioRoleId','==',id).limit(401));
      check(assigned.size<=400,'Too many assigned users for an atomic role change.');
      if (d.action==='studioDeleteRole') {
        check(old && assigned.empty,'Reassign users before deleting this role.');
        tx.delete(r);
      } else {
        check(!d.id || old,'Role unavailable.');
        const perms=[...new Set(d.permissions)];
        tx.set(r,{name:d.name.trim(),permissions:perms,updatedAt:stamp()});
        assigned.docs.forEach(u=>tx.update(u.ref,{permissions:perms,updatedAt:stamp()}));
      }
      return {ok:true,id};
    });
  }
  if (d.action==='studioNotifications') {
    permission('notifications');
    const [orders,reviews,products,read,prefs,returns,security] = await Promise.all([
      canAction(profile,'orders','view') ? db.collection('orders').orderBy('createdAt','desc').limit(30).get() : null,
      canAction(profile,'reviews','view') ? db.collection('reviews').orderBy('createdAt','desc').limit(20).get() : null,
      canAction(profile,'inventory','view') || canAction(profile,'products','view') ? list(db.collection('products').select('title','stock','archived','lowStockThreshold','updatedAt'),10000) : [],
      ref('_studioNotificationReads',uid).get(),ref('_studioNotificationPrefs',uid).get(),
      canAction(profile,'returns','view') ? db.collection('_returns').orderBy('updatedAt','desc').limit(30).get() : null,
      profile.role==='super_admin' ? db.collection('_adminAudit').orderBy('createdAt','desc').limit(100).get() : null
    ]);
    const events = [];
    for (const o of orders?.docs || []) {
      const x=o.data();
      events.push({id:'order:'+o.id,type:'orders',title:'Order '+o.id,detail:x.status,at:plain(x.createdAt),route:'orders',query:o.id});
      if (x.paymentStatus==='Rejected') events.push({id:'payment:'+o.id,type:'payments',title:'Payment rejected',detail:o.id,at:plain(x.updatedAt||x.createdAt),route:'payments',query:o.id});
    }
    for (const r of reviews?.docs || []) events.push({id:'review:'+r.id,type:'reviews',title:'Product review',detail:r.data().comment,at:plain(r.data().createdAt),route:'reviews',query:r.id});
    for (const p of products) if (!p.archived && Number(p.stock)<=Number(p.lowStockThreshold??5))
      events.push({id:'stock:'+p.id+':'+p.stock+':'+(p.updatedAt?.seconds || 0),type:'inventory',title:Number(p.stock)===0?'Out of stock':'Low stock',detail:p.title,at:p.updatedAt,route:'inventory',query:p.id});
    for(const r of returns?.docs || []) events.push({id:'return:'+r.id+':'+r.data().state,type:'returns',title:'Return '+r.data().state,
      detail:r.id,at:plain(r.data().updatedAt),route:'returns'});
    for(const a of security?.docs || []) if(/^(security\.|admin\.permissions|role\.)/.test(a.data().action))
      events.push({id:'security:'+a.id,type:'security',title:'Administrative security activity',detail:a.data().action,
        at:plain(a.data().createdAt),route:'security'});
    const hidden=prefs.data()?.muted || [], seen=new Set(read.data()?.ids || []);
    return {events:events.filter(e=>!hidden.includes(e.type)).sort((a,b)=>(b.at?.seconds||0)-(a.at?.seconds||0)).slice(0,500)
      .map(e=>({...e,read:seen.has(e.id)})),muted:hidden};
  }
  if (d.action==='studioReadNotification' || d.action==='studioNotificationPrefs') {
    permission('notifications','edit');
    check(Array.isArray(d.ids) && d.ids.length<=500 && d.ids.every(x=>typeof x==='string' && x.length<=200),'Invalid notification selection.');
    if (d.action==='studioNotificationPrefs') check(d.ids.every(x=>['orders','payments','reviews','inventory','returns','security'].includes(x)),'Invalid preference.');
    return transaction(d.action,'notifications',async(tx,need)=>{
      need('notifications','edit');
      const r=ref(d.action==='studioReadNotification'?'_studioNotificationReads':'_studioNotificationPrefs',uid);
      if (d.action==='studioReadNotification') {
        const old=(await tx.get(r)).data()?.ids || [];
        tx.set(r,{ids:[...new Set([...old,...d.ids])].slice(-1000),updatedAt:stamp()});
      } else tx.set(r,{muted:d.ids,updatedAt:stamp()});
      return {ok:true};
    });
  }
  throw new HttpsError('invalid-argument','Invalid studio action.');
}
