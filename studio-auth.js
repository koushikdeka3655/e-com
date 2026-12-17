import { getMultiFactorResolver, TotpMultiFactorGenerator, multiFactor, reauthenticateWithCredential,
  reauthenticateWithPopup, EmailAuthProvider, GoogleAuthProvider, browserPopupRedirectResolver } from 'firebase/auth';
import { auth, call } from './firebase.js';
import { $, esc, modal, close, busy, toast, input, refresh } from './ui.js';
import QRCode from 'qrcode';
// Complete Firebase's MFA challenge before the original sign-in or reauthentication resolves.
export async function withMfa(task) {
  try{return await task();}catch(e){
    if(e.code!=='auth/multi-factor-auth-required')throw e;
    const resolver=getMultiFactorResolver(auth,e), hints=resolver.hints.filter(h=>h.factorId==='totp');
    if(!hints.length)throw Error('This account requires an unsupported second factor.');
    return new Promise((resolve,reject)=>{
      modal('Second-factor verification','<form id="mfa-code" class="stack"><label>Authenticator<select name="factor">'+
        hints.map(h=>'<option value="'+esc(h.uid)+'">'+esc(h.displayName || 'Authenticator')+'</option>').join('')+
        '</select></label>'+input('code','Six-digit code','','required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"')+
        '<button class="btn">Verify</button></form>');
      const f=$('#mfa-code'),dialog=$('#overlay');let done=false;
      const cancel=()=>{if(!done)reject(Error('Verification cancelled.'));};
      dialog.addEventListener('close',cancel,{once:true});
      f.onsubmit=ev=>{ev.preventDefault();busy(f,async d=>{
        const result=await resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(d.factor,d.code));
        done=true;dialog.removeEventListener('close',cancel);close();resolve(result);
      });};
    });
  }
}
export async function reauthenticate() {
  const user=auth.currentUser;
  if(!user)throw Error('Sign in again.');
  if(!user.providerData.some(p=>p.providerId==='password'))
    return withMfa(()=>reauthenticateWithPopup(user,new GoogleAuthProvider(),browserPopupRedirectResolver));
  return new Promise((resolve,reject)=>{
    modal('Verify your identity','<form id="reauth" class="stack">'+input('password','Current password','','required autocomplete="current-password"','password')+
      '<button class="btn">Verify identity</button></form>');
    const f=$('#reauth'),dialog=$('#overlay');let done=false;
    const cancel=()=>{if(!done)reject(Error('Verification cancelled.'));};
    dialog.addEventListener('close',cancel,{once:true});
    f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
      const credential=EmailAuthProvider.credential(user.email,d.password);
      // Close the password dialog before an MFA challenge opens.
      done=true;dialog.removeEventListener('close',cancel);close();
      try{resolve(await withMfa(()=>reauthenticateWithCredential(user,credential)));}catch(error){reject(error);}
    });};
  });
}
async function enroll() {
  try {
    await reauthenticate();
    const user=auth.currentUser, factor=multiFactor(user), session=await factor.getSession();
    const secret=await TotpMultiFactorGenerator.generateSecret(session);
    const qr=await QRCode.toDataURL(secret.generateQrCodeUrl(user.email || 'VELORA','VELORA'));
    modal('Set up authenticator','<form id="enroll-totp" class="stack"><p>Scan this code in your authenticator app.</p>'+
      '<img src="'+esc(qr)+'" alt="Authenticator enrollment QR" width="200" height="200"><p>Manual key · '+esc(secret.secretKey)+'</p>'+
      input('code','Six-digit code','','required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"')+'<button class="btn">Enable authenticator</button></form>');
    const f=$('#enroll-totp');f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
      await factor.enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret,d.code),'VELORA authenticator');
      close();toast('Authenticator enabled.');refresh();
    });};
  }catch(e){toast(e.message || 'Multi-factor authentication is unavailable for this project.');}
}
export async function securityPage() {
  const staff=await call('studioSecurity');
  const own=auth.currentUser ? multiFactor(auth.currentUser).enrolledFactors : [];
  const body='<h2>Authenticator</h2><p>Enrollment requires Firebase Identity Platform multi-factor support.</p>'+
    (own.length?own.map(f=>'<p>'+esc(f.displayName || f.factorId)+' <button class="under" data-unenroll="'+esc(f.uid)+'">Remove</button></p>').join(''):'<button class="btn" id="enroll-mfa">Set up authenticator</button>')+
    '<h2>Administrator sessions</h2><div class="stack">'+staff.map(u=>'<article class="studio-card"><strong>'+esc(u.email)+'</strong><p>'+esc(u.role)+
      ' · '+(u.disabled?'Disabled':'Active')+' · '+(u.mfa?'MFA enrolled':'No MFA enrolled')+'</p>'+
      (u.role==='admin'?'<button class="under" data-revoke="'+esc(u.id)+'">Revoke sessions</button>':'')+'</article>').join('')+'</div>';
  return {body,bind:()=>{
    if($('#enroll-mfa'))$('#enroll-mfa').onclick=enroll;
    document.querySelectorAll('[data-unenroll]').forEach(b=>b.onclick=async()=>{if(!confirm('Remove this second factor?'))return;
      try{await reauthenticate();await multiFactor(auth.currentUser).unenroll(b.dataset.unenroll);toast('Factor removed.');refresh();}catch(e){toast(e.message);}});
    document.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!confirm('Revoke this administrator’s sessions?'))return;
      try{await call('studioRevokeSessions',{id:b.dataset.revoke,confirm:true});toast('Sessions revoked.');refresh();}catch(e){toast(e.message);}});
  }};
}
