"use strict";

const path = require("path");
const crypto = require("crypto");
const {
  parseParticipants,
  parseQuestions,
  parseTestBankQuestions,
} = require("../../utils/excelParser");

// ─── Processed file hash cache (in-memory) ────────────────
const _processedHashes = new Set();

// ─── Supported file types ─────────────────────────────────
const SUPPORTED_EXTENSIONS = {
  ".txt": "text",
  ".md": "markdown",
  ".csv": "csv",
  ".json": "json",
  ".xlsx": "excel",
  ".xls": "excel",
  ".pdf": "pdf",
  ".docx": "docx",
  ".doc": "docx",
  ".zip": "zip",
};

const TEXT_EXTENSIONS = new Set([".txt", ".md", ".csv", ".json"]);
const EXCEL_EXTENSIONS = new Set([".xlsx", ".xls"]);

// ════════════════════════════════════════════════════════
// ✅ FIX: PDF parser loader — مقاوم در برابر export های مختلف
// ════════════════════════════════════════════════════════

let _pdfParseCache = null;

function _loadPdfParse() {
  if (_pdfParseCache) return _pdfParseCache;

  try {
    const mod = require("pdf-parse");

    if (typeof mod === "function") {
      console.log("[DocumentProcessor] pdf-parse loaded: direct function");
      _pdfParseCache = mod;
      return _pdfParseCache;
    }

    // حالت ۲: default export
    if (typeof mod?.default === "function") {
      console.log("[DocumentProcessor] pdf-parse loaded: .default");
      _pdfParseCache = mod.default;
      return _pdfParseCache;
    }

    // حالت ۳: named export
    if (typeof mod?.pdfParse === "function") {
      console.log("[DocumentProcessor] pdf-parse loaded: .pdfParse");
      _pdfParseCache = mod.pdfParse;
      return _pdfParseCache;
    }

    // حالت ۴: اگر هیچ‌کدام نبود، سعی کن با call بزنی
    if (mod && typeof mod === "object") {
      const keys = Object.keys(mod);
      console.warn("[DocumentProcessor] pdf-parse export keys:", keys);
      for (const key of keys) {
        if (typeof mod[key] === "function") {
          console.log(`[DocumentProcessor] pdf-parse loaded: .${key}`);
          _pdfParseCache = mod[key];
          return _pdfParseCache;
        }
      }
    }

    console.error("[DocumentProcessor] pdf-parse: no callable export found");
    return null;
  } catch (err) {
    console.error("[DocumentProcessor] pdf-parse require error:", err.message);
    return null;
  }
}

// ════════════════════════════════════════════════════════
// Hash helpers
// ════════════════════════════════════════════════════════

