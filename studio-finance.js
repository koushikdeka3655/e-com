import { $, $$, esc, money, time, input, select, modal, close, busy, toast, refresh } from './ui.js';
import { call } from './firebase.js';
import { canAction } from './admin-permissions.js';
import { downloadCsv } from './studio-csv.js';
const table=(heads,rows)=>'<div class="table-wrap"><table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
  rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-label="'+esc(heads[i])+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
  (rows.length?'':'<p>No records in this period.</p>')+'</div>';
const ranges=[['today','Today'],['yesterday','Yesterday'],['last7','Last 7 days'],['last30','Last 30 days'],['month','This month'],['year','This year'],['custom','Custom range']];
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
export async function financePage(profile) {
  let range={range:'last30'}, data=await call('studioFinance',range);
  const render=()=>{
    const stats=[['Gross sales',data.gross],['Discounts',data.discount],['Net sales',data.netSales],['GST collected',data.gst],
      ['Shipping collected',data.shipping],['Refunds recorded',data.refunds],['Product cost',data.cost],['Expenses',data.expenseTotal],
      ['Gross profit',data.grossProfit],['Estimated net profit',data.netProfit]];
    return '<div class="studio-metrics">'+stats.map(([k,v])=>'<div class="studio-card"><small>'+esc(k)+'</small><strong>'+esc(v==null?'Unavailable':money(v))+'</strong></div>').join('')+'</div>'+
      '<p class="muted">Sales use verified or collected orders by order date. Refunds use the recorded refund date. Net profit requires complete costs, reconciled expenses and no refunds in the period.</p>'+
      '<h2>Payment transactions</h2>'+table(['Order','Date','Method','Amount','Status'],data.transactions.map(o=>[esc(o.id),time(o.createdAt),esc(o.method),money(o.totalAmount),esc(o.status)]))+
      '<h2>HSN sales</h2>'+table(['HSN','Units','Line value'],data.hsn.map(x=>[esc(x.hsn),esc(x.units),money(x.listValue)]))+
      '<h2>Expenses</h2>'+table(['Name','Category','Date','Amount','Actions'],data.expenses.map(e=>[esc(e.name),esc(e.category),time({seconds:e.date/1000}),money(e.amount),
        (canAction(profile,'finance','edit')?'<button class="under" data-expense="'+esc(e.id)+'">Edit</button> ':'')+
        (canAction(profile,'finance','delete')?'<button class="under" data-delete-expense="'+esc(e.id)+'">Delete</button>':'')]))+
      '<p>'+(data.expensesReconciled?'Expenses reconciled for this period.':'Expenses are not reconciled for this period.')+'</p>'+
      (canAction(profile,'finance','edit')?'<button class="btn outline" id="close-expenses">Confirm expenses reconciled</button>':'');
  };
  const bind=()=>{
    $$('[data-expense]').forEach(b=>b.onclick=()=>expense(data.expenses.find(x=>x.id===b.dataset.expense)));
    $$('[data-delete-expense]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this expense record?'))return;
      try{await call('studioDeleteExpense',{id:b.dataset.deleteExpense,confirm:true});await reload();}catch(e){toast(e.message);}});
    if($('#close-expenses')) $('#close-expenses').onclick=async()=>{if(!confirm('Confirm all expenses for the selected period have been recorded and reconciled?'))return;
      try{await call('studioCloseExpenses',{...range,confirm:true});await reload();toast('Period reconciled.');}catch(e){toast(e.message);}};
  };
  const reload=async()=>{data=await call('studioFinance',range);$('#finance-data').innerHTML=render();bind();};
  const expense=(e={})=>{
    modal(e.id?'Edit expense':'Add expense','<form id="expense-form" class="stack">'+input('name','Description',e.name,'required maxlength="150"')+
      select('category','Category',['Shipping','Payment fees','Other'],e.category)+input('amount','Amount (₹)',e.amount,'required min="0.01" step="0.01"','number')+
      input('date','Date',e.date?new Date(e.date+19800000).toISOString().slice(0,10):today(),'required','date')+'<button class="btn">Save expense</button></form>');
    const f=$('#expense-form');f.onsubmit=ev=>{ev.preventDefault();busy(f,async d=>{if(!confirm('Save this expense?'))return;
      await call('studioSaveExpense',{...d,id:e.id,amount:Number(d.amount),confirm:true});close();await reload();toast('Expense saved.');});};
  };
  return {body:'<form id="finance-filter" class="row">'+select('range','Date range',ranges,'last30')+input('from','From','','','date')+input('to','To','','','date')+
    '<button class="btn">Apply range</button></form><div class="row">'+
    (canAction(profile,'finance','create')?'<button class="btn outline" id="add-expense">Add expense</button>':'')+
    (canAction(profile,'reports','export')?'<button class="btn outline" id="export-finance">Export report</button>':'')+
    '</div><div id="finance-data" class="stack">'+render()+'</div>',
    bind:()=>{bind();const f=$('#finance-filter');
      const toggle=()=>{for(const k of ['from','to']) {f.elements[k].closest('label').hidden=f.elements.range.value!=='custom';f.elements[k].required=f.elements.range.value==='custom';}};
      f.elements.range.onchange=toggle;toggle();
      f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{range={range:d.range,from:d.from,to:d.to};await reload();});};
      if($('#add-expense'))$('#add-expense').onclick=()=>expense();
      if($('#export-finance'))$('#export-finance').onclick=async()=>{try{const d=await call('studioFinanceExport',range);
        downloadCsv('velora-finance',[['Metric','INR'],...['gross','discount','netSales','gst','shipping','refunds','cost','expenseTotal','grossProfit','netProfit'].map(k=>[k,d[k]])]);
        downloadCsv('velora-hsn',[['HSN','Units','Line value'],...d.hsn.map(x=>[x.hsn,x.units,x.listValue])]);
        downloadCsv('velora-transactions',[['Order','Date','Method','Amount','GST'],...d.transactions.map(x=>[x.id,time(x.createdAt),x.method,x.totalAmount,x.gst])]);
      }catch(e){toast(e.message);}};
    }};
}
