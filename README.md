# VELORA · Firebase Spark

## VELORA Letters · Offer campaigns

Admin mein **VELORA Letters → Write and send offer emails** kholen. Offer ki exact details likhkar draft banayein, edit aur preview karein. Test email configured Gmail par bhej sakte hain. Send confirm karne par subscribed readers ko individual emails jaate hain. Page band hone par campaign ko saved list se resume kar sakte hain. Uncertain delivery par Gmail Sent check karein. Email dobara automatically nahi bheja jaata.

Gmail connect karne ke liye pehle apna Gmail account banayein ya use karein. `vellora@gmail.com` sirf tab use ho sakta hai jab Google par woh available ho aur aap uske owner hon. [Google App Password](https://support.google.com/accounts/answer/185833) ke liye 2-Step Verification chahiye. **Offer campaigns → Gmail connection** mein address aur App Password daal kar Connect Gmail dabayein. Server SMTP verify karta hai aur credentials encrypted form mein private Firestore document mein rakhta hai. Disconnect se website ka connection band hota hai. Google Account se App Password revoke karna ho to Google settings use karein.

Vercel project ki **Settings → Environment Variables** mein Production ke liye sensitive variables set karein aur redeploy karein.

- `GMAIL_USER` aur `GMAIL_APP_PASSWORD` optional environment-based fallback hain. Admin connection ko preference milti hai.
- `OPENAI_API_KEY` mein OpenAI API key for AI drafts. Key absent ho to editable template use hota hai.
- Optional `OPENAI_MODEL` default `gpt-4.1-mini`

Secrets ko source code, public variables ya chat mein paste na karein. Gmail ki sending limits lagu hoti hain. Har email mein unsubscribe link hota hai. AI ko subscriber addresses nahi bheje jaate.

Checkout uses your existing Firebase Authentication and Cloud Firestore project `e-com-198fb`. A Node.js API on the storefront host verifies Firebase ID tokens, recalculates totals, reserves inventory and checks staff permissions. Payment screenshots are compressed into private Firestore documents. **Firebase Blaze, Cloud Functions and Cloud Storage are not required for checkout.** The app never confirms a bank payment automatically.

## Mobile setup · Hindi

### 1. Firebase rules publish karein

- [Firestore Rules](https://console.firebase.google.com/project/e-com-198fb/firestore/rules) kholein. Purane rules ki copy save karein. Agar isi Firebase project mein doosre apps chal rahe hain, unke zaroori rules ko bhi preserve karein.
- ZIP ki `firestore.rules` file ka text Rules editor mein paste karke **Publish** karein. Payment status aur private screenshots ke liye direct browser writes band rehne chahiye. Koi purana global `allow read, write: if true` rule mat rakhein.
- [Authentication settings](https://console.firebase.google.com/project/e-com-198fb/authentication/settings) mein store ka domain authorized hona chahiye. Staff ke liye existing trusted `users/{uid}` document mein `role` ki value `admin` honi chahiye. Customers ko admin role na dein.

### 2. Server secret set karein

1. Project owner account se [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts?project=e-com-198fb) kholein. Mobile mein zaroorat pade to Chrome ka Desktop site option use karein.
2. **Create service account** chun kar naam `velora-checkout` rakhein. **Grant access** mein sirf **Cloud Datastore User** (`roles/datastore.user`) role dein. Ye role database documents padh aur badal sakta hai. Owner ya Editor role ki zaroorat nahi hai.
3. Naye service account par **Keys → Add key → Create new key → JSON** select karein. Agar organization key banane se rokti hai to apne project administrator se baat karein.
4. [Vercel dashboard](https://vercel.com/dashboard) mein **e-com → Settings → Environment Variables** kholein. Production environment ke liye **Sensitive** variable banayein. Naam exactly `FIREBASE_SERVICE_ACCOUNT` rakhein. Value mein downloaded JSON ka **poora text** paste karein, pehle `{` se aakhri `}` tak. Double quotes aur backslashes waise hi rehne dein. Save karein.
5. **Private JSON ko GitHub, chat, online converter, VITE_ variable ya project folder mein kabhi na rakhein.** Offline text viewer use karein. Clipboard clear karein, key ko securely store karein aur extra copies hata dein. Agar kabhi public ho jaye to Google Cloud mein key revoke karein aur replace karein.

### 3. Updated site deploy karein

- **Existing repo** `koushikdeka3655/e-com` ke liye Spark update ZIP extract karein. GitHub par root mein **Add file → Upload files** se extracted files upload karein. ZIP file, phone ka folder ya private key select na karein. Purani images aur baaki files delete na karein. Update package commit `ebada7c` ke upar lagta hai. Naye repo ke liye full ZIP use karein.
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
