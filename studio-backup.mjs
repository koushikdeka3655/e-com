import { check, validId } from './commerce.js';
import { requireSuper } from './admin-access.mjs';

// Exclude credentials, receipts, tokens, rate-limit records and Auth identities.
export const exportCollections = [
  'products','categories','collections','orders','users','reviews','coupons','settings','carts','wishlists','subscribers',
  '_productCosts','_productDrafts','_orderCosts','_stockMovements','_returns','_orderNotes','_invoices',
  '_invoiceSequences','_studioExpenses','_financeClosings','_financeState','_cmsDrafts','_studioMedia',
  '_studioRoles','_adminAudit'
];
function encode(value) {
  if (value && typeof value.toMillis==='function' && typeof value.seconds==='number')
    return {__veloraType:'timestamp',seconds:value.seconds,nanoseconds:value.nanoseconds};
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return {__veloraType:'bytes',base64:Buffer.from(value).toString('base64')};
  if (value && typeof value.path==='string' && value.firestore) return {__veloraType:'reference',path:value.path};
  if (value && typeof value.latitude==='number' && typeof value.longitude==='number' && value.constructor?.name==='GeoPoint')
    return {__veloraType:'geopoint',latitude:value.latitude,longitude:value.longitude};
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]));
  return value;
}
export async function exportPage(d,uid,{db,ref,stamp}) {
  requireSuper((await ref('users',uid).get()).data());
  check(d.confirm===true && exportCollections.includes(d.collection),'Confirm an allowed export.');
  check(!d.cursor || validId(d.cursor),'Invalid export cursor.');
  const cutoff=d.cutoff == null ? Date.now() : d.cutoff;
  check(Number.isSafeInteger(cutoff) && cutoff>0 && cutoff<=Date.now(),'Invalid export time.');
  let q=db.collection(d.collection).orderBy('__name__').limit(51);
  if(d.collection==='settings') q=q.where('__name__','==','store');
  if(d.cursor) q=q.startAfter(d.cursor);
  const snap=await q.get(), rows=[];let bytes=0,last=null,processed=0;
  for(const doc of snap.docs) {
    if(processed===50) break;
    // Only include documents that existed at the start of the export.
    const entry=doc.createTime.toMillis()<=cutoff ? {id:doc.id,data:encode(doc.data())} : null;
    const size=entry ? Buffer.byteLength(JSON.stringify(entry)) : 0;
    if(rows.length && bytes+size>1500000) break;
    if(entry) {rows.push(entry);bytes+=size;}
    last=doc.id;processed++;
  }
  await db.collection('_adminAudit').add({actor:uid,action:'database.export',target:d.collection,createdAt:stamp()});
  return {rows,cutoff,next:processed<snap.size ? last : null};
}
