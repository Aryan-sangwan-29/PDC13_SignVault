const { PDFDocument, rgb, StandardFonts } = require("pdf-lib");

function parseImageDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const m = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!m) return null;
  return { kind: m[1].toLowerCase(), bytes: Buffer.from(m[2], "base64") };
}

function wrapLines(text, maxChars = 34) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 5);
}

async function stampPdf({ originalBytes, signerName, signerEmail, sigDataUrl, typedName, fields, fieldx, fieldy, sealHash }) {
  const pdfDoc = await PDFDocument.load(originalBytes);
  const pages = pdfDoc.getPages();
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const reg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const italic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  let embeddedSig = null;
  const parsed = parseImageDataUrl(sigDataUrl);
  if (parsed) {
    embeddedSig = parsed.kind === "png" ? await pdfDoc.embedPng(parsed.bytes) : await pdfDoc.embedJpg(parsed.bytes);
  }

  const list = Array.isArray(fields) && fields.length
    ? fields
    : [{ type: "signature", label: "Signature", value: "", page: pages.length, x: Number(fieldx || 0.62), y: Number(fieldy || 0.80) }];

  const defaultTime = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  const sigText = (typedName || signerName || "Signed").trim();

  for (const item of list) {
    const pIdx = Math.max(0, Math.min(pages.length - 1, (Number(item.page || pages.length) - 1)));
    const targetPage = pages[pIdx];
    const { width, height } = targetPage.getSize();
    const type = String(item.type || "signature").toLowerCase();
    const customVal = String(item.value || "").trim();

    let boxW = Math.min(190, width * 0.34);
    let boxH = 42;
    if (type === "signature" || type === "stamp") { boxW = Math.min(200, width * 0.36); boxH = 68; }
    if (type === "paragraph" || type === "important") { boxW = Math.min(260, width * 0.48); boxH = 74; }

    const x = Math.max(20, Math.min(width - boxW - 20, Number(item.x ?? 0.6) * width));
    const y = Math.max(20, Math.min(height - boxH - 20, (1 - Number(item.y ?? 0.8)) * height));

    const bgColor = type === "important" ? rgb(1, 0.96, 0.86) : rgb(0.97, 0.98, 1);
    const borderColor = type === "important" ? rgb(0.83, 0.56, 0.08) : rgb(0.09, 0.20, 0.36);

    targetPage.drawRectangle({
      x, y, width: boxW, height: boxH,
      color: bgColor,
      borderColor,
      borderWidth: type === "important" ? 1.8 : 1.2
    });

    if (type === "signature" || type === "stamp") {
      if (embeddedSig) {
        const dims = embeddedSig.scaleToFit(boxW - 14, boxH - 22);
        targetPage.drawImage(embeddedSig, { x: x + 7, y: y + boxH - dims.height - 5, width: dims.width, height: dims.height });
      } else {
        targetPage.drawText(customVal || sigText, { x: x + 8, y: y + boxH - 24, size: 13, font: italic, color: rgb(0.09, 0.20, 0.36) });
      }
      targetPage.drawText(customVal && embeddedSig ? `${customVal} · ${signerEmail}` : `${signerName} <${signerEmail}>`, {
        x: x + 8, y: y + 5, size: 6.5, font: mono, color: rgb(0.25, 0.33, 0.45)
      });
    } else if (type === "datetime") {
      targetPage.drawText("DATE / TIME", { x: x + 8, y: y + boxH - 13, size: 6.5, font: bold, color: rgb(0.55, 0.38, 0.05) });
      targetPage.drawText(customVal || defaultTime, { x: x + 8, y: y + 10, size: 8, font: mono, color: rgb(0.09, 0.20, 0.36) });
    } else if (type === "initials") {
      const init = (customVal || sigText).split(/\s+/).map((p) => p[0] || "").join("").toUpperCase().slice(0, 4) || "SG";
      targetPage.drawText(`INITIALS: ${customVal || init}`, { x: x + 8, y: y + 14, size: 10, font: bold, color: rgb(0.09, 0.20, 0.36) });
    } else if (type === "paragraph") {
      targetPage.drawText("NOTE / PARAGRAPH", { x: x + 8, y: y + boxH - 13, size: 6.5, font: bold, color: rgb(0.32, 0.39, 0.48) });
      const lines = wrapLines(customVal || "Add your short paragraph text here.", 38);
      lines.forEach((ln, idx) => {
        targetPage.drawText(ln, { x: x + 8, y: y + boxH - 27 - idx * 11, size: 8.5, font: reg, color: rgb(0.09, 0.20, 0.36) });
      });
    } else if (type === "important") {
      targetPage.drawText("IMPORTANT", { x: x + 8, y: y + boxH - 13, size: 7, font: bold, color: rgb(0.66, 0.34, 0.03) });
      const lines = wrapLines(customVal || "Important notice / clause.", 38);
      lines.forEach((ln, idx) => {
        targetPage.drawText(ln, { x: x + 8, y: y + boxH - 27 - idx * 11, size: 8.5, font: bold, color: rgb(0.28, 0.16, 0.02) });
      });
    } else {
      targetPage.drawText(customVal || signerName, { x: x + 8, y: y + 14, size: 9.5, font: bold, color: rgb(0.09, 0.20, 0.36) });
    }
  }

  const cert = pdfDoc.addPage([595, 842]);
  cert.drawText("SIGNVAULT COMPLETION CERTIFICATE", { x: 48, y: 780, size: 16, font: bold, color: rgb(0.09, 0.20, 0.36) });
  cert.drawText(`Signer: ${signerName} (${signerEmail})`, { x: 48, y: 742, size: 11, font: mono });
  cert.drawText(`Timestamp: ${new Date().toISOString()}`, { x: 48, y: 718, size: 11, font: mono });
  cert.drawText(`Fields Stamped: ${list.length}`, { x: 48, y: 694, size: 11, font: mono });
  cert.drawText(`SHA-256 Digest: ${sealHash}`, { x: 48, y: 670, size: 10, font: mono });

  return Buffer.from(await pdfDoc.save());
}

