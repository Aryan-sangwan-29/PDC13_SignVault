# SignVault — Cryptographic E-Signing Platform

## 1. Problem Statement
Digital agreements and academic/client approvals often rely on clunky email attachments, static image pastes, or expensive SaaS tools with vendor lock-in. Common issues include:
- **No tamper proof:** Anyone can edit a PDF after a pasted PNG signature without detection.
- **Poor multi-page field control:** Floating signature overlays break or drift across pages during scrolling.
- **Unstructured client routing:** Signers often receive loose files instead of a dedicated, account-isolated pending inbox.
- **Missing auditability:** Standard workflows lack verifiable timestamps, IP logs, and independent completion certificates.

---

## 2. Live Deployment (Vercel)
- **Live App:** https://signvault.vercel.app *(replace with your actual Vercel deployment URL after hosting)*

---

## 3. Solution
**SignVault** is a self-hostable, editorial-grade e-signing platform built with **Node.js**, **Express**, **SQLite (WAL mode)**, **PDF-Lib**, **PDF.js**, and **Ed25519** cryptography.
- **Email-routed client inbox:** Dispatching a PDF to a signer's email automatically routes it to their **Pending Signatures** inbox. If they do not have an account yet, opening the magic link guides them to **Create Account** with their email pre-filled.
- **True page-locked placement:** Every PDF page is rendered cleanly via PDF.js with exact page counts. Placed fields (`Signature`, `Date/Time`, `Initials`, `Name`, `Stamp`, `Short Paragraph`, `Important Note`) stay anchored strictly to their assigned page and can be locked/unlocked per field or per page.
- **Tamper-evident sealing:** Submitting a signature stamps all fields onto the PDF, computes a **SHA-256** digest, signs it with a local **Ed25519** private key, and issues a standalone **Certificate of Completion PDF**.
- **Public Verification Portal:** Anyone can upload either the **Signed PDF** or the **Certificate PDF** to confirm authenticity and inspect full audit metadata.

---

## 4. Folder Structure

```text
PDC13_SignVault/
├── package.json
├── data/
│   └── signvault.db              # SQLite database (WAL mode: users, sessions, templates, envelopes, audits)
├── keys/
│   ├── ed25519.pem               # Private signing key (auto-generated)
│   └── ed25519.pub.pem           # Public verification key (auto-generated)
├── storage/
│   ├── originals/                # Uploaded source PDFs
│   └── signed/                   # Sealed output PDFs
├── server/
│   ├── server.js                 # Express API (auth, inbox routing, envelopes, templates, certs, verify)
│   ├── db.js                     # SQLite schema initialization
│   ├── auth.js                   # scrypt password hashing & HttpOnly cookie sessions
│   ├── crypto-seal.js            # SHA-256 hashing & Ed25519 keypair sign/verify helpers
│   └── pdf-stamp.js              # Multi-page field stamping & Certificate of Completion generator
└── public/
    ├── index.html                # Editorial Login / Create Account gate (supports magic-link prefill)
    ├── dashboard.html            # Client-isolated workspace, metrics, Pending Inbox, Audit & Reuse
    ├── studio.html               # Multi-page PDF.js preview, click-to-place locked pins, ink/typed/upload sig
    ├── verify.html               # SHA-256 + Ed25519 tamper verification portal (PDF & Certificate)
    ├── styles.css                # Editorial light/dark design system
    └── app.js                    # Theme toggle, session mounting, transitions, toast & celebration effects
```

## 5. How the Project Works
1. **Auth (`index.html`):** Email/password login or workspace signup with `scrypt` hashing and `HttpOnly` cookies; magic links without an account redirect to signup with email pre-filled.
2. **Inbox & Workspace (`dashboard.html`):** Live stats, tabs (`All`, `Pending`, `Completed`, `Sent`), search, and actions (`Link`, `Reuse`, `Audit`, `Delete`, `PDF`, `Certificate`).
3. **Studio (`studio.html`):** Send by email/magic link or self-sign; preview PDFs with exact page count via PDF.js; click-to-place, drag, edit, lock (`🔒`), and save page-anchored fields (`Signature`, `Date/Time`, `Initials`, `Name`, `Stamp`, `Short Paragraph`, `Important Note`) or templates.
4. **Seal & Certificate:** Draw, type, or upload a signature, then seal to embed fields, compute **SHA-256**, sign with **Ed25519**, log IP/timestamp, and issue a downloadable Completion Certificate.
5. **Verify (`verify.html`):** Upload a signed PDF or certificate to re-check SHA-256 + Ed25519 and view full verification details.

## 6. Tech Stack
| Layer | Technology |
| :--- | :--- |
| Backend | Node.js, Express |
| Database | SQLite (`better-sqlite3`, WAL mode) |
| Auth | `scrypt`, `HttpOnly` cookie sessions |
| Crypto | SHA-256, Ed25519 (`crypto`) |
| PDF | `pdf-lib`, `multer`, PDF.js |
| Frontend | HTML5, CSS3 (editorial light/dark), JavaScript |
| Hosting | Vercel / Node.js |