// Run against the demo Firebase emulators only. No production credentials.
// Exercise Firebase Auth, Firestore and the same-origin store API across two sessions.
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium, expect } from "@playwright/test";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8180";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
const app = initializeApp({ projectId: "demo-velora" });
const db = getFirestore(app);
const server = await createServer({
  configFile: false,
  server: {
    host: "127.0.0.1",
    port: 5198,
    strictPort: true,
    proxy: { "/api/store": "http://127.0.0.1:5199" },
  },
  cacheDir: "node_modules/.vite-emulator",
  plugins: [
    {
      name: "isolated-credentials",
      enforce: "pre",
      transform(source, file) {
        if (!file.endsWith("/firebase.js")) return;
        return source
          .replace(
            /const firebaseConfig = \{[^}]+\};/,
            `const firebaseConfig = { projectId: "demo-velora", apiKey: "demo-only" };`,
          )
          .replace(
            "const signInWithPopup =",
            `import {connectAuthEmulator} from "firebase/auth";
          connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings:true});
          const signInWithPopup =`,
          )
          .replace(
            "const db = getFirestore(app);",
            `import {connectFirestoreEmulator} from "firebase/firestore";
          const db = getFirestore(app);
          connectFirestoreEmulator(db, "127.0.0.1", 8180);`,
          );
      },
    },
  ],
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  channel: process.env.CI || process.env.CHROMIUM_PATH ? undefined : "chrome",
});
const pid = crypto.randomUUID();
async function session(role, dest) {
  const email = crypto.randomUUID() + "@example.test";
  const password = crypto.randomUUID();
  const { uid } = await getAuth(app).createUser({ email, password });
  await db.doc("users/" + uid).set({ name: "Test User", role, email, uid, addresses: [] });
  if (role === "customer") await db.doc("carts/" + uid).set({ items: [{ productId: pid, qty: 1 }] });
  const page = await browser.newPage({ viewport: { width: role === "customer" ? 390 : 1280, height: 820 } });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
  );
  page.setDefaultTimeout(18000);
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 150));
  });
  await page.goto("http://127.0.0.1:5198/login?next=" + encodeURIComponent(dest));
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.click("#login-form button");
  await page.waitForURL("**" + dest);
  return page;
}
try {
  await db
    .doc("settings/store")
    .set({ storeName: "Test", upiId: "test@example", shippingCharge: 99, gstPercent: 18 });
  await db.doc("products/" + pid).set({ title: "Test", slug: pid, stock: 2, price: 800 });
  await server.listen();
  const health = await fetch("http://127.0.0.1:5198/api/store");
  expect(health.status).toBe(200);
  expect((await health.json()).status).toBe("Store API connected");
  const shop = await session("customer", "/checkout");
  const studio = await session("admin", "/admin/payments");
  async function fillAddress() {
    for (const [key, value] of Object.entries({
      phone: "9876543210",
      street: "Test Road",
      city: "Kolkata",
      state: "West Bengal",
      pincode: "700001",
    }))
      await shop.fill("#checkout-form [name=" + key + "]", value);
  }
  await fillAddress();
  await shop.check("#pay-opt-upi");
  await shop.click('[form="checkout-form"]');
  await expect(shop.locator("#upi-qr-canvas canvas")).toBeVisible({ timeout: 30000 });
  const id = new URL(shop.url()).pathname.split("/").pop();
  const uri = new URL(await shop.locator("#upi-deeplink-btn").getAttribute("href"));
  expect(uri.searchParams.get("am")).toBe("1043.00");
  expect(uri.searchParams.get("tr")).toBe(id);
  await shop.setInputFiles("#proof [name=receipt]", "store.jpg");
  await shop.click("#proof button[type=submit]");
  const state = shop.locator("#payment-status");
  await expect(state).toHaveText("Pending Verification", { timeout: 30000 });
  async function reviewScreenshot() {
    const row = studio.locator(".payment-row").filter({ hasText: id });
    await expect(row).toContainText("Pending Verification", { timeout: 15000 });
    await row.locator("[data-edit-prod]").click();
    await expect(studio.locator("#receipt-preview")).toHaveAttribute("src", /^data:image\/webp/, {
      timeout: 30000,
    });
  }
  await reviewScreenshot();
  await studio.click("#reject");
  await studio.fill("#rejection textarea", "Include the full receipt");
  await studio.click("#rejection [type=submit]");
  await expect(studio.locator("dialog")).toBeHidden();
  await expect(state).toHaveText("Rejected", { timeout: 15000 });
  await expect(shop.locator("#upi-qr-canvas")).toHaveCount(0);
  // Exercise the 5 MiB mobile limit with a valid JPEG padded beyond the transport limit.
  const jpeg = await readFile("store.jpg");
  const large = Buffer.concat([jpeg, Buffer.alloc(5 * 1024 * 1024 - jpeg.length)]);
  await shop.setInputFiles("#proof [name=receipt]", {
    name: "mobile.jpg",
    mimeType: "image/jpeg",
    buffer: large,
  });
  const request = shop.waitForRequest("http://127.0.0.1:5198/api/store");
  await shop.click("#proof button[type=submit]");
  const sent = (await request).postDataJSON().data;
  expect(sent.action).toBe("proof");
  expect(sent.id).toBe(id);
  expect(Buffer.byteLength(sent.image, "base64")).toBeLessThanOrEqual(3 * 1024 * 1024);
  await expect(state).toHaveText("Pending Verification", { timeout: 30000 });
  await reviewScreenshot();
  console.log("PASS 5 MiB replacement screenshot resized for Vercel and submitted on the original order");
  await studio.check("#bank-credit");
  await studio.click("#decision [type=submit]");
  await expect(state).toHaveText("Payment Verified", { timeout: 15000 });
  console.log("PASS ₹1,043 QR, authenticated upload, private preview and approval across two live sessions");
  const customer = (await db.doc("orders/" + id).get()).data().userId;
  await db.doc("carts/" + customer).set({ items: [{ productId: pid, qty: 1 }] });
  await shop.goto("http://127.0.0.1:5198/checkout");
  await fillAddress();
  await shop.check("#pay-opt-upi");
  await shop.check("#pay-opt-cod");
  await shop.click('[form="checkout-form"]');
  await expect(state).toHaveText("Unpaid – Cash on Delivery", { timeout: 15000 });
  await expect(shop.locator("#proof, #upi-qr-canvas")).toHaveCount(0);
  const cod = new URL(shop.url()).pathname.split("/").pop();
  await studio.click(".admin-sidebar a[href='/admin/orders']");
  const manage = studio.locator('[data-edit-prod="' + cod + '"]');
  await manage.click();
  await studio.selectOption("#shipment [name=status]", "Delivered");
  await studio.click("#shipment button[type=submit]");
  await expect(studio.locator("dialog")).toBeHidden();
  await manage.click();
  await studio.click("#open-payment");
  await studio.check("#cash-collected");
  await studio.click("#collect button[type=submit]");
  await expect(state).toHaveText("Paid", { timeout: 15000 });
  console.log("PASS COD checkout, admin delivery and real-time customer collection confirmation");
} finally {
  await browser.close();
  await server.close();
  await db.terminate();
}
