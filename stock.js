import { check, choices } from './commerce.js';
export function variantFor(product, selection) {
  if (!product.stockVariants?.length) return null;
  const found=product.stockVariants.find(v=>Object.entries(selection).every(([k,x])=>v.selection?.[k]===x) &&
    Object.keys(v.selection || {}).length===Object.keys(selection).length);
  check(found,'This variant is unavailable for '+product.title+'.');
  return found;
}
export function validateVariants(product) {
  const variants=product.stockVariants || [];
  check(Array.isArray(variants) && variants.length<=100,'Invalid variants.');
  if (!variants.length) return;
  const ids=new Set(), selections=new Set();
  for (const v of variants) {
    check(v && typeof v.id==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v.id) && !ids.has(v.id),'Invalid variant ID.');
    ids.add(v.id);
    const selection=Object.fromEntries(choices(product,{selection:v.selection}));
    check(Object.keys(selection).length>0 && Object.keys(v.selection || {}).length===Object.keys(selection).length,'Choose valid variant options.');
    const key=JSON.stringify(selection);
    check(!selections.has(key),'Duplicate variant combination.'); selections.add(key);
    check(Number.isInteger(v.stock) && v.stock>=0 && v.stock<=10000000 &&
      (v.price==null || Number.isFinite(v.price) && v.price>0 && v.price<=10000000) &&
      (v.sku==null || typeof v.sku==='string' && v.sku.length<=100) &&
      (v.barcode==null || typeof v.barcode==='string' && v.barcode.length<=100),'Invalid variant details.');
  }
  check(variants.reduce((n,v)=>n+v.stock,0)===product.stock,'Variant quantities must equal total stock.');
}
export function stockChange(product, items, direction) {
  check(direction===1 || direction===-1,'Invalid stock movement.');
  const qty=items.reduce((n,i)=>n+Number(i.qty),0);
  check(Number.isInteger(qty) && qty>0,'Invalid stock movement.');
  if (!product.stockVariants?.length) {
    check(!items.some(i=>i.stockVariantId),'Variant changed. Reconcile inventory before continuing.');
    const stock=Number(product.stock)+direction*qty;
    check(Number.isInteger(stock) && stock>=0,'Insufficient stock.');
    return {stock};
  }
  const counts=new Map();
  for (const i of items) {
    check(i.stockVariantId && product.stockVariants.some(v=>v.id===i.stockVariantId),'Variant changed. Reconcile inventory before continuing.');
    counts.set(i.stockVariantId,(counts.get(i.stockVariantId)||0)+Number(i.qty));
  }
  const stockVariants=product.stockVariants.map(v=>({...v,stock:v.stock+direction*(counts.get(v.id)||0)}));
  check(stockVariants.every(v=>Number.isInteger(v.stock) && v.stock>=0),'Insufficient variant stock.');
  return {stockVariants,stock:stockVariants.reduce((n,v)=>n+v.stock,0)};
}
