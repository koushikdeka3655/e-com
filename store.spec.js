import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

async function openStudioMenu(page) {
  const toggle = page.locator(".studio-nav-toggle");
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
}

async function start(page, width, role = "") {
  await page.setViewportSize({ width, height: 820 });
  await page.addInitScript((value) => {
    if (value) sessionStorage.setItem("role", value);
  }, role);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname === "/firebase.js") {
      return route.fulfill({ path: "firebase.fixture.js", contentType: "text/javascript" });
    }
    return route.continue();
  });
  await page.goto("/");
  await expect(page.locator(".hero")).toBeVisible();
  await expect(page.locator(".product-card").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function fits(page, label) {
  const overflow = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const broken = [];
    if (document.documentElement.scrollWidth > viewport + 1) broken.push("document");
    for (const item of document.querySelectorAll(
      "button, input, select, img, .btn, h1, h2, .brand, canvas",
    )) {
      const box = item.getBoundingClientRect();
      if (!box.width || item.closest(".table-wrap, .pd-thumbs, .admin-sidebar")) continue;
      if (box.x < -1 || box.right > viewport + 1) broken.push(item.outerHTML.slice(0, 80));
    }
    return broken;
  });
  expect(overflow, label).toEqual([]);
}

async function shipping(page) {
  for (const [key, value] of Object.entries({
    fullName: "Test shopper",
    phone: "9876543210",
    street: "Test Road",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  }))
    await page.locator('#checkout-form input[name="' + key + '"]').fill(value);
}

async function checkoutItem(page, upi = true) {
  await page.goto("/product/linen-0");
  await page.locator("[data-buy]").click();
  await shipping(page);
  await page.locator(upi ? "#pay-opt-upi" : "#pay-opt-cod").check();
}

for (const width of [375, 1440]) {
  test("automatic UPI and login email receipt at " + width + "px", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("gateway", "1");
      window.Razorpay = class {
        constructor(options) { this.options = options; }
        open() {
          window.checkoutOptions = this.options;
          if (this.options.order_id === "order_fixture")
            this.options.handler({ razorpay_payment_id: "pay_fixture" });
        }
      };
    });
    await start(page, width, "customer");
    await checkoutItem(page);
    await expect(page.locator("#upi-note")).toContainText("verified automatically");
    await expect(page.locator("#payment-email-note")).toContainText("shopper@example.test");
    await page.locator('[form="checkout-form"]').click();
    await expect(page.locator("#gateway-pay")).toBeVisible();
    await expect(page.locator("#proof,#upi-deeplink-btn")).toHaveCount(0);
    await fits(page, "automatic UPI");
    await page.locator("#gateway-check").click();
    await expect(page.locator("#gateway-message")).toContainText("hasn’t been confirmed");
    await page.locator("#gateway-pay").click();
    await expect(page.locator("#payment-status")).toContainText("Payment Verified");
    await expect(page.locator("#order-details")).toContainText("emailed to shopper@example.test");
    await expect(page.locator("#gateway-pay")).toHaveCount(0);
    await fits(page, "paid");
  });
}

const submitButton = "#proof button[type=submit]";
async function chooseProof(page, file = "portrait.webp") {
  await page.locator("#proof [name=receipt]").setInputFiles(file);
  await expect(page.locator("#proof-preview")).toBeVisible();
}

async function expectPaymentLink(page, total) {
  await expect(page.locator("#upi-qr-canvas canvas")).toHaveAttribute("width", "200");
  const id = new URL(page.url()).pathname.split("/").pop();
  const link = new URL(await page.locator("#upi-deeplink-btn").getAttribute("href"));
  expect(link.protocol).toBe("upi:");
  expect(link.host).toBe("pay");
  expect(Object.fromEntries(link.searchParams)).toMatchObject({
    am: total,
    cu: "INR",
    pa: "test@example",
    pn: "Studio & Co",
    tr: id,
  });
  return id;
}

async function updateOrder(page, id, fields) {
  await page.evaluate(({ id, fields }) => window.updateFixture({ group: "orders", id }, fields), {
    id,
    fields,
  });
}

