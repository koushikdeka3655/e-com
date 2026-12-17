import { $, esc, money, modal, busy, close, toast, input } from './ui.js';
import { call } from './firebase.js';
import { stateCodes } from './state-codes.js';
const names=Object.keys(stateCodes).map(s=>s.replace(/\b\w/g,c=>c.toUpperCase()));
const address=a=>typeof a==='string'?a:Object.values(a || {}).filter(Boolean).join(', ');
export async function showInvoice(id) {
  modal('Tax invoice','<p role="status">Loading invoice…</p>');
  try {
    const {invoice:v}=await call('studioInvoiceRead',{id});
    if(!$('#overlay').open)return;
    if(!v){modal('Tax invoice','<p>The store has not issued an invoice for this order yet.</p>');return;}
    modal('Tax invoice','<article id="print-invoice" class="stack"><h2>'+esc(v.seller)+'</h2><p>GSTIN '+esc(v.gstin)+'</p><p>'+esc(v.address)+'</p>'+
      '<p>Invoice '+esc(v.number)+' · '+esc(new Date(v.createdAt).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}))+'</p>'+
      '<p>Place of supply · '+esc(v.placeOfSupply)+'</p><p>Bill to · '+esc(address(v.customer))+'</p>'+
      '<div class="table-wrap"><table><thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Value</th><th>GST</th></tr></thead><tbody>'+
      v.items.map(i=>'<tr><td>'+esc(i.title)+'</td><td>'+esc(i.hsn)+'</td><td>'+esc(i.qty)+'</td><td>'+money(i.taxableValue ?? i.unitPrice*i.qty)+'</td><td>'+(i.taxAmount==null?'—':money(i.taxAmount))+'</td></tr>').join('')+
      '</tbody></table></div><p>Taxable value '+money(v.taxable)+' · Shipping '+money(v.shipping)+'</p>'+
      '<p>CGST '+money(v.tax.cgst)+' · SGST '+money(v.tax.sgst)+' · UTGST '+money(v.tax.utgst)+' · IGST '+money(v.tax.igst)+'</p>'+
      '<strong>Total '+money(v.totalAmount)+'</strong></article><button class="btn" id="print-button">Print invoice</button>');
    $('#print-button').onclick=()=>{document.body.classList.add('printing-invoice');window.print();document.body.classList.remove('printing-invoice');};
  } catch(e){modal('Tax invoice','<p role="alert">'+esc(e.message)+'</p>');}
}
export function issueInvoice(order) {
  modal('Issue tax invoice','<form id="issue-invoice" class="stack"><p>Verify seller details, place of supply, HSN codes and recorded taxes before issuing.</p>'+
    input('placeOfSupply','Place of supply',order.shippingAddress?.state,'required list="invoice-states"')+
    '<datalist id="invoice-states">'+names.map(n=>'<option value="'+esc(n)+'"></option>').join('')+'</datalist>'+
    order.items.map((i,n)=>input('hsn-'+n,i.title+' · HSN',i.hsn,'required pattern="[0-9]{4}|[0-9]{6}|[0-9]{8}"')).join('')+
    '<button class="btn">Issue invoice</button></form>');
  const f=$('#issue-invoice');f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
    if(!confirm('Issue this numbered tax invoice?'))return;
    await call('studioInvoiceIssue',{id:order.id,placeOfSupply:d.placeOfSupply,hsns:order.items.map((_,n)=>d['hsn-'+n]),confirm:true});
    toast('Invoice issued.');await showInvoice(order.id);
  });};
}
