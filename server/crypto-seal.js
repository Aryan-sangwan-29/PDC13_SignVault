const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const keyDir = path.join(__dirname, "..", "keys");
const privPath = path.join(keyDir, "ed25519.pem");
const pubPath = path.join(keyDir, "ed25519.pub.pem");

function ensureKeypair() {
  fs.mkdirSync(keyDir, { recursive: true });
  if (!fs.existsSync(privPath) || !fs.existsSync(pubPath)) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    fs.writeFileSync(privPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    fs.writeFileSync(pubPath, publicKey.export({ type: "spki", format: "pem" }));
  }
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function signDigest(payload) {
  ensureKeypair();
  const key = fs.readFileSync(privPath, "utf8");
  return crypto.sign(null, Buffer.from(String(payload)), key).toString("base64");
}

function verifyDigest(payload, sigB64) {
  try {
    ensureKeypair();
    const key = fs.readFileSync(pubPath, "utf8");
    return crypto.verify(null, Buffer.from(String(payload)), key, Buffer.from(String(sigB64), "base64"));
  } catch {
    return false;
  }
}

module.exports = { ensureKeypair, sha256Buffer, signDigest, verifyDigest };
