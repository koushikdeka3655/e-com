export const istOffset = 19800000;
export const millis = t => typeof t === 'number' ? t : t?.seconds != null ? t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6) : 0;
const day = 86400000;
const midnight = n => Math.floor((n + istOffset) / day) * day - istOffset;
export function dateRange(key = 'last30', from, to, now = Date.now()) {
  const today = midnight(now);
  const local = new Date(now + istOffset);
  const month = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1) - istOffset;
  const year = Date.UTC(local.getUTCFullYear(),0,1) - istOffset;
  const parse = v => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return NaN;
    const n = Date.parse(v + 'T00:00:00Z');
    return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === v ? n - istOffset : NaN;
  };
  const ranges = { today:[today,today+day], yesterday:[today-day,today], last7:[today-6*day,today+day],
    last30:[today-29*day,today+day], month:[month,today+day], year:[year,today+day], custom:[parse(from),parse(to)+day] };
  const [start,end] = ranges[key] || [];
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end-start > 366*day || end > today+day)
    throw new RangeError('Choose a valid date range of up to 366 days.');
  return {start,end,previousStart:start-(end-start),previousEnd:start,today};
}
export const paid = o => ['Verified','Payment Verified','Paid'].includes(o.paymentStatus) || o.status === 'Refunded' && !!o.refundedAt;
export const sum = (list, field) => Math.round(list.reduce((n,o)=>n+(Number(o[field]) || 0),0)*100)/100;
export const netSales = o => Math.max(0,(Number(o.subtotal)||0)-(Number(o.discount)||0));
export function metrics(orders, products, users, range) {
  const within = (o,a,b) => millis(o.createdAt)>=a && millis(o.createdAt)<b;
  const current = orders.filter(o=>within(o,range.start,range.end));
  const previous = orders.filter(o=>within(o,range.previousStart,range.previousEnd));
  const summarize = (rows,a,b) => {
    const collected = rows.filter(paid);
    const refund = orders.filter(o=>o.refundedAt && millis(o.refundedAt)>=a && millis(o.refundedAt)<b);
    return { revenue:sum(collected,'totalAmount'), netSales:Math.round(collected.reduce((n,o)=>n+netSales(o),0)*100)/100,
      orders:rows.length, pending:rows.filter(o=>['Pending','Confirmed','Processing'].includes(o.status)).length,
      delivered:rows.filter(o=>o.status==='Delivered').length, refunds:sum(refund,'totalAmount'),
      aov:collected.length ? Math.round(sum(collected,'totalAmount')/collected.length*100)/100 : 0 };
  };
  const group = (rows,fn,amount) => {
    const m = new Map();
    for (const o of rows) { const k=fn(o); m.set(k,(m.get(k)||0)+amount(o)); }
    return [...m].map(([label,value])=>({label,value:Math.round(value*100)/100})).sort((a,b)=>b.value-a.value);
  };
  const sold = current.filter(paid);
  const lineGroups = field => {
    const m = new Map();
    for (const o of sold) for (const i of o.items || []) {
      const k=String(i[field] || 'Unclassified');
      m.set(k,(m.get(k)||0)+(Number(i.qty)||0));
    }
    return [...m].map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value).slice(0,10);
  };
  const step = range.end-range.start > 60*day ? 30*day : day;
  const trend = [];
  for (let t=range.start;t<range.end;t+=step) {
    const rows=sold.filter(o=>millis(o.createdAt)>=t && millis(o.createdAt)<Math.min(t+step,range.end));
    trend.push({label:new Date(t+istOffset).toISOString().slice(0,10),value:sum(rows,'totalAmount'),orders:rows.length});
  }
  const active = products.filter(p=>!p.archived && p.publicationStatus !== 'draft');
  const low = active.filter(p=>Number(p.stock)>0 && Number(p.stock)<=Number(p.lowStockThreshold ?? 5));
  const out = active.filter(p=>Number(p.stock)<=0);
  const firstOrder = new Map();
  for (const o of orders) if (o.userId && millis(o.createdAt)) firstOrder.set(o.userId,Math.min(firstOrder.get(o.userId) ?? Infinity,millis(o.createdAt)));
  const costComplete = sold.length > 0 && sold.every(o=>Array.isArray(o.items) && o.items.length && o.items.every(i=>Number.isFinite(i.unitCost)));
  const grossProfit = costComplete ? Math.round((sold.reduce((n,o)=>n+netSales(o),0)-sold.reduce((n,o)=>n+o.items.reduce((s,i)=>s+i.unitCost*i.qty,0),0))*100)/100 : null;
  return { current:summarize(current,range.start,range.end), previous:summarize(previous,range.previousStart,range.previousEnd),
    todaySales:sum(orders.filter(o=>paid(o) && millis(o.createdAt)>=range.today && millis(o.createdAt)<range.today+day),'totalAmount'),
    previousTodaySales:sum(orders.filter(o=>paid(o) && millis(o.createdAt)>=range.today-day && millis(o.createdAt)<range.today),'totalAmount'),
    customers:users.filter(u=>u.role==='customer').length, products:active.length, lowCount:low.length,outCount:out.length,
    grossProfit, netProfit:null, trend, statuses:group(current,o=>o.status||'Unknown',()=>1),
    payment:group(current,o=>o.paymentMethod||'Unknown',()=>1), top:lineGroups('title'), categories:lineGroups('categoryName'),
    low:[...out,...low].slice(0,20).map(p=>({id:p.id,title:p.title,stock:p.stock})),
    recent:current.sort((a,b)=>millis(b.createdAt)-millis(a.createdAt)).slice(0,8).map(o=>({id:o.id,createdAt:o.createdAt,totalAmount:o.totalAmount,status:o.status})),
    registrations:users.filter(u=>u.role==='customer' && within(u,range.start,range.end)).sort((a,b)=>millis(b.createdAt)-millis(a.createdAt)).slice(0,8).map(u=>({id:u.id,name:u.name,createdAt:u.createdAt})),
    customerGrowth:group(users.filter(u=>u.role==='customer' && within(u,range.start,range.end)),u=>new Date(millis(u.createdAt)+istOffset).toISOString().slice(0,10),()=>1),
    newReturning:group(current.filter(o=>o.userId),o=>{
      const first=firstOrder.get(o.userId);
      return millis(o.createdAt)===first?'New':'Returning';
    },()=>1) };
}
