import { $, $$, esc, modal, close, busy, toast, refresh, time } from './ui.js';
import { call } from './firebase.js';
export async function returnsPage() {
  const rows=await call('studioReturns');
  const body='<div class="stack">'+(rows.length?rows.map(r=>'<article class="studio-card"><strong>'+esc(r.orderId)+'</strong><p>'+esc(r.state)+' · '+esc(r.reason)+'</p>'+
    (r.state==='Requested'?'<button class="under" data-return="'+esc(r.id)+'" data-state="Approved">Approve</button> <button class="under" data-return="'+esc(r.id)+'" data-state="Rejected">Reject</button>':
    r.state==='Approved'?'<button class="under" data-return="'+esc(r.id)+'" data-state="Received">Record receipt</button>':'')+'</article>').join(''):'<p>No return requests.</p>')+'</div>';
  return {body,bind:()=>{$$('[data-return]').forEach(b=>b.onclick=()=>{
    const state=b.dataset.state,id=b.dataset.return;
    modal(state+' return','<form id="return-decision" class="stack"><label>Reason<textarea name="reason" minlength="3" maxlength="500" required></textarea></label>'+
      (state==='Received'?'<label class="inline"><input type="checkbox" name="restock"> Items inspected and suitable for resale</label>':'')+
      '<button class="btn">Confirm</button></form>');
    const f=$('#return-decision');f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
      if(!confirm('Confirm this return decision?'))return;
      await call('studioResolveReturn',{id,state,reason:d.reason,restock:!!d.restock,confirm:true});close();toast('Return updated.');refresh();
    });};
  });}};
}
export async function orderNotes(id,editable) {
  modal('Internal order notes','<p role="status">Loading notes…</p>');
  try {
    const notes=await call('studioOrderNotes',{id});
    if(!$('#overlay').open)return;
    modal('Internal order notes','<div class="stack">'+(notes.length?notes.map(n=>'<p>'+esc(n.note)+' <small>'+esc(time(n.createdAt))+'</small></p>').join(''):'<p>No notes yet.</p>')+
      (editable?'<form id="note-form" class="stack"><label>Private note<textarea name="note" minlength="2" maxlength="2000" required></textarea></label><button class="btn">Add note</button></form>':'')+'</div>');
    const f=$('#note-form');if(!f)return;f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{await call('studioAddOrderNote',{id,note:d.note});toast('Note saved.');await orderNotes(id,editable);});};
  } catch(e){toast(e.message);}
}
export function bindReturnRequest(id) {
  const b=$('#request-return'); if(!b)return;
  b.onclick=()=>{modal('Request a return','<form id="return-request" class="stack"><label>Reason<textarea name="reason" minlength="5" maxlength="500" required></textarea></label><button class="btn">Submit request</button></form>');
    const f=$('#return-request');f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
      await call('requestReturn',{id,reason:d.reason,confirm:true});close();toast('Return requested.');
    });};
  };
}
