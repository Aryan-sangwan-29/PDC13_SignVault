const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const db = require("./db");
const { ensureKeypair, sha256Buffer, signDigest, verifyDigest } = require("./crypto-seal");
const { stampPdf, generateCertificatePdf } = require("./pdf-stamp");
const { COOKIE, hashPassword, verifyPassword, parseCookies, createSession, requireAuth } = require("./auth");

ensureKeypair();
try { db.exec("ALTER TABLE envelopes ADD COLUMN certhash TEXT"); } catch {}

const app = express();
app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const origDir = path.join(__dirname, "..", "storage", "originals");
const signedDir = path.join(__dirname, "..", "storage", "signed");
fs.mkdirSync(origDir, { recursive: true });
fs.mkdirSync(signedDir, { recursive: true });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1")
    .split(",")[0].trim().replace("::ffff:", "");
}

function logAudit(envelopeid, userid, actor, action, detail, ip) {
  db.prepare("INSERT INTO audits (envelopeid, userid, actor, action, detail, ip) VALUES (?, ?, ?, ?, ?, ?)")
    .run(envelopeid, userid, actor, action, detail, ip);
}

function parseFields(raw) {
  try {
    const arr = JSON.parse(raw || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

app.post("/api/auth/register", (req, res) => {
  const { name, email, company, password } = req.body || {};
  if (!name || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: "Name, email, and 6+ char password required" });
  }
  const norm = String(email).trim().toLowerCase();
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(norm)) {
    return res.status(409).json({ error: "Account already exists" });
  }
  const info = db.prepare("INSERT INTO users (name, email, company, passwordhash) VALUES (?, ?, ?, ?)")
    .run(String(name).trim(), norm, String(company || "Workspace").trim(), hashPassword(password));
  const sess = createSession(info.lastInsertRowid);
  res.cookie(COOKIE, sess.token, { httpOnly: true, sameSite: "lax", path: "/" });
  res.json({ ok: true, user: { id: info.lastInsertRowid, name: name.trim(), email: norm } });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  const norm = String(email || "").trim().toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(norm);
  if (!user || !verifyPassword(password, user.passwordhash)) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  const sess = createSession(user.id);
  res.cookie(COOKIE, sess.token, { httpOnly: true, sameSite: "lax", path: "/" });
  res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, company: user.company } });
});

app.post("/api/auth/logout", (req, res) => {
  const tok = parseCookies(req)[COOKIE];
  if (tok) db.prepare("DELETE FROM sessions WHERE token = ?").run(tok);
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));

app.get("/api/templates", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM templates WHERE userid = ? ORDER BY id DESC").all(req.user.id);
  res.json(rows.map((r) => ({ ...r, fields: parseFields(r.fieldsjson) })));
});

