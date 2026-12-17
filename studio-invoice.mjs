import { check, validId } from './commerce.js';
import { requirePermission, audit } from './admin-access.mjs';
import { canAction } from './admin-permissions.js';
import { stateCodes } from './state-codes.js';
export const invoiceActions=new Set(['studioInvoiceIssue','studioInvoiceRead']);
export async function invoiceAction(d,uid,{db,ref,stamp,verified}) {
  check(validId(d.id),'Invalid order.');
  const profile=(await ref('users',uid).get()).data();
  if(d.action==='studioInvoiceIssue') requirePermission(profile,'finance','create');
  const plainInvoice=(v)=>v ? {...v,createdAt:v.createdAt?.toMillis?.() || null} : null;
  return db.runTransaction(async tx=>{
    const order=(await tx.get(ref('orders',d.id))).data();
    check(order,'Order unavailable.');
    const invRef=ref('_invoices',d.id), existing=(await tx.get(invRef)).data();
    if(d.action==='studioInvoiceRead') {
      if(order.userId!==uid) {check(verified,'Verify the administrator email.');if(!canAction(profile,'finance','view')) requirePermission(profile,'orders');}
      return {invoice:plainInvoice(existing)};
    }
    requirePermission((await tx.get(ref('users',uid))).data(),'finance','create');
    check(d.confirm===true && !existing,'Invoice already issued or confirmation missing.');
    check(['Shipped','Out for delivery','Delivered','Return Requested','Returned'].includes(order.status) &&
      ['Verified','Payment Verified','Paid'].includes(order.paymentStatus),'Issue after dispatch and payment confirmation.');
    const store=(await tx.get(ref('settings','store'))).data() || {};
    const gstin=String(store.gstin || '').toUpperCase(), sellerState=String(store.businessState || '').trim().toLowerCase();
    const place=String(d.placeOfSupply || '').trim().toLowerCase();
    check(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin) && store.businessAddress &&
      stateCodes[sellerState]===gstin.slice(0,2) && stateCodes[place],'Configure valid seller GSTIN, address and state, and confirm place of supply.');
    check(Array.isArray(d.hsns) && d.hsns.length===order.items.length && d.hsns.every(h=>/^\d{4}(?:\d{2})?(?:\d{2})?$/.test(h)),'Enter valid HSN codes for all lines.');
    const now=Date.now()+19800000, local=new Date(now), year=local.getUTCFullYear()-(local.getUTCMonth()<3?1:0);
    const fy=String(year).slice(-2)+'-'+String(year+1).slice(-2), seqRef=ref('_invoiceSequences',fy), seq=(await tx.get(seqRef)).data()?.next || 1;
    check(seq<=999999,'Invoice sequence exhausted.');
    const taxable=Math.round((order.subtotal-order.discount)*100)/100, gst=Number(order.gst || 0);
    const interstate=stateCodes[place]!==stateCodes[sellerState], ut=['35','04','26','31','38'].includes(stateCodes[place]);
    const half=Math.round(gst*50)/100, tax=interstate?{igst:gst,cgst:0,sgst:0,utgst:0}:
      {igst:0,cgst:half,sgst:ut?0:Math.round((gst-half)*100)/100,utgst:ut?Math.round((gst-half)*100)/100:0};
    const invoice={number:'VL/'+fy+'/'+String(seq).padStart(6,'0'),seller:store.storeName || 'VELORA',gstin,address:store.businessAddress,
      sellerState:store.businessState,placeOfSupply:d.placeOfSupply,customer:order.billingAddress==='Same as shipping'?order.shippingAddress:order.billingAddress,
      items:order.items.map((i,n)=>({...i,hsn:d.hsns[n]})),subtotal:order.subtotal,discount:order.discount,taxable,shipping:order.shipping,
      gst,totalAmount:order.totalAmount,tax,createdAt:stamp()};
    tx.set(seqRef,{next:seq+1});tx.create(invRef,invoice);
    audit(tx,db,stamp,uid,'invoice.issue',d.id);
    return {ok:true,number:invoice.number};
  });
}
