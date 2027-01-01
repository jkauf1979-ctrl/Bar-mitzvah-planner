// Shared helpers. Files starting with "_" are not exposed as endpoints by Vercel.
const crypto = require("crypto");

const COOKIE = "bm_session";
const MAX_AGE = 60 * 60 * 24 * 90; // stay signed in for 90 days
const MIN_PASSCODE = 10;

function config() {
  const token = (process.env.AIRTABLE_TOKEN || "").trim();
  const passcode = (process.env.APP_PASSCODE || "").trim();
  if (!token) return { error: "AIRTABLE_TOKEN is not set in Vercel." };
  if (passcode.length < MIN_PASSCODE) return { error: `APP_PASSCODE must be set in Vercel and be at least ${MIN_PASSCODE} characters.` };
  return { token, passcode, baseId: process.env.AIRTABLE_BASE_ID || "appwKdOAuyH3bpsXN" };
}

const digest = (s) => crypto.createHash("sha256").update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

// Changing either the passcode or the Airtable token signs every device out.
const sign = (cfg, exp) => crypto.createHmac("sha256", `${cfg.passcode}|${cfg.token}`).update(String(exp)).digest("hex");

function sessionCookie(cfg) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  return `${COOKIE}=${exp}.${sign(cfg, exp)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}

function isSignedIn(req, cfg) {
  const raw = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [exp, mac] = raw.slice(COOKIE.length + 1).split(".");
  return !!mac && Number(exp) > Date.now() / 1000 && same(mac, sign(cfg, exp));
}

module.exports = { config, same, sessionCookie, isSignedIn };
