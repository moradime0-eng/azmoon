"use strict";

const KnowledgeDocument = require("../../../models/KnowledgeDocument");
const KnowledgeChunk = require("../../../models/KnowledgeChunk");

// ─── تنظیمات ──────────────────────────────────────────────
const MAX_CONTEXT_CHARS = 6000; // سقف متن تزریقی به prompt
const MAX_CHUNK_PREVIEW = 1200; // سقف هر قطعه
const CANDIDATE_MULTIPLIER = 8; // چند برابر limit نامزد بگیریم

// ─── واژه‌های بی‌اثر فارسی و انگلیسی ─────────────────────
const STOP_WORDS = new Set([
  "از",
  "به",
  "با",
  "در",
  "را",
  "که",
  "این",
  "آن",
  "برای",
  "تا",
  "و",
  "یا",
  "است",
  "هست",
  "بود",
  "شد",
  "می",
  "های",
  "ها",
  "یک",
  "من",
  "او",
  "ما",
  "چه",
  "چی",
  "کن",
  "کند",
  "کنید",
  "باید",
  "اگر",
  "هم",
  "نیز",
  "بر",
  "کدام",
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "to",
  "of",
  "in",
  "on",
  "and",
  "or",
  "for",
  "with",
  "what",
  "how",
  "do",
  "does",
  "this",
  "that",
  "it",
  "be",
]);

/**
 * @param {string} query
 * @returns {string[]}
 */