for (const width of [320, 375, 390, 480, 768, 1024, 1440, 3840]) {
  test("store and checkout fit at " + width + "px", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await start(page, width, "customer");
    await fits(page, "home");
    if (width <= 900) {
      await page.locator("#open-drawer-btn").click();
      await page.getByRole("dialog").getByText("Shop All").click();
      await expect(page.getByRole("dialog")).toBeHidden();
    } else await page.locator(".hero-actions a").first().click();
    await expect(page.locator(".product-card")).toHaveCount(8);
    await fits(page, "shop");
    if (width <= 900) await page.locator("[data-filter]").click();
    await page.locator("#shop-category").selectOption("everyday");
    await page.locator("#shop-max-price").fill("730");
    await page.locator("#shop-search").fill("shirt");
    if (width <= 900) await page.locator("[data-done]").click();
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.locator(".product-title").click();
    await expect(page.locator("#pd-main-img")).toBeVisible();
    await fits(page, "detail");
    await page.locator("[data-variant=M]").click();
    await page.locator("#pd-add-btn").click();
    await expect(page.locator("#cart-badge")).toHaveText("1");
    await page.getByText("View full bag").click();
    await page.getByLabel("Increase quantity").click();
    await expect(page.locator(".quantity span")).toHaveText("2");
    await expect(page.locator(".cart-item strong")).toHaveText("₹1,440");
    await fits(page, "cart");
    await page.getByText("Proceed to Checkout", { exact: false }).click();
    await page.locator("#pay-opt-upi").check();
    await expect(page.locator("#upi-note")).toBeVisible();
    await fits(page, "checkout");
    await page.locator("#pay-opt-cod").check();
    await expect(page.locator("#upi-note")).toBeHidden();
    await shipping(page);
    if (width !== 768) await page.locator("#pay-opt-upi").check();
    await page.locator('[form="checkout-form"]').click();
    await expect(page.getByText("Order placed", { exact: true })).toBeVisible();
    if (width !== 768) {
      await expectPaymentLink(page, "1699.00");
      await chooseProof(page);
      await fits(page, "QR and screenshot");
      await page.locator("[name=utr]").fill("123456789012");
      await page.locator(submitButton).click();
      await expect(page.locator("#payment-status")).toContainText("Pending Verification");
      await expect(page.locator("#proof")).toHaveCount(0);
    } else {
      await expect(page.locator("#payment-status")).toContainText("Unpaid – Cash on Delivery");
      await expect(page.locator("#proof, #upi-qr-panel, [name=utr]")).toHaveCount(0);
    }
    await fits(page, "order");
    const id = new URL(page.url()).pathname.split("/").pop();
    await page.locator("footer").getByText("Track Order").click();
    await page.locator("#track-form input").fill(id);
    await page.locator("#track-form button").click();
    await expect(page.getByText("Order details", { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test("guest bag, login, profile, addresses, logout", async ({ page }) => {
  await start(page, 360);
  await page.locator("[data-quick-add]").first().click();
  await page.locator("#pd-add-btn").click();
  await page.getByText("Proceed to Checkout", { exact: false }).click();
  await page.getByText("Sign In / Register").click();
  await expect(page.locator("#login-form")).toBeVisible();
  await fits(page, "login");
  await page.locator("#login-email").fill("shopper@example.test");
  await page.locator("#login-password").fill("demo-only");
  await page.locator("#login-form button").click();
  await expect(page.locator("#checkout-form")).toBeVisible();
  await expect(page.locator("#cart-badge")).toHaveText("1");
  await page.locator("#bottom a[href='/account']").click();
  await expect(page.locator("#profile-form")).toBeVisible();
  await fits(page, "profile");
  await page.locator("[data-address]").click();
  for (const [k, v] of Object.entries({
    fullName: "Test Shopper",
    phone: "9876543210",
    street: "Test road",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  }))
    await page.locator('#address input[name="' + k + '"]').fill(v);
  await page.locator("#address button").click();
  await expect(page.locator(".panel-box")).toContainText("700001");
  await page.locator("#app [data-logout]").click();
  await expect(page.locator("#cart-badge")).toHaveText("");
});
test("registration, search, wishlist, dark theme, live stock", async ({ page }) => {
  await start(page, 1280);
  await page.locator("[data-theme-toggle]").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator(".tools [data-open=search]").click();
  await page.locator("#search-input").fill("shirt");
  await page.locator("#matches a").first().click();
  await page.locator(".info [data-wish]").click();
  await expect(page.locator("#wishlist-badge")).toHaveText("1");
  await page.evaluate(() => window.updateFixture({ group: "products", id: "p0" }, { stock: 0 }));
  await expect(page.locator("#pd-add-btn")).toBeDisabled();
  await page.locator(".tools [data-open=user]").click();
  await page.locator("#user a[href='/register']").click();
  await page.locator("[name=name]").fill("Test user");
  await page.locator("#login-email").fill("shopper@example.test");
  await page.locator("#login-password").fill("testpassword");
  await page.locator("#register-form button").click();
  await expect(page.locator("#profile-form")).toBeVisible();
  await page.locator(".tools a[href='/wishlist']").click();
  await expect(page.locator(".product-card")).toHaveCount(1);
});
test("mobile admin, protected customer route and product edit", async ({ page }) => {
  await start(page, 320, "admin");
  await expect(page.locator("header a[href*='admin']")).toHaveCount(0);
  await page.locator("#bottom a[href='/account']").click();
  await page.getByRole("link", { name: "Admin Panel" }).click();
  await expect(page.locator(".admin-sidebar")).toBeVisible();
  for (const section of [
    "",
    "/orders",
    "/payments",
    "/customers",
    "/categories",
    "/coupons",
    "/reviews",
    "/content",
    "/settings",
    "/products",
  ]) {
    await page.goto("/#/admin" + section);
    await expect(page.locator(".admin-nav-link.active")).toHaveAttribute("href", "/admin" + section);
    await fits(page, "admin" + section);
  }
  await page.locator("[data-edit-prod]").first().click();
  await expect(page.locator("#prod-form")).toBeVisible();
  await fits(page, "product modal");
  await page.locator("#prod-form input[name=stock]").fill("2");
  await page.locator("#prod-form").getByRole("button", {name:"Save changes"}).click();
  await expect(page.locator("dialog")).toBeHidden();
  await expect(page.locator("tbody tr:first-child td").nth(4)).toHaveText("2");
});
test("mobile admin can cancel or permanently delete a product", async ({ page }) => {
  await start(page, 320, "admin");
  await page.goto("/admin/products");
  const remove = page.locator('button[data-delete-product="p0"]');
  const dialog = page.locator("#overlay");
  const title = "Natural linen shirt in soft ivory";
  const productExists = () =>
    page.evaluate(async () => {
      const { db, doc, getDoc } = await import("/firebase.js");
      return (await getDoc(doc(db, "products", "p0"))).exists();
    });
  await expect(remove).toHaveText("Delete");
  // Check positions before Playwright can scroll the actions into view on click.
  for (const action of [page.locator('[data-edit-prod="p0"]'), page.locator('[data-archive="p0"]'), remove]) {
    await expect(action).toBeVisible();
    expect(
      await action.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
      }),
    ).toBe(true);
  }
  await remove.click();
  await expect(dialog).toContainText(title);
  await fits(page, "delete product confirmation");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(remove).toBeVisible();
  expect(await productExists()).toBe(true);
  await page.evaluate(() =>
    window.updateFixture(
      { group: "carts", id: "test" },
      { items: ["p0", "p1"].map((productId) => ({ productId, qty: 1, variant: "M" })) },
    ),
  );
  await remove.click();
  await dialog.getByRole("button", { name: "Delete product", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(remove).toHaveCount(0);
  await expect(page.locator("#records")).not.toContainText(title);
  await expect(page.locator('button[data-delete-product="p1"]')).toBeVisible();
  expect(await productExists()).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("navigate", { detail: "/cart" })));
  const missing = page.locator(".cart-item").filter({ hasText: /unavailable/i });
  await expect(missing).toBeVisible();
  await expect(page.locator(".cart-layout")).not.toContainText(/NaN|Infinity|undefined/);
  await expect(page.locator('.summary a[href="/checkout"]')).toHaveCount(0);
  await missing.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".cart-item")).toHaveText([/Linen tote 1/]);
  await expect(page.locator(".summary strong")).toContainText("₹1,002");
  await expect(page.locator('.summary a[href="/checkout"]')).toBeVisible();
});
test("admin must review changes before deleting an archived listing", async ({ page }) => {
  await start(page, 1280, "admin");
  await page.goto("/admin/products");
  const remove = page.locator('[data-delete-product="p0"]');
  const confirm = page.locator("#delete-product button[type=submit]");
  await page.locator('[data-archive="p0"]').click();
  await expect(remove).toHaveCount(0);
  await page.locator('[name="archive"]').check();
  await page.locator("#find").fill("linen shirt");
  await remove.click();
  await page.evaluate(() => window.updateFixture({ group: "products", id: "p0" }, { stock: 3 }));
  await confirm.click();
  await expect(page.getByText(/This product changed/)).toBeVisible();
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(page.locator("#delete-product")).toContainText("3 in stock");
  await confirm.click();
  await expect(remove).toHaveCount(0);
  await expect(page.locator('[name="archive"]')).toBeChecked();
  await expect(page.locator("#find")).toHaveValue("linen shirt");
});
test("admin sign-in, account switch and role changes", async ({ page }) => {
  await start(page, 390);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin sign in" })).toBeVisible();
  await page.locator("#login-email").fill("shopper@example.test");
  await page.locator("#login-password").fill("testpassword");
  await page.locator("#login-form button").click();
  await expect(page.getByText("Access restricted")).toBeVisible();
  await page.getByRole("button", { name: "Switch account" }).click();
  await expect(page.locator("#login-form")).toBeVisible();
  await page.evaluate(() => window.updateFixture({ group: "users", id: "test" }, { role: "admin" }));
  await page.locator("#login-email").fill("shopper@example.test");
  await page.locator("#login-password").fill("testpassword");
  await page.locator("#login-form button").click();
  await expect(page.locator(".admin-sidebar")).toBeVisible();
  await page.evaluate(() => window.updateFixture({ group: "users", id: "test" }, { role: "customer" }));
  await expect(page.locator(".admin-sidebar")).toHaveCount(0);
  await expect(page.getByText("Access restricted")).toBeVisible();
  await page.locator("main a[href='/account']").click();
  await expect(page.locator("#profile-form")).toBeVisible();
  await expect(page.locator("a[href='/admin']")).toHaveCount(0);
});
test("fail closed, retry, coupon and access denial", async ({ page }) => {
  await start(page, 390, "customer");
  await page.goto("/admin");
  await expect(page.getByText("Access restricted")).toBeVisible();
  await page.goto("/product/linen-0");
  await page.locator("[data-buy]").click();
  await page.locator("#coupon input").fill("SAVE");
  await page.locator("#coupon button").click();
  await expect(page.locator("[data-remove-code]")).toBeVisible();
  await shipping(page);
  await page.evaluate(() => sessionStorage.setItem("fail", "1"));
  await page.locator('[form="checkout-form"]').click();
  await expect(page.locator(".form-error")).toContainText("Service unavailable");
  await page.evaluate(() => sessionStorage.removeItem("fail"));
  await page.locator('[form="checkout-form"]').click();
  await expect(page.getByText("Order placed", { exact: true })).toBeVisible();
});
test("pagination, layout, filters, guest persistence and legacy links", async ({ page }) => {
  await start(page, 390);
  await page.goto("/#/shop");
  await page.locator("[data-page='1']").click();
  await expect(page.locator(".product-card")).toHaveCount(1);
  await page.locator("[data-layout=list]").click();
  await expect(page.locator(".grid.list")).toBeVisible();
  await page.locator("[data-filter]").click();
  await page.locator("#filter-options select[name=rating]").selectOption("4");
  await page.locator("[data-done]").click();
  await expect(page.getByText("No matches")).toBeVisible();
  await page.locator("#chips [data-clear]").click();
  await expect(page.locator(".product-card")).toHaveCount(8);
  await page.locator("[data-quick]").first().click();
  await page.locator("#pd-add-btn").click();
  await page.getByText("View full bag").click();
  await page.reload();
  await expect(page.locator(".cart-item")).toHaveCount(1);
  await page.getByText("Save for later").click();
  await page.locator("#bottom a[href='/wishlist']").click();
  await expect(page.locator(".product-card")).toHaveCount(1);
  await page.goto("/#/product/linen-0");
  await page.locator("[data-thumb]").last().click();
  await expect(page.locator("#pd-main-img")).toHaveAttribute("src", "/atelier.webp");
  await page.locator("[data-zoom]").click();
  await page.locator(".enlarged").click();
  await expect(page.locator(".zoomed")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#pin input").fill("700001");
  await page.locator("#pin button").click();
  await expect(page.locator("#delivery")).toContainText("Delivery available");
});
test("axe accessibility for storefront", async ({ page }) => {
  await start(page, 1280, "customer");
  const results = [];
  for (const path of ["/", "/shop", "/product/linen-0", "/account", "/track-order"]) {
    if (path !== "/") await page.goto(path);
    await page.waitForSelector("main h1");
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of scan.violations) results.push([path, v.id, v.nodes.slice(0, 3).map((x) => x.target)]);
  }
  expect(results).toEqual([]);
});

test("UPI quote, image checks, failed upload and resubmission without paying twice", async ({ page }) => {
  await start(page, 390, "customer");
  await checkoutItem(page);
  await page.locator("#coupon input").fill("SAVE");
  await page.locator("#coupon button").click();
  await expect(page.locator("[data-remove-code]")).toBeVisible();
  await page.locator("[name=method][value=express]").click();
  // ₹720 item after product discount, less ₹72 coupon, plus ₹117 GST and ₹150 express.
  await expect(page.locator("#order-cost")).toContainText("₹915");
  await page.locator('[form="checkout-form"]').click();
  const id = await expectPaymentLink(page, "915.00");
  await page.locator("#refresh-qr").click();
  await expectPaymentLink(page, "915.00");

  const file = page.locator("#proof [name=receipt]");
  await file.setInputFiles({ name: "receipt.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(page.locator("#proof-error")).toBeVisible();
  await file.setInputFiles({
    name: "big.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 ** 2 + 1),
  });
  await expect(page.locator("#proof-error")).toContainText(/5\s?MB/i);
  await expect(page.locator("#proof-preview")).toBeHidden();
  await chooseProof(page, "store.jpg");
  await page.locator("#remove-proof").click();
  await expect(page.locator("#proof-preview")).toBeHidden();
  await expect(file).toHaveValue("");
  await chooseProof(page);
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.locator("#replace-proof").click(),
  ]);
  await picker.setFiles("store.jpg");
  await expect(file).toHaveValue(/store\.jpg$/);
  await expect(page.locator("#proof-preview")).toBeVisible();

  await page.locator("#proof [name=utr]").fill("invalid");
  await page.locator(submitButton).click();
  await expect(page.locator("#proof .form-error")).toContainText("letters or digits");
  await page.locator("#proof [name=utr]").clear();
  await page.evaluate(() => sessionStorage.setItem("fail", "1"));
  await page.locator(submitButton).click();
  await expect(page.locator("#proof")).toContainText("Service unavailable");
  await expect(page.locator("#payment-status")).toContainText("Awaiting payment");
  await page.evaluate(() => {
    sessionStorage.removeItem("fail");
    sessionStorage.setItem("holdProof", "1");
  });
  await page.locator(submitButton).click();
  await expect(page.locator("#proof-progress")).toBeVisible();
  await expect(page.locator(submitButton)).toBeDisabled();
  await page.evaluate(() => {
    sessionStorage.removeItem("holdProof");
    window.resumeProof();
  });
  await expect(page.locator("#payment-status")).toContainText("Pending Verification");
  await expect(page.locator("main")).toContainText("Screenshot submitted");
  await page.locator("#receipt").click();
  await expect(page.locator("dialog img")).toHaveAttribute("src", /^data:image\/jpeg/);
  await page.keyboard.press("Escape");

  const reason = "Please include the complete transaction ID.";
  await updateOrder(page, id, { paymentStatus: "Rejected", rejectionReason: reason });
  await expect(page.locator("#rejection-reason")).toContainText(reason);
  await expect(page.locator("#upi-qr-canvas, #upi-deeplink-btn")).toHaveCount(0);
  await chooseProof(page, {
    name: "proof.png",
    mimeType: "image/png",
    buffer: await page.screenshot({ type: "png" }),
  });
  await page.locator(submitButton).click();
  await expect(page.locator("#payment-status")).toContainText("Pending Verification");
  await expect(page.locator("#rejection-reason")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp("/order/" + id));

  await page.locator("main a[href='/orders']").click();
  await expect(page.locator("#orders-list")).toContainText("Pending Verification");
  await updateOrder(page, id, { paymentStatus: "Payment Verified", status: "Processing" });
  await expect(page.locator("#orders-list")).toContainText("Payment Verified");
  await page.locator("#bottom a[href='/account']").click();
  await expect(page.locator("#recent-orders")).toContainText("Payment Verified");
  await updateOrder(page, id, { status: "Shipped" });
  await expect(page.locator("#recent-orders")).toContainText("Shipped");
});

for (const width of [320, 1280]) {
  test("admin payment proof review and re-upload at " + width + "px", async ({ page }) => {
    await start(page, width, "admin");
    await checkoutItem(page);
    await page.locator('[form="checkout-form"]').click();
    const id = await expectPaymentLink(page, "949.00");
    await chooseProof(page);
    await page.locator("#proof [name=utr]").fill("123456789012");
    await page.locator(submitButton).click();
    await expect(page.locator("#payment-status")).toContainText("Pending Verification");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("navigate", { detail: "/admin" })));
    await expect(page.locator(".metrics strong").first()).toHaveText("₹0");
    const payments = page.getByRole("link", { name: "Payment Verification" });
    await openStudioMenu(page);
    await payments.click();
    const open = page.locator('[data-edit-prod="' + id + '"]');
    await expect(open).toBeVisible();
    await fits(page, "payment queue");
    await open.click();
    const dialog = page.getByRole("dialog");
    for (const value of [id, "Test shopper", "9876543210", "shopper@example.test", "₹949", "123456789012"])
      await expect(dialog).toContainText(value);
    await expect(page.locator("#receipt-preview")).toHaveAttribute("src", /^data:image\/webp/);
    await fits(page, "review payment");
    await page.locator("#receipt-zoom").click();
    await expect(page.locator("#receipt-zoom")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#receipt-zoom").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#receipt-download").click(),
    ]);
    expect(await download.failure()).toBeNull();
    await dialog.getByRole("button", { name: "Reject Payment" }).click();
    const reason = dialog.locator("[name=reason]");
    await expect(reason).toBeVisible();
    await dialog.getByRole("button", { name: "Request re-upload" }).click();
    await expect(dialog).toBeVisible();
    await reason.fill("Missing transaction details.");
    await dialog.getByRole("button", { name: "Request re-upload" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("#records")).toContainText("Rejected");
    await page.goBack();
    await page.goBack();
    await expect(page.locator("#rejection-reason")).toContainText("Missing transaction details.");
    await chooseProof(page, "store.jpg");
    await page.locator(submitButton).click();
    await expect(page.locator("#payment-status")).toContainText("Pending Verification");
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("navigate", { detail: "/admin/payments" })),
    );
    await open.click();
    await expect(page.locator("#receipt-preview")).toHaveAttribute("src", /^data:image\/jpeg/);
    await dialog.getByRole("button", { name: "Approve Payment" }).click();
    await expect(dialog).toBeVisible();
    await page.locator("#bank-credit").check();
    await dialog.getByRole("button", { name: "Approve Payment" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("#records")).toContainText("Payment Verified");
    await openStudioMenu(page);
    await page.locator(".admin-sidebar a[href='/admin']").click();
    await expect(page.locator(".metrics strong").first()).toHaveText("₹949");
  });
}

