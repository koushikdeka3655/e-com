import { randomUUID } from 'node:crypto';
import { HttpsError } from './api-errors.mjs';
import { requireSuper } from './admin-access.mjs';

// Only the default Firestore database in this application's fixed project is managed.
const project = 'e-com-198fb';
const root = `projects/${project}`;
const release = `${root}/releases/cloud.firestore`;
const base = 'https://firebaserules.googleapis.com/v1/';
const rulesetName = value => typeof value === 'string' && /^projects\/e-com-198fb\/rulesets\/[A-Za-z0-9_-]+$/.test(value);
export const rulesActions = new Set(['rulesGet','rulesValidate','rulesPublish','rulesRollback']);
const fail = (code, message) => { throw new HttpsError(code,message); };
const validSource = source => typeof source === 'string' && Buffer.byteLength(source,'utf8') > 0 && Buffer.byteLength(source,'utf8') <= 128000;
export function securityCases() {
  const uid='velora_rules_probe_customer';
  const path=p=>`/databases/(default)/documents/${p}`;
  const mocks=['exists','get'].map(fn=>({function:fn,args:[{exactValue:path('users/'+uid)}],
    result:{value:fn==='exists' ? true : {data:{role:'customer',archived:false,addresses:[],name:'Probe'}}}}));
  const make=(method,p,auth,expectation='DENY',extra={})=>({expectation,
    request:{method,path:path(p),...(auth ? {auth:{uid,token:{email_verified:true}}} : {}),...extra},
    ...(auth ? {functionMocks:mocks} : {})});
  const privatePaths=['_stores','_adminAudit','_receipts','_productCosts','_productDrafts','_rulesLocks',
    '_rulesDeployments','_rulesExpiryAlerts','_rulesExpiryMonitor','_studioRoles','_financeState','_invoiceSequences','_limits'];
  return [make('get','products/probe',false,'ALLOW'),make('get','users/'+uid,true,'ALLOW'),
    make('get','users/other',true),make('get','users/other',false),make('create','users/other',false),
    make('create','users/'+uid,true,'DENY',{resource:{data:{uid,email:'probe@example.test',role:'super_admin',name:'Probe',addresses:[]}}}),
    make('update','users/'+uid,true,'DENY',{resource:{data:{role:'super_admin',name:'Probe',addresses:[]}}}),
    ...['products/probe','orders/probe','settings/store',...privatePaths.map(p=>p+'/probe')].map(p=>make('create',p,true)),
    ...['products/probe','orders/probe','settings/store',...privatePaths.map(p=>p+'/probe')].flatMap(p=>[make('update',p,true),make('delete',p,true)]),
    ...['orders/probe',...privatePaths.map(p=>p+'/probe')].map(p=>make('get',p,false)),
    ...['users/other','orders/probe',...privatePaths.map(p=>p+'/probe')].map(p=>make('list',p,false)),
    ...privatePaths.map(p=>make('get',p+'/probe',true))];
}

