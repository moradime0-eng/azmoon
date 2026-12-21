"use strict";

const mongoose = require("mongoose");

const ConversationManager = require("./conversationManager");
const ActionExecutor = require("./actionExecutor");
const {
  buildAgentSystemPrompt,
  buildSummary,
} = require("./agentPromptBuilder");
const ContextBuilder = require("./contextBuilder");
const AIAuditLog = require("../../models/AIAuditLog");
const { chatCompletionText } = require("../ai/openRouterClient");

const ExamWizard = require("./examWizard");
const OptionLoaders = require("./optionLoaders");

// ════════════════════════════════════════════════════════
// Constants
// ════════════════════════════════════════════════════════

const POSITIVE_RESPONSES = [
  "بله",
  "آره",
  "اره",
  "باشه",
  "حله",
  "درسته",
  "تایید",
  "تأیید",
  "قبول",
  "بساز",
  "ساخت",
  "ایجاد",
  "اجرا",
  "انجام",
  "بسازش",
  "اوکی",
  "ok",
  "okay",
  "yes",
  "yep",
  "confirm",
  "approved",
  "build",
  "create",
  "go ahead",
  "sure",
  "absolutely",
  "proceed",
];

const NEGATIVE_RESPONSES = [
  "نه",
  "خیر",
  "لغو",
  "نفی",
  "غلط",
  "اشتباه",
  "نبساز",
  "بیخیال",
  "ولش",
  "نکن",
  "cancel",
  "no",
  "nope",
  "reject",
  "wrong",
  "stop",
  "abort",
];

const CANCEL_ONLY = ["رد"];

function _isPositiveResponse(message) {
  if (!message) return false;
  const lower = String(message).toLowerCase().trim();
  return POSITIVE_RESPONSES.some(
    (p) => lower === p || lower.startsWith(p + " "),
  );
}

function _isNegativeResponse(message) {
  if (!message) return false;
  const lower = String(message).toLowerCase().trim();
  if (CANCEL_ONLY.some((p) => lower === p)) return true;
  return NEGATIVE_RESPONSES.some(
    (p) => lower === p || lower.startsWith(p + " "),
  );
}

const FA_DIGIT_MAP = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

const FA_NUMBER_WORDS = {
  صفر: 0,
  یک: 1,
  یه: 1,
  يک: 1,
  دو: 2,
  سه: 3,
  چهار: 4,
  پنج: 5,
  شش: 6,
  هفت: 7,
  هشت: 8,
  نه: 9,
  ده: 10,
  یازده: 11,
  دوازده: 12,
  سیزده: 13,
  چهارده: 14,
  پانزده: 15,
  شانزده: 16,
  هفده: 17,
  هجده: 18,
  نوزده: 19,
  بیست: 20,
  سی: 30,
  چهل: 40,
  پنجاه: 50,
  شصت: 60,
  هفتاد: 70,
  هشتاد: 80,
  نود: 90,
  صد: 100,
};

function _normalizeLooseText(input) {
  return String(input || "")
    .replace(/[۰-۹٠-٩]/g, (d) => FA_DIGIT_MAP[d] || d)
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[أإٱآ]/g, "ا")
    .replace(/\s+/g, " ")
    .trim();
}

function _cleanupCapturedText(s) {
  return String(s || "")
    .replace(/^["'«]+/, "")
    .replace(/["'»]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function _parsePersianNumberPhrase(phrase) {
  const normalized = _normalizeLooseText(phrase);
  if (!normalized) return null;
  if (FA_NUMBER_WORDS[normalized] !== undefined)
    return FA_NUMBER_WORDS[normalized];
  const tokens = normalized
    .split(/\s+/)
    .filter((t) => t === "و" || FA_NUMBER_WORDS[t] !== undefined);
  if (!tokens.length) return null;
  let total = 0,
    current = 0;
  for (const token of tokens) {
    if (token === "و") continue;
    const value = FA_NUMBER_WORDS[token];
    if (value === undefined) continue;
    if (value === 100) current = current === 0 ? 100 : current * 100;
    else current += value;
  }
  total += current;
  return total > 0 ? total : null;
}

function _parseFlexibleCount(text) {
  const normalized = _normalizeLooseText(text);

  if (/^\d+$/.test(normalized.trim())) {
    const n = parseInt(normalized.trim(), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 500) {
      console.log(`[parseFlexibleCount] pure number: ${n}`);
      return n;
    }
  }

  if (
    /^(?:یک|يه|یه|1)\s*بانک(?:\s*(?:سوال|سؤال|آزمون|ازمون))?\s*(?:بساز|ایجاد|درست\s*کن|build|create|make)?$/i.test(
      normalized,
    )
  ) {
    return null;
  }

  const directPatterns = [
    /(?:تعداد|count)\s*[:：]?\s*(\d+)/i,
    /(\d+)\s*(?:تا\s*)?(?:سوال|سؤال|question)\b/i,
    /(\d+)\s*سواله\b/i,
    /(?:سوال|سؤال|question)\s+(\d+)\b/i,
  ];

  for (const pattern of directPatterns) {
    const m = normalized.match(pattern);
    if (m?.[1]) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 500) {
        console.log(
          `[parseFlexibleCount] direct match: pattern="${pattern}" n=${n}`,
        );
        return n;
      }
    }
  }

  const beforeTypePatterns = [
    /(\d+)\s*(?:تستی|عددی|تشریحی|ترکیبی|mixed|test|numerical|descriptive)\b/i,
  ];

  for (const pattern of beforeTypePatterns) {
    const m = normalized.match(pattern);
    if (m?.[1]) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 500) {
        console.log(`[parseFlexibleCount] type-pattern match: n=${n}`);
        return n;
      }
    }
  }

  const wordPatterns = [
    /(?:تعداد|count)\s*[:：]?\s*([^\n،,\d]{1,30})/i,
    /([^\n\d،,]{1,20})\s*(?:تا\s*)?(?:سوال|سؤال|question)\b/i,
  ];

  for (const pattern of wordPatterns) {
    const m = normalized.match(pattern);
    if (m?.[1]) {
      const candidate = m[1].trim();
      const normalizedCandidate = _normalizeLooseText(candidate);

      if (
        /(?:^|\s)بانک(?:\s|$)|question\s*bank|test\s*bank/i.test(
          normalizedCandidate,
        ) ||
        /^(?:یک|یه|1)\s*بانک(?:\s*(?:سوال|سؤال|آزمون|ازمون))?$/i.test(
          normalizedCandidate,
        )
      ) {
        continue;
      }

      const n = _parsePersianNumberPhrase(candidate);
      if (Number.isFinite(n) && n > 0 && n <= 500) {
        console.log(
          `[parseFlexibleCount] word-phrase match: "${candidate}" n=${n}`,
        );
        return n;
      }
    }
  }

  if (/سوال|سؤال|question|count|تعداد/i.test(normalized)) {
    const allNums = normalized.match(/\d+/g);
    if (allNums) {
      for (const numStr of allNums) {
        const n = parseInt(numStr, 10);
        if (Number.isFinite(n) && n >= 2 && n <= 500) {
          console.log(`[parseFlexibleCount] fallback number: ${n}`);
          return n;
        }
      }
    }
  }

  return null;
}

function _extractExplicitTitle(text) {
  const raw = String(text || "");
  const patterns = [
    /(?:به\s*عنوان|با\s*عنوان|عنوان(?:\s*بانک\s*(?:سوال|ازمون|آزمون))?|title)\s*[:：]?\s*[«"]?(.+?)[»"]?(?=\s+(?:که|با|دار(?:ه|د)|حاوی|شامل|بساز|ایجاد|درست\s*کن|create|build|make)\b|[،,\n]|$)/i,
    /(?:named|called|titled)\s*[«"]?(.+?)[»"]?(?=\s+(?:that|with|having|contains|create|build|make)\b|[,\n]|$)/i,
  ];
  for (const pattern of patterns) {
    const m = raw.match(pattern);
    if (m?.[1]) {
      const title = _cleanupCapturedText(m[1]);
      if (title.length >= 2) return title;
    }
  }
  return null;
}

function _extractTopicsText(text) {
  const raw = String(text || "");
  const patterns = [
    /موضوعات?\s*(?:سوالات?)?\s*(?:اینه|اینهاست|هست|است|عبارت(?:ند)?\s*از)?\s*[:：]?\s*(.+)$/is,
    /(?:topics?|subject\s*areas?)\s*[:：]?\s*(.+)$/is,
    /(?:درباره|about|covering)\s*(.+)$/is,
  ];
  for (const pattern of patterns) {
    const m = raw.match(pattern);
    if (m?.[1]) {
      const value = _cleanupCapturedText(m[1]).slice(0, 700);
      if (value.length >= 3) return value;
    }
  }
  return null;
}

// ════════════════════════════════════════════════════════
// Thinking stripper
// ════════════════════════════════════════════════════════

function _stripThinking(text) {
  if (!text || typeof text !== "string") return text;
  let cleaned = text;
  const tags = [
    "think",
    "thinking",
    "reasoning",
    "analysis",
    "reflection",
    "scratchpad",
    "cot",
  ];
  for (const tag of tags) {
    cleaned = cleaned.replace(
      new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, "gi"),
      "",
    );
    cleaned = cleaned.replace(new RegExp(`<${tag}>[\\s\\S]*$`, "gi"), "");
  }
  cleaned = cleaned.replace(
    /```(?:thinking|reasoning|analysis|cot)[\s\S]*?```/gi,
    "",
  );
  cleaned = cleaned.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "");
  cleaned = cleaned.replace(/<tool_call>[\s\S]*$/gi, "");
  cleaned = cleaned.replace(/<arg_key>[\s\S]*?<\/arg_key>/gi, "");
  cleaned = cleaned.replace(/<arg_value>[\s\S]*?<\/arg_value>/gi, "");
  cleaned = cleaned.replace(/```tool_call[\s\S]*?```/gi, "");
  const persianThinkingPrefixes = [
    /^(بذار|فکر کنم|باید اول|اول باید|نگاه کنم|در واقع|شاید|خب،|گام \d+:|تحلیل:|استدلال:|تفکر:)/,
    /^(let me|let's think|i think|i should|i will first|i need to|looking at|actually,|maybe,|hmm,|well,)/i,
    /^(step \d+:|analysis:|reasoning:|thinking:|note:|considering|my thinking|chain of thought)/i,
  ];
  cleaned = cleaned
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !persianThinkingPrefixes.some((p) => p.test(trimmed));
    })
    .join("\n");
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();
  return cleaned.length > 5 ? cleaned : text;
}

// ════════════════════════════════════════════════════════
// Dataset command detection
// ════════════════════════════════════════════════════════

const DATASET_COMMAND_PATTERNS = [
  /^(?:برای\s+)?(?:این\s+|همون\s+|همان\s+|اون\s+|آن\s+)?(?:بانک\s*(?:سوال|سؤال)?\s*)?(?:دیتاست|پاسخنامه|پاسخ\s*نامه|answer\s*key)\s*(?:بساز|ایجاد\s*کن|ساخت|create|build|make|بده)$/i,
  /^(?:دیتاست|پاسخنامه|پاسخ\s*نامه|dataset|answer\s*key)\s*(?:بساز|ایجاد\s*کن|ساخت|create|build|make|بده)$/i,
  /^(?:بساز|ایجاد\s*کن|ساخت|create|build|make)\s*(?:دیتاست|پاسخنامه|پاسخ\s*نامه|dataset|answer\s*key)$/i,
  /(?:دیتاستش|پاسخنامه.?اش|براش\s*(?:دیتاست|پاسخنامه))\s*(?:رو\s*)?(?:بساز|ایجاد|ساخت|بده)/i,
  /برای\s+(?:همون|همان|اون|آن|بانک|قبلی)\s+.*(?:دیتاست|پاسخنامه)\s*(?:بساز|ایجاد|ساخت)/i,
  /create\s+(?:a\s+)?(?:dataset|answer\s*key)\s+(?:for|from)\s+(?:this|that|the|it)/i,
  /(?:for\s+(?:it|this|that|the\s+bank))\s+(?:create|build|make)\s+(?:a\s+)?(?:dataset|answer\s*key)/i,
  /^دیتاست\s*بساز$/i,
  /^دیتاست$/i,
];

function _isDatasetCreationCommand(message) {
  const trimmed = String(message || "").trim();
  return DATASET_COMMAND_PATTERNS.some((p) => p.test(trimmed));
}

function _isDatasetRequest(message) {
  return /دیتاست|dataset|پاسخنامه|پاسخ.?نامه|answer.?key/i.test(
    String(message || ""),
  );
}

function _containsPronounReference(message) {
  const lower = String(message || "")
    .toLowerCase()
    .trim();
  const SHORTHAND_FA = [
    "براش",
    "برای همون",
    "برای آن",
    "برای همان",
    "برای اون",
    "همون بانک",
    "همان بانک",
    "بانک قبلی",
    "بانک سوال قبلی",
    "برای همون بانک",
    "برای اون بانک",
    "برای بانک",
    "دیتاستش",
    "دیتاست همون",
    "پاسخنامه همون",
    "بسازش",
    "ایجادش",
    "این بانک",
  ];
  const SHORTHAND_EN = [
    "for it",
    "for that",
    "for the same",
    "same bank",
    "previous bank",
    "that bank",
    "the bank",
    "for the bank",
    "create it",
    "build it",
    "make it",
    "this bank",
  ];
  return (
    SHORTHAND_FA.some((p) => lower.includes(p)) ||
    SHORTHAND_EN.some((p) => lower.includes(p))
  );
}

function _resolveTestBankId(message, frontendContext, sessionMemory) {
  const text = String(message || "");
  const explicitId = text.match(/\b([0-9a-fA-F]{24})\b/)?.[1];
  if (explicitId)
    return { id: explicitId, title: null, source: "explicit_message" };
  if (frontendContext?.lastTestBank?.id) {
    return {
      id: frontendContext.lastTestBank.id,
      title: frontendContext.lastTestBank.title || null,
      source: "context.lastTestBank",
    };
  }
  if (frontendContext?.slots?.testBankId) {
    return {
      id: frontendContext.slots.testBankId,
      title: frontendContext.slots.testBankTitle || null,
      source: "context.slots.testBankId",
    };
  }
  if (sessionMemory?.lastTestBankId) {
    return {
      id: String(sessionMemory.lastTestBankId),
      title: sessionMemory.lastTestBankTitle || null,
      source: "session_memory",
    };
  }
  const resources = frontendContext?.createdResources || [];
  const latestBank = [...resources]
    .reverse()
    .find((r) => r.type === "testbank");
  if (latestBank) {
    return {
      id: latestBank.id,
      title: latestBank.title || null,
      source: "context.createdResources",
    };
  }
  return { id: null, title: null, source: "none" };
}

// ════════════════════════════════════════════════════════
// Dataset params extractor
// ════════════════════════════════════════════════════════

function _extractDatasetParams(message) {
  const text = String(message || "");
  const params = {};
  const titleMatch = text.match(
    /(?:عنوان\s*دیتاست|نام\s*دیتاست|dataset\s*title|title)\s*[:：]\s*([^\n]+)/i,
  );
  if (titleMatch?.[1]) {
    const cleaned = _cleanupCapturedText(titleMatch[1]);
    if (cleaned.length >= 2) params.title = cleaned;
  }
  if (!params.title) {
    const quoteMatch = text.match(
      /(?:عنوان|با\s*نام|به\s*نام)\s*[«"']([^»"'\n]+)[»"']/i,
    );
    if (quoteMatch?.[1]) params.title = _cleanupCapturedText(quoteMatch[1]);
  }
  if (/آموزشی|educational/i.test(text)) params.version = "educational";
  else if (/دقیق(?!\s*تر)|precise/i.test(text)) params.version = "precise";
  else if (/تقریبی|approximate/i.test(text)) params.version = "approximate";
  else if (/ساده|simplified/i.test(text)) params.version = "simplified";
  else if (/پیشرفته|advanced/i.test(text)) params.version = "advanced";
  else if (/استاندارد|standard/i.test(text)) params.version = "standard";
  const precisionMatch =
    text.match(/(\d+)\s*رقم\s*اعشار/i) ||
    text.match(/(?:precision|دقت)\s*[:：]?\s*(\d+)/i);
  if (precisionMatch?.[1]) {
    const p = parseInt(precisionMatch[1], 10);
    if (p >= 0 && p <= 15) params.defaultPrecision = p;
  }
  const toleranceMatch = text.match(
    /(?:تلرانس|tolerance)\s*[:：]?\s*([0-9۰-۹.]+)/i,
  );
  if (toleranceMatch?.[1]) {
    const t = Number(_normalizeLooseText(toleranceMatch[1]));
    if (Number.isFinite(t) && t >= 0) params.defaultTolerance = t;
  }
  if (/کسری|fraction/i.test(text)) params.defaultAnswerFormat = "fraction";
  else if (/علمی|scientific|نمای\s*علمی/i.test(text))
    params.defaultAnswerFormat = "scientific";
  else if (/صحیح|integer/i.test(text)) params.defaultAnswerFormat = "integer";
  else if (/اعشاری|decimal/i.test(text)) params.defaultAnswerFormat = "decimal";
  if (/ارقام\s*فارسی|اعداد\s*فارسی|persian\s*digits?/i.test(text)) {
    params.defaultNumeralSystem = "persian";
  } else if (/ارقام\s*لاتین|اعداد\s*لاتین|latin\s*digits?/i.test(text)) {
    params.defaultNumeralSystem = "latin";
  }
  const descMatch = text.match(/(?:توضیحات|description)\s*[:：]\s*([^\n]+)/i);
  if (descMatch?.[1]) params.description = descMatch[1].trim();
  return params;
}

// ════════════════════════════════════════════════════════
// _applyDatasetPreviewDefaults
// ════════════════════════════════════════════════════════

async function _applyDatasetPreviewDefaults(data) {
  try {
    const Dataset = require("../../models/Dataset");
    const Formatter = require("../../utils/datasetAnswerFormatter");
    if (!data?.testBankId) return data;
    const testBankIdStr = String(data.testBankId).trim();
    if (!mongoose.Types.ObjectId.isValid(testBankIdStr)) {
      console.warn(
        "[Orchestrator] _applyDatasetPreviewDefaults: invalid testBankId:",
        testBankIdStr,
      );
      return data;
    }
    const bankObjectId = new mongoose.Types.ObjectId(testBankIdStr);
    const count = await Dataset.countDocuments({ testBankId: bankObjectId });
    console.log(
      `[Orchestrator] _applyDatasetPreviewDefaults: bank=${testBankIdStr.slice(-6)} existing=${count}`,
    );
    const resolved = Formatter.resolveDatasetConfig(
      {
        version: data.version,
        defaultPrecision: data.defaultPrecision,
        defaultTolerance: data.defaultTolerance,
        defaultAnswerFormat: data.defaultAnswerFormat,
        defaultNumeralSystem: data.defaultNumeralSystem,
        generationInstructions: data.generationInstructions || "",
      },
      { datasetOrdinal: count },
    );
    console.log(
      `[Orchestrator] Auto-profile for dataset #${count + 1}: ${resolved.meta.profileKey}`,
    );
    return {
      ...data,
      version: resolved.config.version,
      defaultPrecision: resolved.config.defaultPrecision,
      defaultTolerance: resolved.config.defaultTolerance,
      defaultAnswerFormat: resolved.config.defaultAnswerFormat,
      defaultNumeralSystem: resolved.config.defaultNumeralSystem,
      generationInstructions: resolved.config.generationInstructions || "",
      autoProfile: resolved.meta.autoProfile,
      autoProfileLabel: resolved.meta.profileKey,
    };
  } catch (err) {
    console.warn(
      "[Orchestrator] _applyDatasetPreviewDefaults error:",
      err.message,
    );
    return data;
  }
}

