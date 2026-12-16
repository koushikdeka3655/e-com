// Run locally with a private server environment. Never run from a browser or CI build.
import { initializeApp, cert, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const i = a.indexOf('=');
  return i > 0 ? [a.slice(0,i),a.slice(i+1)] : [a,''];
}));
const project = 'e-com-198fb';
if (args['--confirm-project'] !== project || !args['--email'] || !args['--confirm-uid']) {
  console.error('Usage: node bootstrap-super-admin.mjs --email=EMAIL --confirm-uid=UID --confirm-project=e-com-198fb');
  process.exit(1);
}
let app;
try {
  const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '');
  if (key.project_id !== project || !key.private_key || !key.client_email ||
    process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw Error('Configuration mismatch');
  app = initializeApp({projectId:project,credential:cert({projectId:project,clientEmail:key.client_email,privateKey:key.private_key.replaceAll('\\n','\n')})});
  const account = await getAuth(app).getUserByEmail(args['--email']);
  if (account.uid !== args['--confirm-uid'] || !account.emailVerified || account.disabled)
    throw Error('Account must match UID and have a verified email and active access');
  const db = getFirestore(app), target = db.doc('users/'+account.uid);
  await db.runTransaction(async tx => {
    const old = (await tx.get(target)).data() || {};
    tx.set(target,{uid:account.uid,email:account.email,name:old.name || account.displayName || account.email,
      addresses:old.addresses || [],role:'super_admin',archived:false,permissions:FieldValue.delete(),
      updatedAt:FieldValue.serverTimestamp()},{merge:true});
    tx.create(db.collection('_adminAudit').doc(),{actor:'offline-bootstrap',action:'super_admin.grant',
      target:account.uid,createdAt:FieldValue.serverTimestamp()});
  });
  console.log('Super administrator granted to the confirmed account.');
} catch (error) {
  console.error('Bootstrap failed. Check the private environment, IAM permissions, verified account and UID.', error.code || '');
  process.exitCode = 1;
} finally { if (app) await deleteApp(app); }
