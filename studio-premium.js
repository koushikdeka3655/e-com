import { $, $$, esc, money, time, modal, close, toast, refresh, input, select, link, busy, watchPage, s } from './ui.js';
import { call } from './firebase.js';
import { permissions, operations, rolePresets, canAction } from './admin-permissions.js';
import { storePath } from './studio-routes.js';
import { millis } from './studio-metrics.js';
const table = (heads,rows) => '<div class="table-wrap"><table><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-label="'+esc(heads[i])+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(!rows.length?'<p class="panel-box">No records in this view.</p>':'')+'</div>';
const button = (attr,id,label) => '<button type="button" class="under" '+attr+'="'+esc(id)+'">'+esc(label)+'</button>';
const ranges=[['today','Today'],['yesterday','Yesterday'],['last7','Last 7 days'],['last30','Last 30 days'],['month','This month'],['year','This year'],['custom','Custom range']];
const change = (a,b) => b ? ((a-b)/b*100).toFixed(1)+'%' : a ? 'New activity' : 'No change';
const trend = (title,rows,format=v=>String(v)) => {
  const max=Math.max(1,...rows.map(x=>x.value));
  return '<section class="studio-card"><h2>'+esc(title)+'</h2>'+(!rows.length?'<p>No data in this period.</p>':
    '<div class="studio-bars">'+rows.map(x=>'<div><span>'+esc(x.label)+'</span><progress max="'+max+'" value="'+x.value+'" aria-label="'+esc(x.label)+'"></progress><strong>'+esc(format(x.value))+'</strong></div>').join('')+'</div>')+'</section>';
};
export async function analyticsPage(role) {
  const render = d => {
    const c=d.current,p=d.previous;
    const stats=[['Revenue collected',c.revenue,p.revenue,true],['Net sales before refunds',c.netSales,p.netSales,true],
      ["Today's sales",d.todaySales,d.previousTodaySales,true],['Orders',c.orders,p.orders],['Pending orders',c.pending,p.pending],
      ['Delivered orders',c.delivered,p.delivered],['Customers',d.customers],['Products',d.products],
      ['Low stock',d.lowCount],['Out of stock',d.outCount],['Average order value',c.aov,p.aov,true],['Refunds recorded',c.refunds,p.refunds,true]];
    return '<div class="studio-metrics">'+stats.map(([k,v,prev,rupees])=>'<div class="studio-card"><small>'+esc(k)+'</small><strong>'+esc(rupees?money(v):v)+'</strong>'+(prev===undefined?'<small>Current snapshot</small>':'<small>'+esc(change(v,prev))+' vs previous period</small>')+'</div>').join('')+'</div>'+
      '<p class="muted">Revenue uses verified or collected orders. Net sales are after discounts, before tax, shipping and refunds. Refunds are recorded separately.</p>'+
      '<div class="studio-charts">'+trend('Revenue trend',d.trend,money)+trend('Order status',d.statuses)+trend('Category sales · units',d.categories)+
      trend('Top products · units',d.top)+trend('Payment methods',d.payment)+trend('Customer growth',d.customerGrowth)+trend('New vs returning orders',d.newReturning)+'</div>'+
      '<h2>Profit availability</h2><p>'+ (d.grossProfit==null?'Gross profit requires historical unit costs.':money(d.grossProfit)+' estimated gross profit before refunds and expenses.')+
      ' Net profit requires complete expense data.</p>'+
      '<h2>Stock alerts</h2>'+table(['Product','Stock'],d.low.map(x=>[esc(x.title),esc(x.stock)]))+
      '<h2>Recent orders</h2>'+table(['Order','Date','Total','Status'],d.recent.map(x=>[link(storePath('orders',role)+'?q='+encodeURIComponent(x.id),x.id,'under'),time(x.createdAt),money(x.totalAmount),esc(x.status)]))+
      '<h2>Recent registrations</h2>'+table(['Customer','Date'],d.registrations.map(x=>[esc(x.name),time(x.createdAt)]));
  };
  let request={range:'last30'};
  const initial=await call('studioAnalytics',request);
  return {body:'<form id="analytics-filter" class="row">'+select('range','Date range',ranges,'last30')+
    input('from','From','','type="date"')+input('to','To','','type="date"')+'<button class="btn">Apply range</button></form><div id="analytics-data" class="stack">'+render(initial)+'</div>',
    bind:()=>{const f=$('#analytics-filter'); const toggle=()=>{for(const k of ['from','to']) {f.elements[k].closest('label').hidden=f.elements.range.value!=='custom';f.elements[k].required=f.elements.range.value==='custom';}};
      f.elements.range.onchange=toggle; toggle();
      f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{request={range:d.range,from:d.from,to:d.to};const next=await call('studioAnalytics',request);$('#analytics-data').innerHTML=render(next);});};
      const timer=setInterval(async()=>{if(document.hidden || !f.isConnected || f.dataset.busy || f.contains(document.activeElement))return;
        try{const next=await call('studioAnalytics',request);if(f.isConnected)$('#analytics-data').innerHTML=render(next);}catch{}
      },60000);watchPage(()=>clearInterval(timer));
    }};
}
export async function inventoryPage() {
  let products=await call('studioInventory'), history=await call('studioStockHistory');
  const draw=()=>{
    const q=($('#inventory-search')?.value || '').toLowerCase(), filter=$('#stock-filter')?.value || 'All';
    const rows=products.filter(p=>(p.title+' '+(p.sku||'')+' '+p.id).toLowerCase().includes(q) &&
      (filter==='All' || filter==='Out of stock' && Number(p.stock)===0 || filter==='Low stock' && Number(p.stock)>0 && Number(p.stock)<=Number(p.lowStockThreshold??5)));
    const known=products.filter(p=>Number.isFinite(p.costPrice));
    const value=known.reduce((n,p)=>n+p.costPrice*Number(p.stock||0),0);
    $('#inventory-data').innerHTML='<p>Inventory cost value · '+(known.length ? esc(money(value)) : 'Unavailable')+' for '+known.length+' of '+products.length+' products with cost data.</p>'+
      table(['Product','SKU','Stock','Action'],rows.map(p=>[esc(p.title),esc(p.sku||'—'),esc(p.stock),button('data-adjust',p.id,'Adjust stock')]));
    $('#stock-history').innerHTML=table(['Date','Product','Change','Reason'],history.map(h=>[time(h.createdAt),esc(h.title),esc((h.delta>0?'+':'')+h.delta),esc(h.reason)]));
  };
  return {body:'<div class="row">'+input('inventory-search','Search inventory','','id="inventory-search"','search')+
    select('stock-filter','Stock',['All','Low stock','Out of stock'],'All','id="stock-filter"')+'</div><div id="inventory-data"></div><h2>Stock movement history</h2><div id="stock-history"></div>',
    bind:()=>{draw();$('#inventory-search').oninput=draw;$('#stock-filter').onchange=draw;
      $('#inventory-data').onclick=e=>{const id=e.target.closest('[data-adjust]')?.dataset.adjust;const p=products.find(x=>x.id===id);if(!p)return;
        if(p.stockVariants?.length){toast('Edit variant quantities in the product editor.');return;}
        modal('Adjust stock','<form id="adjust-form" class="stack"><p>'+esc(p.title)+' · Current stock '+esc(p.stock)+'</p>'+
          input('stock','New stock',p.stock,'required min="0" max="10000000" step="1"','number')+input('reason','Reason','','required minlength="3" maxlength="500"')+
          '<button class="btn">Confirm adjustment</button></form>');
        const f=$('#adjust-form');f.onsubmit=ev=>{ev.preventDefault();busy(f,async d=>{if(!confirm('Apply this stock adjustment?'))return;
          await call('studioAdjustStock',{id,stock:Number(d.stock),expected:p.stock,reason:d.reason,confirm:true});close();
          products=await call('studioInventory');history=await call('studioStockHistory');draw();toast('Stock adjusted.');});};
      };
    }};
}
export function roleEditor(role={},onSave) {
  const selected=role.permissions || [];
  modal(role.id?'Edit role':'Create role','<form id="role-form" class="stack">'+input('name','Role name',role.name,'required maxlength="80"')+
    select('preset','Permission preset',[['','Custom'],...Object.keys(rolePresets)],'')+
    '<fieldset><legend>Permissions</legend><div class="permission-grid"><strong>Module</strong>'+operations.map(o=>'<strong>'+esc(o)+'</strong>').join('')+
    Object.entries(permissions).map(([k,v])=>'<span>'+esc(v)+'</span>'+operations.map(o=>'<label><input type="checkbox" name="'+k+'.'+o+'" aria-label="'+esc(v+' '+o)+'" '+(selected.includes(k)||selected.includes(k+'.'+o)?'checked':'')+'></label>').join('')).join('')+
    '</div></fieldset><button class="btn">Save role</button></form>');
  const f=$('#role-form');
  f.elements.preset.onchange=()=>{const modules=rolePresets[f.elements.preset.value] || [];for(const k of Object.keys(permissions)) for(const o of operations) f.elements[k+'.'+o].checked=modules.includes(k);};
  f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{if(!confirm('Save this role and apply it to assigned administrators?'))return;
    const perms=Object.keys(permissions).flatMap(k=>operations.filter(o=>d[k+'.'+o]).map(o=>k+'.'+o));
    if(perms.some(p=>!perms.includes(p.split('.')[0]+'.view')))throw Error('Select view for each enabled module.');
    await call('studioSaveRole',{id:role.id,name:d.name,permissions:perms,confirm:true});close();toast('Role saved.');onSave();});};
}
export async function rolesPage() {
  const roles=await call('studioRoles');
  return {body:'<button class="btn" id="new-role">Create role</button>'+table(['Role','Permissions','Actions'],roles.map(r=>[esc(r.name),esc(r.permissions?.length||0),
    button('data-role',r.id,'Edit')+' '+button('data-remove-role',r.id,'Delete')])),
    bind:()=>{$('#new-role').onclick=()=>roleEditor({},refresh);
      $$('[data-role]').forEach(b=>b.onclick=()=>roleEditor(roles.find(r=>r.id===b.dataset.role),refresh));
      $$('[data-remove-role]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this role? Assigned roles cannot be deleted.'))return;
        try{await call('studioDeleteRole',{id:b.dataset.removeRole,confirm:true});toast('Role deleted.');refresh();}catch(e){toast(e.message);}});
    }};
}
export async function notificationsPage(role) {
  let data=await call('studioNotifications');
  const editable=canAction(s.profile,'notifications','edit');
  const render=()=>'<p>'+data.events.filter(x=>!x.read).length+' unread</p>'+(editable?'<button class="btn outline" id="read-all">Mark all as read</button>':'')+
    '<div class="stack">'+data.events.map(x=>'<article class="studio-card"><strong>'+esc(x.title)+'</strong><p>'+esc(x.detail)+'</p>'+
      link((x.route==='security'?'/admin/security':storePath(x.route,role))+'?q='+encodeURIComponent(x.query || ''),'Open','under')+' '+(!x.read && editable?button('data-read',x.id,'Mark read'):'<small>Read</small>')+'</article>').join('')+
      (!data.events.length?'<p>No notifications.</p>':'')+'</div>'+
    (editable?'<form id="notify-prefs" class="stack"><fieldset><legend>Hide notification types</legend>'+['orders','payments','reviews','inventory','returns','security'].map(k=>
      '<label class="inline"><input type="checkbox" name="'+k+'" '+(data.muted.includes(k)?'checked':'')+'>'+esc(k)+'</label>').join('')+
      '</fieldset><button class="btn">Save preferences</button></form>':'');
  const bind=()=>{const root=$('#notifications-data'); const reload=async()=>{data=await call('studioNotifications');root.innerHTML=render();bind();};
    const mark=async ids=>{try{await call('studioReadNotification',{ids});await reload();}catch(e){toast(e.message);}};
    if($('#read-all')) $('#read-all').onclick=()=>mark(data.events.map(x=>x.id));
    $$('[data-read]').forEach(b=>b.onclick=()=>mark([b.dataset.read]));
    const f=$('#notify-prefs');if(!f)return;f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{await call('studioNotificationPrefs',{ids:Object.keys(d)});await reload();toast('Preferences saved.');});};
  };
  return {body:'<div id="notifications-data" class="stack">'+render()+'</div>',bind:()=>{
    bind();const root=$('#notifications-data');
    const timer=setInterval(async()=>{if(document.hidden || !root.isConnected || root.contains(document.activeElement))return;
      try{data=await call('studioNotifications');if(root.isConnected){root.innerHTML=render();bind();}}catch{}
    },60000);watchPage(()=>clearInterval(timer));
  }};
}
export function bindGlobalSearch(role) {
  const form=$('#studio-search'); if(!form)return;
  form.onsubmit=e=>{e.preventDefault();busy(form,async d=>{
    const results=await call('studioSearch',{q:d.q});
    modal('Search results',results.length?results.map(x=>'<p>'+link((x.route==='security'?'/admin/security':storePath(x.route,role))+'?q='+encodeURIComponent(x.query),x.label,'under')+'</p>').join(''):'<p>No matching records.</p>');
  });};
}