function _sampleContextText(text, maxTotalChars = 20000) {
  const raw = String(text || "");
  if (!raw || raw.length === 0) return "";
  if (raw.length <= maxTotalChars) return raw;

  if (raw.includes("--- آغاز فایل") || raw.includes("--- بخش")) {
    return raw.slice(0, maxTotalChars);
  }

  const totalLen = raw.length;
  const headSize = 5000;
  const head = raw.slice(0, headSize);
  const remainingSize = maxTotalChars - headSize;
  const chunkSize = Math.floor(remainingSize / 6);
  const positions = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];

  const parts = [
    `--- آغاز فایل / عنوان / فهرست مطالب ---\n${head}`,
    ...positions.map((pos, idx) => {
      const start = Math.floor(totalLen * pos);
      const chunk = raw.slice(start, start + chunkSize);
      return (
        `--- بخش ${idx + 2} (موقعیت ${Math.round(pos * 100)}٪ فایل) ---\n` +
        chunk
      );
    }),
  ];

  const sampled = parts.join("\n\n");
  console.log(
    `[Orchestrator] _sampleContextText: ` +
      `original=${raw.length} → sampled=${sampled.length} chars ` +
      `(head=${headSize} + 6×${chunkSize})`,
  );
  return sampled;
}

async function _resolveFileContext(session, sessionId, topic = "") {
  const files = session?.uploadedFiles || [];
  if (files.length > 0) {
    for (let i = files.length - 1; i >= 0; i--) {
      const text = files[i]?.textContent || "";
      if (text && text.length > 10) {
        const sampled = _sampleContextText(text, 20000);
        console.log(
          `[Orchestrator] ✅ fileContext from session: ` +
            `file="${files[i].originalName}" ` +
            `original=${text.length} chars → sampled=${sampled.length} chars`,
        );
        return sampled;
      }
    }
  }

  if (sessionId) {
    try {
      const knowledgeAction = require("./actions/knowledgeAction");
      const searchQuery =
        topic && topic.length >= 3 ? topic : "محتوای فایل آپلود شده";

      const results = await knowledgeAction.search({
        query: searchQuery,
        sessionId,
        limit: 8,
        globalScope: false,
      });

      if (results && results.length > 0) {
        const context = results.map((r) => r.text).join("\n\n");
        if (context.trim().length > 50) {
          const sampled = _sampleContextText(context, 20000);
          console.log(
            `[Orchestrator] ✅ fileContext from session knowledge: ` +
              `${results.length} chunks, length=${sampled.length}`,
          );
          return sampled;
        }
      }
    } catch (err) {
      console.warn(
        "[Orchestrator] session knowledge search failed:",
        err.message,
      );
    }
  }

  console.log(
    "[Orchestrator] ⚠️ No fileContext found — generating without context",
  );
  return null;
}

// ════════════════════════════════════════════════════════
// Exam reference helpers
// ════════════════════════════════════════════════════════

function _extractExamReference(message) {
  const text = String(message || "");
  const ref = {};
  const objectId = text.match(/\b([0-9a-fA-F]{24})\b/);
  if (objectId) {
    ref.testId = objectId[1];
    return ref;
  }
  const testCodeMatch = text.match(
    /(?:کد\s*آزمون|test\s*code)\s*[:：]?\s*([A-Za-z0-9@._-]+)/i,
  );
  if (testCodeMatch) {
    ref.testCode = testCodeMatch[1].trim().toUpperCase();
    return ref;
  }
  const titleMatch = text.match(
    /(?:به|در)?\s*(?:این\s*)?(?:آزمون|ازمون|exam|test)\s+[«"]?([^"»\n]+)$/i,
  );
  if (titleMatch) {
    const title = titleMatch[1].trim();
    if (title && !/^(این|همین)$/i.test(title)) {
      ref.testTitle = title;
      return ref;
    }
  }
  return ref;
}

function _hasExamReference(ref) {
  return !!(ref?.testId || ref?.testCode || ref?.testTitle);
}

function _buildExamRefLabel(ref, isFa) {
  if (!ref) return isFa ? "بدون آزمون" : "without exam";
  if (ref.testId) return `ID: \`${ref.testId}\``;
  if (ref.testCode)
    return isFa ? `کد: \`${ref.testCode}\`` : `Code: \`${ref.testCode}\``;
  if (ref.testTitle) return `«${ref.testTitle}»`;
  return isFa ? "بدون آزمون" : "without exam";
}

function _isNoExamResponse(message) {
  const t = String(message || "")
    .trim()
    .toLowerCase();
  return [
    "بدون آزمون",
    "فقط ثبت کن",
    "فقط وارد کن",
    "بدون تست",
    "no exam",
    "just import",
    "only import",
  ].includes(t);
}

function _getLatestUploadedParticipantBatch(session) {
  const files = session?.uploadedFiles || [];
  const found = [...files]
    .reverse()
    .find(
      (f) =>
        Array.isArray(f.parsedParticipants) && f.parsedParticipants.length > 0,
    );
  if (!found) return null;
  return { participants: found.parsedParticipants, source: found.originalName };
}

function _extractParticipantParams(message) {
  const text = String(message || "");
  const params = {};
  Object.assign(params, _extractExamReference(text));
  const nameMatch = text.match(
    /(?:نام\s*و\s*نام\s*خانوادگی|نام\s*کامل|full\s*name|name)\s*[:：]\s*([^\n،,]+)/i,
  );
  if (nameMatch) params.fullName = nameMatch[1].trim();
  const phoneMatch = text.match(
    /(?:شماره\s*تلفن|شماره\s*موبایل|تلفن|موبایل|phone|mobile)\s*[:：]\s*([0-9۰-۹+\-\s]{10,20})/i,
  );
  if (phoneMatch) params.phoneNumber = phoneMatch[1].trim().replace(/\s+/g, "");
  const codeMatch = text.match(
    /(?:کد\s*ملی|کدملی|national\s*code|national\s*id)\s*[:：]\s*([0-9۰-۹]{8,12})/i,
  );
  if (codeMatch) params.nationalCode = codeMatch[1].trim();
  return params;
}

function _hasEnoughSingleParticipantData(params) {
  return !!(params.fullName && params.phoneNumber && params.nationalCode);
}

// ════════════════════════════════════════════════════════
// TestBank param helpers
// ════════════════════════════════════════════════════════

function _parseQuestionMode(rawValue) {
  const raw = String(rawValue || "")
    .trim()
    .toLowerCase();
  if (/mixed|ترکیبی/i.test(raw)) return "mixed";
  const hasTest = /(?:^|\s)(test|تستی|چهارگزینه)/i.test(raw);
  const hasDesc = /descriptive|تشریحی/i.test(raw);
  const hasNum = /numerical|numberical|numeric|عددی/i.test(raw);
  const count = (hasTest ? 1 : 0) + (hasDesc ? 1 : 0) + (hasNum ? 1 : 0);
  if (count >= 2) return "mixed";
  if (hasNum) return "numerical";
  if (hasDesc) return "descriptive";
  if (hasTest) return "test";
  return null;
}

function _parseDirectTestBankRequest(message) {
  const text = String(message || "").trim();
  const params = {};

  const count = _parseFlexibleCount(text);
  if (count) params.count = Math.max(1, Math.min(100, count));

  const explicitTitle = _extractExplicitTitle(text);
  if (explicitTitle) {
    params.title = explicitTitle
      .replace(/^[:：\s]+/, "")
      .replace(/[:：\s]+$/, "")
      .trim();
  }

  if (!params.title) {
    const namePatterns = [
      /(?:به\s*نام|با\s*نام|نام(?:\s*بانک)?)\s*[:：]?\s*[«"']?([^«»"'\s،,\n]{2,50})[»"']?/i,
      /(?:named?|called?|titled?)\s*[«"']?([^«»"'\s،,\n]{2,50})[»"']?/i,
    ];
    for (const p of namePatterns) {
      const m = text.match(p);
      if (m?.[1]) {
        const candidate = _cleanupCapturedText(m[1])
          .replace(/^[:：\s]+/, "")
          .replace(/[:：\s]+$/, "")
          .trim();
        if (candidate.length >= 2 && candidate.length <= 50) {
          params.title = candidate;
          break;
        }
      }
    }
    if (!params.title) {
      const simple = text.match(/(?:به\s*نام|با\s*نام|نام)\s*[:：]?\s*(\S+)/i);
      if (simple?.[1]) {
        const candidate = _cleanupCapturedText(simple[1])
          .replace(/^[:：\s]+/, "")
          .replace(/[:：\s]+$/, "")
          .trim();
        if (candidate.length >= 2) params.title = candidate;
      }
    }
  }

  const parsedMode = _parseQuestionMode(text);
  if (parsedMode) params.questionMode = parsedMode;

  if (/آسان|ساده|easy|سهل/i.test(text)) params.difficulty = "easy";
  else if (/سخت|دشوار|hard|difficult/i.test(text)) params.difficulty = "hard";

  const subjectPatterns = [
    /(?:نوع(?:\s*آزمون)?|درس|موضوع|subject|test\s*type)\s*[:：]?\s*([^\n،,.]{2,40})/i,
  ];
  for (const p of subjectPatterns) {
    const m = text.match(p);
    if (m?.[1]) {
      params.testType = _cleanupCapturedText(m[1]);
      break;
    }
  }

  if (!params.testType) {
    const subjectMap = [
      [/python|پایتون/i, "Python"],
      [/javascript|js\b/i, "JavaScript"],
      [/sql|oracle|پایگاه\s*داده|database/i, "پایگاه داده / SQL"],
      [/هندسه|geometry/i, "هندسه"],
      [/ریاضی(?!\s*گسسته)|math(?!\s*discrete)/i, "ریاضی"],
      [/فیزیک|physics/i, "فیزیک"],
      [/شیمی|chemistry/i, "شیمی"],
      [/زیست|biology/i, "زیست"],
      [/زبان\s*انگلیسی|english\s*language/i, "زبان انگلیسی"],
      [/تاریخ|history/i, "تاریخ"],
      [/جغرافیا|geography/i, "جغرافیا"],
      [/ادبیات|literature/i, "ادبیات"],
      [/دینی|قرآن|religion/i, "دینی"],
      [/علوم\s*تجربی|natural\s*science/i, "علوم تجربی"],
      [/برنامه.?نویسی|programming|coding/i, "برنامه‌نویسی"],
      [/شبکه(?!\s*عصبی)|network(?!\s*neural)/i, "شبکه"],
      [/machine.?learning|یادگیری\s*ماشین/i, "یادگیری ماشین"],
      [/هوش\s*مصنوعی|artificial\s*intelligence|ai\b/i, "هوش مصنوعی"],
      [/ریاضیات\s*گسسته|discrete\s*math/i, "ریاضیات گسسته"],
      [/سیستم.?عامل|operating\s*system|os\b/i, "سیستم‌عامل"],
      [/پایگاه\s*داده|database/i, "پایگاه داده"],
      [/ساختار\s*داده|data\s*structure/i, "ساختار داده"],
      [/الگوریتم|algorithm/i, "الگوریتم"],
      [/پزشکی|medicine|medical/i, "پزشکی"],
      [/موسیقی|music/i, "موسیقی"],
      [/اقتصاد|economics/i, "اقتصاد"],
      [/تحلیل\s*داده|data\s*analysis/i, "تحلیل داده"],
      [/آمار|statistics/i, "آمار"],
    ];
    for (const [pattern, label] of subjectMap) {
      if (pattern.test(text)) {
        params.testType = label;
        break;
      }
    }
  }

  const topics = _extractTopicsText(text);
  if (topics) params.topics = topics;
  if (!params.topics && params.testType) params.topics = params.testType;

  const descMatch =
    text.match(/(?:توضیحات|شرح|description)\s*[:：]?\s*([^\n]{5,300})/i) ||
    text.match(/(?:درباره|about)\s+(.{5,300})/i);
  if (descMatch?.[1]) params.description = descMatch[1].trim();

  return params;
}

function _stripFormLabelsFromText(value) {
  if (!value) return "";
  const labelLine =
    /^\s*(?:عنوان(?:\s*بانک\s*(?:سوال|سؤال|آزمون|ازمون))?|موضوعات?(?:\s*سوالات?)?|موضوع\s*\/\s*درس|موضوع|درس|توضیحات|شرح|تعداد\s*سوالات?|تعداد\s*سؤالات?|نوع\s*سوالات?|نوع\s*سؤالات?|سطح\s*دشواری|منبع\s*تولید|منبع|title|topics?|subject|test\s*type|description|count|number\s*of\s*questions?|question\s*type|question\s*mode|difficulty|source)\s*[:：]/i;
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !labelLine.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function _isDirectTestBankRequest(message) {
  const t = String(message || "");
  const hasCount = _parseFlexibleCount(t) !== null;
  const hasBankKeyword =
    /بانک|testbank|question.?bank|بانک\s*سوال|بانک\s*ازمون|بانک\s*آزمون|bank of question/i.test(
      t,
    );
  const hasVerb =
    /بساز|ایجاد|بده|بزن|درست\s*کن|create|make|build|بنویس|تولید|بسازم|میخوام/i.test(
      t,
    );
  return hasCount && hasBankKeyword && hasVerb;
}

function _isStructuredTestBankForm(message) {
  const t = String(message || "");
  const labelMatches =
    t.match(
      /(?:^|\n)\s*(?:عنوان(?:\s*بانک\s*(?:سوال|سؤال|آزمون|ازمون))?|موضوعات?(?:\s*سوالات?)?|موضوع\s*\/\s*درس|موضوع|درس|توضیحات|شرح|تعداد\s*سوالات?|تعداد\s*سؤالات?|نوع\s*سوالات?|نوع\s*سؤالات?|سطح\s*دشواری|منبع\s*تولید|منبع|title|topics?|subject|test\s*type|description|count|number\s*of\s*questions?|question\s*type|question\s*mode|difficulty|source)\s*[:：]/gi,
    ) || [];
  return labelMatches.length >= 2;
}

function _parseStructuredTestBankForm(message) {
  const text = String(message || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const params = {};
  const raw = {};

  const fieldDefs = [
    {
      field: "title",
      regex:
        /^\s*(?:عنوان(?:\s*بانک\s*(?:سوال|سؤال|آزمون|ازمون))?|title)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "testType",
      regex:
        /^\s*(?:موضوع\s*\/\s*درس|موضوع|درس|subject|test\s*type|نوع\s*آزمون)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "topics",
      regex: /^\s*(?:موضوعات?(?:\s*سوالات?)?|topics?)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "description",
      regex: /^\s*(?:توضیحات|شرح|description)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "count",
      regex:
        /^\s*(?:تعداد\s*سوالات?|تعداد\s*سؤالات?|count|number\s*of\s*questions?)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "questionMode",
      regex:
        /^\s*(?:نوع\s*سوالات?|نوع\s*سؤالات?|question\s*type|question\s*mode)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "difficulty",
      regex: /^\s*(?:سطح\s*دشواری|difficulty)\s*[:：]\s*(.*)\s*$/i,
    },
    {
      field: "sourceMode",
      regex:
        /^\s*(?:منبع\s*تولید|منبع|source|نحوه\s*تولید|روش\s*تولید)\s*[:：]\s*(.*)\s*$/i,
    },
  ];

  function detectField(line) {
    for (const def of fieldDefs) {
      const m = line.match(def.regex);
      if (m) return { field: def.field, value: String(m[1] || "").trim() };
    }
    return null;
  }

  let currentField = null;
  let buffer = [];

  function flush() {
    if (!currentField) return;
    const value = buffer.join("\n").trim();
    if (value) raw[currentField] = value;
    currentField = null;
    buffer = [];
  }

  const lines = text.split("\n");
  for (const originalLine of lines) {
    const line = String(originalLine || "");
    const detected = detectField(line);
    if (detected) {
      flush();
      currentField = detected.field;
      buffer = detected.value ? [detected.value] : [];
      continue;
    }
    if (currentField) {
      const trimmed = line.trim();
      if (trimmed) {
        buffer.push(trimmed);
      } else if (currentField === "description" || currentField === "topics") {
        buffer.push("");
      }
    }
  }
  flush();

  if (raw.title) {
    params.title = _cleanupCapturedText(
      _stripFormLabelsFromText(raw.title),
    ).slice(0, 120);
  }
  if (raw.testType) {
    params.testType = _cleanupCapturedText(
      _stripFormLabelsFromText(raw.testType),
    ).slice(0, 120);
  }
  if (raw.topics) {
    const cleanTopics = _stripFormLabelsFromText(raw.topics).slice(0, 700);
    if (cleanTopics) params.topics = cleanTopics;
  }
  if (raw.description) {
    const cleanDesc = _stripFormLabelsFromText(raw.description).slice(0, 800);
    if (cleanDesc) params.description = cleanDesc;
  }
  if (raw.count) {
    const count = _parseFlexibleCount(raw.count);
    if (count) params.count = Math.min(200, count);
  }
  if (raw.questionMode) {
    const parsedMode = _parseQuestionMode(raw.questionMode);
    if (parsedMode) params.questionMode = parsedMode;
  }
  if (raw.difficulty) {
    const diff = raw.difficulty.toLowerCase();
    if (/آسان|easy/i.test(diff)) params.difficulty = "easy";
    else if (/سخت|دشوار|hard/i.test(diff)) params.difficulty = "hard";
    else if (/متوسط|medium|normal/i.test(diff)) params.difficulty = "medium";
  }
  if (raw.sourceMode) {
    const source = raw.sourceMode.toLowerCase();
    if (/فایل|file|upload|document/i.test(source)) params.sourceMode = "file";
    else if (/هوش\s*مصنوعی|ai|خودت|yourself|generate/i.test(source))
      params.sourceMode = "ai";
  }
  if (
    params.description &&
    params.topics &&
    _normalizeLooseText(params.description) ===
      _normalizeLooseText(params.topics)
  ) {
    delete params.description;
  }

  return params;
}

function _extractTestBankParams(message) {
  const text = String(message || "");
  const params = {
    ..._parseDirectTestBankRequest(text),
    ..._parseStructuredTestBankForm(text),
  };
  const descMatch = text.match(
    /(?:توضیحات?|description)\s*[:：]\s*([^\n]{5,})/i,
  );
  if (descMatch?.[1] && !params.description) {
    params.description = descMatch[1].trim().slice(0, 500);
  }
  return params;
}

function _hasEnoughTestBankData(params) {
  return !!(params.title && params.title.length >= 2);
}

function _extractParams(message, intent) {
  const params = {};
  if (intent === "create_testbank")
    Object.assign(params, _parseDirectTestBankRequest(message));
  if (intent === "import_participants")
    Object.assign(params, _extractParticipantParams(message));
  if (intent === "create_dataset")
    Object.assign(params, _extractDatasetParams(message));
  return params;
}

// ════════════════════════════════════════════════════════
// Table from markdown
// ════════════════════════════════════════════════════════

function _buildTableFromMarkdown(content) {
  if (!content) return null;
  const lines = content.split("\n");
  const tableLines = [];
  let inTable = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      if (/^\|[\s\-:]+\|/.test(trimmed)) continue;
      tableLines.push(trimmed);
      inTable = true;
    } else if (inTable && trimmed === "") {
      break;
    }
  }
  if (tableLines.length >= 2) {
    const parseRow = (line) =>
      line
        .split("|")
        .filter((_, i, arr) => i > 0 && i < arr.length - 1)
        .map((cell) => cell.trim().replace(/\*\*/g, "").replace(/`/g, ""));
    const headers = parseRow(tableLines[0]);
    const rows = tableLines.slice(1).map(parseRow);
    if (headers.length > 0 && rows.length > 0) {
      return {
        title: "داده‌های صادرشده",
        headers,
        rows: rows.filter((r) => r.length === headers.length),
      };
    }
  }
  const listItems = content.match(/^[\s]*[-*•]\s+.+$/gm);
  if (listItems && listItems.length >= 3) {
    const cleanItems = listItems.map((item) =>
      item.replace(/^[\s]*[-*•]\s+/, "").trim(),
    );
    return {
      title: "لیست داده‌ها",
      headers: ["ردیف", "محتوا"],
      rows: cleanItems.map((item, i) => [String(i + 1), item]),
    };
  }
  const nonEmptyLines = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 5 && !l.startsWith("#"));
  if (nonEmptyLines.length > 0) {
    return {
      title: "محتوای صادرشده",
      headers: ["ردیف", "محتوا"],
      rows: nonEmptyLines
        .slice(0, 100)
        .map((line, i) => [
          String(i + 1),
          line.replace(/\*\*/g, "").replace(/`/g, ""),
        ]),
    };
  }
  return null;
}

