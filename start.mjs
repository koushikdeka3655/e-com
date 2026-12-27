// Optional deployment on a Node host. Only dist is public.
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import sirv from "sirv";
import store, { rulesExpiryHandler, razorpayWebhook } from "./functions.mjs";

if (!existsSync("dist/index.html")) throw Error("Run npm run build first.");
const serve = sirv("dist", { single: true, etag: true });
createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(),microphone=(),geolocation=()");
  if (req.url.split("?")[0] === "/api/store") return store(req, res);
  if (req.url.split("?")[0] === "/api/razorpay-webhook") return razorpayWebhook(req, res);
  if (req.url.split("?")[0] === "/api/rules-expiry-check") return rulesExpiryHandler(req, res);
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end();
  }
  return serve(req, res);
}).listen(Number(process.env.PORT || 3000));
