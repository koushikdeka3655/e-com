import { randomUUID } from 'node:crypto';
import { HttpsError } from './api-errors.mjs';
import { check, validId, defaultStoreId, productStore } from './commerce.js';
import { validateVariants } from './stock.js';
import { can, canAction, isStaff, permissions, validPermission } from './admin-permissions.js';

export function requirePermission(profile, permission, operation = 'view') {
  if (!canAction(profile, permission, operation)) throw new HttpsError('permission-denied', 'You do not have permission for this action.');
}
export function requireSuper(profile) {
  if (!isStaff(profile) || profile.role !== 'super_admin')
    throw new HttpsError('permission-denied', 'Super administrator access required.');
}
export function audit(tx, db, stamp, uid, action, target) {
  tx.create(db.collection('_adminAudit').doc(), { actor: uid, action, target: String(target).slice(0, 200), createdAt: stamp() });
}
const plain = (value) => {
  if (value && typeof value.toMillis === 'function') return { seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, plain(v)]));
  return value;
};
const row = (doc) => ({ ...plain(doc.data()), id: doc.id });
const text = (v, max = 5000) => typeof v === 'string' && v.length <= max;
const image = (v) => text(v, 820000) && (!v || /^https:\/\/[^\s]+$/i.test(v) || /^\/(?!\/)[\w.-]+\.(?:webp|jpg|jpeg|png)$/i.test(v) || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(v));
const strings = (v) => Array.isArray(v) && v.length <= 100 && v.every(x => text(x, 150));
const num = (v, max = 10000000) => Number.isFinite(v) && v >= 0 && v <= max;
const integer = (v, max = 10000000) => Number.isInteger(v) && num(v, max);
const contentKeys = ['heroTitle','heroSubtitle','heroImage','bannerText','bannerImage','announcement','story','hiddenSections','seoTitle','seoDescription','heroSlides'];
const settingKeys = ['upiId','merchantName','codEnabled','shippingCharge','expressCharge','freeShippingThreshold','gstPercent','pincodes','email','phone','Instagram','Facebook','Pinterest','YouTube','support','shippingPolicy','returnPolicy','privacy','terms','storeName','businessAddress','gstin','businessState','maintenanceMode'];
const productKeys = ['images','title','categorySlug','categoryName','brand','description','specifications','care','sizeGuide','videoUrl','slug','price','discountPercent','stock','variants','sizes','colors','featured','bestSeller','trending','limited','curated','newArrival','sku','barcode','hsn','gstPercent','lowStockThreshold','seoTitle','seoDescription','stockVariants','storeId'];
const schemas = {
  products: productKeys, categories: ['image','name','slug'], coupons: ['code','active','discountPercent','minimum','expires','type','amount','usageLimit','firstOrderOnly','productIds','categorySlugs'],
  reviews: ['approved'], collections: ['name','slug','description','image','productIds'], settings: [...contentKeys, ...settingKeys],
};
function validate(group, data, section) {
  check(data && typeof data === 'object' && !Array.isArray(data), 'Invalid changes.');
  check(Buffer.byteLength(JSON.stringify(data),'utf8') <= 900000, 'Changes exceed the document size limit.');
  const allowed = group === 'settings' ? (section === 'content' ? contentKeys : settingKeys) : schemas[group];
  check(allowed && Object.keys(data).length > 0 && Object.keys(data).every(k => allowed.includes(k)), 'Invalid fields.');
  for (const [k,v] of Object.entries(data)) {
    let ok;
    if (k === 'storeId') ok = validId(v);
    else if (['images'].includes(k)) ok = Array.isArray(v) && v.length <= 12 && v.every(image) && v.join('').length <= 820000;
    else if (['image','heroImage','bannerImage'].includes(k)) ok = image(v);
    else if (['variants','sizes','colors','hiddenSections','productIds','categorySlugs'].includes(k)) ok = strings(v);
    else if (k === 'heroSlides') ok = Array.isArray(v) && v.length <= 8 && v.every(s => s && Object.keys(s).every(x => ['title','subtitle','image'].includes(x)) && text(s.title,150) && text(s.subtitle,300) && image(s.image));
    else if (['featured','bestSeller','trending','limited','curated','newArrival','active','approved','archived','codEnabled','maintenanceMode','firstOrderOnly'].includes(k)) ok = typeof v === 'boolean';
    else if (k === 'stockVariants') ok = Array.isArray(v) && v.length<=100 &&
      v.every(x=>x && typeof x==='object' && Object.keys(x).every(k=>['id','selection','stock','price','sku','barcode'].includes(k)));
    else if (k === 'stock' || k === 'lowStockThreshold' || k === 'usageLimit') ok = integer(v);
    else if (k === 'amount') ok = num(v);
    else if (k === 'type') ok = ['percentage','fixed','freeShipping'].includes(v);
    else if (k === 'discountPercent' || k === 'gstPercent') ok = (k === 'gstPercent' && group === 'products' && v === null) || num(v,100);
    else if (['price','minimum','shippingCharge','expressCharge','freeShippingThreshold'].includes(k)) ok = (v === null && ['expressCharge','freeShippingThreshold'].includes(k)) || num(v);
    else if (k === 'videoUrl') ok = text(v,500) && (!v || /^https:\/\/[^\s]+$/i.test(v));
    else if (['slug','categorySlug'].includes(k)) ok = text(v,150) && /^[\p{L}\d][\p{L}\d_-]*$/u.test(v);
    else if (k === 'gstin') ok = text(v,15) && (!v || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v));
    else if (k === 'upiId') ok = text(v,100) && (!v || /^[\w.-]+@[\w.-]+$/.test(v));
    else if (['Instagram','Facebook','Pinterest','YouTube'].includes(k)) ok = text(v,500) && (!v || /^https:\/\/[^\s]+$/i.test(v));
    else if (k === 'email') ok = text(v,254) && (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
    else if (k === 'pincodes') ok = strings(v) && v.every(x => /^[1-9]\d{5}$/.test(x));
    else ok = text(v, ['title','name','slug','categorySlug','categoryName','brand','code','merchantName','seoTitle','sku','barcode','hsn'].includes(k) ? 150 : 12000);
    check(ok, 'Invalid value for ' + k + '.');
  }
  if (group === 'products' && 'stockVariants' in data) {
    check(Array.isArray(data.variants) && Array.isArray(data.sizes) && Array.isArray(data.colors) && Number.isInteger(data.stock), 'Include all variant options and stock.');
    validateVariants(data);
  }
  if (group === 'products' && 'price' in data) check(data.price > 0, 'Price must be positive.');
  if (group === 'products' && 'discountPercent' in data) check(data.discountPercent <= 99, 'Discount must be below 100%.');
  if (group === 'products' && 'title' in data) check(data.title.trim() && data.categorySlug && data.slug && data.price > 0, 'Check product details.');
  if (group === 'categories' && 'name' in data) check(data.name.trim() && data.slug, 'Check category details.');
  if (group === 'collections' && 'name' in data) check(data.name.trim() && data.slug && Array.isArray(data.productIds) && data.productIds.every(validId), 'Check collection details.');
  if (group === 'coupons' && 'code' in data) check(/^[\w-]{1,40}$/.test(data.code), 'Invalid coupon code.');
  if(group==='coupons' && data.productIds) check(data.productIds.every(validId),'Invalid product ID.');
  if(group==='coupons' && data.categorySlugs) check(data.categorySlugs.every(x=>/^[\p{L}\d][\p{L}\d_-]*$/u.test(x)),'Invalid category slug.');
}
export const adminActions = new Set(['adminListStores','adminStoreWrite','adminCustomerExport','adminDraftList','adminDraftSave','adminDraftPublish','adminProductCost','adminDashboard','adminExport','adminWrite','adminCustomers','adminCustomerHistory','adminCustomerAccess','adminListStaff','adminManageStaff','adminAudit','adminReset']);

