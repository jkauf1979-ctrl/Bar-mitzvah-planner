// Address parsing, checking and mailing-list export. No network calls: nothing leaves the browser.
const STATES = { alabama:"AL",alaska:"AK",arizona:"AZ",arkansas:"AR",california:"CA",colorado:"CO",connecticut:"CT",delaware:"DE","district of columbia":"DC",florida:"FL",georgia:"GA",hawaii:"HI",idaho:"ID",illinois:"IL",indiana:"IN",iowa:"IA",kansas:"KS",kentucky:"KY",louisiana:"LA",maine:"ME",maryland:"MD",massachusetts:"MA",michigan:"MI",minnesota:"MN",mississippi:"MS",missouri:"MO",montana:"MT",nebraska:"NE",nevada:"NV","new hampshire":"NH","new jersey":"NJ","new mexico":"NM","new york":"NY","north carolina":"NC","north dakota":"ND",ohio:"OH",oklahoma:"OK",oregon:"OR",pennsylvania:"PA","rhode island":"RI","south carolina":"SC","south dakota":"SD",tennessee:"TN",texas:"TX",utah:"UT",vermont:"VT",virginia:"VA",washington:"WA","west virginia":"WV",wisconsin:"WI",wyoming:"WY","puerto rico":"PR" };
const CODES = new Set([...Object.values(STATES), "AA", "AE", "AP", "VI", "GU"]);
const PROVINCES = new Set(["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"]);
const US = /^(u\.?s\.?a?\.?|united states( of america)?)$/i;
const COUNTRIES = ["Israel","Canada","United Kingdom","UK","England","Scotland","Wales","Ireland","Australia","New Zealand","France","Germany","Italy","Spain","Netherlands","Belgium","Switzerland","Austria","Sweden","Norway","Denmark","South Africa","Mexico","Brazil","Argentina","India"];
const SUFFIX = new Set("st street ave avenue av rd road dr drive ln lane ct court cir circle blvd boulevard way pl place ter terrace pkwy parkway hwy highway trl trail sq square loop run path pike row aly alley xing crossing cv cove pt point walk plz plaza".split(" "));
const UNIT = /(?:^|[\s,]+)((?:apt|apartment|unit|suite|ste|floor|fl|bldg|building|room|rm|lot|penthouse|ph)\b\.?\s*#?\s*[\w-]*|#\s*[\w-]+)$/i;
const clean = (s) => s.replace(/\s+/g, " ").replace(/^[\s,;]+|[\s,;]+$/g, "");

export const isUS = (c) => !c || US.test(c.trim());

// Returns the parts plus `note`, which is set when the split was a guess or something is missing.
export function parseAddress(raw) {
  const out = { mailingName:"", address:"", address2:"", city:"", state:"", zip:"", country:"", note:"" };
  let parts = String(raw || "").split(/[\n\r,;]+/).map(clean).filter(Boolean);
  if (!parts.length) return out;

  // Country, when it stands on its own or trails the last part
  let last = parts[parts.length - 1];
  if (US.test(last)) parts.pop();
  else {
    const c = COUNTRIES.find((x) => x.toLowerCase() === last.toLowerCase());
    if (c) { out.country = c; parts.pop(); }
    else {
      const t = last.match(/^(.*\d.*?)\s+(u\.?s\.?a?\.?|united states(?: of america)?|canada|israel|united kingdom|uk)$/i);
      if (t) { parts[parts.length - 1] = t[1]; if (!US.test(t[2])) out.country = COUNTRIES.find((x) => x.toLowerCase() === t[2].toLowerCase()); }
    }
  }
  if (!parts.length) return out;

  // A first line with no digits above a numbered street line is a name
  const streetLike = (p) => /^(\d+[\w/-]*\s+\S|p\.?\s*o\.?\s*box|one\s)/i.test(p);
  const firstStreet = parts.findIndex(streetLike);
  if (firstStreet > 0) { out.mailingName = parts.slice(0, firstStreet).join(", "); parts = parts.slice(firstStreet); }

  // Postal code and state, always read from the end
  let tail = parts[parts.length - 1], m;
  const setTail = (t) => { t = clean(t); if (t) parts[parts.length - 1] = t; else parts.pop(); tail = parts[parts.length - 1] || ""; };
  if ((!out.country || out.country === "Canada") && (m = tail.match(/\b([A-Z]\d[A-Z])\s*(\d[A-Z]\d)$/i))) {
    out.zip = `${m[1]} ${m[2]}`.toUpperCase(); out.country = "Canada"; setTail(tail.slice(0, m.index));
  } else if (!out.country && (parts.length > 1 || /\s/.test(tail)) && (m = tail.match(/(?:^|\s)(\d{5})(?:\s*-\s*(\d{4}))?$/))) {
    out.zip = m[2] ? `${m[1]}-${m[2]}` : m[1]; setTail(tail.slice(0, m.index));
  }
  if (!out.country || out.country === "Canada") {
    const valid = out.country === "Canada" ? PROVINCES : CODES;
    if ((m = tail.match(/(?:^|\s)([A-Z])\.?([A-Z])\.?$/i)) && valid.has((m[1] + m[2]).toUpperCase())) {
      out.state = (m[1] + m[2]).toUpperCase(); setTail(tail.slice(0, m.index));
    } else if (!out.country) {
      const low = tail.toLowerCase();
      const name = Object.keys(STATES).sort((a, b) => b.length - a.length).find((n) => low === n || low.endsWith(" " + n));
      // "New York" alone could be the city, so only read it as a state if something is left to be the city
      if (name && (parts.length > 2 || low !== name)) { out.state = STATES[name]; setTail(tail.slice(0, tail.length - name.length)); }
    }
  }

  // City: its own part if there is one, otherwise split after the street suffix
  let guessed = false;
  if (parts.length > 1) out.city = parts.pop();
  else if (parts.length === 1 && (out.state || out.zip)) {
    const w = parts[0].split(" ");
    const key = (i) => (w[i] || "").toLowerCase().replace(/\./g, "");
    let cut = -1;
    if ((m = parts[0].match(/^(p\.?\s*o\.?\s*box\s+\S+)\s+(.+)$/i))) { parts = [m[1]]; out.city = m[2]; }
    else {
      for (let i = 2; i < w.length - 1; i++) if (SUFFIX.has(key(i))) { cut = i; break; }
      if (cut > 0) {
        while (SUFFIX.has(key(cut + 1)) && key(cut + 1) !== "st" && cut + 2 < w.length) cut++;
        if (/^(n|s|e|w|ne|nw|se|sw)$/.test(key(cut + 1)) && cut + 2 < w.length) cut++;
        if (/^(apt|apartment|unit|suite|ste|floor|fl|bldg|rm|room|lot|#)$/.test(key(cut + 1)) && cut + 3 < w.length) cut += 2;
        else if (/^#\w/.test(w[cut + 1] || "") && cut + 2 < w.length) cut++;
        parts = [w.slice(0, cut + 1).join(" ")]; out.city = w.slice(cut + 1).join(" "); guessed = true;
      }
    }
  }

  out.address = parts.shift() || "";
  out.address2 = parts.join(", ");
  if (!out.address2 && (m = out.address.match(UNIT)) && m.index > 0) { out.address2 = clean(m[1]); out.address = clean(out.address.slice(0, m.index)); }

  const missing = mailingProblems(out);
  if (missing.length) out.note = `Couldn't find: ${missing.join(", ")}. Please fill in by hand.`;
  else if (out.country) out.note = "Address outside the US. Please check each box.";
  else if (guessed) out.note = "There were no commas, so please check where the street ends and the city begins.";
  return out;
}

export function mailingProblems(f) {
  const miss = [];
  if (!(f.address || "").trim()) miss.push("street");
  if (!(f.city || "").trim()) miss.push("city");
  if (isUS(f.country)) {
    if (!CODES.has((f.state || "").trim().toUpperCase())) miss.push("state");
    if (!/^\d{5}(-\d{4})?$/.test((f.zip || "").trim())) miss.push("ZIP");
  }
  return miss;
}

// For addresses entered before there were separate state and ZIP boxes.
export function suggestFix(f) {
  if (!mailingProblems(f).length) return null;
  const p = parseAddress([f.address, f.address2, f.city, [f.state, f.zip].filter(Boolean).join(" "), f.country].filter(Boolean).join(", "));
  if (mailingProblems(p).length) return null;
  const { address, address2, city, state, zip, country } = p;
  return { address, address2, city, state, zip, country };
}

export const oneLine = (f) => [f.address, f.address2, f.city, [f.state, f.zip].filter(Boolean).join(" "), f.country].map((x) => (x || "").trim()).filter(Boolean).join(", ");

export function toCsv(rows) {
  const cell = (v) => { const s = String(v ?? ""); return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  // Excel needs this marker to show accents or Hebrew correctly; leave it out when it isn't needed.
  return /[^\x00-\x7F]/.test(text) ? "\uFEFF" + text : text; // eslint-disable-line no-control-regex
}
