import { randomUUID } from 'node:crypto';
import { check, validId } from './commerce.js';
import { requirePermission, audit } from './admin-access.mjs';
import { dateRange, millis, paid, sum, netSales } from './studio-metrics.js';
const plain=v=>v && typeof v.toMillis==='function'?{seconds:v.seconds,nanoseconds:v.nanoseconds}:
  Array.isArray(v)?v.map(plain):v && typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,plain(x)])):v;
const list=async q=>{const s=await q.limit(10001).get();check(s.size<=10000,'Too many records for this report.');return s.docs.map(x=>({...plain(x.data()),id:x.id}));};
export const financeActions=new Set(['studioFinance','studioFinanceExport','studioSaveExpense','studioDeleteExpense','studioCloseExpenses']);
export async function financeAction(d,uid,{db,ref,stamp}) {
  const profile=(await ref('users',uid).get()).data();
  const op=d.action==='studioSaveExpense'?(d.id?'edit':'create'):d.action==='studioDeleteExpense'?'delete':d.action==='studioCloseExpenses'?'edit':'view';
  requirePermission(profile,'finance',op);
  if(d.action==='studioFinanceExport') requirePermission(profile,'reports','export');
  if(d.action==='studioFinance' || d.action==='studioFinanceExport') {
    const range=dateRange(d.range,d.from,d.to);
    const [orders,costs,expenses,closings,state]=await Promise.all([
      list(db.collection('orders').select('createdAt','refundedAt','status','paymentStatus','paymentMethod','subtotal','discount','gst','shipping','totalAmount','items')),
      list(db.collection('_orderCosts')),list(db.collection('_studioExpenses')),list(db.collection('_financeClosings')),ref('_financeState','expenses').get()
    ]);
    const inRange=t=>millis(t)>=range.start && millis(t)<range.end;
    const sales=orders.filter(o=>inRange(o.createdAt)&&paid(o)&&o.status!=='Cancelled');
    const refunds=orders.filter(o=>inRange(o.refundedAt));
    const exp=expenses.filter(e=>e.date>=range.start && e.date<range.end);
    const costMap=new Map(costs.map(c=>[c.id,c.items]));
    let complete=sales.length>0, cost=0;
    for(const o of sales) for(const [i,line] of (o.items||[]).entries()) {
      const c=costMap.get(o.id)?.[i];
      if(c?.productId!==line.productId || !Number.isFinite(c.unitCost))complete=false;
      else cost+=c.unitCost*line.qty;
    }
    const gross=sum(sales,'subtotal'), discount=sum(sales,'discount'), gst=sum(sales,'gst'), shipping=sum(sales,'shipping');
    const expenseTotal=exp.reduce((n,e)=>n+e.amount,0);
    const closed=closings.some(c=>c.start<=range.start && c.end>=range.end && (c.version || null)===(state.data()?.version || null));
    const byHsn=new Map();
    for(const o of sales) for(const i of o.items||[]) {
      const k=i.hsn || 'Unclassified', old=byHsn.get(k)||{hsn:k,units:0,listValue:0};
      old.units+=i.qty;old.listValue+=i.qty*i.unitPrice;byHsn.set(k,old);
    }
    return {gross,discount,netSales:Math.round((gross-discount)*100)/100,gst,shipping,refunds:sum(refunds,'totalAmount'),
      cost:complete?Math.round(cost*100)/100:null,expenses:exp,expenseTotal,expensesReconciled:closed,
      grossProfit:complete?Math.round((gross-discount-cost)*100)/100:null,
      netProfit:complete && closed && !refunds.length ? Math.round((gross-discount+shipping-cost-expenseTotal)*100)/100 : null,
      hsn:[...byHsn.values()],transactions:sales.map(o=>({id:o.id,createdAt:o.createdAt,method:o.paymentMethod,status:o.paymentStatus,
        subtotal:o.subtotal,discount:o.discount,gst:o.gst,shipping:o.shipping,totalAmount:o.totalAmount}))};
  }
  check(d.confirm===true,'Confirm this finance change.');
  if(d.action==='studioSaveExpense') {
    check(typeof d.name==='string' && d.name.trim().length>=2 && d.name.length<=150 &&
      ['Shipping','Payment fees','Other'].includes(d.category) && Number.isFinite(d.amount) && d.amount>0 && d.amount<=1e9 &&
      typeof d.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date),'Check expense details.');
    const date=Date.parse(d.date+'T00:00:00+05:30');
    check(Number.isFinite(date),'Invalid expense date.');
    const id=d.id || randomUUID();check(validId(id),'Invalid expense.');
    return db.runTransaction(async tx=>{
      const current=(await tx.get(ref('users',uid))).data();requirePermission(current,'finance',op);
      const r=ref('_studioExpenses',id), old=(await tx.get(r)).data();
      check(d.id?old:!old,'Expense unavailable.');
      tx.set(r,{name:d.name.trim(),category:d.category,amount:d.amount,date,updatedAt:stamp(),actor:uid});
      tx.set(ref('_financeState','expenses'),{version:randomUUID()});
      audit(tx,db,stamp,uid,'finance.expense.save',id);return {ok:true,id};
    });
  }
  if(d.action==='studioDeleteExpense') {
    check(validId(d.id),'Invalid expense.');
    return db.runTransaction(async tx=>{
      requirePermission((await tx.get(ref('users',uid))).data(),'finance','delete');
      const r=ref('_studioExpenses',d.id);check((await tx.get(r)).exists,'Expense unavailable.');
      tx.delete(r);tx.set(ref('_financeState','expenses'),{version:randomUUID()});audit(tx,db,stamp,uid,'finance.expense.delete',d.id);return {ok:true};
    });
  }
  const range=dateRange(d.range,d.from,d.to);
  return db.runTransaction(async tx=>{
    requirePermission((await tx.get(ref('users',uid))).data(),'finance','edit');
    const state=(await tx.get(ref('_financeState','expenses'))).data();
    tx.create(db.collection('_financeClosings').doc(),{start:range.start,end:range.end,version:state?.version || null,actor:uid,createdAt:stamp()});
    audit(tx,db,stamp,uid,'finance.expenses.reconciled',range.start+'-'+range.end);return {ok:true};
  });
}