export async function adminAction(d, uid, { db, ref, stamp, auth }) {
  const profile = (await ref('users', uid).get()).data();
  if (!isStaff(profile)) throw new HttpsError('permission-denied', 'Administrator access required.');
  const permission = p => requirePermission(profile, p);
  const getRows = async (group, fields) => (await db.collection(group).select(...fields).get()).docs.map(row);
  const writeAudit = async (action, target, change) => db.runTransaction(async tx => {
    const current = (await tx.get(ref('users', uid))).data();
    if (!isStaff(current)) throw new HttpsError('permission-denied', 'Access removed.');
    const result=await change(tx, current);
    audit(tx, db, stamp, uid, action, target);
    return result;
  });
  const checkStore = async (tx, current, data, live) => {
    if (!data?.storeId) return;
    if (data.storeId !== productStore(live)) requireSuper(current);
    if (data.storeId !== defaultStoreId) check((await tx.get(ref('_stores',data.storeId))).exists, 'Choose an existing store.');
  };
  if (d.action === 'adminListStores') {
    requirePermission(profile,'products');
    const [settings, stores] = await Promise.all([ref('settings','store').get(), db.collection('_stores').get()]);
    return [{id:defaultStoreId,name:settings.data()?.storeName || 'VELORA'}, ...stores.docs.map(row).sort((a,b)=>a.name.localeCompare(b.name))];
  }
  if (d.action === 'adminStoreWrite') {
    requireSuper(profile);
    check(typeof d.name === 'string' && d.name.trim().length >= 2 && d.name.trim().length <= 100, 'Enter a store name of 2–100 characters.');
    check(!d.id || validId(d.id), 'Invalid store reference.');
    const name=d.name.trim(), nameKey=name.toLocaleLowerCase('en'), id=d.id || randomUUID();
    await writeAudit(d.id ? 'store.update' : 'store.create',id,async(tx,current)=>{
      requireSuper(current);
      const settingsRef=ref('settings','store'), settings=(await tx.get(settingsRef)).data();
      const stores=await tx.get(db.collection('_stores'));
      check(id===defaultStoreId || (d.id ? stores.docs.some(s=>s.id===id) : !stores.docs.some(s=>s.id===id)), 'Store unavailable.');
      check(id===defaultStoreId || String(settings?.storeName || 'VELORA').trim().toLocaleLowerCase('en')!==nameKey, 'Store name already exists.');
      check(!stores.docs.some(s=>s.id!==id && s.data().nameKey===nameKey), 'Store name already exists.');
      if(id===defaultStoreId) tx.set(settingsRef,{storeName:name,updatedAt:stamp()},{merge:true});
      else if(d.id) tx.update(ref('_stores',id),{name,nameKey,updatedAt:stamp()});
      else tx.create(ref('_stores',id),{name,nameKey,createdAt:stamp(),updatedAt:stamp()});
    });
    return {ok:true,id};
  }
  if (d.action === 'adminDraftList') {
    if(!canAction(profile,'products','edit')) requirePermission(profile,'products','create');
    return (await db.collection('_productDrafts').where('state','==','draft').limit(200).get()).docs.map(row)
      .filter(d=>canAction(profile,'products','edit') || d.createdBy===uid);
  }
  if (d.action === 'adminDraftSave') {
    requirePermission(profile,'products',d.productId ? 'edit' : 'create');
    check(d.confirm === true && (!d.id || validId(d.id)) && (!d.productId || validId(d.productId)), 'Check draft details.');
    const data={...d.data}, cost=data.costPrice ?? null;
    delete data.costPrice;
    check(cost===null || num(cost),'Invalid cost price.');
    validate('products',data);
    check(data.title && data.categorySlug && data.slug && data.price>0 && Number.isInteger(data.stock),'Complete product details.');
    const id=d.id || randomUUID();
    await writeAudit('product.draft.save',id,async(tx,current)=>{
      requirePermission(current,'products',d.productId?'edit':'create');
      const r=ref('_productDrafts',id), old=(await tx.get(r)).data();
      let live;
      check(!d.id || old?.state==='draft','Draft unavailable.');
      check(!old || old.createdBy===uid || canAction(current,'products','edit'),'Draft access denied.');
      check(!old || (old.productId || null)===(d.productId || null),'Draft target changed.');
      if (d.productId) {
        live=(await tx.get(ref('products',d.productId))).data();
        check(live,'Product unavailable.');
        check(d.expectedStock===live.stock,'Stock changed. Reload before saving.');
      }
      await checkStore(tx,current,data,live);
      tx.set(r,{state:'draft',createdBy:old?.createdBy || uid,productId:d.productId || null,data,costPrice:cost,expectedStock:d.expectedStock ?? null,updatedAt:stamp()});
    });
    return {ok:true,id};
  }
  if (d.action === 'adminDraftPublish') {
    check(d.confirm===true && validId(d.id),'Confirm publishing.');
    return writeAudit('product.draft.publish',d.id,async(tx,current)=>{
      const draftRef=ref('_productDrafts',d.id), draft=(await tx.get(draftRef)).data();
      check(draft?.state==='draft','Draft unavailable.');
      check(draft.createdBy===uid || canAction(current,'products','edit'),'Draft access denied.');
      requirePermission(current,'products',draft.productId?'edit':'create');
      validate('products',draft.data);
      const id=draft.productId || randomUUID(), productRef=ref('products',id), live=(await tx.get(productRef)).data();
      check(draft.productId ? live && live.stock===draft.expectedStock : !live,'Product changed. Reload the draft.');
      await checkStore(tx,current,draft.data,live);
      validateVariants({...live,...draft.data});
      const cats=await tx.get(db.collection('categories').where('slug','==',draft.data.categorySlug));
      check(cats.docs.some(c=>!c.data().archived),'Choose an active category.');
      if (live) tx.update(productRef,{...draft.data,updatedAt:stamp()});
      else tx.create(productRef,{...draft.data,createdAt:stamp(),updatedAt:stamp()});
      if (draft.costPrice!==null) tx.set(ref('_productCosts',id),{costPrice:draft.costPrice,updatedAt:stamp()});
      else tx.delete(ref('_productCosts',id));
      tx.update(draftRef,{state:'published',publishedProductId:id,publishedAt:stamp()});
      return {ok:true,id};
    });
  }
  if (d.action === 'adminProductCost') {
    requirePermission(profile,'products','edit');
    check(validId(d.id),'Invalid product.');
    return {costPrice:(await ref('_productCosts',d.id).get()).data()?.costPrice ?? null};
  }
  if (d.action === 'adminDashboard') {
    permission('dashboard');
    const [orders, users, products] = await Promise.all([
      getRows('orders',['createdAt','status','paymentStatus','totalAmount','items']),
      getRows('users',['role']), getRows('products',['title','stock','archived'])
    ]);
    const paid = orders.filter(o => !['Cancelled','Refunded'].includes(o.status) && ['Verified','Payment Verified','Paid'].includes(o.paymentStatus));
    const sum = list => list.reduce((n,o) => n + (Number(o.totalAmount) || 0),0);
    const sold = new Map();
    for (const o of paid) for (const item of o.items || []) {
      const line = sold.get(item.productId) || {title:item.title,count:0};
      line.count += Number(item.qty) || 0;
      sold.set(item.productId,line);
    }
    const now = new Date();
    const months = Array.from({length:6}, (_,i) => {
      const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()+i-5,1));
      const end = new Date(Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+1,1));
      return { label: m.toLocaleDateString('en-IN',{month:'short',year:'2-digit',timeZone:'UTC'}), total: sum(paid.filter(o => (o.createdAt?.seconds || 0)*1000 >= +m && (o.createdAt?.seconds || 0)*1000 < +end)) };
    });
    return { revenue: sum(paid), orders: orders.length, customers: users.filter(u => u.role === 'customer').length, products: products.filter(p => !p.archived).length,
      months, bestSellers:[...sold.values()].sort((a,b)=>b.count-a.count).slice(0,6),
      lowStock: products.filter(p => !p.archived && Number(p.stock) <= 5).map(p => ({id:p.id,title:p.title,stock:p.stock})),
      recent: can(profile,'orders') ? orders.sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).slice(0,6).map(o => ({id:o.id,createdAt:o.createdAt,totalAmount:o.totalAmount,status:o.status,paymentStatus:o.paymentStatus})) : [] };
  }
  if (d.action === 'adminCustomers' || d.action === 'adminCustomerExport') {
    requirePermission(profile,'customers',d.action==='adminCustomerExport'?'export':'view');
    const [users,orders]=await Promise.all([
      db.collection('users').where('role','==','customer').limit(10001).get(),
      db.collection('orders').select('userId','totalAmount','paymentStatus','status','createdAt').limit(10001).get()
    ]);
    check(users.size<=10000 && orders.size<=10000,'Too many records for this customer report.');
    const totals=new Map();
    for(const o of orders.docs) {
      const v=o.data(), t=totals.get(v.userId) || {orders:0,spent:0,lastOrder:null};
      t.orders++;if(['Verified','Payment Verified','Paid'].includes(v.paymentStatus) && !['Cancelled','Refunded'].includes(v.status)) t.spent+=Number(v.totalAmount)||0;
      if(!t.lastOrder || (v.createdAt?.seconds || 0)>t.lastOrder.seconds) t.lastOrder=plain(v.createdAt) || null;
      totals.set(v.userId,t);
    }
    return users.docs.map(u=>{
      const v=u.data(), t=totals.get(u.id) || {orders:0,spent:0,lastOrder:null};
      return {id:u.id,name:v.name,email:v.email,phone:v.phone,archived:!!v.archived,createdAt:plain(v.createdAt),
        ...t,segment:t.orders>1?'Returning':t.orders===1?'New buyer':'No orders'};
    });
  }
  if (d.action === 'adminExport') {
    requirePermission(profile,'orders','export');
    return (await db.collection('orders').get()).docs.map(row).map(o => ({
      id:o.id,createdAt:o.createdAt,status:o.status,paymentStatus:o.paymentStatus,totalAmount:o.totalAmount
    }));
  }
  if (d.action === 'adminCustomerHistory') {
    permission('customers');
    const user = (await ref('users', d.id).get()).data();
    check(user?.role === 'customer', 'Customer unavailable.');
    return { profile: plain(user), orders: (await db.collection('orders').where('userId','==',d.id).get()).docs.map(row).map(o => ({id:o.id,createdAt:o.createdAt,status:o.status,paymentStatus:o.paymentStatus,totalAmount:o.totalAmount})) };
  }
  if (d.action === 'adminCustomerAccess') {
    requirePermission(profile,'customers','edit');
    check(typeof d.archived === 'boolean' && d.confirm === true && d.id !== uid, 'Confirm account access change.');
    const target = ref('users', d.id);
    const user = (await target.get()).data();
    check(user?.role === 'customer', 'Customer unavailable.');
    const mark = async () => writeAudit(d.archived ? 'customer.disable' : 'customer.restore', d.id, async (tx, current) => {
      requirePermission(current,'customers','edit');
      const fresh = (await tx.get(target)).data();
      check(fresh?.role === 'customer', 'Customer role changed.');
      tx.update(target,{archived:d.archived,updatedAt:stamp()});
    });
    // Mark disabled in Firestore first so a concurrent promotion cannot race the Auth change.
    if (d.archived) {
      await mark();
      await auth.updateUser(d.id, {disabled:true});
      await auth.revokeRefreshTokens(d.id);
    } else {
      check(user.archived === true, 'Account is already active.');
      await auth.updateUser(d.id, {disabled:false});
      await mark();
    }
    return {ok:true};
  }
  if (d.action === 'adminListStaff') {
    requireSuper(profile);
    return (await db.collection('users').where('role','in',['admin','super_admin']).get()).docs.map(row);
  }
  if (d.action === 'adminManageStaff') {
    requireSuper(profile);
    check(d.confirm === true && Array.isArray(d.permissions) && d.permissions.length <= 150 &&
      d.permissions.every(validPermission), 'Check permissions and confirm.');
    let targetId = d.id;
    if (!targetId) {
      check(text(d.email,254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email), 'Enter a valid email.');
      let account;
      try { account = await auth.getUserByEmail(d.email.trim()); }
      catch (e) { if (e.code !== 'auth/user-not-found') throw e; account = await auth.createUser({email:d.email.trim(),emailVerified:false}); }
      targetId = account.uid;
    }
    check(validId(targetId) && targetId !== uid, 'Cannot change your own role.');
    const target = ref('users',targetId);
    await writeAudit('admin.permissions', targetId, async (tx, current) => {
      requireSuper(current);
      const old = (await tx.get(target)).data();
      check(!d.id || old, 'Administrator unavailable.');
      check(old?.role !== 'super_admin', 'Super administrator roles are managed offline.');
      check(!old?.archived, 'Restore account access before changing its role.');
      check(!d.remove || old?.role === 'admin', 'Administrator unavailable.');
      let assignedRole = null;
      if (d.roleId) {
        check(validId(d.roleId), 'Invalid role.');
        assignedRole = (await tx.get(ref('_studioRoles',d.roleId))).data();
        check(assignedRole, 'Role unavailable.');
      }
      const email = old?.email || (d.email || '').trim().toLowerCase();
      tx.set(target,{uid:targetId,email,name:old?.name || email,addresses:old?.addresses || [],role:d.remove ? 'customer' : 'admin',
        permissions:d.remove ? [] : [...new Set(assignedRole ? assignedRole.permissions : d.permissions)],studioRoleId:d.remove ? null : (d.roleId || null),archived:false,updatedAt:stamp()},{merge:true});
    });
    return {ok:true};
  }
  if (d.action === 'adminAudit') {
    requireSuper(profile);
    return (await db.collection('_adminAudit').orderBy('createdAt','desc').limit(200).get()).docs.map(row);
  }
  if (d.action === 'adminReset') {
    for (const p of ['products','categories','collections','content']) requirePermission(profile,p,'delete');
    check(d.confirm === true, 'Confirm reset.');
    const otherProducts=(await db.collection('products').get()).docs.filter(x=>!x.data().archived && productStore(x.data())!==defaultStoreId);
    const otherIds=new Set(otherProducts.map(x=>x.id)), otherCategories=new Set(otherProducts.map(x=>x.data().categorySlug));
    for (const group of ['products','categories','collections']) {
      const docs = (await db.collection(group).get()).docs.filter(x => {
        const data=x.data();
        return !data.archived && (group==='products' ? productStore(data)===defaultStoreId :
          group==='categories' ? !otherCategories.has(data.slug) : !(data.productIds || []).some(id=>otherIds.has(id)));
      });
      for (let i=0;i<docs.length;i+=300) {
        await writeAudit('website.archive',group,async (tx,current) => {
          requirePermission(current,group,'delete');
          docs.slice(i,i+300).forEach(x => tx.update(x.ref,{archived:true,updatedAt:stamp()}));
        });
      }
    }
    await writeAudit('website.reset','store',async (tx,current) => {
      requirePermission(current,'content','delete');
      const r=ref('settings','store'), live=(await tx.get(r)).data() || {};
      const changes={heroTitle:'',heroSubtitle:'',heroImage:'',bannerText:'',bannerImage:'',announcement:'',story:'',hiddenSections:[],heroSlides:[],seoTitle:'',seoDescription:'',cmsVersion:(live.cmsVersion || 0)+1};
      if(live.cms) changes.cms={...live.cms,heroSlides:[],bannerText:'',bannerImage:'',announcement:'',seoTitle:'',seoDescription:''};
      tx.set(r,changes,{merge:true});
    });
    return {ok:true};
  }
  if (d.action === 'adminWrite') {
    const group = d.group;
    check(Object.hasOwn(schemas,group) || group === 'orders', 'Invalid collection.');
    const p = group === 'settings' ? (d.section === 'content' ? 'content' : 'settings') : group;
    permission(p);
    requirePermission(profile, p, d.operation === 'create' ? 'create' : d.operation === 'delete' ? 'delete' : 'edit');
    check(['create','update','delete'].includes(d.operation), 'Invalid operation.');
    if (d.operation === 'delete') check(d.confirm === true && group === 'products', 'Confirm product deletion.');
    if (d.operation === 'create') check(['products','categories','collections','coupons'].includes(group), 'Invalid creation.');
    const id = d.operation === 'create' ? randomUUID() : d.id;
    check(validId(id), 'Invalid reference.');
    const target = ref(group,id);
    const data = d.data;
    const cost = group === 'products' && data && Object.hasOwn(data,'costPrice') ? data.costPrice : undefined;
    if (cost !== undefined) {
      check(cost === null || num(cost), 'Invalid cost price.');
      delete data.costPrice;
    }
    const archiveOnly = ['products','categories','collections','orders'].includes(group) && data && Object.keys(data).length === 1 && typeof data.archived === 'boolean';
    if (group === 'orders') check(archiveOnly && d.operation === 'update', 'Invalid order change.');
    if (d.operation !== 'delete' && !archiveOnly) validate(group,data,d.section);
    if (d.operation === 'create') {
      const required = {products:['title','categorySlug','slug','price','stock'],categories:['name','slug'],
        collections:['name','slug','productIds'],coupons:['code','discountPercent','active']}[group];
      check(required.every(k => Object.hasOwn(data,k)), 'Required fields are missing.');
    }
    if (group === 'settings') check(id === 'store' && d.operation === 'update', 'Invalid settings reference.');
    await writeAudit('catalog.' + d.operation,group + '/' + id,async (tx,current) => {
      requirePermission(current,p, d.operation === 'create' ? 'create' : d.operation === 'delete' ? 'delete' : 'edit');
      const existing = (await tx.get(target)).data();
      if (d.operation === 'create') check(!existing, 'Record already exists.');
      else check(existing, 'Record unavailable.');
      if (group==='products') await checkStore(tx,current,data,existing);
      if (d.expected && existing) {
        for (const [k,v] of Object.entries(d.expected)) {
          check(['stock','title','price','archived','slug','updatedAt'].includes(k), 'Invalid version.');
          check(JSON.stringify(plain(existing[k])) === JSON.stringify(v), 'Record changed. Reload before saving.');
        }
      }
      if (group === 'categories' && archiveOnly && data.archived) {
        const products = await tx.get(db.collection('products').where('categorySlug','==',existing.slug));
        check(!products.docs.some(p=>!p.data().archived), 'Move products to another category first.');
      }
      if (['categories','collections','coupons'].includes(group) && data && !archiveOnly) {
        const field = group === 'coupons' ? 'code' : 'slug';
        if (data[field]) {
          const matches = await tx.get(db.collection(group).where(field,'==',data[field]));
          check(!matches.docs.some(x=>x.id !== id), 'This value already exists.');
        }
      }
      if (group === 'products' && !archiveOnly && d.operation !== 'delete') validateVariants({...existing,...data});
      if(group==='coupons' && d.operation!=='delete') {
        const c={...existing,...data};
        check(c.type==='freeShipping' || (c.type==='fixed' ? c.amount>0 : c.discountPercent>0 && c.discountPercent<=100),'Enter a valid discount.');
      }
      if (group === 'products' && data?.categorySlug) {
        const cats = await tx.get(db.collection('categories').where('slug','==',data.categorySlug));
        check(cats.docs.some(c=>!c.data().archived), 'Choose an active category.');
      }
      if (cost !== undefined) {
        const costRef=ref('_productCosts',id);
        if (cost === null) tx.delete(costRef);
        else tx.set(costRef,{costPrice:cost,updatedAt:stamp()});
      }
      if (d.operation === 'delete' && group === 'products') tx.delete(ref('_productCosts',id));
      if (d.operation === 'delete') tx.delete(target);
      else if (d.operation === 'create') tx.create(target,{...data,createdAt:stamp(),updatedAt:stamp()});
      else {
        let changes={...data,updatedAt:stamp()};
        if(group==='settings' && d.section==='content') {
          changes.cmsVersion=(existing.cmsVersion || 0)+1;
          if(existing.cms) changes.cms={...existing.cms,...Object.fromEntries(Object.entries(data).filter(([k])=>
            ['heroSlides','announcement','bannerText','bannerImage','seoTitle','seoDescription'].includes(k)))};
        }
        tx.set(target,changes,{merge:true});
      }
    });
    return {ok:true,id};
  }
  throw new HttpsError('invalid-argument','Invalid administrator action.');
}