// ════════════════════════════════════════════════════════
// Audit
// ════════════════════════════════════════════════════════

async function _logAction(sessionId, message, intent, startTime) {
  try {
    await AIAuditLog.create({
      sessionId,
      userId: "admin",
      userMessage: String(message || "").slice(0, 500),
      detectedIntent: intent,
      action: intent,
      actionStatus: "success",
      executionTimeMs: Date.now() - startTime,
    });
  } catch (_) {}
}

// ════════════════════════════════════════════════════════
// Intent patterns
// ════════════════════════════════════════════════════════

const INTENT_PATTERNS = {
  export_resource: [
    /(خروجی|دانلود|export|download)\s*(اکسل|excel|فایل|xlsx)/i,
    /(اکسل|excel)\s*(بده|بگیر|بساز|خروجی|دانلود)/i,
    /فایل\s*(اکسل|excel)\s*(بده|بگیر|دانلود|بساز)/i,
    /(بانک|دیتاست|آزمون).{0,20}(اکسل|excel)/i,
    /(اکسل|excel).{0,20}(بانک|دیتاست|آزمون)/i,
    /export\s*(to|as)\s*excel/i,
    /دانلود\s*(بانک|دیتاست|آزمون|سوال)/i,
    /(بانک|دیتاست|آزمون)\s*(را|رو)?\s*(دانلود|export|خروجی)/i,
    /^اکسل$/i,
    /^آخرین\s*(بانک|دیتاست|آزمون|exam|dataset|testbank)$/i,
    /^(بانک|دیتاست|آزمون)\s+.{2,40}$/i,
    /اکسل\s*(بانک|دیتاست|آزمون)\s*.{0,30}$/i,
    /دیتاست\s+.{2,40}$/i,
  ],
  generate_excel: [
    /این\s*(اطلاعات|داده|متن|جدول)\s*(را|رو)?\s*(بریز|بذار|بگذار|اکسل)/i,
    /بریز\s*(داخل|توی|در)\s*(اکسل|فایل)/i,
    /تبدیل\s*(این|همین)\s*(به|به‌صورت)\s*اکسل/i,
  ],
  create_testbank: [
    /ایجاد\s*(بانک\s*سوال|testbank|question\s*bank)/i,
    /(بانک\s*سوال|testbank)\s*(جدید|بساز|ایجاد|ساخت|create)/i,
    /(بساز|ایجاد|ساخت|create)\s*(بانک\s*سوال|testbank)/i,
    /ساخت\s*سوال/i,
    /تولید\s*(سوال|بانک)/i,
    /بانک\s*سوال\s*بساز/i,
    /عنوان\s*بانک\s*سوال\s*:/i,
    /(بانک\s*(?:سوال|ازمون|آزمون|امتحان))\s*(جدید|بساز|ایجاد|ساخت|create)?/i,
    /(بساز|ایجاد|ساخت|create|بنویس|تولید)\s*(بانک\s*(?:سوال|ازمون|آزمون))/i,
    /(\d+)\s*سواله?\s*(بانک|برای|با)/i,
    /بانک\s*(?:سوال|ازمون|آزمون)\s*(\d+)\s*سواله?/i,
    /بانک\s*(?:سوال|ازمون|آزمون).{0,30}(\d+)\s*سوال/i,
    /یک?\s*بانک.{0,20}سواله?\s*(بساز|ایجاد|بده)/i,
    /(\d+)\s*سواله?\s*(عددی|تستی|تشریحی|ترکیبی).{0,20}(بساز|بده|ایجاد)/i,
    /(عددی|تستی|تشریحی|ترکیبی)\s*(\d+)\s*سواله?.{0,20}(بساز|بده|ایجاد)/i,
    /(?:سی|بیست|چهل|پنجاه|شصت|صد)\s*(?:تا\s*)?سوال.{0,50}(بساز|ایجاد|بده)/i,
    /(بساز|ایجاد|بده).{0,50}(?:سی|بیست|چهل|پنجاه|شصت|صد)\s*(?:تا\s*)?سوال/i,
    /عنوان\s*بانک\s*(?:سوال|سؤال)/i,
    /عنوان\s*(?:بانک|آزمون|ازمون)\s*[:：]/i,
    /(?:نوع\s*سؤالات?|question\s*type)\s*[:：]\s*\n?\s*(?:numerical|عددی|test|descriptive)/i,
    /(?:تعداد\s*سؤالات?|تعداد\s*سوالات?)\s*[:：]/i,
  ],
  create_dataset: [
    /ایجاد\s*(دیتاست|dataset|پاسخنامه|پاسخ\s*نامه)/i,
    /(دیتاست|dataset|پاسخنامه)\s*(جدید|بساز|ایجاد|ساخت|create)/i,
    /(بساز|ایجاد|ساخت|create)\s*(دیتاست|dataset|پاسخنامه)/i,
    /پاسخنامه\s*بساز/i,
  ],
  create_exam: [
    /ایجاد\s*(آزمون|ازمون|امتحان|exam|test)/i,
    /(آزمون|ازمون|امتحان|exam|test)\s*(جدید|بساز|ایجاد|ساخت|create)/i,
    /(بساز|ایجاد|ساخت|create|ساختن)\s*(آزمون|ازمون|امتحان|exam|test)/i,
    /آزمون\s*بساز/i,
    /ازمون\s*بساز/i,
    /یک\s*آزمون.{0,30}بساز/i,
    /آزمون.{0,30}با\s*(این|همین|آن|اون|همون)\s*(بانک|دیتاست|bank|dataset).{0,20}بساز/i,
    /با\s*(این|همین|آن|اون|همون)\s*(بانک|دیتاست).{0,20}آزمون.{0,20}بساز/i,
    /برای\s*(این|همین|آن|اون|همون)\s*(بانک|دیتاست).{0,20}آزمون/i,
    /آزمون\s*بر\s*اساس\s*(این|همین)/i,
    /یک\s*آزمون\s*(جدید)?\s*(بساز|ایجاد|بده)/i,
  ],
  import_participants: [
    /(وارد|import|آپلود)\s*(شرکت\s*کننده|شرکتکننده|participant)/i,
    /(شرکت\s*کننده|شرکتکننده|participant)\s*(وارد|import|آپلود)/i,
    /(شرکت.?کننده).{0,80}(اضافه|ثبت|add|register|وارد)/i,
    /(اضافه|ثبت|add|register|وارد).{0,80}(شرکت.?کننده|participant)/i,
    /به\s*(این\s*)?(آزمون|ازمون|exam|test).{0,80}(شرکت.?کننده|participant)/i,
    /(آزمون|ازمون|exam|test).{0,80}(شرکت.?کننده|participant).{0,40}(اضافه|ثبت|add|import)/i,
    /ثبت\s*(نام\s*)?(شرکت.?کننده|participant)/i,
    /participant\s*(to|into)\s*(exam|test)/i,
  ],
  list: [
    /(لیست|نمایش|show|list|مشاهده|ببین|بده|نشون)\s*(بانک|testbank|dataset|دیتاست|آزمون|exam|شرکت|participant|نتیجه|result)/i,
    /لیست\s*(آزمون|شرکت|بانک|دیتاست|نتیجه)/i,
    /وضعیت\s*سیستم/i,
    /آمار\s*سیستم/i,
    /^نتایج$/i,
    /^همه\s*(بانک|دیتاست|آزمون|شرکت)/i,
    /همه\s*بانک.?های\s*سوال/i,
    /همه\s*آزمون.?ها/i,
    /همه\s*دیتاست.?ها/i,
    /^(بانک|دیتاست|آزمون).?ها\s*را\s*(نشان|بده|ببین)/i,
    /کل\s*(بانک|دیتاست|آزمون)/i,
  ],
  help: [/^(راهنما|help|کمک|چه\s*کار)/i, /چه\s*کارهایی/i],
  upload_file: [
    /^(آپلود|upload)\s+(فایل|file)/i,
    /فایل\s*(آپلود|upload)\s*(کن|کنید)/i,
    /بارگذاری\s*فایل/i,
  ],
};

const INTENT_PRIORITY_ORDER = [
  "export_resource",
  "generate_excel",
  "create_testbank",
  "create_dataset",
  "create_exam",
  "import_participants",
  "list",
  "help",
  "upload_file",
];

function detectIntent(message) {
  if (!message || typeof message !== "string") return "chat";

  if (
    /^آخرین\s*(بانک\s*سوال|دیتاست|آزمون).{0,20}(نشان|ببین|مشاهده|بده\s*ببینم)/i.test(
      message.trim(),
    )
  ) {
    return "list";
  }

  if (
    /^آخرین\s*(بانک\s*سوال|دیتاست|آزمون)/i.test(message.trim()) &&
    !/نشان|ببین|مشاهده/i.test(message)
  ) {
    return "export_resource";
  }

  if (/^همه\s*(بانک|دیتاست|آزمون|شرکت)/i.test(message.trim())) {
    return "list";
  }

  if (/یک\s*آزمون.{0,40}بساز/i.test(message)) {
    return "create_exam";
  }

  if (
    /آزمون.{0,30}(با\s*(این|همین|آن|اون|همون)|بر\s*اساس).{0,30}بساز/i.test(
      message,
    )
  ) {
    return "create_exam";
  }

  for (const intent of INTENT_PRIORITY_ORDER) {
    const patterns = INTENT_PATTERNS[intent];
    if (patterns && patterns.some((p) => p.test(message))) return intent;
  }
  return "chat";
}

// ════════════════════════════════════════════════════════
// Field question builder
// ════════════════════════════════════════════════════════

function _buildFieldQ(field, language) {
  const isFa = language === "fa";
  const qs = {
    title: ["عنوان چیست؟", "What is the title?"],
    testType: ["نوع آزمون / درس چیست؟", "Test type / subject?"],
    questionMode: [
      "نوع سوالات؟\n  • test\n  • descriptive\n  • numerical\n  • mixed",
      "Question mode?",
    ],
    count: ["تعداد سوالات؟", "How many questions?"],
    difficulty: ["سطح دشواری؟ (easy / medium / hard)", "Difficulty?"],
    topics: ["موضوعات سوالات چیست؟", "What are the topics?"],
    testBankId: ["کدام بانک سوال؟ (شناسه یا عنوان)", "Which question bank?"],
    datasetId: ["کدام دیتاست؟ (شناسه یا عنوان)", "Which dataset?"],
    fullName: ["نام و نام خانوادگی شرکت‌کننده؟", "Participant full name?"],
    phoneNumber: ["شماره تلفن شرکت‌کننده؟", "Participant phone number?"],
    nationalCode: ["کد ملی شرکت‌کننده؟", "National ID?"],
    testReference: [
      "شناسه / کد / عنوان آزمون را وارد کنید.\nیا بنویسید: «بدون آزمون»",
      "Enter exam ID / code / title, or say: no exam",
    ],
  };
  const pair = qs[field];
  if (pair) return pair[isFa ? 0 : 1];
  return isFa ? `لطفاً ${field} را وارد کنید.` : `Please enter ${field}.`;
}

// ════════════════════════════════════════════════════════
// Orchestrator class
// ════════════════════════════════════════════════════════

class AiAgentOrchestrator {
  // ════════════════════════════════════════════════════════
  // ✅ FIX: processMessage — بررسی executing و pendingConfirmation اول
  // ════════════════════════════════════════════════════════

  async processMessage(message, options = {}) {
    const {
      sessionId = "default",
      language = "fa",
      model,
      fileBuffer,
      fileName,
      context: frontendContext = null,
    } = options;

    const startTime = Date.now();
    const isFa = language === "fa";

    await ConversationManager.getOrCreateSession(sessionId);

    if (fileBuffer && fileName) {
      return this._handleFileUpload(
        message,
        fileBuffer,
        fileName,
        sessionId,
        language,
        model,
      );
    }

    await ConversationManager.addMessage(sessionId, "user", message);

    if (frontendContext) {
      await this._syncFrontendContext(sessionId, frontendContext);
    }

    const currentStepEarly = ConversationManager.getStep(sessionId);
    if (currentStepEarly === "executing") {
      console.log(
        `[Orchestrator] ⏳ Session is executing, blocking duplicate request`,
      );
      const waitMsg = isFa
        ? "⏳ عملیات در حال اجراست. لطفاً صبر کنید..."
        : "⏳ Operation is running. Please wait...";
      await ConversationManager.addMessage(sessionId, "assistant", waitMsg);
      return {
        reply: waitMsg,
        action: "chat",
        intent: "none",
      };
    }

    const pendingConfirmEarly =
      ConversationManager.getPendingConfirmation(sessionId);

    if (pendingConfirmEarly) {
      console.log(
        `[Orchestrator] 🔍 PendingConfirm exists: intent="${pendingConfirmEarly.intent}" msg="${String(message).slice(0, 30)}"`,
      );

      if (_isPositiveResponse(message)) {
        console.log(`[Orchestrator] ✅ Early positive confirm → executing`);
        return this._handleConfirm(sessionId, language, model);
      }

      if (_isNegativeResponse(message)) {
        console.log(`[Orchestrator] ❌ Early negative → rejecting`);
        return this._handleReject(sessionId, language);
      }
    }

    const currentStep = ConversationManager.getStep(sessionId);
    const currentIntent = ConversationManager.getIntent(sessionId);

    console.log(
      `[Orchestrator] step="${currentStep}" intent="${currentIntent}" msg="${String(message).slice(0, 50)}"`,
    );

    if (currentStep === "awaiting_confirmation") {
      if (_isPositiveResponse(message))
        return this._handleConfirm(sessionId, language, model);
      if (_isNegativeResponse(message))
        return this._handleReject(sessionId, language);

      if (currentIntent === "create_testbank") {
        const confirmation =
          ConversationManager.getPendingConfirmation(sessionId);
        if (confirmation && message.length > 10) {
          const data = { ...confirmation.data, topics: message.trim() };
          await ConversationManager.setPendingConfirmation(sessionId, {
            intent: "create_testbank",
            data,
          });
          const summary =
            buildSummary("create_testbank", data, language) ||
            (isFa ? "آیا تأیید می‌کنید؟ بله / نه" : "Do you confirm? yes / no");
          await ConversationManager.addMessage(sessionId, "assistant", summary);
          return {
            reply: summary,
            action: "awaiting_confirmation",
            intent: "create_testbank",
          };
        }
      }

      const r = isFa
        ? "لطفاً فقط **بله** یا **نه** پاسخ دهید."
        : "Please reply only **yes** or **no**.";
      await ConversationManager.addMessage(sessionId, "assistant", r);
      return {
        reply: r,
        action: "awaiting_confirmation",
        intent: currentIntent,
      };
    }

    if (currentIntent === "create_exam" && currentStep === "gathering_info") {
      return this._handleExamFormResponse(message, sessionId, language, model);
    }

    if (
      currentIntent === "import_participants" &&
      currentStep === "gathering_info"
    ) {
      return this._handleParticipantInfoGathering(message, sessionId, language);
    }

    if (
      currentIntent === "export_resource" &&
      currentStep === "gathering_info"
    ) {
      return this._handleExportNameResolution(message, sessionId, language);
    }

    if (
      currentIntent === "create_testbank" &&
      currentStep === "gathering_info"
    ) {
      return this._handleTestBankInfoGathering(
        message,
        sessionId,
        language,
        model,
      );
    }

    if (currentIntent && currentStep === "gathering_info") {
      return this._handleInfoGathering(
        message,
        sessionId,
        currentIntent,
        language,
        model,
      );
    }

    const session = await ConversationManager.getOrCreateSession(sessionId);

    const pendingConfirmLate =
      ConversationManager.getPendingConfirmation(sessionId);
    if (pendingConfirmLate && _isPositiveResponse(message)) {
      console.log(`[Orchestrator] ✅ Late confirm check passed`);
      return this._handleConfirm(sessionId, language, model);
    }
    if (pendingConfirmLate && _isNegativeResponse(message)) {
      return this._handleReject(sessionId, language);
    }

    if (_isStructuredTestBankForm(message)) {
      return this._handleStructuredTestBankForm(
        message,
        sessionId,
        language,
        model,
        startTime,
      );
    }

    if (_isDirectTestBankRequest(message)) {
      return this._handleDirectTestBankCreation(
        message,
        sessionId,
        language,
        model,
        startTime,
      );
    }

    const inlineTestBankParams = _extractTestBankParams(message);
    const isInlineTestBankData =
      _hasEnoughTestBankData(inlineTestBankParams) &&
      /عنوان\s*(?:بانک\s*(?:سوال|ازمون|آزمون))?\s*:|title\s*:/i.test(message);
    if (isInlineTestBankData) {
      return this._handleInlineTestBankCreation(
        message,
        sessionId,
        language,
        model,
        inlineTestBankParams,
        startTime,
      );
    }

    const resolved = _resolveTestBankId(
      message,
      frontendContext,
      session.memory,
    );
    const hasBankContext = resolved.id !== null;

    if (_isDatasetCreationCommand(message) && hasBankContext) {
      return this._startDatasetWorkflowWithContext(
        sessionId,
        language,
        model,
        resolved,
        message,
      );
    }
    if (_containsPronounReference(message) && hasBankContext) {
      const isDsIntent =
        _isDatasetRequest(message) ||
        detectIntent(message) === "create_dataset";
      if (isDsIntent) {
        return this._startDatasetWorkflowWithContext(
          sessionId,
          language,
          model,
          resolved,
          message,
        );
      }
    }
    if (_isDatasetRequest(message) && hasBankContext) {
      return this._startDatasetWorkflowWithContext(
        sessionId,
        language,
        model,
        resolved,
        message,
      );
    }

    const intent = detectIntent(message);
    console.log(
      `[AIAgent] intent="${intent}" session="${sessionId}" msg="${String(message).slice(0, 80)}"`,
    );

    switch (intent) {
      case "export_resource":
        return this._handleExportIntent(
          message,
          sessionId,
          language,
          frontendContext,
        );
      case "generate_excel":
        return this._handleGenerateExcel(message, sessionId, language);
      case "help":
        return this._handleHelp(language);
      case "list":
        return this._handleList(message, sessionId, language);
      case "upload_file":
        return this._handleFileRequest(language);
      case "create_exam":
        return this._startExamWizard(
          message,
          sessionId,
          language,
          model,
          startTime,
        );
      case "import_participants":
        return this._startParticipantWorkflow(
          message,
          sessionId,
          language,
          model,
          startTime,
        );
      case "create_testbank":
        return this._startTestBankWorkflow(
          message,
          sessionId,
          language,
          model,
          startTime,
        );
      default:
        break;
    }

    if (intent === "create_dataset" && hasBankContext) {
      return this._startDatasetWorkflowWithContext(
        sessionId,
        language,
        model,
        resolved,
        message,
      );
    }
    if (intent !== "chat") {
      return this._startWorkflow(
        intent,
        message,
        sessionId,
        language,
        model,
        startTime,
      );
    }

    return this._freeChat(message, sessionId, language, model, startTime);
  }

