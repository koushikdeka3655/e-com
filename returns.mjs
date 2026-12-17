import { check, stages } from './commerce.js';
import { stockChange } from './stock.js';
import { requirePermission, audit } from './admin-access.mjs';
export const historyEntry = (status, reason='') => ({status,at:Date.now(),...(reason?{reason}: {})});
export const addHistory = (order,status,reason='') => [...(order.history || []),historyEntry(status,reason)].slice(-100);
export const nextStage = (from,to) => {
  const chain=['Pending',...stages];
  return chain.includes(from) && (to===from || chain[chain.indexOf(from)+1]===to);
};
export async function requestReturn(d,uid,{db,ref,stamp}) {
  check(typeof d.reason==='string' && d.reason.trim().length>=5 && d.reason.length<=500 && d.confirm===true,'Enter a return reason and confirm.');
  return db.runTransaction(async tx=>{
    const r=ref('orders',d.id), order=(await tx.get(r)).data();
    check(order && order.userId===uid && order.status==='Delivered','Only your delivered orders can be returned.');
    const ret=ref('_returns',d.id), old=(await tx.get(ret)).data();
    check(!old || old.state==='Rejected','A return already exists.');
    tx.set(ret,{orderId:d.id,userId:uid,reason:d.reason.trim(),state:'Requested',createdAt:stamp(),updatedAt:stamp()});
    tx.update(r,{status:'Return Requested',history:addHistory(order,'Return Requested')});
    return {ok:true};
  });
}
export async function returnsAction(d,uid,{db,ref,stamp}) {
  const profile=(await ref('users',uid).get()).data();
  requirePermission(profile,'returns',d.action==='studioReturns'?'view':'edit');
  if(d.action==='studioReturns') {
    const snap=await db.collection('_returns').orderBy('updatedAt','desc').limit(200).get();
    return snap.docs.map(s=>({id:s.id,...s.data(),createdAt:s.data().createdAt?.toMillis?.() || null,updatedAt:s.data().updatedAt?.toMillis?.() || null}));
  }
  check(d.confirm===true && ['Approved','Rejected','Received'].includes(d.state) &&
    typeof d.reason==='string' && d.reason.trim().length>=3 && d.reason.length<=500,'Confirm the return decision and reason.');
  return db.runTransaction(async tx=>{
    const current=(await tx.get(ref('users',uid))).data(); requirePermission(current,'returns','edit');
    const rr=ref('_returns',d.id), ret=(await tx.get(rr)).data(), or=ref('orders',d.id), order=(await tx.get(or)).data();
    check(ret && order && order.status==='Return Requested' &&
      (d.state==='Received'?ret.state==='Approved':ret.state==='Requested'),'Return state changed.');
    let products=[];
    if(d.state==='Received' && d.restock===true) {
      const ids=[...new Set(order.items.map(i=>i.productId))];
      products=await tx.getAll(...ids.map(id=>ref('products',id)));
      check(products.every(p=>p.exists),'A product was removed. Reconcile stock manually.');
    }
    for(const p of products) {
      const old=p.data(), change=stockChange(old,order.items.filter(i=>i.productId===p.id),1);
      tx.update(p.ref,change);
      tx.create(db.collection('_stockMovements').doc(),{productId:p.id,title:old.title,before:old.stock,after:change.stock,
        delta:change.stock-old.stock,reason:'Returned order',orderId:d.id,actor:uid,createdAt:stamp()});
    }
    const status=d.state==='Rejected'?'Delivered':d.state==='Received'?'Returned':'Return Requested';
    tx.update(rr,{state:d.state,decisionReason:d.reason.trim(),restocked:d.state==='Received' && d.restock===true,updatedAt:stamp(),updatedBy:uid});
    tx.update(or,{status,history:addHistory(order,status,d.state)});
    audit(tx,db,stamp,uid,'return.'+d.state,d.id);
    return {ok:true};
  });
}