test("COD revenue requires explicit collection after delivery", async ({ page }) => {
  await start(page, 768, "admin");
  await checkoutItem(page, false);
  await page.locator('[form="checkout-form"]').click();
  await expect(page.locator("#payment-status")).toContainText("Unpaid – Cash on Delivery");
  const id = new URL(page.url()).pathname.split("/").pop();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("navigate", { detail: "/admin/orders" })));
  const manage = page.locator('[data-edit-prod="' + id + '"]');
  await manage.click();
  await expect(page.locator("#cash-collected, #bank-credit, #receipt-preview")).toHaveCount(0);
  for (const status of ["Confirmed","Processing","Packed","Shipped","Out for delivery","Delivered"]) {
    await page.locator("#shipment [name=status]").selectOption(status);
    await page.locator("#shipment button[type=submit]").click();
    await expect(page.locator("dialog")).toBeHidden();
    if(status!=="Delivered") await manage.click();
  }
  await openStudioMenu(page);
  await page.locator(".admin-sidebar a[href='/admin']").click();
  await expect(page.locator(".metrics strong").first()).toHaveText("₹0");
  await openStudioMenu(page);
  await page.locator(".admin-sidebar a[href='/admin/orders']").click();
  await manage.click();
  await page.locator("#open-payment").click();
  await page.locator("#cash-collected").check();
  await page.getByRole("button", { name: "Mark as collected" }).click();
  await expect(page.locator("dialog")).toBeHidden();
  await expect(page.locator("#records")).toContainText("Paid");
  await openStudioMenu(page);
  await page.locator(".admin-sidebar a[href='/admin']").click();
  await expect(page.locator(".metrics strong").first()).toHaveText("₹949");
});