  // ════════════════════════════════════════════════════════
  // TestBank wizard helpers
  // ════════════════════════════════════════════════════════

  _extractTestBankSourceMode(message) {
    const text = String(message || "");
    if (
      /از\s*(این|همین|اون|آن)?\s*فایل|from\s*(this|that)?\s*file|با\s*فایل|فایل\s*بساز|source\s*[:：]?\s*file/i.test(
        text,
      )
    ) {
      return "file";
    }
    if (
      /بدون\s*فایل|خودت\s*بساز|هوش\s*مصنوعی|با\s*هوش\s*مصنوعی|ai|generate\s*yourself/i.test(
        text,
      )
    ) {
      return "ai";
    }
    return null;
  }

  _extractTestBankWizardParams(message) {
    const text = String(message || "").trim();
    const parsed = _isStructuredTestBankForm(text)
      ? _parseStructuredTestBankForm(text)
      : _parseDirectTestBankRequest(text);
    const params = { ...parsed };
    const sourceMode = this._extractTestBankSourceMode(text);
    if (sourceMode) params.sourceMode = sourceMode;
    if (params.topics) {
      params.topics = _stripFormLabelsFromText(params.topics).slice(0, 700);
    }
    if (params.description) {
      params.description = _stripFormLabelsFromText(params.description).slice(
        0,
        800,
      );
    }
    if (
      params.description &&
      params.topics &&
      _normalizeLooseText(params.description) ===
        _normalizeLooseText(params.topics)
    ) {
      delete params.description;
    }
    if (!params.testType && params.topics) {
      params.testType = String(params.topics)
        .split(/\n|،|,/)[0]
        .trim()
        .slice(0, 60);
    }
    return params;
  }

  _buildTestBankSingleFormMessage(language, seed = {}, options = {}) {
    const isFa = language === "fa";
    const {
      hasUploadedFile = false,
      fileName = "",
      missingFields = [],
    } = options;

    if (!isFa) {
      const lines = [
        "🧩 To create a question bank, send **all details in one message**.",
        "",
        "```",
        `Title: ${seed.title || ""}`,
        `Subject: ${seed.testType || ""}`,
        `Description: ${seed.description || seed.topics || ""}`,
        `Question Count: ${seed.count || ""}`,
        `Question Type: ${seed.questionMode || ""}   ← test / descriptive / numerical / mixed`,
        `Difficulty: ${seed.difficulty || ""}   ← easy / medium / hard`,
        `Source: ${seed.sourceMode || ""}   ← file / ai`,
        "```",
      ];
      if (hasUploadedFile && fileName) {
        lines.push(
          ``,
          `📄 Uploaded file detected: **${fileName}**. Set Source: file to use it.`,
        );
      }
      return lines.join("\n");
    }

    const hasMissing = missingFields.length > 0;
    const missingLine = hasMissing
      ? `\n⚠️ **موارد ناقص:** ${missingFields.join(" | ")}\n`
      : "";

    const lines = [
      hasMissing
        ? "🧩 **اطلاعات ناقص است. لطفاً موارد زیر را تکمیل کنید و دوباره بفرستید.**"
        : "🧩 **برای ساخت بانک سوال، لطفاً همه اطلاعات زیر را در یک پیام بفرستید.**",
      missingLine,
      "✅ قالب پیشنهادی:",
      "```",
      `عنوان: ${seed.title || ""}`,
      `موضوع / درس: ${seed.testType || ""}`,
      `توضیحات: ${seed.description || seed.topics || ""}`,
      `تعداد سوالات: ${seed.count || ""}`,
      `نوع سوالات: ${seed.questionMode || ""}   ← (test / descriptive / numerical / mixed)`,
      `سطح دشواری: ${seed.difficulty || ""}   ← (easy / medium / hard)`,
      `منبع تولید: ${seed.sourceMode || ""}   ← (file / ai)`,
      "```",
      "",
      "📌 نکته‌ها:",
      "  • اگر می‌خواهید از **فایل** سوال ساخته شود، بنویسید: `منبع تولید: file`",
      "  • اگر می‌خواهید خود هوش مصنوعی سوال بسازد، بنویسید: `منبع تولید: ai`",
      "  • اگر منبع `file` باشد و هنوز فایل نفرستاده باشید، بعدش فایل را آپلود کنید.",
      hasUploadedFile
        ? `  • ✅ فایل آپلود‌شده شناسایی شد${fileName ? `: **${fileName}**` : ""}. می‌توانید \`منبع تولید: file\` بنویسید.`
        : "  • اگر فایل دارید، می‌توانید در پیام بعدی آپلودش کنید.",
      "",
      "💬 **همه موارد بالا را در یک پیام بفرستید.**",
    ].filter((line) => line !== null && line !== undefined);

    return lines.join("\n");
  }

  _validateTestBankWizardParams(params = {}, options = {}) {
    const { hasFileContext = false, requireSourceMode = true } = options;
    const missing = [];
    const sourceMode = params.sourceMode || null;

    const countVal = parseInt(params.count, 10);
    if (
      params.count !== undefined &&
      params.count !== null &&
      params.count !== ""
    ) {
      if (!Number.isFinite(countVal) || countVal <= 0) {
        missing.push("تعداد سوالات (عدد معتبر وارد کنید)");
      }
    }

    if (params.questionMode && !_parseQuestionMode(params.questionMode)) {
      missing.push("نوع سوالات (test / descriptive / numerical / mixed)");
    }

    if (requireSourceMode && !sourceMode) {
      missing.push("منبع تولید (file یا ai)");
    }

    if (sourceMode === "file" && !hasFileContext) {
      missing.push("فایل منبع (لطفاً فایل را آپلود کنید)");
    }

    if (sourceMode !== "file") {
      const hasContentInfo = !!(
        params.testType ||
        params.topics ||
        params.description
      );
      if (!hasContentInfo) {
        missing.push("موضوع / درس (مثلاً: ریاضی، فیزیک، Python)");
      }
    }

    return { valid: missing.length === 0, missing, warnings: [] };
  }

  _normalizeTestBankDraft(data, language, options = {}) {
    const isFa = language === "fa";
    const draft = { ...(data || {}) };

    if (draft.title) {
      draft.title = String(draft.title)
        .replace(/^[:：\s]+/, "")
        .replace(/[:：\s]+$/, "")
        .replace(/\s+/g, " ")
        .trim();
    }

    if (draft.testType) {
      draft.testType = _cleanupCapturedText(
        _stripFormLabelsFromText(draft.testType),
      ).slice(0, 120);
    }

    if (draft.topics) {
      draft.topics = _stripFormLabelsFromText(draft.topics).slice(0, 700);
    }

    if (draft.description) {
      draft.description = _stripFormLabelsFromText(draft.description).slice(
        0,
        800,
      );
    }

    if (
      draft.description &&
      draft.topics &&
      _normalizeLooseText(draft.description) ===
        _normalizeLooseText(draft.topics)
    ) {
      delete draft.description;
    }

    if (!draft.topics && draft.description) {
      draft.topics = draft.description;
      delete draft.description;
    }

    draft.questionMode = _parseQuestionMode(draft.questionMode) || "test";

    const parsedCount = parseInt(draft.count, 10);
    draft.count = Number.isFinite(parsedCount)
      ? Math.max(1, Math.min(200, parsedCount))
      : 10;

    if (!draft.difficulty) draft.difficulty = "medium";

    if (!draft.sourceMode) {
      draft.sourceMode = options.preferFile ? "file" : "ai";
    }

    if (!draft.testType && draft.topics) {
      draft.testType = String(draft.topics)
        .split(/\n|،|,/)[0]
        .trim()
        .slice(0, 60);
    }

    if (!draft.testType) {
      draft.testType =
        draft.sourceMode === "file"
          ? isFa
            ? "محتوای فایل آپلود‌شده"
            : "uploaded file content"
          : isFa
            ? "عمومی"
            : "General";
    }

    if (!draft.topics) {
      draft.topics =
        draft.sourceMode === "file"
          ? isFa
            ? "موضوعات استخراج‌شده از فایل آپلود‌شده"
            : "topics extracted from uploaded file"
          : draft.testType;
    }

    if (!draft.title || draft.title.length < 2) {
      const modeLabelFa = {
        test: "تستی",
        descriptive: "تشریحی",
        numerical: "عددی",
        mixed: "ترکیبی",
      };
      const modeLabelEn = {
        test: "Test",
        descriptive: "Descriptive",
        numerical: "Numerical",
        mixed: "Mixed",
      };
      draft.title = isFa
        ? `بانک سوال ${draft.testType} ${modeLabelFa[draft.questionMode] || ""} ${draft.count} سواله`
        : `${draft.count}-Question ${modeLabelEn[draft.questionMode] || ""} ${draft.testType} Bank`;
    }

    draft.title = String(draft.title || "")
      .replace(/^[:：\s]+/, "")
      .replace(/[:：\s]+$/, "")
      .replace(/\s+/g, " ")
      .trim();

    return draft;
  }

  async _showTestBankConfirmation(sessionId, language, model, params) {
    const isFa = language === "fa";
    const session = await ConversationManager.getOrCreateSession(sessionId);

    let hasFileContext = false;
    if (params?.sourceMode === "file") {
      const fileContext = await _resolveFileContext(
        session,
        sessionId,
        params.topics || params.testType || params.title || "",
      );
      hasFileContext = !!fileContext;
      if (!hasFileContext) {
        const uploadMsg = isFa
          ? [
              "📎 **برای ساخت بانک سوال از فایل، لطفاً فایل منبع را آپلود کنید.**",
              "",
              "بعد از آپلود فایل، ادامه فرایند ساخت بانک سوال را انجام می‌دهم.",
            ].join("\n")
          : "📎 Please upload the source file first.";
        await ConversationManager.setIntent(sessionId, "create_testbank", {
          step: "gathering_info",
          missingFields: ["fileUpload"],
        });
        await ConversationManager.setCollectedData(sessionId, {
          ...params,
          sourceMode: "file",
        });
        await ConversationManager.addMessage(sessionId, "assistant", uploadMsg);
        return {
          reply: uploadMsg,
          action: "file_request",
          intent: "create_testbank",
        };
      }
    }

    const normalized = this._normalizeTestBankDraft(params, language, {
      preferFile: params?.sourceMode === "file",
    });

    const summaryBase =
      buildSummary("create_testbank", normalized, language) ||
      (isFa ? "آیا تأیید می‌کنید؟ بله / نه" : "Do you confirm? yes / no");

    const sourceLine = isFa
      ? normalized.sourceMode === "file"
        ? "📄 منبع ساخت سوال: **فایل آپلود‌شده**"
        : "🤖 منبع ساخت سوال: **تولید با هوش مصنوعی**"
      : normalized.sourceMode === "file"
        ? "📄 Source: uploaded file"
        : "🤖 Source: AI generation";

    const summary = [summaryBase, "", sourceLine].filter(Boolean).join("\n");

    await ConversationManager.setCollectedData(sessionId, normalized);
    await ConversationManager.setPendingConfirmation(sessionId, {
      intent: "create_testbank",
      data: normalized,
    });
    await ConversationManager.addMessage(sessionId, "assistant", summary);

    return {
      reply: summary,
      action: "awaiting_confirmation",
      intent: "create_testbank",
    };
  }

  async _startTestBankWorkflow(message, sessionId, language, model, startTime) {
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const parsed = this._extractTestBankWizardParams(message);

    if (
      !parsed.sourceMode &&
      (parsed.count || parsed.questionMode) &&
      (parsed.testType || parsed.topics || parsed.description)
    ) {
      parsed.sourceMode = "ai";
    }

    const hasFileContext = !!(await _resolveFileContext(
      session,
      sessionId,
      parsed.topics || parsed.testType || parsed.title || "",
    ));

    const validation = this._validateTestBankWizardParams(parsed, {
      hasFileContext,
      requireSourceMode: true,
    });

    if (validation.valid) {
      return this._showTestBankConfirmation(sessionId, language, model, parsed);
    }

    await ConversationManager.setIntent(sessionId, "create_testbank", {
      step: "gathering_info",
      missingFields: validation.missing,
    });
    await ConversationManager.setCollectedData(sessionId, parsed);

    const prompt = this._buildTestBankSingleFormMessage(language, parsed, {
      hasUploadedFile: hasFileContext,
      fileName:
        session?.uploadedFiles?.[session.uploadedFiles.length - 1]
          ?.originalName || "",
      missingFields: [],
    });

    await ConversationManager.addMessage(sessionId, "assistant", prompt);
    return { reply: prompt, action: "asking_info", intent: "create_testbank" };
  }

  async _handleTestBankInfoGathering(message, sessionId, language, model) {
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const existing = ConversationManager.getCollectedData(sessionId) || {};
    const parsed = this._extractTestBankWizardParams(message);

    const merged = { ...existing };
    for (const [key, val] of Object.entries(parsed)) {
      if (val !== undefined && val !== null && val !== "") {
        merged[key] = val;
      }
    }

    if (
      !merged.sourceMode &&
      (merged.count || merged.questionMode) &&
      (merged.testType || merged.topics || merged.description)
    ) {
      merged.sourceMode = "ai";
    }

    const hasFileContext = !!(await _resolveFileContext(
      session,
      sessionId,
      merged.topics || merged.testType || merged.title || "",
    ));

    const validation = this._validateTestBankWizardParams(merged, {
      hasFileContext,
      requireSourceMode: true,
    });

    if (!validation.valid) {
      await ConversationManager.setIntent(sessionId, "create_testbank", {
        step: "gathering_info",
        missingFields: validation.missing,
      });
      await ConversationManager.setCollectedData(sessionId, merged);

      const prompt = this._buildTestBankSingleFormMessage(language, merged, {
        hasUploadedFile: hasFileContext,
        fileName:
          session?.uploadedFiles?.[session.uploadedFiles.length - 1]
            ?.originalName || "",
        missingFields: validation.missing,
      });

      await ConversationManager.addMessage(sessionId, "assistant", prompt);
      return {
        reply: prompt,
        action: "asking_info",
        intent: "create_testbank",
      };
    }

    return this._showTestBankConfirmation(sessionId, language, model, merged);
  }

  // ════════════════════════════════════════════════════════
  // Dataset workflow
  // ════════════════════════════════════════════════════════

  async _startDatasetWorkflowWithContext(
    sessionId,
    language,
    model,
    resolved,
    message = "",
  ) {
    const isFa = language === "fa";
    const bankLabel = resolved.title
      ? `**«${resolved.title}»**`
      : `\`${resolved.id}\``;
    const parsed = _extractDatasetParams(message);
    const collected = {
      testBankId: resolved.id,
      testBankTitle: resolved.title || "",
      ...parsed,
    };

    if (parsed.title && parsed.title.length >= 2) {
      const previewData = await _applyDatasetPreviewDefaults(collected);
      const summary =
        buildSummary("create_dataset", previewData, language) ||
        (isFa ? "آیا تأیید می‌کنید؟ بله / نه" : "Do you confirm? yes / no");
      await ConversationManager.setPendingConfirmation(sessionId, {
        intent: "create_dataset",
        data: previewData,
      });
      await ConversationManager.addMessage(sessionId, "assistant", summary);
      return {
        reply: summary,
        action: "awaiting_confirmation",
        intent: "create_dataset",
      };
    }

    const configHints = [];
    if (parsed.version) configHints.push(`نسخه: ${parsed.version}`);
    if (parsed.defaultPrecision !== undefined)
      configHints.push(`دقت: ${parsed.defaultPrecision} رقم اعشار`);
    if (parsed.defaultAnswerFormat)
      configHints.push(`فرمت: ${parsed.defaultAnswerFormat}`);
    if (parsed.defaultNumeralSystem)
      configHints.push(`ارقام: ${parsed.defaultNumeralSystem}`);
    const configLine =
      configHints.length > 0
        ? `\n\n⚙️ تنظیمات شناسایی‌شده: ${configHints.join(" | ")}`
        : "";

    const contextMsg = isFa
      ? `✅ بانک سوال ${bankLabel} یافت شد.${configLine}\n\nلطفاً **عنوان دیتاست** را وارد کنید:\n\n> مثال: «پاسخ‌نامه شماره ۱»`
      : `✅ Found Question Bank ${bankLabel}.${configLine}\n\nPlease provide the **dataset title**:`;

    await ConversationManager.setIntent(sessionId, "create_dataset", {
      missingFields: ["title"],
      step: "gathering_info",
    });
    await ConversationManager.setCollectedData(sessionId, collected);
    await ConversationManager.addMessage(sessionId, "assistant", contextMsg);
    return {
      reply: contextMsg,
      action: "asking_info",
      intent: "create_dataset",
    };
  }

  async _handleStructuredTestBankForm(
    message,
    sessionId,
    language,
    model,
    startTime,
  ) {
    return this._startTestBankWorkflow(
      message,
      sessionId,
      language,
      model,
      startTime,
    );
  }

