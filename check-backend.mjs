// Readiness check only. Never creates an order, requests a QR or takes payment.
const origin = process.argv.includes("--emulator")
  ? "http://127.0.0.1:5199"
  : process.env.SITE_URL || "https://e-com-tau-beige.vercel.app";
const response = await fetch(new URL("/api/store", origin), {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ data: { action: "quote" } }),
  signal: AbortSignal.timeout(40000),
});
const result = await response.json().catch(() => null);
if (response.status !== 401 || result?.error?.status !== "UNAUTHENTICATED") {
  const code = result?.error?.status || response.headers.get("x-vercel-error") || response.status;
  const help = {
    FIREBASE_CONFIG: "Check FIREBASE_SERVICE_ACCOUNT in Vercel Production, then redeploy.",
    FIRESTORE_ACCESS: "Check Firestore access and the settings/store document.",
    API_STARTUP: "Check the server dependency logs and redeploy without the build cache.",
    FUNCTION_INVOCATION_FAILED: "Check the Vercel runtime logs for /api/store.",
  };
  throw Error("Store API check failed (" + code + "). " + (help[code] || "Check the API deployment."));
}
console.log("API is reachable and rejects anonymous checkout. No order created.");
