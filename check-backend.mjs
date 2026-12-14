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
if (response.status !== 401 || result?.error?.status !== "UNAUTHENTICATED")
  throw Error(
    response.status === 503
      ? "Set FIREBASE_SERVICE_ACCOUNT in Vercel and redeploy."
      : "Check Vercel API deployment, HTTP " + response.status,
  );
console.log("API is reachable and rejects anonymous checkout. No order created.");