  async _handleDirectTestBankCreation(
    message,
    sessionId,
    language,
    model,
    startTime,
  ) {
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const stored = ConversationManager.getCollectedData(sessionId) || {};
    const parsed = this._extractTestBankWizardParams(message);
    const merged = { ...stored, ...parsed };

    const explicitSource = this._extractTestBankSourceMode(message);
    if (explicitSource) merged.sourceMode = explicitSource;

    if (
      !merged.sourceMode &&
      merged.count &&
      merged.questionMode &&
      (merged.testType || merged.topics || merged.description)
    ) {
      merged.sourceMode = "ai";
    }

    const hasFileContext = !!(merged.sourceMode === "file"
      ? await _resolveFileContext(
          session,
          sessionId,
          merged.topics || merged.testType || merged.title || "",
        )
      : this._getFileContext(session));

    const validation = this._validateTestBankWizardParams(merged, {
      hasFileContext,
      requireSourceMode: true,
    });

    if (!validation.valid) {
      await ConversationManager.setIntent(sessionId, "create_testbank", {
        step: "gathering_info",
        missingFields: validation.missing,
      });
      await ConversationManager.setCollectedData(sessionId, merged);

      const prompt = this._buildTestBankSingleFormMessage(language, merged, {
        hasUploadedFile: hasFileContext,
        fileName:
          session?.uploadedFiles?.[session.uploadedFiles.length - 1]
            ?.originalName || "",
      });

      await ConversationManager.addMessage(sessionId, "assistant", prompt);
      return {
        reply: prompt,
        action: "asking_info",
        intent: "create_testbank",
      };
    }

    return this._showTestBankConfirmation(sessionId, language, model, merged);
  }

  // ════════════════════════════════════════════════════════
  // Participant flows
  // ════════════════════════════════════════════════════════

  async _startParticipantWorkflow(
    message,
    sessionId,
    language,
    model,
    startTime,
  ) {
    const isFa = language === "fa";
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const uploadedBatch = _getLatestUploadedParticipantBatch(session);
    const params = _extractParticipantParams(message);

    if (uploadedBatch && !_hasEnoughSingleParticipantData(params)) {
      const examRef = _extractExamReference(message);
      if (_hasExamReference(examRef)) {
        return this._showParticipantsConfirmation(sessionId, language, {
          participants: uploadedBatch.participants,
          source: uploadedBatch.source,
          ...examRef,
        });
      }
      await ConversationManager.setIntent(sessionId, "import_participants", {
        missingFields: ["testReference"],
        step: "gathering_info",
      });
      await ConversationManager.setCollectedData(sessionId, {
        participants: uploadedBatch.participants,
        source: uploadedBatch.source,
      });
      const reply = isFa
        ? [
            `👥 **${uploadedBatch.participants.length} شرکت‌کننده** از فایل «${uploadedBatch.source}» آماده وارد شدن هستند.`,
            "",
            "لطفاً **شناسه / کد / عنوان آزمون** را بفرستید تا به همان آزمون اضافه شوند.",
            "اگر فقط می‌خواهید در سیستم ثبت شوند، بنویسید: **بدون آزمون**",
          ].join("\n")
        : "Send exam ID / code / title, or say: no exam";
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "asking_info", intent: "import_participants" };
    }

    const REQUIRED_FIELDS = ["fullName", "phoneNumber", "nationalCode"];
    const missing = REQUIRED_FIELDS.filter((f) => !params[f]);
    await ConversationManager.setIntent(sessionId, "import_participants", {
      missingFields: missing,
      step: "gathering_info",
    });
    await ConversationManager.setCollectedData(sessionId, params);

    if (missing.length > 0) {
      const promptMsg = isFa
        ? [
            "👤 **افزودن شرکت‌کننده**",
            "",
            _hasExamReference(params)
              ? `📝 آزمون مقصد: ${_buildExamRefLabel(params, true)}`
              : "⚠️ آزمون مقصد هنوز مشخص نشده است (اختیاری).",
            "",
            "لطفاً اطلاعات زیر را بفرستید:",
            !params.fullName ? "  • **نام و نام خانوادگی**" : null,
            !params.phoneNumber ? "  • **شماره تلفن**" : null,
            !params.nationalCode ? "  • **کد ملی**" : null,
            "",
            "مثال:",
            "```",
            "نام و نام خانوادگی: علی رضایی",
            "شماره تلفن: 09123456789",
            "کد ملی: 1234567890",
            "```",
          ]
            .filter(Boolean)
            .join("\n")
        : "Please provide participant full name, phone, and national ID.";
      await ConversationManager.addMessage(sessionId, "assistant", promptMsg);
      return {
        reply: promptMsg,
        action: "asking_info",
        intent: "import_participants",
      };
    }