test("checkout blocks unavailable API and retries without losing address", async ({ page }) => {
  await start(page, 390, "customer");
  await page.evaluate(() => sessionStorage.setItem("checkout-offline", "1"));
  await page.goto("/product/linen-0");
  await page.locator("[data-buy]").click();
  await shipping(page);
  await expect(page.locator("#checkout-readiness")).toContainText("FIREBASE_CONFIG");
  await expect(page.locator('[form="checkout-form"]')).toBeDisabled();
  await page.evaluate(() => sessionStorage.removeItem("checkout-offline"));
  await page.locator("#retry-checkout").click();
  await expect(page.locator('[form="checkout-form"]')).toBeEnabled();
  await expect(page.locator('#checkout-form [name="street"]')).toHaveValue("Test Road");
});

test("UPI QR falls back to SVG when canvas is unavailable", async ({ page }) => {
  await start(page, 390, "customer");
  await checkoutItem(page);
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.locator('[form="checkout-form"]').click();
  await expect(page.locator("#upi-qr-canvas img")).toBeVisible();
  await expect(page.locator("#upi-deeplink-btn")).toHaveAttribute("href", /^upi:\/\/pay\?/);
});

test("admin can reset the storefront while keeping store settings and restoring listings", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin/reset");
  await page.locator("#reset-website-open").click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.locator("#reset-website-open").click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset website" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/products"]').click();
  await expect(page.locator("#records")).toContainText("No records");
  await page.locator('[name="archive"]').check();
  await expect(page.locator("#records")).toContainText("Natural linen shirt");
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/categories"]').click();
  await page.locator('[name="archive"]').check();
  await expect(page.locator("#records")).toContainText("Everyday");
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/settings"]').click();
  await expect(page.locator('[name="upiId"]')).toHaveValue("test@example");
});

