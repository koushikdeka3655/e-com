# VELORA

The flat source project uses Vite, Firebase Authentication, Firestore, private Firebase Storage and a second-generation HTTPS callable. It retains the existing Firebase project ID, account roles, products, categories, settings, carts, wishlists and order field names. The two campaign photographs are generated editorial artwork. Product photos always come from the catalog.

## Mobile se update kaise karein

1. **Velora-Payments.zip** ko phone mein save karein. ZIP ke andar saari files seedhe root par hain. GitHub par upload karne ke liye ZIP extract karein, phir **Add file → Upload files** se individual files select karein. Repository ka naam `koushikdeka3655/e-com` hai. Pehle ek nayi branch par upload karein. Existing dotfiles ko preserve karein.
2. **Sirf GitHub/Vercel update se checkout ka 404 fix nahi hoga.** Firebase project mein billing, Storage aur Cloud Functions configure karna zaroori hai. Neeche release steps diye hain. Firebase account ke password, service account keys ya UPI PIN ko GitHub par kabhi upload na karein.
3. Mobile browser mein [Google Cloud Shell](https://shell.cloud.google.com/) kholkar project owner account se sign in karein. Cloud Shell menu se ZIP upload karke ye commands run karein.

```sh
mkdir -p velora-release
unzip Velora-Payments.zip -d velora-release
cd velora-release
nvm install 24
npm ci
npm install --global firebase-tools@15
firebase login --no-localhost
firebase projects:list
```

Confirm that you have access to **e-com-198fb** before following the release sequence. A Cloud Shell working directory keeps uploads separate from your other files.

## Release sequence

1. Back up existing data and compare the live Firestore and Storage rules with both rule files here. Merge any protections needed by other apps sharing the project. These rules deny access outside the listed paths. Audit existing admin roles.
2. Enable Firebase Auth for email/password and Google. Add your Vercel hostname under authorized domains. Assign `users/{uid}.role` to `admin` only for trusted staff, using the Firebase console or a trusted server. The admin route is `/admin`.
3. Enable billing for Cloud Functions and provision the default Firebase Storage bucket in [Firebase Console](https://console.firebase.google.com/project/e-com-198fb/overview). Verify it matches the configured bucket `e-com-198fb.firebasestorage.app`. Ensure the bucket has no public IAM read grants. The runtime identity needs Firestore document read/write access and object read, create and delete permissions on the payment prefix. Allow cross-service Storage rule checks for catalog management. Keep runtime credentials out of source files and Vite variables.
4. Test in staging with a matching Firebase config, catalog endpoint and check URL. For production, coordinate the following release in a maintenance window. The new function requires an uploaded screenshot for new UPI submissions. Keep the storefront and backend versions together.

```sh
firebase deploy --project e-com-198fb --only firestore:rules,storage,functions:storeAction
npm run check:backend
```

The check sends a browser preflight and an unauthenticated quote request. It expects a valid CORS response and an authentication denial. It cannot place an order. If you see HTTP 404, check the function name, region `asia-south1`, project ID and deployment logs. For 403 check the callable invoker configuration. Browsers need to reach the callable for preflight and authenticated requests. The function verifies Firebase tokens and admin roles. Inspect function logs with `firebase functions:log --only storeAction --project e-com-198fb` for configuration errors. Never share tokens or receipt images in logs.
5. Deploy the branch to Vercel with the repository root, Vite, Node 24, build command `npm run build` and output `dist`. Set `SITE_URL` if the canonical URL changes. The optional `VITE_CATALOG_STORAGE=true` flag affects catalog images only. Confirm deep links to `/checkout`, `/orders` and `/admin/payments` on the Vercel preview. Test customer and staff access before merging and promoting the frontend.
6. In `/admin/settings` verify the UPI ID and registered merchant name with the bank, COD, delivery charges, GST and serviceable PIN codes. If merchant name has never been set, the store name supplies the initial value. Review privacy and support information. Make an authorized launch check on your target UPI apps. No live bank payment or bank API is part of the automated tests.

## Payment operations

- UPI checkout reserves inventory and snapshots the merchant details and server total. The QR and app link use the order ID as the reference. Refresh keeps the same order. If a customer paid already, ask them to upload the receipt once and avoid a second transfer.
- Screenshots are required for UPI submission. The UTR is optional, 8–35 alphanumeric characters. JPEG, PNG and WEBP up to 5 MiB and 25 megapixels are decoded and converted to WebP without embedded metadata. The function stores them under `payment-proofs/`. Only the order owner and staff can retrieve the current receipt via the authenticated callable. Direct Storage access is denied. Existing inline receipts remain readable on their original orders. Replacements supersede rejected images. Restrict access to downloaded copies and set a retention policy for private data. Review logs for failed cleanup and reconcile orphaned objects against order proof IDs before deletion.
- In **Payment Verification**, check the actual bank credit, amount, merchant, date and reference. Approval changes the payment to **Payment Verified** and the order to Processing. Rejection requires a reason, keeps the reservation and permits a replacement on the same order. Review decisions are recorded in the order’s `paymentReviews` subcollection. Legacy cancelled orders remain closed because their stock may already have been restored.
- COD has no UPI requirements. After delivery, open **Orders → Manage → Record COD collection** and confirm the amount received. Revenue includes verified UPI and explicitly collected COD. Reconcile older delivered COD orders before recording any outstanding collections.

## Development and tests

Use Node 24.12+ with npm. Keep credentials and generated folders out of Git. For browser tests install Chrome, set `CHROMIUM_PATH` to a compatible browser, or use Playwright Chromium with `CI=1`. The emulator suite uses Firebase CLI 15 and Java 21+.

```sh
npm ci
npm test
npm run test:firebase
npm run build
```

Run `npm run dev` or `npm run preview` separately. Normal development uses the configured live Firebase project. The tests use isolated fixtures or the local `demo-velora` emulators. The emulator suite checks rules and payment transitions, then runs separate customer and admin browsers with real Firebase SDKs and the upload transport. Expected permission denials are asserted. Only the production build output belongs on Vercel.

## Operations and limits

- Guests can browse, save favourites and keep a local bag. Checkout, coupon validation and order lookup require the account owner. Guest selections merge at sign-in.
- The callable recalculates prices, discounts, GST and delivery, verifies quantities and stock across variants, and writes the order and clears the matching cart atomically. The same order ID can be retried safely. New orders are created before any UPI payment prompt. A failed request must be checked in order history before retrying.
- UPI uses the store's public payment address. A reference or screenshot is never automatic proof of payment. Pending UPI orders reserve stock. Reconcile abandoned orders manually and cancel only after checking for payment. Cancellation returns units to inventory once. Refund status records an external refund and does not move money. Card and net banking need a real merchant gateway and verified webhook before being offered.
- Shipment tracking and invoices use the administrator's carrier, tracking number, ETA and protected invoice URL. No courier integration or automatic invoice generator is assumed. Newsletter signup stores consented email addresses, with no marketing mail sent automatically.
- Archive and restore keep historical orders and customers available. Archiving a customer does not disable their Firebase login. Server-side authorization uses the trusted profile role. Avoid deleting records needed by historical orders.
- Build-time SEO reads only public products and categories. Each build refreshes social previews, structured metadata, robots.txt and sitemap.xml. Rebuild after publishing catalog changes. Inventory updates on open pages use Firestore listeners. Offline builds with `SKIP_CATALOG=1` include core pages only. For external product previews prefer stable, public HTTPS images.
- The client filters the loaded catalog and paginates displayed results. The management views read order and customer collections for reporting. Plan indexed server pagination and aggregates before a large catalog or high order volume. Use a separate staging project for load tests. Recheck Core Web Vitals with field traffic after launch.
