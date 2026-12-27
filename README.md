# VELORA · Firebase Spark

## Secure Super Admin Studio

Studio is available at `/admin`. Verified Firebase email accounts with an active
`admin` or `super_admin` profile can enter. Super administrators see a unified
sidebar for store operations, website management, finance and administration.
Regular administrators see their assigned modules. Existing `/admin/store/*`
links remain supported. Legacy administrators without a permission list retain
the previous operational modules, and do not inherit new finance or security
privileges.

### Firebase Rules editor

Open **Super Admin → Administration → Firebase Rules** (`/admin/firebase-rules`).
The editor loads the deployed rules for the default Cloud Firestore database.
Edit, validate, confirm and verify your identity to publish. The panel records
deployment history and can restore a previous version after the same checks.
Firebase may take several minutes to propagate a release. Rules govern Firestore
client requests across the project. Server SDK requests use IAM permissions.
Validation checks syntax and selected access scenarios, and cannot guarantee that
every possible request is secure. The Firebase Rules test API can incur usage.

One-time setup requires the **Firebase Rules API** to be enabled in project
`e-com-198fb` and the service account used by Vercel's private
`FIREBASE_SERVICE_ACCOUNT` to have **Firebase Rules Admin**
(`roles/firebaserules.admin`). Grant the role to that specific service account
in [Google Cloud IAM](https://console.cloud.google.com/iam-admin/iam?project=e-com-198fb).
Enable the API in [API Library](https://console.cloud.google.com/apis/library/firebaserules.googleapis.com?project=e-com-198fb).
Keep the existing Firestore and Authentication permissions. No private key is
entered into the editor. See [Firebase Rules deployment](https://firebase.google.com/docs/rules/manage-deploy).

Panel publications update Firebase immediately after confirmation. They do not
modify `firestore.rules` in GitHub. Download the source and commit it to keep the
repository aligned before running a future Firebase CLI rules deployment.
If a rules change prevents Studio access, restore the last known good rules in
the Firebase console. This editor manages Firestore rules only.

### Studio features

- Dashboard and analytics use stored orders, customers and inventory, with IST
  date ranges and previous-period comparisons. Revenue means verified UPI or
  collected COD. Net sales are after discounts, before GST, shipping and refunds.
- Products support private drafts, publishing, duplication, archiving, images,
  SKU/HSN, optional cost, variant stock and prices, CSV import/export and
  optimistic stock checks. Product cost is stored in private documents.
- Stock adjustments and order reservations/restorations use transactions and
  record movements. Return requests are approved or rejected by staff. Received
  items are restocked only when the operator confirms resale suitability.
- Order transitions proceed in sequence. Internal notes are private. Refunds
  record an externally completed refund and do not transfer money.
- Customers can request a full return from a delivered order. Customer segments
  use order count. Lifetime value includes recorded verified/collected totals
  excluding cancelled and refunded orders.
- Coupons support percentage, fixed, shipping, product/category scope, first
  order and usage limits. Usage is counted at placement, including orders later
  cancelled. When both scopes are supplied, both must match.
- Website Editor saves private drafts, supports section ordering, previews in
  a separate local browser tab and publishes explicitly. Preview updates are
  browser-local. Media Library stores compressed images or HTTPS references.
- Finance records expenses and reconciliations, transaction and HSN reports.
  Estimated net profit is available only with complete historical costs,
  reconciled expenses and no refunds in the selected period. Currency is INR.
- Tax invoices require seller GSTIN, registered state/address, HSN codes,
  confirmed place of supply and a paid dispatched order. The operator must
  verify applicable tax treatment with their accountant. The checkout uses
  configured product GST rates, falling back to the store rate. Invoice tax
  splits use the recorded GST and the operator-confirmed place of supply.
- Role permissions cover view/create/edit/delete/export. Custom role changes
  propagate to assigned administrators. Super administrator grants remain an
  offline trusted operation. Administrative mutations and sensitive reads are
  audited. The security page can revoke regular administrator sessions.
- TOTP enrollment and sign-in challenges are available when Firebase Identity
  Platform multi-factor support is enabled for the project. Enabling that
  service may require a paid plan. No billing upgrade is performed by this app.
  Firebase Authentication applies provider-side sign-in protections and quotas.

Reports and imports are bounded for this Firestore-based store. Analytics and
customer reports reject datasets above 10,000 records. For larger stores,
introduce indexed aggregates and a reporting pipeline before raising limits.
The notification center polls every minute while visible. CSV imports accept
up to 100 rows and require an explicit preview and confirmation. Back up
Firestore before deploying or making bulk changes.

### Backup and recovery

**Database Backup & Export** is restricted to super administrators. Download
each business collection as numbered JSON batches and keep the files encrypted
in approved storage. The export excludes authentication identities, payment
screenshots, mail credentials and other secrets. It is not an atomic snapshot.
Records modified during export may reflect different points in time.

For a full Firestore recovery plan, use Google Cloud's managed Firestore export
to an approved Cloud Storage bucket with the required IAM and billing enabled.
For example, after reviewing the project and destination:

```powershell
gcloud firestore export gs://APPROVED_BUCKET/velora-backup --project=e-com-198fb
```

Back up Firebase Authentication separately using an authorized secure process.
Test restoration into a separate database or project before any production
restore. Never import over production data without explicit approval.
No managed export, billing change or restore is performed by the dashboard.

### Deployment and first super administrator

1. Back up Firestore and review the updated `firestore.rules`. Publish them in
   [Firebase Rules](https://console.firebase.google.com/project/e-com-198fb/firestore/rules)
   or run `firebase deploy --only firestore:rules --project e-com-198fb`.
   If optional catalog Storage is enabled, deploy `storage.rules` as well.
   The new rules disable direct privileged browser writes. Deploy the matching
   application and rules together during a maintenance window.
2. In Google Cloud IAM, give the server service account **Cloud Datastore User**
   and a custom role containing `firebaseauth.users.get`,
   `firebaseauth.users.create` and `firebaseauth.users.update`. These permissions
   support staff creation, account access changes and token revocation checks.
3. In Vercel **Settings → Environment Variables**, add
   `FIREBASE_SERVICE_ACCOUNT` as a sensitive server variable containing the
   complete service-account JSON. Set `SITE_URL` to the production HTTPS origin.
   Keep secrets out of Git, chat and `VITE_*` variables. Revoke any key previously
   shown in a screenshot or committed to a repository.
4. Push the source files and configuration to the connected GitHub branch.
   Vercel uses `vercel.json` to build the API and Vite output in `dist`.
   Redeploy after changing environment variables. Do not upload `node_modules`,
   `dist`, local environment files or service-account JSON.
5. Create or sign in to the intended owner account. On **My account**, send and
   complete email verification. In Firebase Authentication, confirm the account
   email and copy its UID. Keep the owner account secure.
6. On a trusted computer with Node 24 and the private service-account environment
   configured outside the repository, run the following command with the actual
   verified email and UID. The script checks the project, UID and verified email
   and records the grant in the audit log.

   ```powershell
   node --env-file=C:\secure\velora.env bootstrap-super-admin.mjs --email=owner@example.com --confirm-uid=FIREBASE_UID --confirm-project=e-com-198fb
   ```

   The secure environment file must contain `FIREBASE_SERVICE_ACCOUNT` with the
   JSON value. Restrict file access and remove the temporary file securely after
   use. Never run the bootstrap script in a build. The script only grants the
   super role to the explicitly confirmed account.
7. Sign out and back in, then open `/admin`. Under **Admin Users**, add an
   administrator by email and select permissions. New accounts can set their
   password through **Forgot password** and must verify their email. Check
   **Activity Logs**, a product update, and the storefront before accepting orders.

### Verification

Use Node 24 and run `npm ci`, `npm test`, `npm run test:firebase` and
`npm run build`. Firebase integration tests require Firebase CLI 15 and Java 21.
Browser tests require Chrome or the Chromium executable specified by
`CHROMIUM_PATH`. The emulator uses the disposable `demo-velora` project.

### GitHub and Vercel upload

From the repository root, review the changes and commit the source files.
The ignore rules exclude generated folders and common secret files.

```powershell
git status --short
git add -u
# Add reviewed new source files explicitly before committing.
git diff --cached --stat
git commit -m "Add secure VELORA Super Admin Studio"
git push origin HEAD
```

Review the staged file list for credentials before committing. Merge the branch
into the production branch connected to Vercel, then check the deployment logs.
Publish the matching Firestore rules and configure the server environment as
described above. The new dashboard requires both to work.

## VELORA Letters · Offer campaigns

Admin mein **VELORA Letters → Write and send offer emails** kholen. Offer ki exact details likhkar draft banayein, edit aur preview karein. Test email configured Gmail par bhej sakte hain. Send confirm karne par subscribed readers ko individual emails jaate hain. Page band hone par campaign ko saved list se resume kar sakte hain. Uncertain delivery par Gmail Sent check karein. Email dobara automatically nahi bheja jaata.

Gmail connect karne ke liye pehle apna Gmail account banayein ya use karein. `vellora@gmail.com` sirf tab use ho sakta hai jab Google par woh available ho aur aap uske owner hon. [Google App Password](https://support.google.com/accounts/answer/185833) ke liye 2-Step Verification chahiye. **Offer campaigns → Gmail connection** mein address aur App Password daal kar Connect Gmail dabayein. Server SMTP verify karta hai aur credentials encrypted form mein private Firestore document mein rakhta hai. Disconnect se website ka connection band hota hai. Google Account se App Password revoke karna ho to Google settings use karein.

Vercel project ki **Settings → Environment Variables** mein Production ke liye sensitive variables set karein aur redeploy karein.

- `GMAIL_USER` aur `GMAIL_APP_PASSWORD` optional environment-based fallback hain. Admin connection ko preference milti hai.
- `GEMINI_API_KEY` mein Gemini API key for AI drafts. Key absent ho to editable template use hota hai.

Secrets ko source code, public variables ya chat mein paste na karein. Gmail ki sending limits lagu hoti hain. Har email mein unsubscribe link hota hai. AI ko subscriber addresses nahi bheje jaate.

Checkout uses your existing Firebase Authentication and Cloud Firestore project `e-com-198fb`. A Node.js API on the storefront host verifies Firebase ID tokens, recalculates totals, reserves inventory and checks staff permissions. Payment screenshots are compressed into private Firestore documents. **Firebase Blaze, Cloud Functions and Cloud Storage are not required for checkout.** The app never confirms a bank payment automatically.

## Mobile setup · Hindi

### 1. Firebase rules publish karein

- [Firestore Rules](https://console.firebase.google.com/project/e-com-198fb/firestore/rules) kholein. Purane rules ki copy save karein. Agar isi Firebase project mein doosre apps chal rahe hain, unke zaroori rules ko bhi preserve karein.
- ZIP ki `firestore.rules` file ka text Rules editor mein paste karke **Publish** karein. Payment status aur private screenshots ke liye direct browser writes band rehne chahiye. Koi purana global `allow read, write: if true` rule mat rakhein.
- [Authentication settings](https://console.firebase.google.com/project/e-com-198fb/authentication/settings) mein store ka domain authorized hona chahiye. Pehla super administrator upar diye gaye secure bootstrap se banayein.

### 2. Server secret set karein

1. Project owner account se [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts?project=e-com-198fb) kholein. Mobile mein zaroorat pade to Chrome ka Desktop site option use karein.
2. **Create service account** chun kar naam `velora-checkout` rakhein. **Cloud Datastore User** aur upar batayi gayi Firebase Authentication permissions dein. Owner ya Editor role ki zaroorat nahi hai.
3. Naye service account par **Keys → Add key → Create new key → JSON** select karein. Agar organization key banane se rokti hai to apne project administrator se baat karein.
4. [Vercel dashboard](https://vercel.com/dashboard) mein **e-com → Settings → Environment Variables** kholein. Production environment ke liye **Sensitive** variable banayein. Naam exactly `FIREBASE_SERVICE_ACCOUNT` rakhein. Value mein downloaded JSON ka **poora text** paste karein, pehle `{` se aakhri `}` tak. Double quotes aur backslashes waise hi rehne dein. Save karein.
5. **Private JSON ko GitHub, chat, online converter, VITE_ variable ya project folder mein kabhi na rakhein.** Offline text viewer use karein. Clipboard clear karein, key ko securely store karein aur extra copies hata dein. Agar kabhi public ho jaye to Google Cloud mein key revoke karein aur replace karein.

### 3. Updated site deploy karein

- **Existing repo** `koushikdeka3655/e-com` ke liye updated source files aur configuration root mein commit karein. Private keys, `node_modules` aur `dist` upload na karein. Existing assets ko rakhein.
- Commit se pehle sab required files upload ho jaane dein. Agar GitHub mobile par ek file fail ho to us file ko dobara select karein. Alag batches ke liye ek nayi branch par upload karke saare changes ek saath merge karein.
- Vercel par connected production branch deploy hone dein. Agar secret deploy ke baad set kiya hai to **Deployments → Latest → Redeploy** karein. `vercel.json` API aur website dono build karta hai. Sirf `dist` upload karne se server nahi chalega.
- [API check](https://e-com-tau-beige.vercel.app/api/store) kholein. **Store API connected** ka matlab hai server Firestore ki store settings padh sakta hai. Ye payment ya database write test nahi hai. Agar homepage ya 404 mile to deployment aur root `vercel.json` check karein. Credential error par JSON aur environment verify karke redeploy karein. Firestore access error par project, IAM role aur `settings/store` document check karein.
- [Store settings](https://e-com-tau-beige.vercel.app/admin/settings) mein bank se registered UPI ID aur merchant name verify karein. COD, GST, delivery charges, PIN codes aur coupons check karein. [Payment Verification](https://e-com-tau-beige.vercel.app/admin/payments) mein bank credit match karne ke baad hi approval dein.

### Firebase Rules expiry email alerts

The Super Admin **Firebase Rules** page shows the last scheduled check. The
production Vercel schedule checks the live default Firestore rules daily at
00:15 UTC (05:45 India time, subject to scheduler jitter). When a direct
`request.time < timestamp.date(year, month, day)` condition is within 72 hours,
the server emails active Super Admin accounts with verified Firebase Auth
emails. Reversed comparisons and inclusive upper bounds are also recognized.
Each cutoff and recipient is notified once. Failed deliveries can retry on
later daily checks, up to three attempts.

Firestore rules have no built-in expiry. This monitor recognizes explicit
literal date comparisons, including conditions scoped to individual paths.
It cannot infer expiry from arbitrary helper functions, calculated timestamps,
or external data. Review the affected rules before changing them.

Set a random server-only `CRON_SECRET` of at least 32 characters in Vercel
Production and redeploy. Vercel sends it as a bearer token to the protected
schedule endpoint. Configure the existing Gmail connection under **Offer
campaigns → Gmail connection**, or set `GMAIL_USER` and
`GMAIL_APP_PASSWORD` in Production. The service account needs Firebase Rules
read access and Firestore access. Never commit these secrets. Check the
scheduled run history and the Super Admin Rules page after deployment.
The monitor sends no email when the live rules contain no recognized cutoff.

## Hosting and free limits

- Firebase Spark has [Firestore free quotas](https://firebase.google.com/docs/firestore/quotas). One free database per project includes 1 GiB storage, 50,000 reads and 20,000 writes per day, plus other limits. Monitor usage, especially order listeners and receipts. Requests can fail when a quota is exhausted. No automatic paid upgrade is performed.
- Hosting is separate. [Vercel terms](https://vercel.com/legal/terms) restrict Hobby to personal or non-commercial use. For real sales use a host or plan that allows commercial activity. The included Vercel configuration builds the flat Node function and Vite storefront. The legacy builds warning is expected. No Vercel credentials are stored in this repo.
- Another Node.js host can serve the same API and storefront from one origin. Use Node 24.12+, set the private server variable above and `SITE_URL` to the canonical HTTPS origin, set build command `npm ci && npm run build` and start command `npm start`. The server reads `PORT`, default 3000. Allow at least 4.25 MB request bodies. Configure HTTPS, trusted proxy IP handling and rate limits on your host. Add the hostname to Firebase Auth. Update the domain in the setup links if needed.
- Keep `VITE_CATALOG_STORAGE=false`. Existing catalog images and public HTTPS links still work. The older optional Storage integration and storage.rules are unrelated to Spark checkout. Receipts made with a previous private bucket implementation would need separate migration. Legacy inline receipts remain readable.

## Payment operations

### Automatic UPI and payment receipts

1. Connect the shop's Gmail sender under [Offer campaigns → Gmail connection](https://e-com-tau-beige.vercel.app/admin/campaigns?connect=gmail). Send a test to the shop address. The existing server-side Gmail settings also work. Customers do not need to subscribe to offers. Their inbox and SMS stay private.
2. On the store's [Razorpay dashboard](https://dashboard.razorpay.com/), enable UPI and automatic capture. Register `https://e-com-tau-beige.vercel.app/api/razorpay-webhook` for `payment.captured` and `order.paid` with a strong, unique webhook secret.
3. In Vercel, set production-only `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` for this merchant, then redeploy. Keep secrets out of chat, Git and VITE_* variables. The webhook secret must match step 2 and be different from the API secret. Vercel deployments require a live key. Use test keys only with the local Firebase emulators.
4. Check [store readiness](https://e-com-tau-beige.vercel.app/api/store). `automaticUpi` indicates that credentials are present and `receiptEmail` indicates a configured sender. These flags do not test bank capture or SMTP delivery. Verify a merchant-authorized checkout and receipt before accepting real orders.

New UPI orders use Razorpay when configured. The server matches the gateway order ID, UPI method, exact amount in paise, INR and captured status. The browser callback, a signed webhook and a status check on return all use the same verification path. A pending authorization remains unpaid. If money was debited, use **Check payment status** on the existing order. Reconcile late captures on cancelled orders in Payment Verification. Before removing orders or rotating credentials, reconcile outstanding payments in the Razorpay dashboard.

Payment confirmation queues one receipt for the login email saved at checkout. The server checks that the account still owns that address. Delivery starts on a verified capture, manual UPI approval or confirmed COD collection. The existing authenticated daily rules check retries up to five due emails per run, for up to eight attempts per receipt. A delayed receipt does not change payment status. Confirm sender setup and review receipt status in Payment Verification.

### Direct UPI and cash on delivery

Orders created without gateway credentials keep the existing direct QR and bank review process. Switching to Razorpay does not convert previously reserved orders.

- The server calculates item discounts, coupons, shipping and GST from Firestore. The order, cart clearing and shared stock deduction are one transaction. A retry with the same reference and checkout data returns the existing order. Check order history after network failures.
- The QR becomes available after the order is reserved. It encodes INR, exact total, payee ID, name and order ID. Refresh uses the same order. Do not pay twice. Reconcile abandoned UPI reservations before cancelling. Cancellation restores stock once.
- Use JPEG, PNG or WEBP up to 5 MiB and 25 megapixels. Large files are resized for upload. The server verifies the image and stores a metadata-free WebP under 850,000 bytes at `_receipts/{orderId}`. The order contains the proof version and customer details. Only the owner or an administrator can request the current image via the API. Direct Firestore client access is denied. Limit staff access to downloads and define a retention policy for private financial data.
- A screenshot sets Pending Verification. An optional UTR is 8–35 letters or digits. Check the actual bank credit before approval. Rejection requires a reason and lets the customer replace the screenshot on the same order. The replacement overwrites the previous image. Review decisions are recorded under the order's paymentReviews subcollection.
- COD skips all UPI fields. Set Delivered first, then confirm collection under Orders or Payment Verification. Revenue counts verified UPI and collected COD. Refund status records an external refund only.
- Before live sales, verify an authorized end-to-end order, permissions, data retention, UPI app compatibility, payment reconciliation, support and policies. The emulator suite never transfers money.

## Tests

### Store Names in Studio

Super Admin `/admin/stores` par **Store Names** mein stores create ya rename kar sakta hai. **View products** se us store ka Products view khulta hai. Products mein Store Name filter se sabhi stores ya ek store dekhein. Add new aur Edit mein Store Name choose karein. Purane products bina store assignment ke default VELORA store mein dikhte hain. Delete confirmation existing orders ko preserve karta hai.

Store registry private hai aur store creation, renaming aur product reassignment server par Super Admin role check aur audit log ke saath hote hain. Normal Admin apni existing product permissions ke mutabik products manage kar sakta hai. Store Names admin catalog grouping ke liye hain. Storefront aur checkout ka existing shared catalog behavior unchanged hai.

Run `npm ci`, then `npm test`, `npm run test:firebase` and `npm run build`. Use Chrome, or set `CHROMIUM_PATH` to an installed Chromium browser. The integration suite needs Firebase CLI 15 and Java 21+. It runs the local API and two browsers against Auth and Firestore emulators in demo-velora. Rules tests intentionally produce permission denials.

`npm run dev` and `npm run preview` serve the frontend only. To test a complete build run `npm start` with authorized server configuration. The usual build reads public catalog data. Set `SKIP_CATALOG=1` for offline builds with core SEO pages only. `npm run check:backend` checks that the configured site rejects anonymous checkout without creating an order. For a different Firebase project update the client config, server project check and public build catalog endpoint together.
