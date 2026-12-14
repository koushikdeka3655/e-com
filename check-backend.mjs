// Non-mutating deployment check. Quote cannot run without authentication.
const origin = new URL(process.env.SITE_URL || "https://e-com-tau-beige.vercel.app").origin;
const url = process.argv.includes("--emulator")
  ? "http://127.0.0.1:5001/demo-velora/asia-south1/storeAction"
  : "https://asia-south1-e-com-198fb.cloudfunctions.net/storeAction";
const cors = await fetch(url, {
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type",
  },
  signal: AbortSignal.timeout(20000),
});
const allowed = cors.headers.get("access-control-allow-origin");
if (!cors.ok || ![origin, "*"].includes(allowed)) {
  throw Error(
    `Checkout preflight failed (HTTP ${cors.status}). Confirm storeAction is deployed in asia-south1 and allows browser requests from ${origin}.`,
  );
}
const response = await fetch(url, {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: JSON.stringify({ data: { action: "quote" } }),
  signal: AbortSignal.timeout(40000),
});
if (response.status !== 401 || (await response.json()).error?.status !== "UNAUTHENTICATED")
  throw Error(
    `Unexpected callable response (HTTP ${response.status}). Check the deployed function and its authentication settings.`,
  );
console.log("Checkout preflight and authentication check passed. No orders created.");
