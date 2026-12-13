# VELORA

[Vellor11 Blogspot store](https://vellor11.blogspot.com/) ka mobile-responsive Vite version. Is project mein storefront, account, cart, checkout, order tracking aur admin dashboard hain. Ye original Firebase project se connect hota hai. Local preview se submit kiya hua data bhi usi project mein ja sakta hai.

## GitHub aur Vercel

1. GitHub par empty repository banayein. **Upload files** kholkar `ecom` ke andar ki saari files ek saath select karein aur **Commit changes** karein. `index.html`, `package.json`, `app.js`, `store.jpg` aur `vercel.json` sab ek hi level par rahenge. ZIP ya alag folders ki zarurat nahi hai.
2. [Vercel New Project](https://vercel.com/new) mein us repository ko import karein. Root directory project ki root hi rakhein. `vercel.json` mein Vite, `npm run build` aur `dist` configure hain. **Deploy** select karein.
3. Google Sign-In ke liye [Firebase Console](https://console.firebase.google.com/) mein existing project kholein. **Authentication → Settings → Authorized domains** mein apna exact Vercel hostname add karein, jaise `your-store.vercel.app`. Is field mein `https://` ya path na likhein. Custom domain ke liye uska hostname bhi add karein.
4. Admin account se `/#/admin/settings` mein shipping, tax, promo, coupon aur merchant UPI ID verify karein. `/#/admin/products` se categories aur products manage karein. Empty catalog mein launch message dikhega.
5. Live orders lene se pehle test account par sign-in, cart, delivery charge aur order tracking check karein. Firestore rules mein admin permissions, customer records, receipts, prices aur stock updates ki access verify karein. Ye repo Firebase rules ya admin roles ko change nahi karta.

## Local preview

GitHub upload ke liye ye step optional hai. Local preview ke liye files ki alag copy mein Node.js 24 aur npm ke saath commands chalayein. Isse us copy mein `node_modules` aur production build par `dist` folders banenge. Windows PowerShell mein zarurat ho to `npm` ki jagah `npm.cmd` use karein.

```sh
npm ci
npm run dev
```

Terminal mein diya gaya local URL kholein. Google Sign-In locally use karne ke liye Firebase mein `localhost` authorize karein.

```sh
npm run build
npm run preview
```

## Configuration

- `firebase.js` mein existing [Firebase web configuration](https://firebase.google.com/docs/projects/api-keys) hai. Naya Firebase project use karne par ise replace karein. Private keys ya service-account JSON ko repository mein na rakhein.
- Firestore ke `settings/store` document mein `upiId` ko priority milti hai. Optional fallback ke liye Vercel mein `VITE_MERCHANT_UPI_ID` set karke redeploy karein. Local use ke liye `.env.example` se `.env.local` banayein. Ye address customers ko dikhega. Dono blank hone par sirf COD available rahega.
- UPI QR browser mein generate hota hai. Receipt aur uploaded photos compress hokar unke Firestore documents mein save hote hain. Multiple large product photos ke liye hosted HTTPS image URLs use karein. Purani ImgBB upload key is project mein use nahi hoti.
- `store.jpg` original storefront ki [banner photo](https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1400&q=82) hai. Custom banner aur store text admin settings se change ho sakte hain.

## Automated checks

`npm test` installed Chrome mein Playwright tests chalata hai. Test data local hai aur live orders ya payments create nahi hote. Tests 320, 360, 390, 768, 1024 aur 1440 px par browsing, filters, guest cart, sign-in, checkout, UPI QR aur admin layout cover karte hain.
