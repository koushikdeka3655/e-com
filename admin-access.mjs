import { randomUUID } from 'node:crypto';
import { HttpsError } from './api-errors.mjs';
import { check, validId } from './commerce.js';
import { can, isStaff, permissions } from './admin-permissions.js';

export function requirePermission(profile, permission) {
  if (!can(profile, permission)) throw new HttpsError('permission-denied', 'You do not have permission for this action.');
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
const settingKeys = ['upiId','merchantName','codEnabled','shippingCharge','expressCharge','freeShippingThreshold','gstPercent','pincodes','email','phone','Instagram','Facebook','Pinterest','YouTube','support','shippingPolicy','returnPolicy','privacy','terms','storeName'];
const productKeys = ['images','title','categorySlug','categoryName','brand','description','specifications','care','sizeGuide','videoUrl','slug','price','discountPercent','stock','variants','sizes','colors','featured','bestSeller','trending','limited','curated','newArrival'];
const schemas = {
  products: productKeys, categories: ['image','name','slug'], coupons: ['code','active','discountPercent','minimum','expires'],
  reviews: ['approved'], collections: ['name','slug','description','image','productIds'], settings: [...contentKeys, ...settingKeys],
};
function validate(group, data, section) {
  check(data && typeof data === 'object' && !Array.isArray(data), 'Invalid changes.');
  check(Buffer.byteLength(JSON.stringify(data),'utf8') <= 900000, 'Changes exceed the document size limit.');
  const allowed = group === 'settings' ? (section === 'content' ? contentKeys : settingKeys) : schemas[group];
  check(allowed && Object.keys(data).length > 0 && Object.keys(data).every(k => allowed.includes(k)), 'Invalid fields.');
  for (const [k,v] of Object.entries(data)) {
    let ok;
    if (['images'].includes(k)) ok = Array.isArray(v) && v.length <= 12 && v.every(image) && v.join('').length <= 820000;
    else if (['image','heroImage','bannerImage'].includes(k)) ok = image(v);
    else if (['variants','sizes','colors','hiddenSections','productIds'].includes(k)) ok = strings(v);
    else if (k === 'heroSlides') ok = Array.isArray(v) && v.length <= 8 && v.every(s => s && Object.keys(s).every(x => ['title','subtitle','image'].includes(x)) && text(s.title,150) && text(s.subtitle,300) && image(s.image));
    else if (['featured','bestSeller','trending','limited','curated','newArrival','active','approved','archived','codEnabled'].includes(k)) ok = typeof v === 'boolean';
    else if (k === 'stock') ok = integer(v);
    else if (k === 'discountPercent' || k === 'gstPercent') ok = num(v,100);
    else if (['price','minimum','shippingCharge','expressCharge','freeShippingThreshold'].includes(k)) ok = (v === null && ['expressCharge','freeShippingThreshold'].includes(k)) || num(v);
    else if (k === 'videoUrl') ok = text(v,500) && (!v || /^https:\/\/[^\s]+$/i.test(v));
    else if (['slug','categorySlug'].includes(k)) ok = text(v,150) && /^[\p{L}\d][\p{L}\d_-]*$/u.test(v);
    else if (k === 'upiId') ok = text(v,100) && (!v || /^[\w.-]+@[\w.-]+$/.test(v));
    else if (['Instagram','Facebook','Pinterest','YouTube'].includes(k)) ok = text(v,500) && (!v || /^https:\/\/[^\s]+$/i.test(v));
    else if (k === 'email') ok = text(v,254) && (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
    else if (k === 'pincodes') ok = strings(v) && v.every(x => /^[1-9]\d{5}$/.test(x));
    else ok = text(v, ['title','name','slug','categorySlug','categoryName','brand','code','merchantName','seoTitle'].includes(k) ? 150 : 12000);
    check(ok, 'Invalid value for ' + k + '.');
  }
  if (group === 'products' && 'price' in data) check(data.price > 0, 'Price must be positive.');
  if (group === 'products' && 'discountPercent' in data) check(data.discountPercent <= 99, 'Discount must be below 100%.');
  if (group === 'products' && 'title' in data) check(data.title.trim() && data.categorySlug && data.slug && data.price > 0, 'Check product details.');
  if (group === 'categories' && 'name' in data) check(data.name.trim() && data.slug, 'Check category details.');
  if (group === 'collections' && 'name' in data) check(data.name.trim() && data.slug && Array.isArray(data.productIds) && data.productIds.every(validId), 'Check collection details.');
  if (group === 'coupons' && 'code' in data) check(/^[\w-]{1,40}$/.test(data.code), 'Invalid coupon code.');
}
export const adminActions = new Set(['adminDashboard','adminExport','adminWrite','adminCustomers','adminCustomerHistory','adminCustomerAccess','adminListStaff','adminManageStaff','adminAudit','adminReset']);

export async function adminAction(d, uid, { db, ref, stamp, auth }) {
  const profile = (await ref('users', uid).get()).data();
  if (!isStaff(profile)) throw new HttpsError('permission-denied', 'Administrator access required.');
  const permission = p => requirePermission(profile, p);
  const getRows = async (group, fields) => (await db.collection(group).select(...fields).get()).docs.map(row);
  const writeAudit = async (action, target, change) => db.runTransaction(async tx => {
    const current = (await tx.get(ref('users', uid))).data();
    if (!isStaff(current)) throw new HttpsError('permission-denied', 'Access removed.');
    await change(tx, current);
    audit(tx, db, stamp, uid, action, target);
  });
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
  if (d.action === 'adminCustomers') {
    permission('customers');
    return (await db.collection('users').where('role','==','customer').get()).docs.map(row);
  }
  if (d.action === 'adminExport') {
    permission('orders');
    return (await db.collection('orders').get()).docs.map(row).map(o => ({
      id:o.id,createdAt:o.createdAt,status:o.status,paymentStatus:o.paymentStatus,totalAmount:o.totalAmount
    }));
  }
  if (d.action === 'adminCustomerHistory') {
    permission('customers');
    const user = (await ref('users', d.id).get()).data();
    check(user?.role === 'customer', 'Customer unavailable.');
    return { profile: plain(user), orders: (await db.collection('orders').where('userId','==',d.id).get()).docs.map(row).map(o => ({id:o.id,createdAt:o.createdAt,status:o.status,totalAmount:o.totalAmount})) };
  }
  if (d.action === 'adminCustomerAccess') {
    permission('customers');
    check(typeof d.archived === 'boolean' && d.confirm === true && d.id !== uid, 'Confirm account access change.');
    const target = ref('users', d.id);
    const user = (await target.get()).data();
    check(user?.role === 'customer', 'Customer unavailable.');
    const mark = async () => writeAudit(d.archived ? 'customer.disable' : 'customer.restore', d.id, async (tx, current) => {
      requirePermission(current,'customers');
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
    check(d.confirm === true && Array.isArray(d.permissions) && d.permissions.every(p => Object.hasOwn(permissions,p)), 'Check permissions and confirm.');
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
      const email = old?.email || (d.email || '').trim().toLowerCase();
      tx.set(target,{uid:targetId,email,name:old?.name || email,addresses:old?.addresses || [],role:d.remove ? 'customer' : 'admin',
        permissions:d.remove ? [] : [...new Set(d.permissions)],archived:false,updatedAt:stamp()},{merge:true});
    });
    return {ok:true};
  }
  if (d.action === 'adminAudit') {
    requireSuper(profile);
    return (await db.collection('_adminAudit').orderBy('createdAt','desc').limit(200).get()).docs.map(row);
  }
  if (d.action === 'adminReset') {
    permission('products'); permission('categories'); permission('collections'); permission('content');
    check(d.confirm === true, 'Confirm reset.');
    for (const group of ['products','categories','collections']) {
      const docs = (await db.collection(group).get()).docs.filter(x => !x.data().archived);
      for (let i=0;i<docs.length;i+=300) {
        await writeAudit('website.archive',group,async (tx,current) => {
          requirePermission(current,group);
          docs.slice(i,i+300).forEach(x => tx.update(x.ref,{archived:true,updatedAt:stamp()}));
        });
      }
    }
    await writeAudit('website.reset','store',async (tx,current) => {
      requirePermission(current,'content');
      tx.set(ref('settings','store'),{heroTitle:'',heroSubtitle:'',heroImage:'',bannerText:'',bannerImage:'',announcement:'',story:'',hiddenSections:[],heroSlides:[],seoTitle:'',seoDescription:''},{merge:true});
    });
    return {ok:true};
  }
  if (d.action === 'adminWrite') {
    const group = d.group;
    check(Object.hasOwn(schemas,group) || group === 'orders', 'Invalid collection.');
    const p = group === 'settings' ? (d.section === 'content' ? 'content' : 'settings') : group;
    permission(p);
    check(['create','update','delete'].includes(d.operation), 'Invalid operation.');
    if (d.operation === 'delete') check(d.confirm === true && group === 'products', 'Confirm product deletion.');
    if (d.operation === 'create') check(['products','categories','collections','coupons'].includes(group), 'Invalid creation.');
    const id = d.operation === 'create' ? randomUUID() : d.id;
    check(validId(id), 'Invalid reference.');
    const target = ref(group,id);
    const data = d.data;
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
      requirePermission(current,p);
      const existing = (await tx.get(target)).data();
      if (d.operation === 'create') check(!existing, 'Record already exists.');
      else check(existing, 'Record unavailable.');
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
      if (group === 'products' && data?.categorySlug) {
        const cats = await tx.get(db.collection('categories').where('slug','==',data.categorySlug));
        check(cats.docs.some(c=>!c.data().archived), 'Choose an active category.');
      }
      if (d.operation === 'delete') tx.delete(target);
      else if (d.operation === 'create') tx.create(target,{...data,createdAt:stamp(),updatedAt:stamp()});
      else tx.set(target,{...data,updatedAt:stamp()},{merge:true});
    });
    return {ok:true,id};
  }
  throw new HttpsError('invalid-argument','Invalid administrator action.');
}
