// The only thing that talks to Airtable. The token stays on the server.
const { config, isSignedIn } = require("./_auth");

const TABLES = ["Families", "Members", "Expenses", "CateringPrices", "Vendors", "Gifts", "RunOfShow", "Aliyot", "Tasks", "Hotels", "TorahInfo"];
const RECORD_ID = /^rec[A-Za-z0-9]{14}$/;

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const cfg = config();
  if (cfg.error) return res.status(500).json({ error: cfg.error });
  if (!isSignedIn(req, cfg)) return res.status(401).json({ error: "Please sign in." });

  const { table, id, offset } = req.query;
  const { method } = req;
  if (!TABLES.includes(table)) return res.status(400).json({ error: "Unknown table" });
  if (!["GET", "POST", "PATCH", "DELETE"].includes(method)) return res.status(405).json({ error: "Method not allowed" });

  let url = `https://api.airtable.com/v0/${cfg.baseId}/${table}`;
  const init = { method, headers: { Authorization: `Bearer ${cfg.token}` } };
  if (method === "GET") {
    url += "?pageSize=100" + (offset ? `&offset=${encodeURIComponent(offset)}` : "");
  }
  if (method === "PATCH" || method === "DELETE") {
    if (typeof id !== "string" || !RECORD_ID.test(id)) return res.status(400).json({ error: "Bad record id" });
    url += `/${id}`;
  }
  if (method === "POST" || method === "PATCH") {
    const fields = req.body && req.body.fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return res.status(400).json({ error: "Missing fields" });
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify({ fields });
  }

  try {
    const r = await fetch(url, init);
    const data = await r.json().catch(() => ({}));
    if (r.ok) return res.status(200).json(data);
    const message = (data.error && (data.error.message || data.error.type)) || data.error || `Airtable error ${r.status}`;
    // A rejected Airtable token must not look like the user being signed out.
    return res.status(r.status === 401 ? 502 : r.status).json({ error: r.status === 401 ? "Airtable rejected the token set in Vercel." : String(message) });
  } catch (e) {
    return res.status(502).json({ error: "Couldn't reach Airtable." });
  }
};