    return this._showParticipantsConfirmation(sessionId, language, {
      participants: [
        {
          fullName: params.fullName,
          phoneNumber: params.phoneNumber,
          nationalCode: params.nationalCode,
        },
      ],
      ...params,
    });
  }

  async _handleParticipantInfoGathering(message, sessionId, language) {
    const isFa = language === "fa";
    const existing = ConversationManager.getCollectedData(sessionId);
    const text = String(message || "").trim();

    if (
      Array.isArray(existing.participants) &&
      existing.participants.length > 0
    ) {
      if (_isNoExamResponse(text)) {
        return this._showParticipantsConfirmation(sessionId, language, {
          participants: existing.participants,
          source: existing.source,
        });
      }
      const examRef = _extractExamReference(text);
      if (!_hasExamReference(examRef)) {
        const reply = isFa
          ? "شناسه / کد / عنوان آزمون را پیدا نکردم. لطفاً واضح‌تر بنویسید."
          : "Could not detect exam reference.";
        await ConversationManager.addMessage(sessionId, "assistant", reply);
        return { reply, action: "asking_info", intent: "import_participants" };
      }
      const merged = { ...existing, ...examRef };
      await ConversationManager.setCollectedData(sessionId, merged);
      return this._showParticipantsConfirmation(sessionId, language, merged);
    }

    const newParams = _extractParticipantParams(message);
    const merged = { ...existing, ...newParams };
    const missing = ConversationManager.getMissingFields(sessionId);
    const firstMissing = missing[0];

    if (firstMissing && !merged[firstMissing]) {
      if (
        firstMissing === "fullName" &&
        text.length >= 3 &&
        !/^\d+$/.test(text)
      )
        merged.fullName = text;
      if (firstMissing === "phoneNumber") {
        const p = text.replace(/[^0-9+]/g, "");
        if (p.length >= 10) merged.phoneNumber = p;
      }
      if (firstMissing === "nationalCode") {
        const c = text.replace(/[^0-9]/g, "");
        if (c.length >= 8 && c.length <= 12) merged.nationalCode = c;
      }
    }

    await ConversationManager.setCollectedData(sessionId, merged);
    const REQUIRED = ["fullName", "phoneNumber", "nationalCode"];
    const stillMissing = REQUIRED.filter((f) => !merged[f]);

    if (stillMissing.length > 0) {
      await ConversationManager.setMissingFields(sessionId, stillMissing);
      const nextField = stillMissing[0];
      const q = _buildFieldQ(nextField, language);
      await ConversationManager.addMessage(sessionId, "assistant", q);
      return {
        reply: q,
        action: "asking_info",
        intent: "import_participants",
        missingField: nextField,
      };
    }

    return this._showParticipantsConfirmation(sessionId, language, {
      participants: [
        {
          fullName: merged.fullName,
          phoneNumber: merged.phoneNumber,
          nationalCode: merged.nationalCode,
        },
      ],
      ...merged,
    });
  }

  async _showParticipantsConfirmation(sessionId, language, data) {
    const isFa = language === "fa";
    const count = Array.isArray(data.participants)
      ? data.participants.length
      : 0;
    const summary = isFa
      ? [
          count === 1
            ? "👤 **خلاصه ثبت شرکت‌کننده:**"
            : `👥 **خلاصه واردسازی ${count} شرکت‌کننده:**`,
          "",
          count === 1
            ? `📌 نام: **${data.participants[0].fullName}**`
            : `📋 تعداد: **${count} نفر**`,
          count === 1
            ? `📱 تلفن: **${data.participants[0].phoneNumber}**`
            : null,
          count === 1
            ? `🪪 کد ملی: **${data.participants[0].nationalCode}**`
            : null,
          data.source ? `📄 فایل: **${data.source}**` : null,
          _hasExamReference(data)
            ? `📝 آزمون مقصد: ${_buildExamRefLabel(data, true)}`
            : "📝 آزمون مقصد: **بدون آزمون**",
          "",
          "---",
          "✅ **آیا تأیید می‌کنید؟**",
          "",
          "**بله** — ثبت کن | **نه** — لغو",
        ]
          .filter(Boolean)
          .join("\n")
      : [
          count === 1 ? "Participant summary" : `Import ${count} participants`,
          _hasExamReference(data)
            ? `Target exam: ${_buildExamRefLabel(data, false)}`
            : "No target exam",
          "Confirm? yes / no",
        ].join("\n");

    await ConversationManager.setPendingConfirmation(sessionId, {
      intent: "import_participants",
      data,
    });
    await ConversationManager.addMessage(sessionId, "assistant", summary);
    return {
      reply: summary,
      action: "awaiting_confirmation",
      intent: "import_participants",
    };
  }

  // ════════════════════════════════════════════════════════
  // Testbank inline
  // ════════════════════════════════════════════════════════

  async _handleInlineTestBankCreation(
    message,
    sessionId,
    language,
    model,
    params,
    startTime,
  ) {
    return this._startTestBankWorkflow(
      message,
      sessionId,
      language,
      model,
      startTime,
    );
  }

  // ════════════════════════════════════════════════════════
  // Sync frontend context
  // ════════════════════════════════════════════════════════

  async _syncFrontendContext(sessionId, frontendContext) {
    if (!frontendContext || typeof frontendContext !== "object") return;
    try {
      const session = await ConversationManager.getOrCreateSession(sessionId);
      let changed = false;
      if (frontendContext.lastTestBank?.id && !session.memory.lastTestBankId) {
        session.memory.lastTestBankId = frontendContext.lastTestBank.id;
        session.memory.lastTestBankTitle =
          frontendContext.lastTestBank.title || "";
        changed = true;
      }
      if (frontendContext.lastDataset?.id && !session.memory.lastDatasetId) {
        session.memory.lastDatasetId = frontendContext.lastDataset.id;
        session.memory.lastDatasetTitle =
          frontendContext.lastDataset.title || "";
        changed = true;
      }
      if (frontendContext.lastExam?.id && !session.memory.lastExamId) {
        session.memory.lastExamId = frontendContext.lastExam.id;
        session.memory.lastExamTitle = frontendContext.lastExam.title || "";
        changed = true;
      }
      if (frontendContext.createdResources?.length > 0) {
        const res = frontendContext.createdResources;
        if (!session.memory.lastTestBankId) {
          const b = [...res].reverse().find((r) => r.type === "testbank");
          if (b) {
            session.memory.lastTestBankId = b.id;
            session.memory.lastTestBankTitle = b.title || "";
            changed = true;
          }
        }
        if (!session.memory.lastDatasetId) {
          const d = [...res].reverse().find((r) => r.type === "dataset");
          if (d) {
            session.memory.lastDatasetId = d.id;
            session.memory.lastDatasetTitle = d.title || "";
            changed = true;
          }
        }
        if (!session.memory.lastExamId) {
          const e = [...res].reverse().find((r) => r.type === "exam");
          if (e) {
            session.memory.lastExamId = e.id;
            session.memory.lastExamTitle = e.title || "";
            changed = true;
          }
        }
      }
      if (changed) await ConversationManager._sync(sessionId);
    } catch (err) {
      console.warn("[Orchestrator] _syncFrontendContext error:", err.message);
    }
  }

  // ════════════════════════════════════════════════════════
  // Exam wizard
  // ════════════════════════════════════════════════════════

  async _startExamWizard(message, sessionId, language, model, startTime) {
    const inlineParams = ExamWizard.parseSingleFormMessage(message, language);
    const validation = ExamWizard.validateExamParams(inlineParams);
    if (validation.valid) {
      return this._showExamConfirmation(
        sessionId,
        language,
        model,
        inlineParams,
      );
    }
    const formMsg = ExamWizard.buildSingleFormMessage(language, inlineParams);
    await ConversationManager.setIntent(sessionId, "create_exam", {
      step: "gathering_info",
      missingFields: validation.missing,
    });
    await ConversationManager.setCollectedData(sessionId, inlineParams);
    await ConversationManager.addMessage(sessionId, "assistant", formMsg);
    return { reply: formMsg, action: "asking_info", intent: "create_exam" };
  }

  async _showExamConfirmation(sessionId, language, model, params) {
    const summary = ExamWizard.buildConfirmationSummary(params, language);
    await ConversationManager.setPendingConfirmation(sessionId, {
      intent: "create_exam",
      data: params,
    });
    await ConversationManager.addMessage(sessionId, "assistant", summary);
    return {
      reply: summary,
      action: "awaiting_confirmation",
      intent: "create_exam",
    };
  }

  async _handleExamFormResponse(message, sessionId, language, model) {
    const existing = ConversationManager.getCollectedData(sessionId);
    const newParams = ExamWizard.parseSingleFormMessage(message, language);
    const merged = { ...existing, ...newParams };
    const validation = ExamWizard.validateExamParams(merged);
    if (!validation.valid) {
      const isFa = language === "fa";
      const errMsg = isFa
        ? `⚠️ اطلاعات ناقص است. لطفاً موارد زیر را اضافه کنید:\n\n• ${validation.missing.join("\n• ")}`
        : `⚠️ Missing:\n• ${validation.missing.join("\n• ")}`;
      await ConversationManager.setCollectedData(sessionId, merged);
      await ConversationManager.addMessage(sessionId, "assistant", errMsg);
      return { reply: errMsg, action: "asking_info", intent: "create_exam" };
    }
    return this._showExamConfirmation(sessionId, language, model, merged);
  }

  // ════════════════════════════════════════════════════════
  // Generic workflow
  // ════════════════════════════════════════════════════════

  async _startWorkflow(intent, message, sessionId, language, model, startTime) {
    const extractedParams = _extractParams(message, intent);
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const memory = session.memory || {};

    if (
      intent === "create_dataset" &&
      !extractedParams.testBankId &&
      memory.lastTestBankId
    ) {
      extractedParams.testBankId = memory.lastTestBankId;
      extractedParams.testBankTitle = memory.lastTestBankTitle;
    }

    const REQUIRED = {
      create_testbank: ["title", "testType", "topics"],
      create_dataset: ["title", "testBankId"],
    };
    const DEFAULTS = {
      create_testbank: {
        questionMode: "test",
        count: 10,
        difficulty: "medium",
      },
      create_dataset: {},
    };
    const required = REQUIRED[intent] || [];
    const missing = required.filter((f) => !extractedParams[f]);

    if (missing.length > 0) {
      await ConversationManager.setIntent(sessionId, intent, {
        missingFields: missing,
        step: "gathering_info",
      });
      await ConversationManager.setCollectedData(sessionId, extractedParams);
      const q = _buildFieldQ(missing[0], language);
      await ConversationManager.addMessage(sessionId, "assistant", q);
      return {
        reply: q,
        action: "asking_info",
        intent,
        missingField: missing[0],
      };
    }

    const fullData = { ...(DEFAULTS[intent] || {}), ...extractedParams };
    const fullMsg =
      buildSummary(intent, fullData, language) ||
      (language === "fa"
        ? "آیا تأیید می‌کنید؟ بله / نه"
        : "Do you confirm? yes / no");
    await ConversationManager.setPendingConfirmation(sessionId, {
      intent,
      data: fullData,
    });
    await ConversationManager.addMessage(sessionId, "assistant", fullMsg);
    await _logAction(sessionId, message, intent, startTime);
    return { reply: fullMsg, action: "awaiting_confirmation", intent };
  }

  async _handleInfoGathering(message, sessionId, intent, language, model) {
    const missing = ConversationManager.getMissingFields(sessionId);
    const collected = ConversationManager.getCollectedData(sessionId);

    if (intent === "export_resource") {
      return this._handleExportNameResolution(message, sessionId, language);
    }

    if (missing.length > 0) {
      const fieldName = missing[0];
      if (intent === "create_dataset" && fieldName === "title") {
        const additionalParsed = _extractDatasetParams(message);
        const titleValue =
          additionalParsed.title || String(message || "").trim();
        const updatedCollected = {
          ...collected,
          ...additionalParsed,
          title: titleValue,
        };
        await ConversationManager.setCollectedData(sessionId, updatedCollected);
        await ConversationManager.resolveMissingField(sessionId, fieldName);
      } else {
        await ConversationManager.setCollectedData(sessionId, {
          ...collected,
          [fieldName]: String(message || "").trim(),
        });
        await ConversationManager.resolveMissingField(sessionId, fieldName);
      }
    }

    const remaining = ConversationManager.getMissingFields(sessionId);
    const collectedNow = ConversationManager.getCollectedData(sessionId);

    if (remaining.length === 0) {
      const DEFAULTS = {
        create_testbank: {
          questionMode: "test",
          count: 10,
          difficulty: "medium",
        },
        create_dataset: {},
      };
      let withDefaults = { ...(DEFAULTS[intent] || {}), ...collectedNow };
      if (intent === "create_dataset") {
        withDefaults = await _applyDatasetPreviewDefaults(withDefaults);
      }
      const fullMsg =
        buildSummary(intent, withDefaults, language) ||
        (language === "fa"
          ? "آیا تأیید می‌کنید؟ بله / نه"
          : "Do you confirm? yes / no");
      await ConversationManager.setPendingConfirmation(sessionId, {
        intent,
        data: withDefaults,
      });
      await ConversationManager.addMessage(sessionId, "assistant", fullMsg);
      return { reply: fullMsg, action: "awaiting_confirmation", intent };
    }

    const nextField = remaining[0];
    const q = _buildFieldQ(nextField, language);
    await ConversationManager.addMessage(sessionId, "assistant", q);
    return { reply: q, action: "asking_info", intent, missingField: nextField };
  }

  async _handleExportNameResolution(message, sessionId, language) {
    const isFa = language === "fa";
    const collected = ConversationManager.getCollectedData(sessionId);
    const exportType = collected.exportType || null;
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const memory = session.memory || {};

    const explicitId = String(message).match(/\b([0-9a-fA-F]{24})\b/)?.[1];
    if (explicitId) {
      const resourceType = exportType || "testbank";
      await ConversationManager.resetSession(sessionId);
      const reply = isFa
        ? `📊 **در حال آماده‌سازی خروجی Excel...**`
        : `📊 **Preparing Excel export...**`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "export_ready",
        intent: "export_resource",
        export: { resourceType, resourceId: explicitId, resourceTitle: "" },
      };
    }

    if (
      /آخرین\s*بانک|last\s*(test)?bank/i.test(message) &&
      memory.lastTestBankId
    ) {
      await ConversationManager.resetSession(sessionId);
      const reply = isFa
        ? `📊 **در حال آماده‌سازی خروجی Excel برای «${memory.lastTestBankTitle || "بانک سوال"}»...**`
        : `📊 **Preparing Excel export...**`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "export_ready",
        intent: "export_resource",
        export: {
          resourceType: "testbank",
          resourceId: String(memory.lastTestBankId),
          resourceTitle: memory.lastTestBankTitle || "",
        },
      };
    }

    if (
      /آخرین\s*دیتاست|last\s*dataset/i.test(message) &&
      memory.lastDatasetId
    ) {
      await ConversationManager.resetSession(sessionId);
      const reply = isFa
        ? `📊 **در حال آماده‌سازی خروجی Excel برای دیتاست «${memory.lastDatasetTitle || "دیتاست"}»...**`
        : `📊 **Preparing Excel export...**`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "export_ready",
        intent: "export_resource",
        export: {
          resourceType: "dataset",
          resourceId: String(memory.lastDatasetId),
          resourceTitle: memory.lastDatasetTitle || "",
        },
      };
    }

    if (/آخرین\s*آزمون|last\s*exam/i.test(message) && memory.lastExamId) {
      await ConversationManager.resetSession(sessionId);
      const reply = isFa
        ? `📊 **در حال آماده‌سازی خروجی Excel برای آزمون «${memory.lastExamTitle || "آزمون"}»...**`
        : `📊 **Preparing Excel export...**`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "export_ready",
        intent: "export_resource",
        export: {
          resourceType: "exam",
          resourceId: String(memory.lastExamId),
          resourceTitle: memory.lastExamTitle || "",
        },
      };
    }

    try {
      const searchName = String(message || "").trim();
      const isDatasetSearch = /دیتاست|dataset/i.test(searchName);
      const isExamSearch = /آزمون|exam/i.test(searchName);
      const cleanName = searchName
        .replace(/دیتاست\s*/i, "")
        .replace(/بانک\s*سوال\s*/i, "")
        .replace(/آزمون\s*/i, "")
        .trim();

      const crudAction = require("./actions/crudAction");

      if (isDatasetSearch) {
        const result = await crudAction.listDatasets({ limit: 50 });
        const items = (result.items || []).filter(
          (d) =>
            d.title.toLowerCase().includes(cleanName.toLowerCase()) ||
            cleanName.toLowerCase().includes(d.title.toLowerCase().slice(0, 5)),
        );
        if (items.length === 1) {
          const found = items[0];
          await ConversationManager.resetSession(sessionId);
          const reply = isFa
            ? `📊 **در حال آماده‌سازی خروجی Excel برای دیتاست «${found.title}»...**`
            : `📊 **Preparing Excel export...**`;
          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return {
            reply,
            action: "export_ready",
            intent: "export_resource",
            export: {
              resourceType: "dataset",
              resourceId: found.id,
              resourceTitle: found.title,
            },
          };
        }
        if (items.length > 1) {
          const listText = items
            .slice(0, 5)
            .map((item, i) => `  ${i + 1}. ${item.title} — \`${item.id}\``)
            .join("\n");
          const reply = isFa
            ? `🔍 چند دیتاست یافت شد:\n\n${listText}\n\nلطفاً **شناسه** مورد نظر را بفرستید.`
            : `Multiple datasets found. Please send the ID.`;
          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return { reply, action: "asking_info", intent: "export_resource" };
        }
      }

      if (isExamSearch) {
        const result = await crudAction.listExams({ limit: 50 });
        const items = (result.items || []).filter((e) =>
          (e.title || "").toLowerCase().includes(cleanName.toLowerCase()),
        );
        if (items.length === 1) {
          const found = items[0];
          await ConversationManager.resetSession(sessionId);
          const reply = isFa
            ? `📊 **در حال آماده‌سازی خروجی Excel برای آزمون «${found.title}»...**`
            : `📊 **Preparing Excel export...**`;
          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return {
            reply,
            action: "export_ready",
            intent: "export_resource",
            export: {
              resourceType: "exam",
              resourceId: found.id,
              resourceTitle: found.title,
            },
          };
        }
      }

      const result = await crudAction.listTestBanks({
        search: cleanName,
        limit: 5,
      });
      const items = result.items || [];

      if (items.length === 1) {
        const found = items[0];
        await ConversationManager.resetSession(sessionId);
        const reply = isFa
          ? `📊 **در حال آماده‌سازی خروجی Excel برای «${found.title}»...**`
          : `📊 **Preparing Excel export for "${found.title}"...**`;
        await ConversationManager.addMessage(sessionId, "assistant", reply);
        return {
          reply,
          action: "export_ready",
          intent: "export_resource",
          export: {
            resourceType: "testbank",
            resourceId: found.id,
            resourceTitle: found.title,
          },
        };
      }

      if (items.length > 1) {
        const listText = items
          .map((item, i) => `  ${i + 1}. ${item.title} — \`${item.id}\``)
          .join("\n");
        const reply = isFa
          ? `🔍 چند بانک سوال یافت شد:\n\n${listText}\n\nلطفاً **شناسه** مورد نظر را بفرستید.`
          : `Multiple found. Please send the ID.`;
        await ConversationManager.addMessage(sessionId, "assistant", reply);
        return { reply, action: "asking_info", intent: "export_resource" };
      }

      const reply = isFa
        ? [
            `❌ منبعی با نام «${searchName}» پیدا نشد.`,
            "",
            "می‌توانید:",
            "  • **شناسه دقیق** را بفرستید",
            "  • «لیست بانک‌های سوال» بگویید تا همه را ببینید",
            "  • «لغو» بنویسید",
          ].join("\n")
        : `❌ Not found: "${searchName}". Please send the exact ID or say "cancel".`;

      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "asking_info", intent: "export_resource" };
    } catch (err) {
      console.error(
        "[Orchestrator] _handleExportNameResolution error:",
        err.message,
      );
      const reply = isFa
        ? `❌ خطا در جستجو: ${err.message}`
        : `❌ Search error: ${err.message}`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "error", error: err.message };
    }
  }

  // ════════════════════════════════════════════════════════
  // ✅ FIX: _handleConfirm — با step=null بعد از موفقیت
  // ════════════════════════════════════════════════════════

  async _handleConfirm(sessionId, language, model) {
    const confirmation = ConversationManager.getPendingConfirmation(sessionId);
    if (!confirmation) {
      console.warn(
        `[Orchestrator] _handleConfirm: no pending confirmation for session ${sessionId}`,
      );
      const r =
        language === "fa"
          ? "هیچ عملیاتی برای تأیید وجود ندارد."
          : "No pending confirmation.";
      await ConversationManager.addMessage(sessionId, "assistant", r);
      await ConversationManager.setStep(sessionId, null);
      return { reply: r, action: "none" };
    }

    const { intent, data } = confirmation;
    console.log(
      `[Orchestrator] ✅ Confirming: intent="${intent}" data=${JSON.stringify(data).slice(0, 100)}`,
    );

    await ConversationManager.setStep(sessionId, "executing");
    await ConversationManager.clearPendingConfirmation(sessionId);
    await ConversationManager.clearWizard(sessionId);

    try {
      let result = {},
        reply = "";
      const session = await ConversationManager.getOrCreateSession(sessionId);
      const memory = session.memory || {};

      switch (intent) {
        case "create_testbank": {
          const normalized = this._normalizeTestBankDraft(data, language, {
            preferFile: data?.sourceMode === "file",
          });

          let fileContext = null;
          if (normalized.sourceMode === "file") {
            fileContext = await _resolveFileContext(
              session,
              sessionId,
              normalized.topics || normalized.testType || normalized.title,
            );
            if (!fileContext) {
              throw new Error(
                language === "fa"
                  ? "فایل منبع برای ساخت بانک سوال پیدا نشد. لطفاً فایل را دوباره آپلود کنید."
                  : "Source file not found for question bank generation.",
              );
            }
          }

          const bankParams = {
            ...normalized,
            description:
              normalized.description ||
              normalized.topics ||
              normalized.testType ||
              "",
            language,
            model,
          };
          if (fileContext) bankParams.fileContext = fileContext;

          console.log(
            `[Orchestrator] Creating testbank: "${normalized.title}" count=${normalized.count}`,
          );
          result = await ActionExecutor.createTestBank(bankParams);

          await ConversationManager.rememberResource(
            sessionId,
            "testbank",
            result.resourceId,
            result.title,
            { questionCount: result.questionCount },
          );

          reply =
            language === "fa"
              ? [
                  `✅ **بانک سوال "${result.title}" ایجاد شد.**`,
                  `📊 تعداد سوال: ${result.questionCount}`,
                  `📋 شناسه: \`${result.resourceId}\``,
                ].join("\n")
              : [
                  `✅ **Question Bank "${result.title}" created.**`,
                  `📊 Questions: ${result.questionCount}`,
                  `📋 ID: \`${result.resourceId}\``,
                ].join("\n");
          break;
        }

        case "create_dataset": {
          let resolvedTestBankId = data.testBankId;
          if (!resolvedTestBankId && memory.lastTestBankId)
            resolvedTestBankId = String(memory.lastTestBankId);
          if (!resolvedTestBankId) {
            throw new Error(
              language === "fa"
                ? "شناسه بانک سوال مشخص نیست."
                : "Question bank ID is missing.",
            );
          }
          if (!/^[0-9a-fA-F]{24}$/.test(String(resolvedTestBankId))) {
            throw new Error(
              language === "fa"
                ? `شناسه بانک سوال نامعتبر است: ${resolvedTestBankId}`
                : `Invalid TestBank ID: ${resolvedTestBankId}`,
            );
          }
          console.log(
            `[Orchestrator] Creating dataset "${data.title}" for TestBank: ${resolvedTestBankId}`,
          );
          result = await ActionExecutor.createDataset({
            ...data,
            testBankId: resolvedTestBankId,
            language,
            model,
          });
          await ConversationManager.rememberResource(
            sessionId,
            "dataset",
            result.resourceId,
            result.title,
            {},
          );

          const appliedConfig = result.appliedConfig || data;
          const configInfo = [];
          if (result.autoProfile)
            configInfo.push(`🎯 پروفایل خودکار: \`${result.profileKey}\``);
          configInfo.push(`📐 نسخه: ${appliedConfig.version || "standard"}`);
          configInfo.push(
            `🔢 فرمت: ${appliedConfig.defaultAnswerFormat || "decimal"}`,
          );
          configInfo.push(
            `🌐 ارقام: ${appliedConfig.defaultNumeralSystem || "latin"}`,
          );
          if (
            appliedConfig.defaultPrecision !== undefined &&
            appliedConfig.defaultPrecision !== null
          ) {
            configInfo.push(`✏️ دقت: ${appliedConfig.defaultPrecision} رقم`);
          }
          const configSuffix =
            `\n\n⚙️ **تنظیمات اعمال‌شده:**\n` +
            configInfo.map((c) => `  ${c}`).join("\n");

          reply =
            language === "fa"
              ? [
                  `✅ **دیتاست "${result.title}" ایجاد شد.**`,
                  `📋 شناسه: \`${result.resourceId}\``,
                  configSuffix,
                  result.warning ? `\n⚠️ ${result.warning}` : "",
                ]
                  .filter(Boolean)
                  .join("\n")
              : [
                  `✅ **Dataset "${result.title}" created.**`,
                  `📋 ID: \`${result.resourceId}\``,
                  configSuffix,
                ].join("\n");
          break;
        }

        case "create_exam": {
          if (
            !data.testBankId &&
            !data.testBankTitle &&
            memory.lastTestBankId
          ) {
            data.testBankId = memory.lastTestBankId;
            data.testBankTitle = memory.lastTestBankTitle;
          }
          if (!data.datasetId && !data.datasetTitle && memory.lastDatasetId) {
            data.datasetId = memory.lastDatasetId;
            data.datasetTitle = memory.lastDatasetTitle;
          }
          result = await ActionExecutor.createExam({
            ...data,
            language,
            model,
          });
          await ConversationManager.rememberResource(
            sessionId,
            "exam",
            result.resourceId,
            result.title,
            {
              questionCount: result.questionCount,
              startTimeJalali: result.startTimeJalali,
              testCode: result.testCode,
            },
          );
          reply =
            language === "fa"
              ? [
                  `✅ **آزمون "${result.title}" با موفقیت ایجاد شد.**`,
                  result.startTimeJalali
                    ? `📅 زمان شروع: ${result.startTimeJalali}`
                    : null,
                  data.duration ? `⏱ مدت زمان: ${data.duration} دقیقه` : null,
                  result.questionCount > 0
                    ? `📊 تعداد سوال: ${result.questionCount}`
                    : null,
                  result.testCode ? `🔑 کد آزمون: ${result.testCode}` : null,
                  `📋 شناسه: \`${result.resourceId}\``,
                ]
                  .filter(Boolean)
                  .join("\n")
              : [
                  `✅ **Exam "${result.title}" created successfully.**`,
                  result.startTimeJalali
                    ? `📅 Start: ${result.startTimeJalali}`
                    : null,
                  data.duration ? `⏱ Duration: ${data.duration} min` : null,
                  result.testCode ? `🔑 Code: ${result.testCode}` : null,
                  `📋 ID: \`${result.resourceId}\``,
                ]
                  .filter(Boolean)
                  .join("\n");
          break;
        }

        case "import_participants": {
          result = await ActionExecutor.importParticipants({
            participants: data.participants,
            testId: data.testId || null,
            testCode: data.testCode || null,
            testTitle: data.testTitle || null,
          });
          await ConversationManager.rememberResource(
            sessionId,
            "participant_group",
            result.testId || null,
            result.testTitle
              ? `Participants for ${result.testTitle}`
              : `Imported ${result.imported} participants`,
            { count: result.imported },
          );
          const pCount = Array.isArray(data.participants)
            ? data.participants.length
            : 0;
          reply =
            language === "fa"
              ? [
                  pCount === 1
                    ? `✅ **شرکت‌کننده با موفقیت ثبت شد.**`
                    : `✅ **${result.imported} شرکت‌کننده با موفقیت وارد شدند.**`,
                  result.testTitle ? `📝 آزمون: **${result.testTitle}**` : null,
                  result.assignedToTest !== undefined && result.testTitle
                    ? `➕ اضافه‌شده به آزمون: ${result.assignedToTest}`
                    : null,
                  result.alreadyInTest > 0
                    ? `⏭ قبلاً در آزمون بودند: ${result.alreadyInTest}`
                    : null,
                  result.skipped > 0
                    ? `⚠️ نامعتبر / تکراری در فایل: ${result.skipped}`
                    : null,
                  result.errors > 0 ? `❌ خطا: ${result.errors}` : null,
                ]
                  .filter(Boolean)
                  .join("\n")
              : [
                  pCount === 1
                    ? `✅ **Participant registered successfully.**`
                    : `✅ **${result.imported} participants imported.**`,
                  result.testTitle ? `📝 Exam: **${result.testTitle}**` : null,
                ]
                  .filter(Boolean)
                  .join("\n");
          break;
        }

        case "export_resource": {
          const exportData = data;
          const labelMap = {
            testbank: language === "fa" ? "بانک سوال" : "Question Bank",
            dataset: language === "fa" ? "دیتاست" : "Dataset",
            exam: language === "fa" ? "آزمون" : "Exam",
          };
          const label =
            labelMap[exportData.resourceType] || exportData.resourceType;
          const name = exportData.resourceTitle
            ? `«${exportData.resourceTitle}»`
            : `\`${exportData.resourceId}\``;

          reply =
            language === "fa"
              ? `📊 **در حال آماده‌سازی خروجی Excel برای ${label} ${name}...**`
              : `📊 **Preparing Excel export for ${label} ${name}...**`;

          // ✅ FIX: step را null کن قبل از return
          await ConversationManager.setStep(sessionId, null);
          await ConversationManager.resetSession(sessionId);
          await ConversationManager.addMessage(sessionId, "assistant", reply);

          return {
            reply,
            action: "export_ready",
            intent: "export_resource",
            export: {
              resourceType: exportData.resourceType,
              resourceId: String(exportData.resourceId),
              resourceTitle: exportData.resourceTitle || "",
            },
          };
        }

        default:
          reply = language === "fa" ? "عملیات نامشخص." : "Unknown operation.";
          break;
      }

      // ✅ FIX: step را null کن بعد از موفقیت
      await ConversationManager.setStep(sessionId, null);
      await ConversationManager.resetSession(sessionId);

      const cleanReply = _stripThinking(reply);
      await ConversationManager.addMessage(sessionId, "assistant", cleanReply);

      return {
        reply: cleanReply,
        action: "executed",
        intent,
        result: {
          resourceType: result.resourceType,
          resourceId: result.resourceId,
          title: result.title,
          questionCount: result.questionCount,
          participantCount: result.participantCount,
          startTimeJalali: result.startTimeJalali,
          startTimeISO: result.startTimeISO,
          imported: result.imported,
          skipped: result.skipped,
          errors: result.errors,
          count: result.imported,
        },
      };
    } catch (err) {
      console.error("[AIAgent] Execution error:", err.message, err.stack);
      const errReply =
        language === "fa"
          ? `❌ **خطا در اجرا:**\n${err.message}`
          : `❌ **Execution error:**\n${err.message}`;
      // ✅ FIX: در صورت خطا هم step را null کن
      await ConversationManager.setStep(sessionId, null);
      await ConversationManager.addMessage(sessionId, "assistant", errReply);
      return { reply: errReply, action: "error", error: err.message };
    }
  }

  async _handleReject(sessionId, language) {
    await ConversationManager.clearPendingConfirmation(sessionId);
    await ConversationManager.clearWizard(sessionId);
    await ConversationManager.resetSession(sessionId);
    const r =
      language === "fa"
        ? "❌ عملیات لغو شد.\n\nدرخواست دیگری دارید؟"
        : "❌ Operation cancelled.\n\nAnother request?";
    await ConversationManager.addMessage(sessionId, "assistant", r);
    return { reply: r, action: "cancelled" };
  }

  // ════════════════════════════════════════════════════════
  // File upload
  // ════════════════════════════════════════════════════════

  async _handleFileUpload(
    message,
    buffer,
    fileName,
    sessionId,
    language,
    model,
  ) {
    await ConversationManager.getOrCreateSession(sessionId);

    const DocumentProcessor = require("./documentProcessor");
    const isFa = language === "fa";
    const extracted = await DocumentProcessor.extractText(buffer, fileName);

    console.log(
      `[AIAgent] _handleFileUpload: file="${fileName}" textLen=${extracted.text?.length || 0}`,
    );
    console.log(
      `[AIAgent] _handleFileUpload: preview="${(extracted.text || "").slice(0, 200)}"`,
    );

    try {
      DocumentProcessor.markAsProcessed(buffer);
    } catch (_) {}

    const documentAction = require("./actions/documentAction");
    let docResult = { chunks: 0 };
    try {
      docResult = await documentAction.execute({
        buffer,
        fileName,
        sessionId,
        owner: "admin",
      });
    } catch (err) {
      console.warn("[AIAgent] Document action failed:", err.message);
    }

    // ── Participants ──────────────────────────────────────
    if (extracted.structure?.type === "participants") {
      const participants = DocumentProcessor.extractParticipants(
        buffer,
        fileName,
      );

      const currentIntent = ConversationManager.getIntent(sessionId);
      const collected = ConversationManager.getCollectedData(sessionId);

      console.log(`[AIAgent] Participant file upload check:`, {
        currentIntent,
        hasTestId: !!collected?.testId,
        participantCount: participants.length,
      });

      await ConversationManager.addUploadedFile(sessionId, {
        originalName: fileName,
        mimeType: extracted.metadata.category,
        size: extracted.metadata.size,
        textContent: extracted.text,
        structure: extracted.structure,
        parsedParticipants: participants,
      });

      if (participants.length === 0) {
        const reply = isFa
          ? `📄 فایل "${fileName}" پردازش شد اما شرکت‌کننده‌ای از آن استخراج نشد.`
          : `📄 File "${fileName}" processed but no participants were extracted.`;
        await ConversationManager.addMessage(sessionId, "assistant", reply);
        return {
          reply,
          action: "file_processed",
          metadata: {
            filename: fileName,
            category: extracted.metadata.category,
            size: extracted.metadata.size,
            chunks: docResult.chunks || 0,
            structure: extracted.structure,
          },
        };
      }

      if (
        currentIntent === "import_participants" &&
        _hasExamReference(collected)
      ) {
        console.log(
          `[AIAgent] ✅ Direct confirm: ${participants.length} participants → exam ${collected.testId || collected.testCode || collected.testTitle}`,
        );
        return this._showParticipantsConfirmation(sessionId, language, {
          participants,
          source: fileName,
          testId: collected.testId || null,
          testCode: collected.testCode || null,
          testTitle: collected.testTitle || null,
        });
      }

      const examRef = _extractExamReference(message || "");
      if (_hasExamReference(examRef)) {
        return this._showParticipantsConfirmation(sessionId, language, {
          participants,
          source: fileName,
          ...examRef,
        });
      }

      await ConversationManager.setIntent(sessionId, "import_participants", {
        step: "gathering_info",
        missingFields: ["testReference"],
      });
      await ConversationManager.setCollectedData(sessionId, {
        participants,
        source: fileName,
      });

      const reply = isFa
        ? [
            `📄 **فایل "${fileName}" پردازش شد.**`,
            `👥 **${participants.length} شرکت‌کننده** یافت شد.`,
            "",
            "حالا **شناسه / کد / عنوان آزمون** را بفرستید تا این افراد به همان آزمون اضافه شوند.",
            "اگر فقط می‌خواهید در سیستم ثبت شوند، بنویسید: **بدون آزمون**",
          ].join("\n")
        : [
            `📄 File "${fileName}" processed.`,
            `👥 ${participants.length} participants found.`,
            "Send exam ID / code / title, or say: no exam",
          ].join("\n");

      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "asking_info",
        intent: "import_participants",
        metadata: {
          filename: fileName,
          category: extracted.metadata.category,
          size: extracted.metadata.size,
          chunks: docResult.chunks || 0,
          structure: extracted.structure,
        },
      };
    }

    // ── Questions from Excel ──────────────────────────────
    if (
      extracted.structure?.type === "questions" ||
      extracted.structure?.type === "testbank_questions"
    ) {
      await ConversationManager.addUploadedFile(sessionId, {
        originalName: fileName,
        mimeType: extracted.metadata.category,
        size: extracted.metadata.size,
        textContent: extracted.text,
        structure: extracted.structure,
      });

      console.log(`[AIAgent] ✅ Saved questions file to session`);

      const qCount = extracted.structure.count || 0;
      const reply = isFa
        ? [
            `📄 **فایل "${fileName}" پردازش شد.**`,
            `📊 **${qCount} سوال** شناسایی شد.`,
            ``,
            `اکنون می‌توانید بگویید:`,
            `  📚 «از این فایل بانک سوال بساز»`,
            `  📝 «۲۰ سوال عددی از این فایل بساز»`,
          ].join("\n")
        : [
            `📄 **File "${fileName}" processed.**`,
            `📊 ${qCount} questions detected.`,
            "Say: create a question bank from this file",
          ].join("\n");

      const cleanReply = _stripThinking(reply);
      await ConversationManager.addMessage(sessionId, "assistant", cleanReply);
      return {
        reply: cleanReply,
        action: "file_processed",
        metadata: {
          filename: fileName,
          category: extracted.metadata.category,
          size: extracted.metadata.size,
          chunks: docResult.chunks || 0,
          structure: extracted.structure,
        },
      };
    }

    // ── Generic file ──────────────────────────────────────
    const existingSession =
      await ConversationManager.getOrCreateSession(sessionId);
    const alreadyUploaded = existingSession.uploadedFiles.some(
      (f) =>
        f.originalName === fileName &&
        f.size === extracted.metadata.size &&
        f.textContent?.length === extracted.text?.length,
    );

    if (!alreadyUploaded) {
      await ConversationManager.addUploadedFile(sessionId, {
        originalName: fileName,
        mimeType: extracted.metadata.category,
        size: extracted.metadata.size,
        textContent: extracted.text,
        structure: extracted.structure,
      });
    } else {
      console.log(
        `[AIAgent] File "${fileName}" already in session, skipping addUploadedFile`,
      );
    }

    const sessionAfter =
      await ConversationManager.getOrCreateSession(sessionId);
    console.log(
      `[AIAgent] After addUploadedFile: uploadedFiles.length=${sessionAfter.uploadedFiles.length}`,
    );
    const lastFile =
      sessionAfter.uploadedFiles[sessionAfter.uploadedFiles.length - 1];
    console.log(
      `[AIAgent] Last file textLen: ${lastFile?.textContent?.length || 0}`,
    );

    const sessionNow = await ConversationManager.getOrCreateSession(sessionId);
    const lastUploadedFile =
      sessionNow.uploadedFiles[sessionNow.uploadedFiles.length - 1];
    const sessionTextLen = lastUploadedFile?.textContent?.length || 0;

    const hasRealContent =
      sessionTextLen > 100 ||
      (extracted.text &&
        extracted.text.length > 100 &&
        !extracted.text.includes("parse error:") &&
        !extracted.text.includes("not a function") &&
        !extracted.text.includes("could not be parsed") &&
        !extracted.text.includes("parsed but no text"));

    const wantsTestBankNow =
      /(?:بانک|بانک\s*سوال|بساز|ایجاد|سوال\s*بساز|question\s*bank|create|generate|تولید)/i.test(
        message || "",
      );

    console.log(
      `[AIAgent] hasRealContent=${hasRealContent} sessionTextLen=${sessionTextLen} wantsTestBankNow=${wantsTestBankNow}`,
    );

    const currentIntent = ConversationManager.getIntent(sessionId);
    const existingTbDraft =
      currentIntent === "create_testbank"
        ? ConversationManager.getCollectedData(sessionId) || {}
        : {};

    if (currentIntent === "create_testbank" || wantsTestBankNow) {
      const parsed = this._extractTestBankWizardParams(message || "");
      const merged = { ...existingTbDraft, ...parsed };

      if (
        !merged.sourceMode &&
        (currentIntent === "create_testbank" || wantsTestBankNow)
      ) {
        merged.sourceMode = "file";
      }

      const validation = this._validateTestBankWizardParams(merged, {
        hasFileContext: hasRealContent,
        requireSourceMode: true,
      });

      if (validation.valid) {
        const statusMsg = isFa
          ? [
              `📄 **فایل "${fileName}" با موفقیت پردازش شد.**`,
              `📝 **${(sessionTextLen || extracted.text?.length || 0).toLocaleString()} کاراکتر** استخراج شد.`,
              "",
              "✅ اطلاعات کافی برای ساخت بانک سوال کامل شد.",
            ].join("\n")
          : `📄 File "${fileName}" processed successfully.`;

        await ConversationManager.addMessage(sessionId, "assistant", statusMsg);
        return this._showTestBankConfirmation(
          sessionId,
          language,
          model,
          merged,
        );
      }

      await ConversationManager.setIntent(sessionId, "create_testbank", {
        step: "gathering_info",
        missingFields: validation.missing,
      });
      await ConversationManager.setCollectedData(sessionId, merged);

      const prompt = this._buildTestBankSingleFormMessage(language, merged, {
        hasUploadedFile: hasRealContent,
        fileName,
      });

      const reply = isFa
        ? [
            `📄 **فایل "${fileName}" با موفقیت پردازش شد.**`,
            hasRealContent
              ? `📝 **${(sessionTextLen || extracted.text?.length || 0).toLocaleString()} کاراکتر** استخراج شد.`
              : "⚠️ متن قابل‌استفاده‌ای از فایل استخراج نشد.",
            "",
            prompt,
          ].join("\n\n")
        : prompt;

      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "asking_info",
        intent: "create_testbank",
        metadata: {
          filename: fileName,
          category: extracted.metadata.category,
          size: extracted.metadata.size,
          chunks: docResult.chunks || 0,
          structure: extracted.structure,
          textLength: extracted.text?.length || 0,
          hasRealContent,
        },
      };
    }

    const reply = isFa
      ? [
          `📄 **فایل "${fileName}" با موفقیت پردازش شد.**`,
          hasRealContent
            ? `📝 **${extracted.text.length.toLocaleString()} کاراکتر** استخراج شد.`
            : `⚠️ متن از فایل استخراج نشد.`,
          `📋 ${docResult.chunks || 0} بخش در حافظه ذخیره شد.`,
          ``,
          hasRealContent
            ? [
                `اکنون می‌توانید بگویید:`,
                `  📚 «از این فایل بانک سوال بساز»`,
                `  📝 «۲۰ سوال تستی از این فایل بساز»`,
                `  💬 یا سوالی درباره محتوای فایل بپرسید`,
              ].join("\n")
            : `⚠️ لطفاً مطمئن شوید فایل حاوی متن واقعی است.`,
        ].join("\n")
      : [
          `📄 **File "${fileName}" processed successfully.**`,
          hasRealContent
            ? `📝 ${extracted.text.length.toLocaleString()} characters extracted.`
            : `⚠️ No text extracted.`,
          `Say: "create a question bank from this file"`,
        ].join("\n");

    const cleanReply = _stripThinking(reply);
    await ConversationManager.addMessage(sessionId, "assistant", cleanReply);
    return {
      reply: cleanReply,
      action: "file_processed",
      metadata: {
        filename: fileName,
        category: extracted.metadata.category,
        size: extracted.metadata.size,
        chunks: docResult.chunks || 0,
        structure: extracted.structure,
        textLength: extracted.text?.length || 0,
        hasRealContent,
      },
    };
  }

  async _handleFileRequest(language) {
    return {
      reply:
        language === "fa"
          ? "📎 فایل را آپلود کنید.\n\nفرمت‌های پشتیبانی‌شده: PDF, DOCX, TXT, CSV, Excel, JSON, ZIP"
          : "📎 Upload a file.\n\nSupported: PDF, DOCX, TXT, CSV, Excel, JSON, ZIP",
      action: "file_request",
    };
  }

  // ════════════════════════════════════════════════════════
  // Free chat
  // ════════════════════════════════════════════════════════

  async _freeChat(message, sessionId, language, model, startTime) {
    const examKeywords = /آزمون\s*بساز|ازمون\s*بساز|create\s*exam|make\s*exam/i;
    if (examKeywords.test(message)) {
      return this._startExamWizard(
        message,
        sessionId,
        language,
        model,
        startTime,
      );
    }

    const session = await ConversationManager.getOrCreateSession(sessionId);
    const fileContext = this._getFileContext(session);
    const wantsFromFile =
      /از\s*(این\s*)?فایل|from\s*(this\s*)?file|محتوای\s*فایل/i.test(message);

    if (
      wantsFromFile &&
      fileContext &&
      /بانک|سوال|بساز|create|question|bank|تولید|generate/i.test(message)
    ) {
      return this._startTestBankWorkflow(
        message,
        sessionId,
        language,
        model,
        startTime,
      );
    }

    const pendingConfirm =
      ConversationManager.getPendingConfirmation(sessionId);
    if (pendingConfirm?.intent === "create_testbank" && message.length > 20) {
      const data = { ...pendingConfirm.data, topics: message.trim() };
      await ConversationManager.setPendingConfirmation(sessionId, {
        intent: "create_testbank",
        data,
      });
      const summary =
        buildSummary("create_testbank", data, language) ||
        (language === "fa"
          ? "آیا تأیید می‌کنید؟ بله / نه"
          : "Do you confirm? yes / no");
      await ConversationManager.addMessage(sessionId, "assistant", summary);
      return {
        reply: summary,
        action: "awaiting_confirmation",
        intent: "create_testbank",
      };
    }

    const context = await ContextBuilder.buildContext({
      sessionId,
      userMessage: message,
      intent: "chat",
      language,
      includeSchema: false,
      includeTools: false,
      includeKnowledge: true,
      includeMemory: true,
      includeOverview: false,
    });

    const systemPrompt = buildAgentSystemPrompt({ language, sessionId });
    const history = ConversationManager.getFormattedHistory(sessionId, 8);

    let userContent = String(message || "");
    if (fileContext && wantsFromFile) {
      userContent += `\n\n--- محتوای فایل آپلود‌شده ---\n${fileContext}`;
    }

    const messages = [
      { role: "system", content: `${systemPrompt}\n\n${context}` },
      ...history.slice(-6),
      { role: "user", content: userContent },
    ];

    try {
      const rawReply = await chatCompletionText(messages, {
        temperature: 0.7,
        maxTokens: 2048,
        ...(model ? { model } : {}),
      });
      const cleanReply = _stripThinking(rawReply);
      await ConversationManager.addMessage(sessionId, "assistant", cleanReply);
      await _logAction(sessionId, message, "chat", startTime);
      return { reply: cleanReply, action: "chat" };
    } catch (err) {
      console.error("[AIAgent] Free chat error:", err.message);
      const fallback =
        language === "fa"
          ? "خطا در ارتباط با سرویس هوش مصنوعی."
          : "AI service error.";
      await ConversationManager.addMessage(sessionId, "assistant", fallback);
      return { reply: fallback, action: "error", error: err.message };
    }
  }

  // ════════════════════════════════════════════════════════
  // Help
  // ════════════════════════════════════════════════════════

  async _handleHelp(language) {
    const reply =
      language === "fa"
        ? [
            "🤖 **دستیار هوشمند آزمون**",
            "",
            "📚 **بانک سوال**: «یک بانک سوال ریاضی با ۲۰ سوال بساز»",
            "📚 **فرم یک‌پیامی بانک سوال**: «بانک سوال بساز»",
            "📊 **دیتاست**: «برای آخرین بانک سوال دیتاست بساز»",
            "📊 **دیتاست با فرمت خاص**: «دیتاست با ۵ رقم اعشار و ارقام فارسی بساز»",
            "📝 **آزمون**: «یک آزمون بساز»",
            "👤 **شرکت‌کننده تکی**: «به آزمون [ID] شرکت‌کننده اضافه کن»",
            "👥 **فایل اکسل شرکت‌کننده‌ها**: فایل را آپلود کن",
            "📄 **ساخت سوال از فایل**: فایل را آپلود کن و بنویس: «از این فایل بانک سوال بساز»",
            "📋 **لیست**: «لیست آزمون‌ها»",
            "📊 **Excel**: «فایل اکسل بانک سوال را بده»",
          ].join("\n")
        : [
            "🤖 **AI Exam Assistant**",
            "Upload files and say: create question bank from this file",
          ].join("\n");
    return { reply, action: "help" };
  }

  // ════════════════════════════════════════════════════════
  // List
  // ════════════════════════════════════════════════════════

  async _handleList(message, sessionId, language) {
    const isFa = language === "fa";
    const lines = [];
    const pickExamId = (e) =>
      e?._id || e?.id || e?.resourceId || e?.examId || e?.testId || "—";

    const lastBankMatch = /آخرین\s*(بانک\s*سوال|testbank)/i.test(message);
    const lastDatasetMatch = /آخرین\s*دیتاست/i.test(message);
    const lastExamMatch = /آخرین\s*آزمون/i.test(message);

    if (lastBankMatch || lastDatasetMatch || lastExamMatch) {
      const session = await ConversationManager.getOrCreateSession(sessionId);
      const memory = session.memory || {};

      try {
        const crudAction = require("./actions/crudAction");

        if (lastBankMatch && memory.lastTestBankId) {
          const details = await crudAction.getTestBank({
            id: memory.lastTestBankId,
          });
          const item = details?.item || {};
          const questionCount =
            item.questionCount || item.questions?.length || 0;

          const reply = isFa
            ? [
                `✅ **بانک سوال «${memory.lastTestBankTitle || details.title || ""}» با موفقیت ایجاد شد.**`,
                `📊 تعداد سوال ذخیره‌شده: **${questionCount}**`,
                `📋 شناسه: \`${memory.lastTestBankId}\``,
                ``,
                `اکنون می‌توانید:`,
                `  📊 **دیتاست** بسازید: «برای این بانک دیتاست بساز»`,
                `  📝 **آزمون** بسازید: «یک آزمون با این بانک بساز»`,
                `  📥 **خروجی اکسل** بگیرید: «خروجی اکسل بانک سوال»`,
              ].join("\n")
            : [
                `✅ **Question Bank "${memory.lastTestBankTitle || ""}" created.**`,
                `📊 Questions: **${questionCount}**`,
                `📋 ID: \`${memory.lastTestBankId}\``,
                ``,
                `You can:`,
                `  📊 Create dataset: "create dataset for this bank"`,
                `  📝 Create exam: "create an exam with this bank"`,
                `  📥 Export: "export excel"`,
              ].join("\n");

          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return {
            reply,
            action: "executed",
            intent: "list",
            result: {
              resourceType: "testbank",
              resourceId: String(memory.lastTestBankId),
              title: memory.lastTestBankTitle || "",
              questionCount,
            },
          };
        }

        if (lastDatasetMatch && memory.lastDatasetId) {
          const details = await crudAction.getDataset({
            id: memory.lastDatasetId,
          });

          const reply = isFa
            ? [
                `✅ **دیتاست «${memory.lastDatasetTitle || ""}» با موفقیت ایجاد شد.**`,
                `📋 شناسه: \`${memory.lastDatasetId}\``,
                ``,
                `اکنون می‌توانید:`,
                `  📝 **آزمون** بسازید: «یک آزمون با این دیتاست بساز»`,
                `  📥 **خروجی اکسل** بگیرید: «خروجی اکسل دیتاست»`,
              ].join("\n")
            : [
                `✅ **Dataset "${memory.lastDatasetTitle || ""}" ready.**`,
                `📋 ID: \`${memory.lastDatasetId}\``,
                ``,
                `You can:`,
                `  📝 Create exam: "create an exam with this dataset"`,
                `  📥 Export: "export excel dataset"`,
              ].join("\n");

          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return {
            reply,
            action: "executed",
            intent: "list",
            result: {
              resourceType: "dataset",
              resourceId: String(memory.lastDatasetId),
              title: memory.lastDatasetTitle || "",
            },
          };
        }

        if (lastExamMatch && memory.lastExamId) {
          const details = await crudAction.getExam({ id: memory.lastExamId });
          const item = details?.item || {};

          const reply = isFa
            ? [
                `✅ **آزمون «${memory.lastExamTitle || ""}» با موفقیت ایجاد شد.**`,
                item.startTimeJalali
                  ? `📅 زمان شروع: ${item.startTimeJalali}`
                  : "",
                item.duration ? `⏱ مدت زمان: ${item.duration} دقیقه` : "",
                item.testCode ? `🔑 کد آزمون: ${item.testCode}` : "",
                `📋 شناسه: \`${memory.lastExamId}\``,
              ]
                .filter(Boolean)
                .join("\n")
            : [
                `✅ **Exam "${memory.lastExamTitle || ""}" ready.**`,
                item.startTimeJalali ? `📅 Start: ${item.startTimeJalali}` : "",
                item.testCode ? `🔑 Code: ${item.testCode}` : "",
                `📋 ID: \`${memory.lastExamId}\``,
              ]
                .filter(Boolean)
                .join("\n");

          await ConversationManager.addMessage(sessionId, "assistant", reply);
          return {
            reply,
            action: "executed",
            intent: "list",
            result: {
              resourceType: "exam",
              resourceId: String(memory.lastExamId),
              title: memory.lastExamTitle || "",
            },
          };
        }

        console.warn(
          "[Orchestrator] _handleList: lastX requested but memory empty, falling through to general list",
        );
      } catch (err) {
        console.warn(
          "[Orchestrator] _handleList last resource error:",
          err.message,
        );
      }
    }

    try {
      const wantsTB = /بانک|testbank|bank/i.test(message);
      const wantsDS = /دیتاست|dataset/i.test(message);
      const wantsEX = /آزمون|ازمون|exam/i.test(message);
      const wantsParts = /شرکت.?کننده|شرکتکننده|participant/i.test(message);
      const wantsOverview = /وضعیت|آمار|overview/i.test(message);
      const wantsResults = /نتیجه|نتایج|result/i.test(message);

      const hasSpecific =
        wantsTB ||
        wantsDS ||
        wantsEX ||
        wantsParts ||
        wantsOverview ||
        wantsResults;
      const wantsAll = /منابع|همه|all|لیست\s*کل/i.test(message);
      const showAll = !hasSpecific || wantsAll;

      const showTB = wantsTB || showAll;
      const showDS = wantsDS || showAll;
      const showEX = wantsEX || showAll;
      const showParts = wantsParts;

      const requestedLimit = (() => {
        const m = String(message || "").match(/(\d+)\s*(?:تا|عدد|مورد)/);
        if (m) return Math.min(parseInt(m[1], 10), 100);
        if (/همه|all|کل/i.test(message)) return 100;
        return 20;
      })();

      if (wantsOverview) {
        const crudAction = require("./actions/crudAction");
        const { overview } = await crudAction.getSystemOverview();
        lines.push(
          isFa
            ? [
                "📊 **وضعیت سیستم:**",
                `  • بانک سوال: ${overview.testBanks}`,
                `  • دیتاست: ${overview.datasets}`,
                `  • آزمون: ${overview.exams} (${overview.activeExams} فعال)`,
                `  • گروه آزمون: ${overview.testGroups}`,
                `  • شرکت‌کننده: ${overview.participants}`,
                `  • نتیجه: ${overview.results}`,
              ].join("\n")
            : `📊 Banks: ${overview.testBanks} | Datasets: ${overview.datasets} | Exams: ${overview.exams}`,
        );
      } else {
        if (showTB) {
          const tbs = await ActionExecutor.listTestBanks({
            limit: requestedLimit,
          });
          const suffix =
            tbs.length >= requestedLimit
              ? isFa
                ? ` (${tbs.length} مورد — برای بیشتر بگویید «همه بانک‌های سوال»)`
                : ` (${tbs.length} shown)`
              : ` (${tbs.length})`;
          lines.push(
            isFa
              ? `📚 **بانک‌های سوال${suffix}:**`
              : `📚 **Question Banks${suffix}:**`,
          );
          if (tbs.length > 0) {
            tbs.forEach((tb, i) =>
              lines.push(
                `  ${i + 1}. ${tb.title} — ${tb.questionCount || 0} سوال`,
              ),
            );
          } else {
            lines.push(isFa ? "  (موردی یافت نشد)" : "  (none)");
          }
          lines.push("");
        }

        if (showDS) {
          const ds = await ActionExecutor.listDatasets({
            limit: requestedLimit,
          });
          const suffix =
            ds.length >= requestedLimit
              ? isFa
                ? ` (${ds.length} مورد)`
                : ` (${ds.length} shown)`
              : ` (${ds.length})`;
          lines.push(
            isFa ? `📊 **دیتاست‌ها${suffix}:**` : `📊 **Datasets${suffix}:**`,
          );
          if (ds.length > 0) {
            ds.forEach((d, i) => lines.push(`  ${i + 1}. ${d.title}`));
          } else {
            lines.push(isFa ? "  (موردی یافت نشد)" : "  (none)");
          }
          lines.push("");
        }

        if (showEX) {
          const ex = await ActionExecutor.listExams({ limit: requestedLimit });
          const suffix =
            ex.length >= requestedLimit
              ? isFa
                ? ` (${ex.length} مورد)`
                : ` (${ex.length} shown)`
              : ` (${ex.length})`;
          lines.push(
            isFa ? `📝 **آزمون‌ها${suffix}:**` : `📝 **Exams${suffix}:**`,
          );
          if (ex.length > 0) {
            ex.forEach((e, i) => {
              const eid = pickExamId(e);
              lines.push(
                `  ${i + 1}. ${e.title || "—"} (${e.duration || 0} دقیقه) — \`${eid}\``,
              );
            });
          } else {
            lines.push(isFa ? "  (موردی یافت نشد)" : "  (none)");
          }
          lines.push("");
        }

        if (showParts) {
          const parts = await ActionExecutor.listParticipants({
            limit: requestedLimit,
          });
          lines.push(isFa ? "👥 **شرکت‌کنندگان:**" : "👥 **Participants:**");
          if (parts.length > 0) {
            parts.forEach((p, i) =>
              lines.push(
                isFa
                  ? `  ${i + 1}. ${p.fullName} | کدملی: ${p.nationalCode} | تلفن: ${p.phoneNumber}`
                  : `  ${i + 1}. ${p.fullName}`,
              ),
            );
          } else {
            lines.push(isFa ? "  (موردی یافت نشد)" : "  (none)");
          }
          lines.push("");
        }

        if (wantsResults) {
          try {
            const crudAction = require("./actions/crudAction");
            const res = await crudAction.listResults({ limit: requestedLimit });
            lines.push(isFa ? "📋 **نتایج:**" : "📋 **Results:**");
            if (res.items && res.items.length > 0) {
              res.items.forEach((r, i) => {
                const pct =
                  r.percentage != null
                    ? `${Number(r.percentage).toFixed(1)}٪`
                    : "—";
                lines.push(
                  `  ${i + 1}. ${r.participantName || "—"} | ${r.examTitle || "—"} | ${pct}`,
                );
              });
            } else {
              lines.push(isFa ? "  (موردی یافت نشد)" : "  (none)");
            }
          } catch (err) {
            lines.push(
              isFa ? "❌ خطا در دریافت نتایج." : "❌ Error fetching results.",
            );
          }
          lines.push("");
        }
      }
    } catch (err) {
      console.error("[AIAgent] List error:", err.message);
      lines.push(isFa ? "❌ خطا در دریافت لیست." : "❌ Error fetching list.");
    }

    const reply =
      lines.join("\n").trim() || (isFa ? "چیزی یافت نشد." : "Nothing found.");
    await ConversationManager.addMessage(sessionId, "assistant", reply);
    return { reply, action: "tool_executed", tool: "list" };
  }

  // ════════════════════════════════════════════════════════
  // Export
  // ════════════════════════════════════════════════════════

  async _handleExportIntent(message, sessionId, language, frontendContext) {
    const isFa = language === "fa";
    const session = await ConversationManager.getOrCreateSession(sessionId);
    const memory = session.memory || {};

    const wantsDataset = /دیتاست|dataset|پاسخنامه|answer.?key/i.test(message);
    const wantsExam = /آزمون|ازمون|exam/i.test(message);
    const wantsTestBank =
      !wantsDataset &&
      !wantsExam &&
      /بانک\s*سوال|testbank|question.?bank|بانک|سوال/i.test(message);

    let resourceType = null,
      resourceId = null,
      resourceTitle = null;
    const explicitId = String(message).match(/\b([0-9a-fA-F]{24})\b/)?.[1];

    if (wantsDataset) {
      resourceType = "dataset";
      resourceId =
        explicitId || memory.lastDatasetId || frontendContext?.lastDataset?.id;
      resourceTitle =
        memory.lastDatasetTitle || frontendContext?.lastDataset?.title;
      if (!resourceId) {
        try {
          const crudAction = require("./actions/crudAction");
          const result = await crudAction.listDatasets({ limit: 1 });
          const latest = result.items?.[0];
          if (latest) {
            resourceId = latest.id;
            resourceTitle = latest.title;
          }
        } catch (err) {
          console.warn(
            "[Orchestrator] Could not fetch latest dataset:",
            err.message,
          );
        }
      }
    } else if (wantsExam) {
      resourceType = "exam";
      resourceId =
        explicitId || memory.lastExamId || frontendContext?.lastExam?.id;
      resourceTitle = memory.lastExamTitle || frontendContext?.lastExam?.title;
      if (!resourceId) {
        try {
          const crudAction = require("./actions/crudAction");
          const result = await crudAction.listExams({ limit: 1 });
          const latest = result.items?.[0];
          if (latest) {
            resourceId = latest.id;
            resourceTitle = latest.title;
          }
        } catch (err) {
          console.warn(
            "[Orchestrator] Could not fetch latest exam:",
            err.message,
          );
        }
      }
    } else if (wantsTestBank) {
      resourceType = "testbank";
      resourceId =
        explicitId ||
        memory.lastTestBankId ||
        frontendContext?.lastTestBank?.id ||
        frontendContext?.slots?.testBankId;
      resourceTitle =
        memory.lastTestBankTitle ||
        frontendContext?.lastTestBank?.title ||
        frontendContext?.slots?.testBankTitle;
      if (!resourceId) {
        try {
          const crudAction = require("./actions/crudAction");
          const result = await crudAction.listTestBanks({ limit: 1 });
          const latest = result.items?.[0];
          if (latest) {
            resourceId = latest.id;
            resourceTitle = latest.title;
          }
        } catch (err) {
          console.warn(
            "[Orchestrator] Could not fetch latest testbank:",
            err.message,
          );
        }
      }
    } else {
      if (memory.lastTestBankId) {
        resourceType = "testbank";
        resourceId = memory.lastTestBankId;
        resourceTitle = memory.lastTestBankTitle;
      } else if (memory.lastDatasetId) {
        resourceType = "dataset";
        resourceId = memory.lastDatasetId;
        resourceTitle = memory.lastDatasetTitle;
      } else if (memory.lastExamId) {
        resourceType = "exam";
        resourceId = memory.lastExamId;
        resourceTitle = memory.lastExamTitle;
      }
    }

    if (!resourceId) {
      const pendingExportType = wantsDataset
        ? "dataset"
        : wantsExam
          ? "exam"
          : wantsTestBank
            ? "testbank"
            : null;

      await ConversationManager.setIntent(sessionId, "export_resource", {
        step: "gathering_info",
        missingFields: ["resourceName"],
      });
      await ConversationManager.setCollectedData(sessionId, {
        exportType: pendingExportType,
      });

      const reply = isFa
        ? [
            "🔍 **کدام منبع را می‌خواهید export کنید؟**",
            "",
            "لطفاً **نام یا شناسه** منبع را بنویسید:",
            "  مثال: «موریس مانو» یا \`6a76ebb23e2ddd939f46f5d0\`",
            "",
            "یا بگویید:",
            "  • «آخرین بانک سوال»",
            "  • «آخرین دیتاست»",
            "  • «آخرین آزمون»",
          ].join("\n")
        : "🔍 Which resource to export? Please provide the name or ID.";

      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "asking_info", intent: "export_resource" };
    }

    const labelMap = {
      testbank: isFa ? "بانک سوال" : "Question Bank",
      dataset: isFa ? "دیتاست" : "Dataset",
      exam: isFa ? "آزمون" : "Exam",
    };
    const label = labelMap[resourceType] || resourceType;
    const name = resourceTitle ? `«${resourceTitle}»` : `\`${resourceId}\``;

    const wantsShow =
      /نشان\s*بده|ببین|مشاهده|show|view|display|بده\s*ببینم/i.test(message) &&
      !/اکسل|excel|خروجی|export|دانلود|download/i.test(message);

    if (wantsShow) {
      try {
        const crudAction = require("./actions/crudAction");
        let details = null;
        if (resourceType === "testbank")
          details = await crudAction.getTestBank({ id: resourceId });
        else if (resourceType === "dataset")
          details = await crudAction.getDataset({ id: resourceId });
        else if (resourceType === "exam")
          details = await crudAction.getExam({ id: resourceId });

        const item = details?.item || {};
        const questionCount =
          item.questionCount ||
          item.questions?.length ||
          details?.questionCount ||
          0;
        const infoReply = isFa
          ? [
              `✅ **${label} ${name}**`,
              `📊 تعداد سوال: **${questionCount}**`,
              `📋 شناسه: \`${resourceId}\``,
              ``,
              `اکنون می‌توانید:`,
              `  📊 **دیتاست** بسازید: «برای این بانک دیتاست بساز»`,
              `  📝 **آزمون** بسازید: «یک آزمون با این بانک بساز»`,
              `  📥 **خروجی اکسل** بگیرید: «خروجی اکسل بانک سوال»`,
            ].join("\n")
          : [
              `✅ **${label} ${name}**`,
              `📊 Questions: **${questionCount}**`,
              `📋 ID: \`${resourceId}\``,
              ``,
              `You can:`,
              `  📥 Export: "export excel"`,
            ].join("\n");

        await ConversationManager.addMessage(sessionId, "assistant", infoReply);
        return {
          reply: infoReply,
          action: "executed",
          intent: "list",
          result: {
            resourceType,
            resourceId: String(resourceId),
            title: resourceTitle || "",
            questionCount,
          },
        };
      } catch (err) {
        console.warn(
          "[Orchestrator] Could not fetch resource details:",
          err.message,
        );
      }
    }

    const confirmMsg = isFa
      ? [
          `📊 **${label} ${name} یافت شد.**`,
          ``,
          `آیا می‌خواهید فایل Excel آن را دانلود کنید؟`,
          ``,
          `**بله** — دانلود کن | **نه** — لغو`,
        ].join("\n")
      : [
          `📊 **${label} ${name} found.**`,
          ``,
          `Do you want to download the Excel file?`,
          ``,
          `**yes** — download | **no** — cancel`,
        ].join("\n");

    await ConversationManager.setPendingConfirmation(sessionId, {
      intent: "export_resource",
      data: {
        resourceType,
        resourceId: String(resourceId),
        resourceTitle: resourceTitle || "",
      },
    });

    await ConversationManager.addMessage(sessionId, "assistant", confirmMsg);
    return {
      reply: confirmMsg,
      action: "awaiting_confirmation",
      intent: "export_resource",
    };
  }

  // ──────────────────────────────────────────────────────
  // Generate Excel
  // ──────────────────────────────────────────────────────

  async _handleGenerateExcel(message, sessionId, language) {
    const isFa = language === "fa";
    const history = ConversationManager.getFormattedHistory(sessionId, 20);
    const candidateMessages = [...history]
      .reverse()
      .filter(
        (m) => m.role === "assistant" && m.content && m.content.length > 50,
      );

    if (candidateMessages.length === 0) {
      const reply = isFa
        ? "محتوایی برای تبدیل به Excel یافت نشد."
        : "No content found.";
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "error" };
    }

    const bestMsg = candidateMessages.reduce((a, b) =>
      a.content.length > b.content.length ? a : b,
    );

    try {
      const extractPrompt =
        `Convert the following text into a JSON table.\n` +
        `Output ONLY valid JSON: {"title":"...","headers":["..."],"rows":[["..."]]}\n` +
        `No markdown.\n\nText:\n---\n${bestMsg.content.slice(0, 4000)}\n---`;

      const raw = await chatCompletionText(
        [
          {
            role: "system",
            content:
              "You are a data extraction API. Output ONLY raw JSON starting with {",
          },
          { role: "user", content: extractPrompt },
        ],
        { temperature: 0.0, maxTokens: 3000 },
      );

      let tableData = null;
      const attempts = [
        () => JSON.parse(raw.trim()),
        () =>
          JSON.parse(
            raw
              .replace(/^```(?:json)?\s*/gi, "")
              .replace(/\s*```\s*$/gi, "")
              .trim(),
          ),
        () => {
          const m = raw.match(/\{[\s\S]*\}/);
          if (!m) throw new Error("no json");
          return JSON.parse(m[0]);
        },
      ];
      for (const attempt of attempts) {
        try {
          tableData = attempt();
          if (tableData) break;
        } catch (_) {}
      }

      if (!tableData || !tableData.headers || !tableData.rows) {
        tableData = _buildTableFromMarkdown(bestMsg.content);
      }
      if (
        !tableData ||
        !Array.isArray(tableData.headers) ||
        !Array.isArray(tableData.rows)
      ) {
        throw new Error(
          isFa
            ? "ساختار جدول تشخیص داده نشد."
            : "Could not detect table structure.",
        );
      }

      tableData.headers = tableData.headers.map((h) => String(h ?? ""));
      tableData.rows = tableData.rows
        .filter((r) => Array.isArray(r) && r.length > 0)
        .map((r) => r.map((cell) => String(cell ?? "")));
      if (tableData.rows.length === 0) {
        throw new Error(isFa ? "جدول خالی است." : "Table is empty.");
      }

      const generateExcelAction = require("./actions/generateExcelAction");
      const result = await generateExcelAction.execute({
        title: tableData.title || "داده‌های صادرشده",
        headers: tableData.headers,
        rows: tableData.rows,
        sheetName: "Data",
        filename: `export_${Date.now()}.xlsx`,
      });

      const reply = isFa
        ? `✅ **فایل Excel آماده شد!**\n📊 ${result.title}\n📋 ${result.rowCount} ردیف`
        : `✅ **Excel ready!**\n📊 ${result.title}\n📋 ${result.rowCount} rows`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return {
        reply,
        action: "export_ready",
        intent: "generate_excel",
        export: {
          resourceType: "excel",
          resourceId: "generated",
          resourceTitle: result.title,
          _buffer: result.buffer,
          _filename: result.filename,
        },
      };
    } catch (err) {
      const reply = isFa
        ? `❌ خطا: ${err.message}`
        : `❌ Error: ${err.message}`;
      await ConversationManager.addMessage(sessionId, "assistant", reply);
      return { reply, action: "error", error: err.message };
    }
  }

  _getFileContext(session) {
    const files = session?.uploadedFiles || [];
    if (!files.length) return null;
    for (let i = files.length - 1; i >= 0; i--) {
      const text = files[i]?.textContent || "";
      if (text && text.length > 10) {
        if (text.length > 8000) {
          const chunkSize = Math.floor(8000 / 5);
          const totalLen = text.length;
          const positions = [0.05, 0.2, 0.4, 0.6, 0.8];
          const parts = positions.map((pos, idx) => {
            const start = Math.floor(totalLen * pos);
            return (
              `--- بخش ${idx + 1} (موقعیت ${Math.round(pos * 100)}٪ فایل) ---\n` +
              text.slice(start, start + chunkSize)
            );
          });
          const sampled = parts.join("\n\n");
          console.log(
            `[Orchestrator] _getFileContext: ` +
              `uploadedFiles.length=${files.length}`,
          );
          console.log(
            `[Orchestrator] _getFileContext: ` +
              `file[${i}]="${files[i].originalName}" textLen=${text.length}`,
          );
          console.log(
            `[Orchestrator] _getFileContext: ` +
              `sampled ${sampled.length} chars from ${text.length} char file "${files[i].originalName}" (5 sections × ${chunkSize} chars)`,
          );
          return sampled;
        }
        console.log(
          `[Orchestrator] _getFileContext: ` +
            `uploadedFiles.length=${files.length}`,
        );
        console.log(
          `[Orchestrator] _getFileContext: ` +
            `file[${i}]="${files[i].originalName}" textLen=${text.length}`,
        );
        return text;
      }
    }
    return null;
  }
}

module.exports = AiAgentOrchestrator;