function tokenize(query) {
  return String(query || "")
    .toLowerCase()
    .replace(/[\u200c]/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .slice(0, 12);
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**

 * @param {string} text
 * @param {string[]} terms
 * @param {string} rawQuery
 * @returns {number}
 */
function scoreChunk(text, terms, rawQuery) {
  const lower = String(text || "").toLowerCase();
  if (!lower) return 0;

  let matched = 0;
  let tf = 0;

  for (const term of terms) {
    const re = new RegExp(escapeRegex(term), "g");
    const hits = (lower.match(re) || []).length;
    if (hits > 0) {
      matched++;
      tf += 1 + Math.log(hits);
    }
  }

  if (matched === 0) return 0;

  const coverage = matched / terms.length;
  const lengthPenalty = 1 / (1 + Math.log10(Math.max(100, lower.length) / 100));

  let score = coverage * 2 + tf * 0.3 * lengthPenalty;

  const phrase = String(rawQuery || "")
    .toLowerCase()
    .trim();
  if (phrase.length > 8 && lower.includes(phrase)) score += 3;

  return score;
}

/**

 * @param {string} text
 * @param {string[]} terms
 * @param {number} maxLen
 * @returns {string}
 */
function extractRelevantWindow(text, terms, maxLen = MAX_CHUNK_PREVIEW) {
  const s = String(text || "");
  if (s.length <= maxLen) return s;

  const lower = s.toLowerCase();
  let firstIdx = -1;
  for (const t of terms) {
    const i = lower.indexOf(t);
    if (i >= 0 && (firstIdx === -1 || i < firstIdx)) firstIdx = i;
  }
  if (firstIdx === -1) return s.slice(0, maxLen) + "…";

  const start = Math.max(0, firstIdx - Math.floor(maxLen * 0.3));
  const end = Math.min(s.length, start + maxLen);
  return (
    (start > 0 ? "…" : "") + s.slice(start, end) + (end < s.length ? "…" : "")
  );
}

// ═══════════════════════════════════════════════════════════
// جستجو
// ═══════════════════════════════════════════════════════════

/**
 *
 * @param {object} params
 * @param {string} params.query        متن جستجو
 * @param {number} [params.limit=5]    تعداد نتایج
 * @param {string} [params.sessionId]  محدود کردن به اسناد یک سشن
 * @param {string[]} [params.topics]   فیلتر موضوعی
 * @param {string[]} [params.documentIds] فیلتر به اسناد مشخص
 * @param {boolean} [params.globalScope=true] آیا اسناد خارج از سشن هم جستجو شوند
 * @returns {Promise<Array>}
 */
async function search(params = {}) {
  const {
    query,
    limit = 5,
    sessionId,
    topics,
    documentIds,
    globalScope = true,
  } = params;

  const terms = tokenize(query);
  if (terms.length === 0) return [];

  // ── ۱. تعیین دامنه اسناد ────────────────────────────────
  const docFilter = { isProcessed: true };
  if (Array.isArray(topics) && topics.length > 0)
    docFilter.topics = { $in: topics };
  if (Array.isArray(documentIds) && documentIds.length > 0)
    docFilter._id = { $in: documentIds };
  if (sessionId && !globalScope) docFilter.sessionId = sessionId;

  const docs = await KnowledgeDocument.find(docFilter)
    .select("originalName documentType topics sessionId chunkCount")
    .limit(500)
    .lean();

  if (docs.length === 0) return [];

  const docMap = new Map(docs.map((d) => [String(d._id), d]));
  const docIds = docs.map((d) => d._id);

  // ── ۲. نامزدگیری قطعات ─────────────────────────────────
  const candidateLimit = Math.max(30, limit * CANDIDATE_MULTIPLIER);
  let chunks = [];

  try {
    chunks = await KnowledgeChunk.find(
      { documentId: { $in: docIds }, $text: { $search: terms.join(" ") } },
      { score: { $meta: "textScore" } },
    )
      .sort({ score: { $meta: "textScore" } })
      .limit(candidateLimit)
      .lean();
  } catch (err) {
    chunks = [];
  }

  if (chunks.length < limit) {
    const orConditions = terms.map((t) => ({
      text: new RegExp(escapeRegex(t), "i"),
    }));
    const regexChunks = await KnowledgeChunk.find({
      documentId: { $in: docIds },
      $or: orConditions,
    })
      .limit(candidateLimit)
      .lean();

    const seen = new Set(chunks.map((c) => String(c._id)));
    for (const c of regexChunks) {
      if (!seen.has(String(c._id))) {
        chunks.push(c);
        seen.add(String(c._id));
      }
    }
  }

  if (chunks.length === 0) return [];

  // ── ۳. رتبه‌بندی ────────────────────────────────────────
  const scored = chunks
    .map((c) => ({ chunk: c, score: scoreChunk(c.text, terms, query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ chunk, score }) => {
    const doc = docMap.get(String(chunk.documentId)) || {};
    return {
      documentId: String(chunk.documentId),
      chunkId: String(chunk._id),
      chunkIndex: chunk.index,
      title: doc.originalName || "سند",
      documentType: doc.documentType || "other",
      topics: doc.topics || [],
      text: extractRelevantWindow(chunk.text, terms),
      score: Math.round(score * 100) / 100,
    };
  });
}

// ═══════════════════════════════════════════════════════════
// اسناد
// ═══════════════════════════════════════════════════════════

async function getSessionDocuments(sessionId) {
  if (!sessionId) return [];
  return KnowledgeDocument.find({ sessionId })
    .select("originalName documentType topics textLength chunkCount createdAt")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
}

async function listAllDocuments({ limit = 20 } = {}) {
  return KnowledgeDocument.find({ isProcessed: true })
    .select(
      "originalName documentType topics textLength chunkCount sessionId createdAt",
    )
    .sort({ createdAt: -1 })
    .limit(Math.min(limit, 100))
    .lean();
}

async function getDocument(docId) {
  return KnowledgeDocument.findById(docId).lean();
}

async function getDocumentChunks(docId) {
  return KnowledgeChunk.find({ documentId: docId }).sort({ index: 1 }).lean();
}

async function deleteDocument(docId) {
  const doc = await KnowledgeDocument.findById(docId)
    .select("originalName")
    .lean();
  if (!doc) throw new Error("سند یافت نشد.");
  await Promise.all([
    KnowledgeChunk.deleteMany({ documentId: docId }),
    KnowledgeDocument.findByIdAndDelete(docId),
  ]);
  return { success: true, title: doc.originalName };
}

// ═══════════════════════════════════════════════════════════
// ساخت Context برای prompt
// ═══════════════════════════════════════════════════════════

/**

 * @param {string} query
 * @param {string} [sessionId]
 * @param {object} [options]
 * @param {number} [options.limit=3]
 * @param {number} [options.maxChars]
 * @param {boolean} [options.listDocuments=true]
 * @returns {Promise<string>}
 */
async function buildKnowledgeContext(query, sessionId, options = {}) {
  const {
    limit = 3,
    maxChars = MAX_CONTEXT_CHARS,
    listDocuments = true,
  } = options;
  const parts = [];
  let budget = maxChars;

  // ── فهرست اسناد سشن ────────────────────────────────────
  if (listDocuments && sessionId) {
    try {
      const docs = await getSessionDocuments(sessionId);
      if (docs.length > 0) {
        parts.push("📚 **اسناد بارگذاری‌شده در این گفتگو:**");
        for (const d of docs.slice(0, 10)) {
          parts.push(
            `  - ${d.originalName} (${d.documentType}، ${d.chunkCount || 0} بخش)`,
          );
        }
        parts.push("");
      }
    } catch (err) {
      console.warn("[Knowledge] خطا در فهرست اسناد:", err.message);
    }
  }

  // ── محتوای مرتبط ───────────────────────────────────────
  if (query) {
    try {
      const results = await search({ query, limit, sessionId });
      if (results.length > 0) {
        parts.push("📄 **محتوای مرتبط از اسناد:**");
        parts.push("");
        for (const r of results) {
          const header = `▸ از «${r.title}» (بخش ${r.chunkIndex + 1}، امتیاز ${r.score}):`;
          const body = r.text;
          const cost = header.length + body.length + 4;
          if (cost > budget) break; // کنترل هزینه توکن
          budget -= cost;
          parts.push(header);
          parts.push(body);
          parts.push("");
        }
      }
    } catch (err) {
      console.warn("[Knowledge] خطا در جستجو:", err.message);
    }
  }

  return parts.join("\n");
}

/**

 * @param {object} params
 * @param {string} params.topics موضوعات بانک سوال
 * @param {string} [params.title]
 * @param {string} [params.sessionId]
 * @param {number} [params.maxChars=8000]
 * @returns {Promise<string>} متن منبع برای تزریق به fileContext
 */
async function buildGenerationContext({
  topics,
  title,
  sessionId,
  maxChars = 8000,
}) {
  const query = [topics, title].filter(Boolean).join(" ");
  if (!query) return "";

  // برای تولید سوال، قطعات بیشتری لازم است
  const results = await search({ query, limit: 8, sessionId });
  if (results.length === 0) return "";

  const parts = ["محتوای منبع (سوالات را بر اساس این متن بسازید):", ""];
  let budget = maxChars;

  for (const r of results) {
    const block = `--- ${r.title} (بخش ${r.chunkIndex + 1}) ---\n${r.text}\n`;
    if (block.length > budget) break;
    budget -= block.length;
    parts.push(block);
  }

  return parts.length > 2 ? parts.join("\n") : "";
}

module.exports = {
  search,
  getSessionDocuments,
  listAllDocuments,
  getDocument,
  getDocumentChunks,
  deleteDocument,
  buildKnowledgeContext,
  buildGenerationContext,
  tokenize,
  scoreChunk,
  extractRelevantWindow,
};
