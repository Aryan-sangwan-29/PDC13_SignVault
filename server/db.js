const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "signvault.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    company TEXT DEFAULT 'Client Workspace',
    passwordhash TEXT NOT NULL,
    createdat TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    userid INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expiresat INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userid INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    fieldsjson TEXT NOT NULL DEFAULT '[]',
    createdat TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS envelopes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userid INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'REQUEST',
    signername TEXT NOT NULL,
    signeremail TEXT NOT NULL,
    signtoken TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'SENT',
    originalfile TEXT NOT NULL,
    signedfile TEXT,
    originalhash TEXT NOT NULL,
    signedhash TEXT,
    signatureb64 TEXT,
    fieldsjson TEXT DEFAULT '[]',
    fieldx REAL DEFAULT 0.62,
    fieldy REAL DEFAULT 0.80,
    signerip TEXT,
    signedat TEXT,
    createdat TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    envelopeid INTEGER NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
    userid INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT,
    ip TEXT,
    createdat TEXT DEFAULT (datetime('now'))
  );
`);

module.exports = db;