export async function rulesAction(d, uid, {db,ref,stamp,token,credential,clientEmail,cronConfigured=false,fetcher=fetch}) {
  requireSuper((await ref('users',uid).get()).data());
  if (!credential) fail('failed-precondition','Firebase Rules management is unavailable in this environment.');
  let access;
  try { access=(await credential.getAccessToken()).access_token; }
  catch { fail('unavailable','Could not authenticate to Firebase Rules. Check the server configuration.'); }
  async function api(path, method='GET', body) {
    let response;
    try {
      response=await fetcher(base+path,{method,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
        ...(body ? {body:JSON.stringify(body)} : {}),signal:AbortSignal.timeout(18000)});
    } catch { fail('unavailable','Firebase Rules could not be reached. Check the current release before retrying.'); }
    if (response.status===403) fail('failed-precondition','Grant '+(clientEmail || 'the server service account')+' Firebase Rules Admin and enable the Firebase Rules API.');
    if (!response.ok) fail('unavailable','Firebase Rules request failed (HTTP '+response.status+'). Check the current release before retrying.');
    try { return await response.json(); } catch { fail('unavailable','Invalid Firebase Rules response.'); }
  }
  const current=async()=>{
    const r=await api(release);
    if (!rulesetName(r.rulesetName)) fail('unavailable','Unexpected Firebase Rules release.');
    return r;
  };
  const sourceOf=async name=>{
    if (!rulesetName(name)) fail('failed-precondition','Invalid rules version.');
    const r=await api(name), files=r.source?.files;
    if (!Array.isArray(files) || files.length!==1 || typeof files[0].content!=='string')
      fail('failed-precondition','This editor supports one Firestore rules file.');
    return files[0].content;
  };
  const validate=async source=>{
    if (!validSource(source)) fail('invalid-argument','Enter a rules file under 128 KB.');
    const result=await api(root+':test','POST',{source:{files:[{name:'firestore.rules',content:source}]},testSuite:{testCases:securityCases()}});
    const issues=(result.issues || []).map(x=>({severity:x.severity,description:String(x.description || '').slice(0,500),line:x.sourcePosition?.line || 0}));
    const tests=result.testResults || [];
    return {ok:!issues.some(x=>x.severity==='ERROR') && tests.length===securityCases().length && tests.every(x=>x.state==='SUCCESS'),
      issues,passed:tests.filter(x=>x.state==='SUCCESS').length,total:securityCases().length};
  };
  if (d.action==='rulesGet') {
    const r=await current();
    const history=(await db.collection('_rulesDeployments').orderBy('createdAt','desc').limit(15).get()).docs.map(x=>({id:x.id,...x.data(),createdAt:x.data().createdAt?.toMillis?.() || 0}));
    const monitor=(await ref('_rulesExpiryMonitor','status').get()).data();
    return {ruleset:r.rulesetName,source:await sourceOf(r.rulesetName),history,
      expiryMonitor:{configured:cronConfigured,state:monitor?.state || 'pending',
        checkedAt:monitor?.checkedAt?.toMillis?.() || 0}};
  }
  if (d.action==='rulesValidate') return validate(d.source);
  if (!['rulesPublish','rulesRollback'].includes(d.action)) fail('invalid-argument','Unknown rules action.');
  if (d.confirm!==true || !rulesetName(d.expectedRuleset)) fail('invalid-argument','Confirm the current release before publishing.');
  if (!Number.isFinite(token?.auth_time) || Date.now()/1000-token.auth_time>300 || token.auth_time>Date.now()/1000+30)
    fail('failed-precondition','Verify your identity again before publishing rules.');
  const lock=ref('_rulesLocks','firestore'), operation=randomUUID(), record=ref('_rulesDeployments',operation);
  await db.runTransaction(async tx=>{
    requireSuper((await tx.get(ref('users',uid))).data());
    const old=(await tx.get(lock)).data();
    if (old?.until>Date.now()) fail('failed-precondition','Another rules deployment is in progress.');
    tx.set(lock,{operation,until:Date.now()+180000});
    tx.create(record,{actor:uid,action:d.action,state:'pending',createdAt:stamp()});
  });
  let attempted=false;
  try {
    const before=await current();
    if (before.rulesetName!==d.expectedRuleset) fail('failed-precondition','The live rules changed. Reload before publishing.');
    let source=d.source, target;
    if (d.action==='rulesRollback') {
      if (typeof d.deploymentId!=='string' || !/^[a-f0-9-]{36}$/.test(d.deploymentId)) fail('invalid-argument','Invalid deployment.');
      const old=(await ref('_rulesDeployments',d.deploymentId).get()).data();
      if (!old || !rulesetName(old.previousRuleset)) fail('failed-precondition','Previous version unavailable.');
      target=old.previousRuleset; source=await sourceOf(target);
    }
    const report=await validate(source);
    if (!report.ok) fail('failed-precondition','Rules failed validation or security checks.');
    if (!target) {
      const created=await api(root+'/rulesets','POST',{source:{files:[{name:'firestore.rules',content:source}]}});
      if (!rulesetName(created.name)) fail('unavailable','Could not create rules version.');
      target=created.name;
    }
    await record.set({previousRuleset:before.rulesetName,newRuleset:target,state:'ready'},{merge:true});
    if ((await current()).rulesetName!==before.rulesetName) fail('failed-precondition','The live rules changed. Reload before publishing.');
    requireSuper((await ref('users',uid).get()).data());
    attempted=true;
    await api(release,'PATCH',{release:{name:release,rulesetName:target},updateMask:'rulesetName'});
    await record.set({state:'published',updatedAt:stamp()},{merge:true});
    await db.collection('_adminAudit').add({actor:uid,action:'firebase.rules.publish',target:operation,createdAt:stamp()});
    return {ok:true,ruleset:target};
  } catch (e) {
    await record.set({state:attempted?'check-live':'failed',updatedAt:stamp()},{merge:true}).catch(()=>{});
    throw e;
  } finally {
    await db.runTransaction(async tx=>{const old=(await tx.get(lock)).data();if(old?.operation===operation) tx.delete(lock);}).catch(()=>{});
  }
}