test("admin can delete an order from beside its ID after confirmation", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin/orders");
  await expect(page.locator("#records")).toBeVisible();
  await page.evaluate(() => window.updateFixture({ group: "orders", id: "order-test" }, {
    userId: "test", userEmail: "shopper@example.test", status: "Pending", paymentMethod: "COD",
    paymentStatus: "Unpaid – Cash on Delivery", totalAmount: 500, items: [{ productId: "p0", qty: 1 }],
  }));
  const row = page.locator("tr").filter({ hasText: "order-test" });
  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("No refund is issued");
  await page.getByRole("dialog").getByRole("button", { name: "Delete order" }).click();
  await expect(row).toHaveCount(0);
});

test("recent orders also offer deletion beside the ID", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin");
  await expect(page.locator("#overview")).toBeVisible();
  await page.evaluate(() => window.updateFixture({ group: "orders", id: "recent-test" }, {
    userId: "test", status: "Cancelled", paymentMethod: "COD", paymentStatus: "Unpaid – Cash on Delivery", totalAmount: 500,
  }));
  await page.locator("#overview [data-delete-order='recent-test']").click();
  await expect(page.getByRole("dialog")).toContainText("Stock will not be changed");
  await page.getByRole("dialog").getByRole("button", { name: "Delete order" }).click();
  await expect(page.locator("#overview [data-delete-order='recent-test']")).toHaveCount(0);
});