function computeHash(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function isAlreadyProcessed(buffer) {
  const hash = computeHash(buffer);
  return _processedHashes.has(hash);
}

function markAsProcessed(buffer) {
  const hash = computeHash(buffer);
  _processedHashes.add(hash);
}

function getExtension(filename) {
  return path.extname(filename).toLowerCase();
}

function isSupported(filename) {
  return !!SUPPORTED_EXTENSIONS[getExtension(filename)];
}

function getFileCategory(filename) {
  return SUPPORTED_EXTENSIONS[getExtension(filename)] || null;
}

// ════════════════════════════════════════════════════════
// ✅ FIX: extractText — با PDF fix کامل
// ════════════════════════════════════════════════════════

async function extractText(buffer, filename) {
  const ext = getExtension(filename);
  const category = SUPPORTED_EXTENSIONS[ext] || "unknown";

  let text = "";
  let structure = null;
  const metadata = {
    filename,
    extension: ext,
    category,
    size: buffer.length,
    processedAt: new Date().toISOString(),
  };

  // ── Plain text files ─────────────────────────────────
  if (TEXT_EXTENSIONS.has(ext)) {
    text = buffer.toString("utf-8");

    if (ext === ".json") {
      try {
        const parsed = JSON.parse(text);
        structure = { type: "json", keys: Object.keys(parsed) };
        text = JSON.stringify(parsed, null, 2);
      } catch {
        structure = { type: "json", valid: false };
      }
    }

    if (ext === ".csv") {
      const lines = text.split("\n").filter((l) => l.trim());
      structure = {
        type: "csv",
        rows: lines.length,
        headers: lines[0] ? lines[0].split(",").map((h) => h.trim()) : [],
      };
    }
  }

  // ── Excel files ──────────────────────────────────────
  else if (EXCEL_EXTENSIONS.has(ext)) {
    try {
      const participants = parseParticipants(buffer);
      if (participants.length > 0) {
        structure = {
          type: "participants",
          count: participants.length,
          sample: participants.slice(0, 3),
        };
        text = `Excel file with ${participants.length} participants.\n`;
        text += participants
          .map(
            (p) =>
              `Name: ${p.fullName}, Phone: ${p.phoneNumber}, National Code: ${p.nationalCode}`,
          )
          .join("\n");
      } else {
        const questions = parseQuestions(buffer);
        if (questions.length > 0) {
          structure = {
            type: "questions",
            count: questions.length,
            sample: questions.slice(0, 3).map((q) => ({
              questionText: q.questionText?.slice(0, 100),
              questionType: q.questionType,
            })),
          };
          text = `Excel file with ${questions.length} questions.\n`;
        } else {
          const tbQuestions = parseTestBankQuestions(buffer);
          if (tbQuestions.length > 0) {
            structure = {
              type: "testbank_questions",
              count: tbQuestions.length,
              sample: tbQuestions.slice(0, 3).map((q) => ({
                questionText: q.questionText?.slice(0, 100),
                questionType: q.questionType,
              })),
            };
            text = `Excel file with ${tbQuestions.length} test bank questions.\n`;
          } else {
            text = `Excel file (${buffer.length} bytes) — could not auto-parse structure.`;
            structure = { type: "excel", parsed: false };
          }
        }
      }
    } catch (err) {
      text = `Excel file (${buffer.length} bytes) — parse error: ${err.message}`;
      structure = { type: "excel", error: err.message };
    }
  }

  // ── PDF ───────────────────────────────────────────────
  else if (ext === ".pdf") {
    text = await _parsePdf(buffer, filename);
    const isError = text.includes("parse error:") || text.includes("not a function");
    structure = {
      type: "pdf",
      size: buffer.length,
      parsed: !isError,
      error: isError ? text : null,
    };

    if (!isError) {
      try {
        const pdfParse = _loadPdfParse();
        if (pdfParse) {
          const result = await pdfParse(buffer);
          structure.pages = result.numpages || 0;
        }
      } catch (_) {}
    }
  }

  // ── DOCX ─────────────────────────────────────────────
  else if (ext === ".docx" || ext === ".doc") {
    try {
      const mammoth = require("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      text = String(result.value || "").trim();
      structure = { type: "docx", size: buffer.length };

      if (!text) {
        text = `DOCX document "${filename}" parsed but no text was extracted.`;
      }
    } catch (err) {
      text = `DOCX document "${filename}" parse error: ${err.message}`;
      structure = { type: "docx", size: buffer.length, error: err.message };
    }
  }

  // ── ZIP ──────────────────────────────────────────────
  else if (ext === ".zip") {
    text =
      `ZIP archive: "${filename}" (${(buffer.length / 1024).toFixed(1)} KB). ` +
      "Contains multiple files. Extract and process individually.";
    structure = { type: "zip", size: buffer.length };
  }

  // ── Unknown ──────────────────────────────────────────
  else {
    text = `File: "${filename}" (${(buffer.length / 1024).toFixed(1)} KB, ${category}).`;
    structure = { type: category, size: buffer.length };
  }

  return { text, structure, metadata };
}

// ════════════════════════════════════════════════════════
// ✅ FIX: _parsePdf — مقاوم با fallback های متعدد
// ════════════════════════════════════════════════════════

async function _parsePdf(buffer, filename) {
  // روش ۱: استفاده از _loadPdfParse
  try {
    const pdfParse = _loadPdfParse();
    if (typeof pdfParse === "function") {
      const result = await pdfParse(buffer);
      const text = String(result.text || "").trim();
      if (text && text.length > 10) {
        console.log(
          `[DocumentProcessor] PDF parsed OK: "${filename}" textLen=${text.length} pages=${result.numpages || 0}`,
        );
        return text;
      }
      console.warn(
        `[DocumentProcessor] PDF parsed but empty text: "${filename}"`,
      );
      return `PDF document "${filename}" parsed but no text was extracted. The PDF may be scanned/image-based.`;
    }
  } catch (err) {
    console.warn(
      `[DocumentProcessor] pdf-parse method 1 failed: ${err.message}`,
    );
  }

  try {
    const pdfParseModule = require("pdf-parse");
    const fn =
      typeof pdfParseModule === "function"
        ? pdfParseModule
        : pdfParseModule?.default;

    if (typeof fn === "function") {
      const result = await fn(buffer, {
        max: 0, // همه صفحات
      });
      const text = String(result.text || "").trim();
      if (text && text.length > 10) {
        console.log(
          `[DocumentProcessor] PDF parsed OK (method 2): "${filename}" textLen=${text.length}`,
        );
        return text;
      }
    }
  } catch (err) {
    console.warn(
      `[DocumentProcessor] pdf-parse method 2 failed: ${err.message}`,
    );
  }

  const errMsg = `PDF document "${filename}" could not be parsed. Please install pdf-parse: npm install pdf-parse@1.1.1`;
  console.error(`[DocumentProcessor] All PDF parse methods failed: "${filename}"`);
  console.error(`[DocumentProcessor] Fix: npm install pdf-parse@1.1.1`);
  return errMsg;
}

// ════════════════════════════════════════════════════════
// Participant extraction
// ════════════════════════════════════════════════════════

function extractParticipants(buffer, filename) {
  const ext = getExtension(filename);

  if (EXCEL_EXTENSIONS.has(ext)) {
    return parseParticipants(buffer);
  }

  if (ext === ".csv") {
    const text = buffer.toString("utf-8");
    const lines = text.split("\n").filter((l) => l.trim());
    if (lines.length < 2) return [];

    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const nameIdx = headers.findIndex((h) => /name|fullname|نام/i.test(h));
    const phoneIdx = headers.findIndex((h) =>
      /phone|mobile|موبایل|تلفن/i.test(h),
    );
    const codeIdx = headers.findIndex((h) => /national|code|ملی|کد/i.test(h));

    if (nameIdx === -1 || phoneIdx === -1) return [];

    const participants = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i]
        .split(",")
        .map((c) => c.trim().replace(/^"|"$/g, ""));
      if (cols[nameIdx]) {
        participants.push({
          fullName: cols[nameIdx],
          phoneNumber: phoneIdx >= 0 ? cols[phoneIdx] : "",
          nationalCode: codeIdx >= 0 ? cols[codeIdx] : "",
        });
      }
    }
    return participants;
  }

  return [];
}

