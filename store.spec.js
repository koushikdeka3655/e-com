import { test, expect } from "@playwright/test";

async function start(page, width, role = "") {
  await page.setViewportSize({ width, height: 820 });
  await page.addInitScript(value => {
    if (value) sessionStorage.setItem("role", value);
  }, role);
  await page.route("**/*", route => {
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
      if (box.x < -1 || box.right > viewport + 1) broken.push(item.outerHTML.slice(0,80));
    }
    return broken;
  });
  expect(overflow, label).toEqual([]);
}

for (const width of [320, 390, 768, 1024, 1440]) {
  test("store and checkout fit at " + width + "px", async ({page}) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await start(page, width, "customer");
    await fits(page, "home");
    if (width < 901) {
      await page.locator("#open-drawer-btn").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").getByText("Shop All").click();
      await expect(page.getByRole("dialog")).toBeHidden();
    } else {
      await page.locator(".hero-actions a").first().click();
    }
    await expect(page.locator(".product-card")).toHaveCount(8);
    await fits(page, "shop");
    const filters = page.locator("#filter-options");
    if (!(await filters.evaluate(el => el.open))) await filters.locator("summary").click();
    await page.locator("#shop-category").selectOption("everyday");
    await page.locator("#shop-max-price").fill("730");
    await page.locator("#shop-search").fill("shirt");
    await page.locator("#shop-search").press("Enter");
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.locator(".product-title").click();
    await expect(page.locator("#pd-main-img")).toBeVisible();
    await fits(page, "detail");
    await page.locator("[data-variant=M]").click();
    await page.locator("#pd-add-btn").click();
    await expect(page.locator("#cart-badge")).toHaveText("1");
    await page.getByRole("link", { name: "Cart", exact: true }).click();
    await page.getByLabel("Increase quantity").click();
    await expect(page.locator(".quantity span")).toHaveText("2");
    await expect(page.locator(".cart-item strong")).toHaveText("₹1,440");
    await fits(page, "cart");
    await page.getByText("Proceed to Checkout", { exact: false }).click();
    await page.locator("#pay-opt-upi").check();
    await expect(page.locator("#upi-qr-canvas canvas")).toHaveAttribute("width", "200");
    await expect(page.locator("#upi-deeplink-btn")).toHaveAttribute("href", /am=1699.00/);
    await fits(page, "UPI checkout");
    await page.locator("#pay-opt-cod").check();
    await expect(page.locator("#upi-qr-panel")).toBeHidden();
    await fits(page, "COD checkout");
    expect(errors).toEqual([]);
  });
}

test("mobile guest cart and account screens", async ({page}) => {
  await start(page, 360);
  await page.locator("[data-quick-add]").first().click();
  await page.getByRole("link", { name: "Cart", exact: true }).click();
  await page.getByText("Proceed to Checkout", { exact: false }).click();
  await page.getByText("Sign In / Register").click();
  await expect(page.locator("#login-form")).toBeVisible();
  await fits(page, "login");
  await page.locator("#login-email").fill("shopper@example.test");
  await page.locator("#login-password").fill("demo-only");
  await page.locator("#login-form button").click();
  await expect(page.locator("#cart-badge")).toHaveText("1");
  await page.getByRole("link", { name: "My Account", exact: true }).first().click();
  await expect(page.locator("#profile-form")).toBeVisible();
  await fits(page, "account");
  await page.locator("footer").getByText("Track Order").click();
  await expect(page.locator("#track-form")).toBeVisible();
  await fits(page, "tracking");
});

test("mobile admin screens fit and product form opens", async ({page}) => {
  await start(page, 320, "admin");
  await expect(page.locator("#mobile-admin-link")).toHaveCSS("display", "block");
  for (const section of ["", "/orders", "/customers", "/settings", "/products"]) {
    await page.goto("/#/admin" + section);
    await expect(page.locator(".admin-nav-link.active")).toHaveAttribute("href", "#/admin" + section);
    await fits(page, "admin" + section);
  }
  await page.locator("[data-edit-prod]").first().click();
  await expect(page.locator("#prod-form")).toBeVisible();
  await fits(page, "product modal");
});