test("admin rejects ad links and accepts direct product images", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin/products");
  await page.locator('[data-edit-prod="p0"]').click();
  const form = page.locator("#prod-form");
  await form.locator('[name="urls"]').fill("https://www.google.com/aclk?adurl=example");
  await form.getByRole('button',{name:'Save changes'}).click();
  await expect(form.getByRole("alert")).toContainText("direct image link");
  await page.route("https://images.example.test/kurta.jpg", (route) =>
    route.fulfill({ path: "portrait.webp", contentType: "image/webp" }),
  );
  await form.locator('[name="urls"]').fill("https://images.example.test/kurta.jpg");
  await form.getByRole('button',{name:'Save changes'}).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("editorial slides and collection colour and size filters", async ({ page }) => {
  await start(page, 1440);
  await expect(page.locator(".hero h1")).toHaveText("Elegance in Every Detail.");
  await page.getByRole("button", { name: "Campaign slide" }).click();
  await expect(page.locator(".hero h1")).toHaveText("A Study in Style.");
  await page.getByRole("button", { name: "Collection slide" }).click();
  await page.evaluate(() => window.updateFixture({ group: "products", id: "p0" }, {
    colors: ["Ivory"], sizes: ["Medium"], sizeGuide: "Measure your chest before choosing.",
  }));
  await page.locator(".hero-actions a").first().click();
  await page.locator('[name="color"]').selectOption("Ivory");
  await page.locator('[name="size"]').selectOption("Medium");
  await expect(page.locator(".product-card")).toHaveCount(1);
  await page.locator(".product-title").click();
  await page.getByRole("button", { name: "Size guide" }).click();
  await expect(page.getByRole("dialog")).toContainText("Measure your chest");
});

test("admin can view and search VELORA Letters subscribers", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin");
  await expect(page.locator(".admin-sidebar")).toBeVisible();
  await page.evaluate(() => {
    window.updateFixture({ group: "subscribers", id: "one" }, { email: "reader@example.com", createdAt: { seconds: 1700000000 } });
    window.updateFixture({ group: "subscribers", id: "two" }, { email: "other@example.com", createdAt: { seconds: 1700000001 } });
  });
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/newsletter"]').click();
  await expect(page.locator("#letter-records")).toContainText("reader@example.com");
  await page.locator("#letter-search").fill("other@");
  await expect(page.locator("#letter-records")).toContainText("other@example.com");
  await expect(page.locator("#letter-records")).not.toContainText("reader@example.com");
});

