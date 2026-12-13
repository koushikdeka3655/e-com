# VELORA

The flat source project uses Vite, Firebase Authentication, Firestore, optional Firebase Storage and a second-generation HTTPS callable. It retains the existing Firebase project ID, account roles, products, categories, settings, carts, wishlists and order field names. The two campaign photographs are generated editorial artwork. Product photos always come from the catalog.

## Local and GitHub

Extract the ZIP first. Upload its **individual files** at the repository root, including package-lock.json, index.html, firebase.json and vercel.json. Keep environment files, credentials and node_modules out of Git. The source is flat. npm creates local folders for dependencies, reports and the production build.

Use Node 22.12+ and npm. Run the following in a working copy.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Browser tests use installed Chrome or Playwright Chromium when CI is set. They intercept the Firebase module and isolate test data. The production bundle contains no test catalog. To exercise the real SDK, Auth, Firestore rules and callable in isolated services, install Firebase CLI and a Java 21 runtime. Then run the following.

```sh
firebase emulators:exec --project demo-velora --only auth,firestore,functions "node emulator.test.js"
```

Expected denials are printed for attempted customer privilege changes, direct stock edits and direct order writes. The test checks these denials explicitly.

## Release sequence

1. Confirm the target project, export or back up existing data and compare the live security rules with both rule files here. Merge any protections needed by unrelated apps sharing this project. The included rules deny access outside the listed collections. Review existing users with admin roles before enabling this build.
2. Enable the required Firebase Auth providers for email/password and Google, and add your Vercel domain under authorized domains. Keep a trusted admin user in Firestore at `users/{uid}` with `role` set to `admin`. Assign that role from the Firebase console or a trusted server only. Use `/admin` after signing in. Customer navigation does not show an admin link.
3. Enable Cloud Functions billing and required APIs for the existing project. The callable uses the runtime service identity. No service account JSON or private payment key belongs in Vite or this folder. The current public Firebase web identifiers remain in firebase.js. See [Firebase callable functions](https://firebase.google.com/docs/functions/callable) and [Firestore authorization](https://firebase.google.com/docs/firestore/security/rules-conditions).
4. Test in a staging project with a matching client config and build catalog endpoint before production. For the named production project, coordinate the following commands with the frontend rollout during a maintenance window. The old checkout writes orders directly and will be refused by the new rules. The updated checkout requires the callable.

```sh
firebase login
firebase deploy --project e-com-198fb --only functions:storeAction
firebase deploy --project e-com-198fb --only firestore:rules
```

5. Storage is optional. Existing inline images and hosted HTTPS URLs still work. To enable catalog uploads to Storage, provision the existing bucket, review any other bucket paths, deploy the storage rules and set `VITE_CATALOG_STORAGE=true` in Vercel. Allow cross-service role checks when configuring the bucket. Verify upload and read permissions with customer and admin accounts. Leave this option disabled when using the compact Firestore images.

```sh
firebase deploy --project e-com-198fb --only storage
```

6. Import the repo in Vercel at its root. Use Vite, Node 22, `npm run build` and output `dist`. Set `SITE_URL` to the canonical HTTPS origin if it differs from the default. No payment secrets are required. Deploy a preview, refresh an internal URL and confirm old `#/shop` and `#/product/...` bookmarks. Promote only after checking authenticated flows. Legacy paths are converted to clean links.
7. In Studio, review shipping charges, PIN coverage, GST, COD and the public merchant UPI ID under Store settings. Publish support details, privacy, returns, terms and social links. Configure campaigns under Homepage. In Products, set real categories, photos, prices, stock and merchandising flags. Blank sections and unapproved testimonials stay hidden. Existing reviews are retained and require moderation before publication. Review older documents for private fields before publishing them. Only new reviews tied to completed purchases are marked verified by the callable.
8. Perform an authorized test order after deployment. Verify the approved merchant account, amount, receipt handling, order tracking, email reset links and all account roles. Review function logs, quotas, rules and backups. Do not leave the older direct-write checkout deployed under the new rules.

## Operations and limits

- Guests can browse, save favourites and keep a local bag. Checkout, coupon validation and order lookup require the account owner. Guest selections merge at sign-in.
- The callable recalculates prices, discounts, GST and delivery, verifies quantities and stock across variants, and writes the order and clears the matching cart atomically. The same order ID can be retried safely. New orders are created before any UPI payment prompt. A failed request must be checked in order history before retrying.
- UPI uses the store's public payment address. A reference or screenshot is never automatic proof of payment. Compare the bank credit with the order amount, merchant and reference before marking Verified. Pending UPI orders reserve stock. Reconcile abandoned orders manually and cancel only after checking for payment. Cancellation returns units to inventory once. Refund status records an external refund and does not move money. Card and net banking need a real merchant gateway and verified webhook before being offered.
- Shipment tracking and invoices use the administrator's carrier, tracking number, ETA and protected invoice URL. No courier integration or automatic invoice generator is assumed. Newsletter signup stores consented email addresses, with no marketing mail sent automatically.
- Archive and restore keep historical orders and customers available. Archiving a customer does not disable their Firebase login. Server-side authorization uses the trusted profile role. Avoid deleting records needed by historical orders.
- Build-time SEO reads only public products and categories. Each build refreshes social previews, structured metadata, robots.txt and sitemap.xml. Rebuild after publishing catalog changes. Inventory updates on open pages use Firestore listeners. Offline builds with `SKIP_CATALOG=1` include core pages only. For external product previews prefer stable, public HTTPS images.
- The client filters the loaded catalog and paginates displayed results. The management views read order and customer collections for reporting. Plan indexed server pagination and aggregates before a large catalog or high order volume. Use a separate staging project for load tests. Recheck Core Web Vitals with field traffic after launch.
