import { $, s, esc, money, time, link, modal, close, busy, toast, refresh } from './ui.js';
import { call } from './firebase.js';
import { permissions, operations, rolePresets } from './admin-permissions.js';
import { storePath } from './studio-routes.js';

const btn = (attr, id, label) => `<button type="button" class="under" ${attr}="${esc(id)}">${esc(label)}</button>`;
const table = (heads, rows) => `<div class="table-wrap"><table><thead><tr>${heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((v,i)=>`<td data-label="${esc(heads[i])}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table>${rows.length ? '' : '<p class="panel-box">No records yet.</p>'}</div>`;

export function dashboardView(d, { readOnly = false, manageOrders = true } = {}) {
  const stats = [['Revenue',money(d.revenue)],['Orders',d.orders],['Customers',d.customers],['Products',d.products]];
  const max = Math.max(1,...d.months.map(m=>m.total));
  return `<div class="metrics">${stats.map(([k,v])=>`<div class="panel-box"><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>
    <div class="between"><h2>Sales performance</h2>${!readOnly && manageOrders && d.recent.length ? '<button id="export-sales" class="btn outline">Export CSV</button>' : ''}</div>
    <p class="muted">Verified payments and collected COD, excluding cancelled and refunded orders.</p>
    <div class="chart">${d.months.map(m=>`<div>${esc(m.label)}<progress aria-label="${esc(m.label)}" max="${max}" value="${m.total}"></progress>${money(m.total)}</div>`).join('')}</div>
    <h2>Low stock · 5 or fewer</h2>${table(['Product','Units'],d.lowStock.map(p=>[esc(p.title),Number(p.stock)]))}
    <h2>Best sellers</h2>${table(['Product','Units sold'],(d.bestSellers || []).map(p=>[esc(p.title),Number(p.count)]))}
    <h2>Recent orders</h2>${table(['Order','Date','Total','Status'],d.recent.map(o=>[
      readOnly || !manageOrders ? esc(o.id) :
        `<div class="order-id-actions">${link(storePath("orders",s.profile?.role)+'?q='+encodeURIComponent(o.id),o.id,'under')} ${btn('data-delete-order',o.id,'Delete')}</div>`,
      time(o.createdAt),money(o.totalAmount),esc(o.status)]))}`;
}

export function staffView(staff) {
  return `<p>Manage operational access. Super administrator roles are assigned securely from the server.</p>
    <button class="btn" id="add-staff">Add administrator</button>
    ${table(['Name','Email','Role','Permissions','Actions'],staff.map(u=>[esc(u.name),esc(u.email),esc(u.role),
      esc(u.role === 'super_admin' ? 'All permissions' : (Array.isArray(u.permissions) ? u.permissions :
        Object.hasOwn(u,'permissions') ? [] : Object.keys(permissions)).map(p=>permissions[p] || p).join(', ')),
      u.role === 'admin' && u.id !== s.user?.uid ? btn('data-staff',u.id,'Edit access') : '—']))}`;
}
export function bindStaff(staff, roles=[]) {
  const edit = (u = {}) => {
    const selected = !u.id ? [] : Array.isArray(u.permissions) ? u.permissions :
      Object.hasOwn(u,'permissions') ? [] : Object.keys(permissions);
    modal(u.id ? 'Edit administrator access' : 'Add administrator',`<form id="staff-form" class="stack">
      ${u.id ? `<p>${esc(u.email)}</p>` : '<label>Email address<input name="email" type="email" required maxlength="254"></label><p>New administrators can set a password using Forgot password.</p>'}
      <label>Role<select name="roleId"><option value="">Custom permissions</option>
        ${roles.map(r=>`<option value="${esc(r.id)}" ${r.id===u.studioRoleId?'selected':''}>${esc(r.name)}</option>`).join('')}</select></label>
      <label>Permission preset<select name="preset"><option value="">Choose preset</option>
        ${Object.keys(rolePresets).map(k=>`<option>${esc(k)}</option>`).join('')}</select></label>
      <fieldset><legend>Permissions</legend><div class="permission-grid"><strong>Module</strong>${operations.map(o=>`<strong>${esc(o)}</strong>`).join('')}
      ${Object.entries(permissions).map(([k,v])=>`<span>${esc(v)}</span>${operations.map(o=>`<label><input type="checkbox" name="${k}.${o}" aria-label="${esc(v+' '+o)}" ${selected.includes(k)||selected.includes(k+'.'+o)?'checked':''}></label>`).join('')}`).join('')}</div></fieldset>
      <button type="submit" class="btn">Save access</button>
      ${u.id ? '<button type="button" class="btn outline" id="remove-staff">Remove administrator access</button>' : ''}</form>`);
    const f = $('#staff-form');
    const fill = perms => {for(const k of Object.keys(permissions)) for(const o of operations)
      f.elements[k+'.'+o].checked=perms.includes(k)||perms.includes(k+'.'+o);};
    f.elements.preset.onchange=()=>{f.elements.roleId.value='';fill(rolePresets[f.elements.preset.value]||[]);};
    f.elements.roleId.onchange=()=>{const role=roles.find(r=>r.id===f.elements.roleId.value);if(role)fill(role.permissions);};
    f.querySelectorAll('input[type=checkbox]').forEach(el=>el.onchange=()=>{f.elements.roleId.value='';});
    f.onsubmit = e => { e.preventDefault(); busy(f,async d=>{
      const perms=Object.keys(permissions).flatMap(k=>operations.filter(o=>d[k+'.'+o]).map(o=>k+'.'+o));
      if(perms.some(p=>!perms.includes(p.split('.')[0]+'.view'))) throw Error('Select view for each enabled module.');
      if (!confirm('Save these administrator permissions?')) return;
      await call('adminManageStaff',{id:u.id,email:d.email,roleId:d.roleId,permissions:perms,confirm:true});
      close(); toast('Administrator access saved.'); refresh();
    }); };
    if (u.id) $('#remove-staff').onclick = () => busy(f,async ()=>{
      if (!confirm('Remove administrator access for this account?')) return;
      await call('adminManageStaff',{id:u.id,permissions:[],remove:true,confirm:true});
      close(); toast('Administrator access removed.'); refresh();
    });
  };
  $('#add-staff').onclick = ()=>edit();
  document.querySelectorAll('[data-staff]').forEach(b=>b.onclick=()=>edit(staff.find(u=>u.id===b.dataset.staff)));
}
export function auditView(entries) {
  return `<p>Most recent 200 administrative events.</p>${table(['Date','Action','Actor UID','Target'],entries.map(x=>[time(x.createdAt),esc(x.action),esc(x.actor),esc(x.target)]))}`;
}
export async function customerDetails(id) {
  modal('Customer details','<p role="status">Loading customer…</p>');
  try {
    const d = await call('adminCustomerHistory',{id});
    if (!$('#overlay').open) return;
    const addresses = (d.profile.addresses || []).map(a=>typeof a === 'string' ? a :
      ['fullName','street','city','state','pincode','phone'].map(k=>a?.[k]).filter(Boolean).join(', '));
    modal('Customer details',`<div class="stack"><h3>${esc(d.profile.name)}</h3><p>${esc(d.profile.email)}</p>
      <p>${esc(d.profile.phone || 'No phone number')}</p><h3>Addresses</h3>
      ${addresses.length ? addresses.map(a=>`<p>${esc(a)}</p>`).join('') : '<p>No saved addresses.</p>'}
      <p>Orders · ${d.orders.length} · Lifetime value · ${money(d.orders.filter(o=>['Verified','Payment Verified','Paid'].includes(o.paymentStatus) && !['Cancelled','Refunded'].includes(o.status)).reduce((n,o)=>n+Number(o.totalAmount||0),0))}</p>
      <h3>Order history</h3>${table(['Order','Date','Total','Status'],d.orders.map(o=>[esc(o.id),time(o.createdAt),money(o.totalAmount),esc(o.status)]))}</div>`);
  } catch (e) { if ($('#overlay').open) modal('Customer details',`<p role="alert">${esc(e.message)}</p>`); }
}
export async function customerAccess(u) {
  const archived = !u.archived;
  if (!confirm(archived ? 'Disable this customer account?' : 'Restore this customer account?')) return;
  try { await call('adminCustomerAccess',{id:u.id,archived,confirm:true}); toast('Customer access updated.'); refresh(); }
  catch(e) { toast(e.message); }
}