test("admin can prepare and save an offer while sending is disconnected", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin/campaigns");
  await expect(page.locator("#campaign-config")).toContainText("Gmail not connected");
  await expect(page.locator("#send-letter")).toBeDisabled();
  await page.locator('[name="title"]').fill("Winter offer");
  await page.locator('[name="details"]').fill("10% off selected pieces until Friday.");
  await page.locator("#generate-letter").click();
  await expect(page.locator('[name="subject"]')).toHaveValue("VELORA · Winter offer");
  await page.locator("#preview-letter").click();
  await expect(page.getByRole("dialog")).toContainText("10% off selected pieces");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.locator("#save-letter").click();
  await expect(page.locator("#campaign-message")).toContainText("Draft saved");
  await expect(page.locator("#campaign-list option")).toHaveCount(2);
});

test("admin can connect and disconnect Gmail without exposing its password", async ({ page }) => {
  await start(page, 390, "admin");
  await page.goto("/admin/campaigns");
  await page.locator("#gmail-settings summary").click();
  await page.locator('#gmail-form [name="user"]').fill("owner@gmail.com");
  await page.locator('#gmail-form [name="password"]').fill("abcdefghijklmnop");
  await page.locator('#gmail-form [type="submit"]').click();
  await expect(page.locator("#campaign-config")).toContainText("Gmail connected · owner@gmail.com");
  await expect(page.locator('#gmail-form [name="password"]')).toHaveValue("");
  await expect(page.locator("#send-letter")).toBeEnabled();
  await page.locator("#gmail-settings summary").click();
  await page.locator("#disconnect-gmail").click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.locator("#campaign-config")).toContainText("Gmail not connected");
  await expect(page.locator("#send-letter")).toBeDisabled();
});