app.post("/api/templates", requireAuth, (req, res) => {
  const { name, fields } = req.body || {};
  if (!name || !Array.isArray(fields) || !fields.length) {
    return res.status(400).json({ error: "Template name and fields required" });
  }
  const info = db.prepare("INSERT INTO templates (userid, name, fieldsjson) VALUES (?, ?, ?)")
    .run(req.user.id, String(name).trim(), JSON.stringify(fields));
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.get("/api/envelopes", requireAuth, (req, res) => {
  const email = String(req.user.email || "").toLowerCase();
  const sent = db.prepare("SELECT *, 'SENT_BY_ME' AS direction FROM envelopes WHERE userid = ? ORDER BY id DESC").all(req.user.id);
  const inbox = db.prepare("SELECT *, 'ASSIGNED_TO_ME' AS direction FROM envelopes WHERE lower(signeremail) = ? AND userid != ? ORDER BY id DESC").all(email, req.user.id);
  const merged = [...inbox, ...sent].sort((a, b) => b.id - a.id);
  res.json(merged);
});

app.post("/api/envelopes", requireAuth, upload.single("pdf"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF file required" });
  const { title, mode, signername, signeremail, fieldx, fieldy, fieldsjson } = req.body || {};
  const m = String(mode || "REQUEST").toUpperCase() === "SELF" ? "SELF" : "REQUEST";
  const sName = m === "SELF" ? req.user.name : String(signername || "").trim();
  const sEmail = m === "SELF" ? req.user.email : String(signeremail || "").trim().toLowerCase();
  if (!title || !sName || !sEmail) {
    return res.status(400).json({ error: "Document title and signer details required" });
  }

  const origHash = sha256Buffer(req.file.buffer);
  const fileName = `orig_${Date.now()}_${crypto.randomBytes(6).toString("hex")}.pdf`;
  fs.writeFileSync(path.join(origDir, fileName), req.file.buffer);

  const fields = parseFields(fieldsjson);
  const signtoken = crypto.randomBytes(24).toString("hex");
  const info = db.prepare(`
    INSERT INTO envelopes (userid, title, mode, signername, signeremail, signtoken, status, originalfile, originalhash, fieldsjson, fieldx, fieldy)
    VALUES (?, ?, ?, ?, ?, ?, 'SENT', ?, ?, ?, ?, ?)
  `).run(req.user.id, String(title).trim(), m, sName, sEmail, signtoken, fileName, origHash, JSON.stringify(fields), Number(fieldx || 0.62), Number(fieldy || 0.80));

  logAudit(info.lastInsertRowid, req.user.id, req.user.email, "DISPATCHED", `Assigned to ${sEmail} (${m})`, clientIp(req));
  res.json({ ok: true, id: info.lastInsertRowid, signtoken, mode: m, signeremail: sEmail });
});

app.post("/api/envelopes/:id/reuse", requireAuth, (req, res) => {
  const env = db.prepare("SELECT * FROM envelopes WHERE id = ? AND (userid = ? OR lower(signeremail) = ?)").get(Number(req.params.id), req.user.id, req.user.email.toLowerCase());
  if (!env) return res.status(404).json({ error: "Envelope not found" });
  const src = path.join(origDir, env.originalfile);
  if (!fs.existsSync(src)) return res.status(404).json({ error: "Original PDF missing" });
  const copyName = `orig_${Date.now()}_${crypto.randomBytes(6).toString("hex")}.pdf`;
  fs.copyFileSync(src, path.join(origDir, copyName));
  const signtoken = crypto.randomBytes(24).toString("hex");
  const info = db.prepare(`
    INSERT INTO envelopes (userid, title, mode, signername, signeremail, signtoken, status, originalfile, originalhash, fieldsjson, fieldx, fieldy)
    VALUES (?, ?, ?, ?, ?, ?, 'SENT', ?, ?, ?, ?, ?)
  `).run(req.user.id, `${env.title} (Copy)`, env.mode, env.signername, env.signeremail, signtoken, copyName, env.originalhash, env.fieldsjson, env.fieldx, env.fieldy);
  logAudit(info.lastInsertRowid, req.user.id, req.user.email, "REUSED", `Cloned from #${env.id}`, clientIp(req));
  res.json({ ok: true, id: info.lastInsertRowid, signtoken });
});

app.get("/api/envelopes/:id/audits", requireAuth, (req, res) => {
  const env = db.prepare("SELECT id FROM envelopes WHERE id = ? AND (userid = ? OR lower(signeremail) = ?)").get(Number(req.params.id), req.user.id, req.user.email.toLowerCase());
  if (!env) return res.status(404).json({ error: "Envelope not found" });
  res.json(db.prepare("SELECT actor, action, detail, ip, createdat FROM audits WHERE envelopeid = ? ORDER BY id DESC").all(env.id));
});

app.delete("/api/envelopes/:id", requireAuth, (req, res) => {
  const env = db.prepare("SELECT * FROM envelopes WHERE id = ? AND userid = ?").get(Number(req.params.id), req.user.id);
  if (!env) return res.status(404).json({ error: "Only owner can delete" });
  const origPath = path.join(origDir, env.originalfile);
  if (fs.existsSync(origPath)) fs.unlinkSync(origPath);
  if (env.signedfile) {
    const sp = path.join(signedDir, env.signedfile);
    if (fs.existsSync(sp)) fs.unlinkSync(sp);
  }
  db.prepare("DELETE FROM envelopes WHERE id = ?").run(env.id);
  res.json({ ok: true });
});

app.get("/api/sign/:token", (req, res) => {
  const env = db.prepare(`
    SELECT id, title, mode, signername, signeremail, status, originalhash, signedhash, fieldsjson, fieldx, fieldy, signedat
    FROM envelopes WHERE signtoken = ?
  `).get(req.params.token);
  if (!env) return res.status(404).json({ error: "Invalid signing link" });
  const accountExists = Boolean(db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(env.signeremail.toLowerCase()));
  res.json({ ...env, accountExists, fields: parseFields(env.fieldsjson) });
});

app.get("/api/sign/:token/pdf", (req, res) => {
  const env = db.prepare("SELECT originalfile FROM envelopes WHERE signtoken = ?").get(req.params.token);
  if (!env) return res.status(404).send("Not found");
  const fp = path.join(origDir, env.originalfile);
  if (!fs.existsSync(fp)) return res.status(404).send("File missing");
  res.setHeader("Content-Type", "application/pdf");
  res.sendFile(fp);
});

app.post("/api/sign/:token/submit", requireAuth, async (req, res) => {
  try {
    const env = db.prepare("SELECT * FROM envelopes WHERE signtoken = ?").get(req.params.token);
    if (!env) return res.status(404).json({ error: "Invalid signing link" });
    if (env.status === "COMPLETED") return res.status(409).json({ error: "Already signed and sealed" });

    const { sigDataUrl, typedName, fieldx, fieldy, fields } = req.body || {};
    const origBytes = fs.readFileSync(path.join(origDir, env.originalfile));
    const fx = fieldx !== undefined ? Number(fieldx) : env.fieldx;
    const fy = fieldy !== undefined ? Number(fieldy) : env.fieldy;
    const activeFields = Array.isArray(fields) && fields.length ? fields : parseFields(env.fieldsjson);
    const previewHash = sha256Buffer(Buffer.concat([origBytes, Buffer.from(env.signtoken)]));

    const signedBytes = await stampPdf({
      originalBytes: origBytes,
      signerName: env.signername,
      signerEmail: env.signeremail,
      sigDataUrl,
      typedName,
      fields: activeFields,
      fieldx: fx,
      fieldy: fy,
      sealHash: previewHash
    });

    const signedHash = sha256Buffer(signedBytes);
    const sigB64 = signDigest(`${env.originalhash}:${signedHash}:${env.signeremail}`);
    const signedFile = `signed_${env.id}_${Date.now()}.pdf`;
    fs.writeFileSync(path.join(signedDir, signedFile), signedBytes);

    const ip = clientIp(req);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE envelopes
      SET status = 'COMPLETED', signedfile = ?, signedhash = ?, signatureb64 = ?, fieldsjson = ?, fieldx = ?, fieldy = ?, signerip = ?, signedat = ?
      WHERE id = ?
    `).run(signedFile, signedHash, sigB64, JSON.stringify(activeFields), fx, fy, ip, now, env.id);

    logAudit(env.id, env.userid, req.user.email, "SEALED", `SHA256 ${signedHash.slice(0, 16)}`, ip);
    res.json({ ok: true, id: env.id, status: "COMPLETED", originalhash: env.originalhash, signedhash: signedHash, signatureb64: sigB64 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/envelopes/:id/certificate", requireAuth, async (req, res) => {
  const env = db.prepare("SELECT * FROM envelopes WHERE id = ? AND (userid = ? OR lower(signeremail) = ?)").get(Number(req.params.id), req.user.id, req.user.email.toLowerCase());
  if (!env || env.status !== "COMPLETED") return res.status(404).json({ error: "Certificate available after signing" });
  const certBytes = await generateCertificatePdf({
    title: env.title, signerName: env.signername, signerEmail: env.signeremail, mode: env.mode,
    originalHash: env.originalhash, signedHash: env.signedhash, signatureB64: env.signatureb64,
    signerIp: env.signerip, signedAt: env.signedat, fields: parseFields(env.fieldsjson)
  });
  db.prepare("UPDATE envelopes SET certhash = ? WHERE id = ?").run(sha256Buffer(certBytes), env.id);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${env.title.replace(/\s+/g, "_")}_certificate.pdf"`);
  res.send(certBytes);
});

app.get("/api/sign/:token/certificate", async (req, res) => {
  const env = db.prepare("SELECT * FROM envelopes WHERE signtoken = ?").get(req.params.token);
  if (!env || env.status !== "COMPLETED") return res.status(404).json({ error: "Certificate available after signing" });
  const certBytes = await generateCertificatePdf({
    title: env.title, signerName: env.signername, signerEmail: env.signeremail, mode: env.mode,
    originalHash: env.originalhash, signedHash: env.signedhash, signatureB64: env.signatureb64,
    signerIp: env.signerip, signedAt: env.signedat, fields: parseFields(env.fieldsjson)
  });
  db.prepare("UPDATE envelopes SET certhash = ? WHERE id = ?").run(sha256Buffer(certBytes), env.id);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${env.title.replace(/\s+/g, "_")}_certificate.pdf"`);
  res.send(certBytes);
});

app.get("/api/envelopes/:id/download", requireAuth, (req, res) => {
  const env = db.prepare("SELECT * FROM envelopes WHERE id = ? AND (userid = ? OR lower(signeremail) = ?)").get(Number(req.params.id), req.user.id, req.user.email.toLowerCase());
  if (!env || !env.signedfile) return res.status(404).json({ error: "Signed PDF unavailable" });
  const fp = path.join(signedDir, env.signedfile);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: "File missing on disk" });
  res.download(fp, `${env.title.replace(/\s+/g, "_")}_signed.pdf`);
});

app.post("/api/verify", upload.single("pdf"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a PDF to verify" });
  const digest = sha256Buffer(req.file.buffer);
  const env = db.prepare("SELECT * FROM envelopes WHERE signedhash = ? OR originalhash = ? OR certhash = ?").get(digest, digest, digest);
  if (!env) return res.json({ verified: false, digest, message: "No matching vault record found" });
  const cryptoOk = env.signatureb64 ? verifyDigest(`${env.originalhash}:${env.signedhash}:${env.signeremail}`, env.signatureb64) : false;
  res.json({
    verified: Boolean((env.signedhash === digest || env.certhash === digest) && cryptoOk),
    matchedAs: env.certhash === digest ? "CERTIFICATE_COPY" : (env.signedhash === digest ? "SEALED_COPY" : "ORIGINAL_COPY"),
    digest,
    signatureValid: cryptoOk,
    envelope: { title: env.title, signername: env.signername, signeremail: env.signeremail, status: env.status, signedat: env.signedat, signerip: env.signerip }
  });
});

const PORT = Number(process.env.PORT || 3070);
app.listen(PORT, () => console.log(`SignVault Enterprise running on http://localhost:${PORT}`));
