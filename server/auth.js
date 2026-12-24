const crypto = require("crypto");
const db = require("./db");

const COOKIE = "svsession";

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${key}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, key] = stored.split(":");
  const calc = crypto.scryptSync(String(password), salt, 64);
  const orig = Buffer.from(key, "hex");
  if (calc.length !== orig.length) return false;
  return crypto.timingSafeEqual(calc, orig);
}

function parseCookies(req) {
  const raw = req.headers.cookie || "";
  return Object.fromEntries(
    raw.split(";").map((s) => s.trim()).filter(Boolean).map((pair) => {
      const idx = pair.indexOf("=");
      return idx === -1 ? [pair, ""] : [pair.slice(0, idx), decodeURIComponent(pair.slice(idx + 1))];
    })
  );
}

function createSession(userid) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresat = Date.now() + 1000 * 60 * 60 * 24 * 7;
  db.prepare("INSERT INTO sessions (token, userid, expiresat) VALUES (?, ?, ?)").run(token, userid, expiresat);
  return { token, expiresat };
}

function requireAuth(req, res, next) {
  const tok = parseCookies(req)[COOKIE];
  if (!tok) return res.status(401).json({ error: "Authentication required" });
  const row = db.prepare(`
    SELECT s.token, s.expiresat, u.id, u.name, u.email, u.company
    FROM sessions s JOIN users u ON u.id = s.userid
    WHERE s.token = ?
  `).get(tok);
  if (!row || row.expiresat < Date.now()) {
    if (row) db.prepare("DELETE FROM sessions WHERE token = ?").run(tok);
    return res.status(401).json({ error: "Session expired" });
  }
  req.user = { id: row.id, name: row.name, email: row.email, company: row.company };
  next();
}

module.exports = { COOKIE, hashPassword, verifyPassword, parseCookies, createSession, requireAuth };