// ════════════════════════════════════════════════════════
// Question extraction
// ════════════════════════════════════════════════════════

function extractQuestions(buffer, filename) {
  const ext = getExtension(filename);

  if (EXCEL_EXTENSIONS.has(ext)) {
    return parseQuestions(buffer);
  }

  if (ext === ".json") {
    try {
      const parsed = JSON.parse(buffer.toString("utf-8"));
      if (Array.isArray(parsed)) return parsed;
      if (parsed.questions && Array.isArray(parsed.questions))
        return parsed.questions;
    } catch {
      return [];
    }
  }

  return [];
}

// ════════════════════════════════════════════════════════
// Text chunking
// ════════════════════════════════════════════════════════

function chunkText(text, maxChunkSize = 2000) {
  if (!text || text.length <= maxChunkSize) {
    return [{ text, index: 0 }];
  }

  const chunks = [];
  const paragraphs = text.split(/\n\n+/);
  let current = "";
  let index = 0;

  for (const para of paragraphs) {
    if ((current + para).length > maxChunkSize && current.length > 0) {
      chunks.push({ text: current.trim(), index });
      index++;
      current = para;
    } else {
      current += (current ? "\n\n" : "") + para;
    }
  }

  if (current.trim()) {
    chunks.push({ text: current.trim(), index });
  }

  if (chunks.length === 1 && chunks[0].text.length > maxChunkSize) {
    const rawChunks = [];
    let i = 0;
    let pos = 0;
    while (pos < text.length) {
      rawChunks.push({ text: text.slice(pos, pos + maxChunkSize), index: i });
      pos += maxChunkSize;
      i++;
    }
    return rawChunks;
  }

  return chunks;
}

function clearProcessedCache() {
  _processedHashes.clear();
}

module.exports = {
  computeHash,
  isAlreadyProcessed,
  markAsProcessed,
  isSupported,
  getFileCategory,
  extractText,
  extractParticipants,
  extractQuestions,
  chunkText,
  clearProcessedCache,
  SUPPORTED_EXTENSIONS,
};