import { auth, call } from './firebase.js';
import { reauthenticate } from './studio-auth.js';
import { $, esc, toast } from './ui.js';

export async function rulesPage() {
  let live;
  try { live=await call('rulesGet'); }
  catch (e) {
    return {body:`<p role="alert">${esc(e.message)}</p><p>Check the server service account's Firebase Rules permissions and API setup.</p>
      <button class="btn" id="retry-rules">Retry</button>`,bind:()=>{$('#retry-rules').onclick=()=>location.reload();}};
  }
  const body=`<p>Manage the default Cloud Firestore security rules for this Firebase project. Publishing affects all clients using this database.</p>
    <p class="panel-box">Review changes carefully. Validation checks syntax and selected access scenarios. It cannot prove every rule is safe. Changes may take several minutes to propagate.</p>
    <section class="panel-box"><h2>Expiry email alerts</h2>
      <p>${!live.expiryMonitor?.configured ? 'Schedule secret is not configured.' :
        live.expiryMonitor.state === 'failed' ? 'Last check failed. Check Vercel function logs and Gmail connection.' :
        live.expiryMonitor.checkedAt ? 'Last check: ' + esc(new Date(live.expiryMonitor.checkedAt).toLocaleString()) :
        'Waiting for the first scheduled check.'}</p>
      <p>Daily checks alert verified Super Admin emails up to 3 days before a direct timestamp.date cutoff.</p></section>
    <label>Firestore rules source<textarea id="rules-source" class="rules-source" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off">${esc(live.source)}</textarea></label>
    <div class="row rules-actions"><button class="btn outline" id="validate-rules">Validate rules</button>
      <button class="btn" id="publish-rules" disabled>Publish live rules</button>
      <button class="btn outline" id="download-rules">Download current draft</button>
      <button class="btn outline" id="reload-rules">Reload live rules</button></div>
    <div id="rules-result" role="status" aria-live="polite"></div>
    <h2>Deployment history</h2><div class="stack" id="rules-history">${live.history.length ? live.history.map(h=>
      `<article class="studio-card"><strong>${esc(new Date(h.createdAt).toLocaleString())}</strong> · ${esc(h.state)}
        ${h.state==='published' && h.previousRuleset ? `<button class="under" data-rollback="${esc(h.id)}">Restore previous version</button>` : ''}</article>`).join('') : '<p>No deployments from this panel yet.</p>'}</div>`;
  return {body,bind:()=>{
    const source=$('#rules-source'), validate=$('#validate-rules'), publish=$('#publish-rules'), status=$('#rules-result');
    let validated=null, busy=false, deployed=false;
    const message=s=>{status.textContent=s;};
    const setBusy=value=>{busy=value;validate.disabled=value || deployed;publish.disabled=value || deployed || validated!==source.value;source.readOnly=value || deployed;
      $('#reload-rules').disabled=value;document.querySelectorAll('[data-rollback]').forEach(b=>b.disabled=value || deployed);};
    source.oninput=()=>{validated=null;publish.disabled=true;message('Changes have not been validated.');};
    validate.onclick=async()=>{
      if(busy)return;
      validated=null;setBusy(true);message('Validating rules and access checks…');
      const draft=source.value;
      try {
        const report=await call('rulesValidate',{source:draft});
        validated=report.ok ? draft : null;
        const issues=(report.issues || []).map(i=>`${i.severity} ${i.line ? 'line '+i.line : ''} ${i.description}`).join(' · ');
        message(`${report.ok?'Validation passed':'Validation failed'} · ${report.passed}/${report.total} access checks passed. ${issues}`);
      } catch(e){message(e.message);} finally {setBusy(false);}
    };
    async function deploy(action, data) {
      if(busy)return;
      if(!confirm(action==='rulesRollback' ? 'Restore this previous Firestore rules version for the entire website?' :
        'Publish these rules to the live Firestore database for the entire website?'))return;
      setBusy(true);message('Verify your identity to continue.');
      try {
        await reauthenticate();
        if(!auth.currentUser)throw Error('Sign in again.');
        await auth.currentUser.getIdToken(true);
        message('Publishing live rules…');
        await call(action,{...data,expectedRuleset:live.ruleset,confirm:true});
        deployed=true;
        message('Rules published. Firebase may take several minutes to apply them.');
        toast('Rules published. Reload this page to view the current version.');
        validated=null;
      } catch(e){message(e.message+' Check the live version before retrying.');validated=null;}
      finally{setBusy(false);}
    }
    publish.onclick=()=>{if(validated===source.value)deploy('rulesPublish',{source:validated});};
    document.querySelectorAll('[data-rollback]').forEach(b=>b.onclick=()=>deploy('rulesRollback',{deploymentId:b.dataset.rollback}));
    $('#reload-rules').onclick=()=>{if(source.value===live.source || confirm('Discard the current draft and reload live rules?'))location.reload();};
    $('#download-rules').onclick=()=>{
      const url=URL.createObjectURL(new Blob([source.value],{type:'text/plain'})), a=document.createElement('a');
      a.href=url;a.download='firestore.rules';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
  }};
}
