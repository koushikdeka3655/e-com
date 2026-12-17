import { call } from './firebase.js';
import { $, esc, select, toast } from './ui.js';
const collections=[
  ['products','Products'],['categories','Categories'],['collections','Collections'],['orders','Orders'],['users','User profiles'],
  ['reviews','Reviews'],['coupons','Coupons'],['settings','Store settings'],['carts','Carts'],['wishlists','Wishlists'],
  ['subscribers','Subscribers'],['_productCosts','Product costs'],['_productDrafts','Product drafts'],['_orderCosts','Order costs'],
  ['_stockMovements','Stock movements'],['_returns','Returns'],['_orderNotes','Order notes'],['_invoices','Invoices'],
  ['_invoiceSequences','Invoice sequences'],['_studioExpenses','Expenses'],['_financeClosings','Finance closings'],
  ['_financeState','Finance state'],['_cmsDrafts','Website drafts'],['_studioMedia','Media library'],['_studioRoles','Roles'],
  ['_adminAudit','Audit log']
];
export function backupPage() {
  let cursor=null,cutoff=null,part=1,active=null;
  const body='<section class="studio-card stack"><h2>Database export</h2><p>Download business records as JSON in numbered batches. '+
    'Exports contain private business and customer information. Store them securely.</p>'+
    '<p>Authentication accounts, payment screenshots, email credentials and other secrets are excluded. '+
    'Exports are not atomic full-database backups. Use a managed Firestore export for disaster recovery.</p>'+
    '<form id="backup-form" class="stack">'+select('collection','Collection',collections,'products')+
    '<button class="btn" type="submit">Download JSON</button></form><p id="backup-status" role="status"></p></section>'+
    '<section class="studio-card"><h2>Recovery guidance</h2><p>Use an authorized Google Cloud Firestore managed export and restore to a separate database for recovery. '+
    'Verify backups before changes. Managed exports require billing and appropriate IAM permissions. '+
    'Firebase Authentication needs a separate secured backup. See the repository deployment guide.</p></section>';
  return {body,bind:()=>{
    const form=$('#backup-form'),status=$('#backup-status');
    form.elements.collection.onchange=()=>{cursor=null;cutoff=null;part=1;active=null;status.textContent='';};
    form.onsubmit=async e=>{
      e.preventDefault();
      const name=form.elements.collection.value;
      if(!confirm('Download private data for this collection? Save it in a secure location.'))return;
      const button=form.querySelector('button');button.disabled=true;
      try {
        if(active!==name){cursor=null;cutoff=null;part=1;active=name;}
        const rows=[];let size=0,next=cursor;
        do {
          status.textContent='Preparing batch '+part+' · '+rows.length+' records';
          const page=await call('studioBackupPage',{collection:name,cursor:next,cutoff,confirm:true});
          cutoff=page.cutoff;next=page.next;rows.push(...page.rows);size+=JSON.stringify(page.rows).length;
        } while(next && size<12000000);
        const payload={format:'velora-business-export-v1',collection:name,startedAt:new Date(cutoff).toISOString(),part,rows};
        const url=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='velora-'+name+'-'+cutoff+'-part-'+part+'.json';a.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        cursor=next;part++;status.textContent=rows.length+' records downloaded.'+(next?' Download the next batch to continue.':' Export complete.');
        button.textContent=next?'Download next batch':'Download JSON';
        if(!next){active=null;cursor=null;cutoff=null;part=1;}
      } catch(error){status.textContent=error.message;toast(error.message);}
      finally{button.disabled=false;}
    };
  }};
}