async function generateCertificatePdf({ title, signerName, signerEmail, mode, originalHash, signedHash, signatureB64, signerIp, signedAt, fields }) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const reg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  page.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: rgb(0.09, 0.20, 0.36) });
  page.drawRectangle({ x: 0, y: 736, width: 595, height: 6, color: rgb(0.83, 0.61, 0.15) });
  page.drawText("SIGNVAULT", { x: 48, y: 798, size: 12, font: bold, color: rgb(0.95, 0.85, 0.55) });
  page.drawText("CERTIFICATE OF COMPLETION", { x: 48, y: 766, size: 22, font: bold, color: rgb(1, 1, 1) });

  page.drawRectangle({ x: 48, y: 668, width: 499, height: 46, color: rgb(0.93, 0.98, 0.95), borderColor: rgb(0.06, 0.54, 0.37), borderWidth: 1.2 });
  page.drawText("STATUS: SIGNED & CRYPTOGRAPHICALLY SEALED", { x: 64, y: 686, size: 12, font: bold, color: rgb(0.06, 0.54, 0.37) });

  let y = 632;
  const rows = [
    ["Document Title", String(title || "Agreement")],
    ["Signing Mode", String(mode || "REQUEST")],
    ["Signer Name", String(signerName || "-")],
    ["Signer Email", String(signerEmail || "-")],
    ["Signed At (UTC)", String(signedAt || new Date().toISOString())],
    ["Signer IP Address", String(signerIp || "127.0.0.1")],
    ["Fields Stamped", String(Array.isArray(fields) ? fields.length : 1)]
  ];

  for (const [k, v] of rows) {
    page.drawText(k.toUpperCase(), { x: 48, y, size: 8, font: bold, color: rgb(0.32, 0.39, 0.48) });
    page.drawText(v, { x: 200, y, size: 11, font: reg, color: rgb(0.06, 0.13, 0.22) });
    page.drawLine({ start: { x: 48, y: y - 10 }, end: { x: 547, y: y - 10 }, thickness: 0.6, color: rgb(0.85, 0.88, 0.92) });
    y -= 30;
  }

  y -= 14;
  page.drawText("CRYPTOGRAPHIC INTEGRITY PROOF (SHA-256 + ED25519)", { x: 48, y, size: 9.5, font: bold, color: rgb(0.09, 0.20, 0.36) });
  y -= 20;
  page.drawText("Original SHA-256:", { x: 48, y, size: 8, font: bold, color: rgb(0.32, 0.39, 0.48) });
  page.drawText(String(originalHash || "").slice(0, 64), { x: 48, y: y - 13, size: 7.5, font: mono, color: rgb(0.09, 0.20, 0.36) });
  y -= 36;
  page.drawText("Sealed PDF SHA-256:", { x: 48, y, size: 8, font: bold, color: rgb(0.32, 0.39, 0.48) });
  page.drawText(String(signedHash || "").slice(0, 64), { x: 48, y: y - 13, size: 7.5, font: mono, color: rgb(0.09, 0.20, 0.36) });
  y -= 36;
  page.drawText("Ed25519 Signature Seal:", { x: 48, y, size: 8, font: bold, color: rgb(0.32, 0.39, 0.48) });
  page.drawText(String(signatureB64 || "").slice(0, 74), { x: 48, y: y - 13, size: 7.2, font: mono, color: rgb(0.09, 0.20, 0.36) });

  page.drawText("Verify this certificate anytime inside the SignVault Verify portal.", {
    x: 48, y: 48, size: 8.5, font: reg, color: rgb(0.4, 0.45, 0.52)
  });

  return Buffer.from(await pdfDoc.save());
}

module.exports = { stampPdf, generateCertificatePdf };
