"use strict";

// Minimal Vercel entry point. Start the HTTP handler before loading any SDK
// or native code so cold-start failures return a safe, actionable error.
module.exports = async function store(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const { default: handle, rulesExpiryHandler, razorpayWebhook } = await import("./functions.mjs");
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/razorpay-webhook" || url.searchParams.get("razorpayWebhook") === "1")
      return await razorpayWebhook(req, res);
    if (url.pathname === "/api/rules-expiry-check" || url.searchParams.get("rulesExpiry") === "1")
      return await rulesExpiryHandler(req, res);
    return await handle(req, res);
  } catch (error) {
    // No environment variables, request data or credentials in the log.
    console.error("Store API startup failed", error.code || error.name);
    if (res.headersSent) return res.end();
    res.statusCode = 503;
    res.end(
      JSON.stringify({
        error: { status: "API_STARTUP", message: "Store API could not start. Check the server deployment." },
      }),
    );
  }
};
