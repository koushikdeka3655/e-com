# VELORA · Firebase Spark

## Secure Super Admin Studio

Studio is available at `/admin`. Verified Firebase email accounts with an active
`admin` or `super_admin` profile can enter. Super administrators see a separate
owner console with read-only metrics, staff management and the audit log.
**Open store workspace** opens operational tools at `/admin/store`. The console
does not display the store operations menu. Regular administrators see their
assigned store sections at `/admin` and cannot access the owner console's staff
or audit pages. Existing `admin` profiles without a permissions array retain
operational access until a super administrator assigns permissions.

Studio includes sales metrics, recent orders, low-stock alerts, CSV export,
products and images, variants, categories, curated collections, coupons, order
and payment workflows, customer history and access, reviews, newsletters,
homepage slides, announcements, SEO and store settings. The existing theme
toggle also controls dark mode in Studio. Refunds are recorded after the operator
issues them through the payment provider. This project does not transfer refund
funds automatically.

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
7. Sign out and back in, then open `/admin`. Under **Admin accounts**, add an
   administrator by email and select permissions. New accounts can set their
   password through **Forgot password** and must verify their email. Check
   **Audit log**, a product update, and the storefront before accepting orders.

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
git add -A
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

## Hosting and free limits

- Firebase Spark has [Firestore free quotas](https://firebase.google.com/docs/firestore/quotas). One free database per project includes 1 GiB storage, 50,000 reads and 20,000 writes per day, plus other limits. Monitor usage, especially order listeners and receipts. Requests can fail when a quota is exhausted. No automatic paid upgrade is performed.
- Hosting is separate. [Vercel terms](https://vercel.com/legal/terms) restrict Hobby to personal or non-commercial use. For real sales use a host or plan that allows commercial activity. The included Vercel configuration builds the flat Node function and Vite storefront. The legacy builds warning is expected. No Vercel credentials are stored in this repo.
- Another Node.js host can serve the same API and storefront from one origin. Use Node 24.12+, set the private server variable above and `SITE_URL` to the canonical HTTPS origin, set build command `npm ci && npm run build` and start command `npm start`. The server reads `PORT`, default 3000. Allow at least 4.25 MB request bodies. Configure HTTPS, trusted proxy IP handling and rate limits on your host. Add the hostname to Firebase Auth. Update the domain in the setup links if needed.
- Keep `VITE_CATALOG_STORAGE=false`. Existing catalog images and public HTTPS links still work. The older optional Storage integration and storage.rules are unrelated to Spark checkout. Receipts made with a previous private bucket implementation would need separate migration. Legacy inline receipts remain readable.

## Payment operations

- The server calculates item discounts, coupons, shipping and GST from Firestore. The order, cart clearing and shared stock deduction are one transaction. A retry with the same reference and checkout data returns the existing order. Check order history after network failures.
- The QR becomes available after the order is reserved. It encodes INR, exact total, payee ID, name and order ID. Refresh uses the same order. Do not pay twice. Reconcile abandoned UPI reservations before cancelling. Cancellation restores stock once.
- Use JPEG, PNG or WEBP up to 5 MiB and 25 megapixels. Large files are resized for upload. The server verifies the image and stores a metadata-free WebP under 850,000 bytes at `_receipts/{orderId}`. The order contains the proof version and customer details. Only the owner or an administrator can request the current image via the API. Direct Firestore client access is denied. Limit staff access to downloads and define a retention policy for private financial data.
- A screenshot sets Pending Verification. An optional UTR is 8–35 letters or digits. Check the actual bank credit before approval. Rejection requires a reason and lets the customer replace the screenshot on the same order. The replacement overwrites the previous image. Review decisions are recorded under the order's paymentReviews subcollection.
- COD skips all UPI fields. Set Delivered first, then confirm collection under Orders or Payment Verification. Revenue counts verified UPI and collected COD. Refund status records an external refund only.
- Before live sales, verify an authorized end-to-end order, permissions, data retention, UPI app compatibility, payment reconciliation, support and policies. The emulator suite never transfers money.

## Tests

Run `npm ci`, then `npm test`, `npm run test:firebase` and `npm run build`. Use Chrome, or set `CHROMIUM_PATH` to an installed Chromium browser. The integration suite needs Firebase CLI 15 and Java 21+. It runs the local API and two browsers against Auth and Firestore emulators in demo-velora. Rules tests intentionally produce permission denials.

`npm run dev` and `npm run preview` serve the frontend only. To test a complete build run `npm start` with authorized server configuration. The usual build reads public catalog data. Set `SKIP_CATALOG=1` for offline builds with core SEO pages only. `npm run check:backend` checks that the configured site rejects anonymous checkout without creating an order. For a different Firebase project update the client config, server project check and public build catalog endpoint together.
