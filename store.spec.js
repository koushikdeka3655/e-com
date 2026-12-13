import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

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
    for (const item of document.querySelectorAll("button, input, select, img, .btn, h1, h2, .brand, canvas")) {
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
for (const width of [320, 390, 768, 1024, 1440, 3840]) {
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
      await expect(page.locator("#upi-qr-canvas canvas")).toHaveAttribute("width", "200");
      await expect(page.locator("#upi-deeplink-btn")).toHaveAttribute("href", /am=1699.00/);
      await page.locator("[name=utr]").fill("123456789012");
      await page.locator("#proof button").click();
      await expect(page.getByText(/Pending Verification/)).toBeVisible();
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
  await page.locator("#prod-form button[type=submit]").click();
  await expect(page.locator("dialog")).toBeHidden();
  await expect(page.locator("tbody tr:first-child td").nth(3)).toHaveText("2");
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