test("super admin can open access management and audit on mobile", async ({page}) => {
  page.on("dialog",dialog=>dialog.accept());
  await start(page,320,"super_admin");
  await page.goto("/admin/admins");
  await expect(page.getByRole("heading",{name:"Admin accounts"})).toBeVisible();
  await page.getByRole("button",{name:"Add administrator"}).click();
  await expect(page.getByRole("dialog")).toContainText("Permissions");
  await page.getByRole("dialog").locator('[name="email"]').fill("staff@example.test");
  await page.getByRole("dialog").getByRole("button",{name:"Save access"}).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/audit"]').click();
  await expect(page.getByRole("heading",{name:"Audit log"})).toBeVisible();
});

test("restricted admin cannot open other sections", async ({page}) => {
  await start(page,390,"admin");
  await page.evaluate(()=>window.updateFixture({group:"users",id:"test"},{permissions:["products"]}));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("navigate",{detail:"/admin"})));
  await expect(page.locator(".admin-sidebar a.active")).toHaveAttribute("href","/admin/products");
  await expect(page.locator('.admin-sidebar a[href="/admin/orders"]')).toHaveCount(0);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("navigate",{detail:"/admin/admins"})));
  await expect(page.getByText("Your account does not have permission to view this page.")).toBeVisible();
});

test("Super Admin has unified store navigation on desktop and mobile", async ({page}) => {
  await start(page, 390, "super_admin");
  await page.goto("/admin");
  await expect(page.getByRole("heading", {name:"Super Admin Overview"})).toBeVisible();
  await openStudioMenu(page);
  await expect(page.locator('.admin-sidebar a[href="/admin/store/products"]')).toBeVisible();
  await page.locator('.admin-sidebar a[href="/admin/store/products"]').click();
  await expect(page.getByRole("heading", {name:"Products",exact:true})).toBeVisible();
  await openStudioMenu(page);
  await page.locator('.admin-sidebar a[href="/admin/store/inventory"]').click();
  await expect(page.getByRole("heading", {name:"Inventory",exact:true})).toBeVisible();
  await page.setViewportSize({width:1280,height:820});
  await page.locator('.admin-sidebar a[href="/admin"]').click();
  await expect(page.getByRole("heading", {name:"Super Admin Overview"})).toBeVisible();
  await fits(page, "Super Admin navigation");
});

test("Super Admin can validate a Firestore rules draft on mobile", async ({page}) => {
  await start(page,390,"super_admin");
  await page.goto("/admin/firebase-rules");
  await expect(page.locator("#rules-source")).toHaveValue(/rules_version/);
  await expect(page.locator("#publish-rules")).toBeDisabled();
  await page.locator("#validate-rules").click();
  await expect(page.locator("#rules-result")).toContainText("Validation passed");
  await expect(page.locator("#publish-rules")).toBeEnabled();
  await page.locator("#rules-source").fill("changed draft");
  await expect(page.locator("#publish-rules")).toBeDisabled();
  await fits(page,"Firebase Rules editor");
});
