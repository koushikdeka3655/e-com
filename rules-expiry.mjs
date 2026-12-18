import { createHash, createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { readSender, deliverSystemMail } from "./newsletter.mjs";

const DAY = 86400000;
const API = "https://firebaserules.googleapis.com/v1/";
const RELEASE = "projects/e-com-198fb/releases/cloud.firestore";
const RULESET = /^projects\/e-com-198fb\/rulesets\/[A-Za-z0-9_-]+$/;

// Firestore rules do not expire by themselves. Detect explicit date cutoffs
// in direct comparisons, including the reversed comparison.
export function ruleDateCutoffs(source) {
  if (typeof source !== "string" || Buffer.byteLength(source) > 128000) throw Error("Invalid rules source");
  const clean = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, " ");
  const patterns = [
    /\brequest\s*\.\s*time\s*<=?\s*timestamp\s*\.\s*date\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*\)/g,
    /\btimestamp\s*\.\s*date\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*\)\s*>=?\s*request\s*\.\s*time\b/g,
  ];
  const dates = new Set();
  for (const pattern of patterns) {
    for (const [, y, m, d] of clean.matchAll(pattern)) {
      const year = Number(y), month = Number(m), day = Number(d);
      if (year < 1970) continue;
      const value = Date.UTC(year, month - 1, day), date = new Date(value);
      if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day)
        dates.add(value);
    }
  }
  return [...dates].sort((a, b) => a - b);
}

export function validCronAuthorization(header, secret) {
  if (typeof secret !== "string" || secret.length < 32 || typeof header !== "string") return false;
  const digest = value => createHmac("sha256", secret).update(value).digest();
  return timingSafeEqual(digest(header), digest("Bearer " + secret));
}

async function liveRules(credential, fetcher) {
  if (!credential) throw Error("Rules credential unavailable");
  const token = (await credential.getAccessToken()).access_token;
  if (!token) throw Error("Rules access token unavailable");
  const get = async path => {
    const response = await fetcher(API + path, {
      headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(18000),
    });
    if (!response.ok) throw Error("Rules API unavailable");
    return response.json();
  };
  const release = await get(RELEASE);
  if (!RULESET.test(release.rulesetName || "")) throw Error("Invalid rules release");
  const ruleset = await get(release.rulesetName);
  if (!Array.isArray(ruleset.source?.files) || ruleset.source.files.length !== 1)
    throw Error("Invalid rules source");
  return ruleset.source.files[0].content;
}

export async function checkRulesExpiry({
  db, ref, stamp, auth, credential, secret, now = Date.now(), fetcher = fetch,
  senderReader = readSender, sendMail = deliverSystemMail,
}) {
  const source = await liveRules(credential, fetcher);
  const due = ruleDateCutoffs(source).filter(time => time > now && time - now <= 3 * DAY);
  if (!due.length) return { checked: true, due: 0, sent: 0 };

  const profiles = (await db.collection("users").where("role", "==", "super_admin").get()).docs
    .filter(doc => !doc.data().archived);
  if (!profiles.length) throw Error("No active super administrator");
  const recipients = [];
  for (let i = 0; i < profiles.length; i += 100) {
    const result = await auth.getUsers(profiles.slice(i, i + 100).map(doc => ({ uid: doc.id })));
    for (const user of result.users) {
      if (!user.disabled && user.emailVerified && typeof user.email === "string" &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) && user.email.length <= 254)
        recipients.push(user);
    }
  }
  if (!recipients.length) throw Error("No verified super administrator email");
  const config = await senderReader(ref, secret);
  if (!config) throw Error("Email sender not configured");
  let sent = 0, failed = false;
  for (const cutoff of due) {
    for (const user of recipients) {
      const id = createHash("sha256").update(cutoff + ":" + user.uid).digest("hex");
      const record = ref("_rulesExpiryAlerts", id), claim = randomUUID();
      const acquired = await db.runTransaction(async tx => {
        const old = (await tx.get(record)).data();
        if (old?.state === "sent" || (old?.state === "sending" && old.until > now) || (old?.attempts || 0) >= 3)
          return false;
        tx.set(record, { state: "sending", claim, until: now + 10 * 60000,
          attempts: (old?.attempts || 0) + 1, cutoff, uid: user.uid, updatedAt: stamp() });
        return true;
      });
      if (!acquired) continue;
      const days = Math.ceil((cutoff - now) / DAY), date = new Date(cutoff).toISOString();
      const letter = {
        subject: "VELORA: Your Firebase rule is set to expire in " + days + (days === 1 ? " day" : " days"),
        body: "Your Firebase Firestore rules contain a time limit in " + days +
          (days === 1 ? " day." : " days.") + "\n\nCutoff: " + date +
          " (UTC)\n\nReview the affected conditions in Super Admin → Firebase Rules: " +
          "https://e-com-tau-beige.vercel.app/admin\n\nThis is an automatic VELORA security alert.",
      };
      try {
        await sendMail(user.email, letter, config);
        await db.runTransaction(async tx => {
          if ((await tx.get(record)).data()?.claim === claim)
            tx.set(record, { state: "sent", updatedAt: stamp() }, { merge: true });
        });
        sent++;
      } catch {
        failed = true;
        await db.runTransaction(async tx => {
          if ((await tx.get(record)).data()?.claim === claim)
            tx.set(record, { state: "failed", updatedAt: stamp() }, { merge: true });
        });
      }
    }
  }
  if (failed) throw Error("One or more alert deliveries failed");
  return { checked: true, due: due.length, sent };
}
