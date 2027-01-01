const { config, same, sessionCookie } = require("./_auth");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const cfg = config();
  if (cfg.error) return res.status(500).json({ error: cfg.error });
  const given = req.body && typeof req.body.passcode === "string" ? req.body.passcode.trim() : "";
  if (!same(given, cfg.passcode)) {
    await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
    return res.status(401).json({ error: "That passcode isn't right." });
  }
  res.setHeader("Set-Cookie", sessionCookie(cfg));
  return res.status(200).json({ ok: true });
};
