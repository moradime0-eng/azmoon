"use strict";

const Jalali = require("../../utils/jalali");

// ─── ثابت‌ها ──────────────────────────────────────────────
const SKIP_WORDS = [
  "رد",
  "رد کن",
  "بعدی",
  "skip",
  "next",
  "ندارم",
  "نمیخوام",
  "نمی‌خوام",
  "خالی",
  "هیچی",
  "هیچ",
  "پیشفرض",
  "پیش‌فرض",
  "default",
  "-",
  "ندارد",
];

const YES_WORDS = [
  "بله",
  "آره",
  "اره",
  "yes",
  "y",
  "باشه",
  "دارد",
  "فعال",
  "true",
  "درست",
];
const NO_WORDS = ["نه", "خیر", "no", "n", "غیرفعال", "false", "نداره"];

const FIELD_KEYWORDS = [
  "عنوان",
  "توضیحات عمومی",
  "توضیحات",
  "توضیح",
  "سازمان",
  "موسسه",
  "دسته‌بندی",
  "دسته بندی",
  "دسته",
  "کد آزمون",
  "تاریخ",
  "ساعت",
  "زمان",
  "تاخیر شروع",
  "تاخیر",
  "مدت زمان",
  "مدت",
  "نمره قبولی",
  "قبولی",
  "عمومی",
  "ثبت‌نام آزاد",
  "ثبت نام آزاد",
  "ظرفیت",
  "بانک سوال",
  "دیتاست",
  "گروه آزمون",
  "شروع ثبت‌نام",
  "شروع ثبت نام",
  "پایان ثبت‌نام",
  "پایان ثبت نام",
  "تعداد سوالات",
  "عنوان آزمون",
  "تأخیر شروع",
  "بانک سؤال",
  "شروع ثبت‌نام",
  "پایان ثبت‌نام",
  "title",
  "public description",
  "description",
  "organization",
  "category",
  "test code",
  "date",
  "time",
  "delay",
  "duration",
  "pass threshold",
  "public",
  "self registration",
  "capacity",
  "question bank",
  "dataset",
  "test group",
  "registration start",
  "registration end",
  "question count",
];

function isSkip(input) {
  const t = Jalali.normalizeDigits(String(input || ""))
    .toLowerCase()
    .trim();
  return SKIP_WORDS.includes(t);
}

function parseBoolean(input) {
  const t = Jalali.normalizeDigits(String(input || ""))
    .toLowerCase()
    .trim();
  if (YES_WORDS.some((w) => t === w || t.startsWith(w + " ")))
    return { ok: true, value: true };
  if (NO_WORDS.some((w) => t === w || t.startsWith(w + " ")))
    return { ok: true, value: false };
  return { ok: false, error: "لطفاً «بله» یا «نه» پاسخ دهید." };
}

function parseInteger(input, { min, max, label }) {
  const t = Jalali.normalizeDigits(String(input || "")).replace(/[^\d-]/g, "");
  if (!t) return { ok: false, error: `${label} باید یک عدد باشد.` };
  const n = parseInt(t, 10);
  if (!Number.isFinite(n))
    return { ok: false, error: `${label} باید یک عدد معتبر باشد.` };
  if (min !== undefined && n < min)
    return { ok: false, error: `${label} نمی‌تواند کمتر از ${min} باشد.` };
  if (max !== undefined && n > max)
    return { ok: false, error: `${label} نمی‌تواند بیشتر از ${max} باشد.` };
  return { ok: true, value: n };
}

function looksLikeObjectId(value) {
  return /^[0-9a-fA-F]{24}$/.test(String(value || "").trim());
}

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════
function normalizePersianText(input) {
  return Jalali.normalizeDigits(String(input || ""))
    .replace(/\r\n/g, "\n")
    .replace(/\t+/g, ": ") // ✅ tab -> colon
    .replace(/[أإٱآ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/سؤال/g, "سوال") // ✅ سؤال -> سوال
    .replace(/تأخیر/g, "تاخیر") // ✅ تأخیر -> تاخیر
    .replace(/\u200c/g, " ")
    .replace(/\u200f|\u200e/g, "")
    .replace(/[،]/g, ",")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeFieldKey(input) {
  return normalizePersianText(input).toLowerCase().trim();
}

function cleanupFieldValue(value) {
  let v = normalizePersianText(String(value || ""));

  // حذف "مثال:" یا "example:"
  v = v.replace(/^\s*(?:مثال|مثلاً|مثلا|example)\s*[:：]\s*/i, "").trim();

  // حذف متن‌های کمکی انتهای مقدار
  v = v.replace(/\s*\(یا رد\)\s*$/i, "").trim();
  v = v.replace(/\s*\(or skip\)\s*$/i, "").trim();
  v = v.replace(/\s*\(.*?\)\s*$/, "").trim();

  return v;
}

function splitKeyValueLine(line) {
  const raw = String(line || "").trim();
  if (!raw) return null;

  // حالت استاندارد: کلید: مقدار
  let match = raw.match(/^([^:：]+?)\s*[:：]\s*(.+)$/);
  if (match) {
    return {
      key: normalizeFieldKey(match[1]),
      value: cleanupFieldValue(match[2]),
    };
  }

  // حالت fallback: کلید + چند فاصله + مقدار
  match = raw.match(/^(.+?)\s{2,}(.+)$/);
  if (match) {
    return {
      key: normalizeFieldKey(match[1]),
      value: cleanupFieldValue(match[2]),
    };
  }

  return null;
}

function buildFieldMap(lines) {
  const map = new Map();

  for (const line of lines) {
    const pair = splitKeyValueLine(line);
    if (!pair) continue;
    if (!pair.value || isSkip(pair.value)) continue;
    map.set(pair.key, pair.value);
  }

  return map;
}

function pickField(fieldMap, aliases = []) {
  for (const alias of aliases) {
    const val = fieldMap.get(normalizeFieldKey(alias));
    if (val) return val;
  }
  return null;
}
function normalizeMessageToLines(message) {
  let text = normalizePersianText(message);

  if (!text.includes("\n")) {
    const sorted = [...FIELD_KEYWORDS]
      .map((k) => normalizeFieldKey(k))
      .sort((a, b) => b.length - a.length);

    for (const keyword of sorted) {
      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`(^|\\s)(${escaped})\\s*[:：]`, "gi");
      text = text.replace(pattern, (_m, _p1, p2) => `\n${p2}:`);
    }
  }

  return text
    .replace(/\n+/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function extractFieldValue(lines, patterns) {
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    for (const pattern of patterns) {
      const match = trimmed.match(pattern);
      if (!match || !match[1]) continue;

      let value = cleanupFieldValue(match[1]);

      if (!value || isSkip(value)) continue;
      return value;
    }
  }
  return null;
}
// ════════════════════════════════════════════════════════
// Form message
// ════════════════════════════════════════════════════════

function buildSingleFormMessage(language = "fa", prefilled = {}) {
  const isFa = language === "fa";
  const today = Jalali.todayJalaliShort();

  if (isFa) {
    return [
      "📝 **فرم ساخت آزمون**",
      "",
      "لطفاً اطلاعات آزمون را در یک پیام بفرستید:",
      "",
      "```",
      `عنوان: ${prefilled.title || "مثال: آزمون ریاضی پایه نهم"}`,
      `توضیحات: ${prefilled.description || "توضیح کوتاه (یا رد)"}`,
      `توضیحات عمومی: ${prefilled.publicDescription || "متن عمومی برای نمایش به شرکت‌کننده (یا رد)"}`,
      `سازمان: ${prefilled.organization || "نام سازمان (یا رد)"}`,
      `دسته‌بندی: ${prefilled.category || "مثال: ریاضی، عمومی (یا رد)"}`,
      `کد آزمون: ${prefilled.testCode || "مثال: 1382@ (یا رد)"}`,
      `تاریخ: ${prefilled.testDate || today}`,
      `ساعت: ${prefilled.startClock || "09:00"}`,
      `تاخیر شروع: ${prefilled.delayMinutes ?? 0}`,
      `مدت: ${prefilled.duration || "60"}`,
      `نمره قبولی: ${prefilled.passThreshold ?? 60}`,
      `عمومی: ${prefilled.isPublic !== undefined ? (prefilled.isPublic ? "بله" : "نه") : "نه"}`,
      `ثبت‌نام آزاد: ${prefilled.allowSelfRegistration !== undefined ? (prefilled.allowSelfRegistration ? "بله" : "نه") : "نه"}`,
      `ظرفیت: ${prefilled.maxCapacity ?? "40 (یا رد)"}`,
      `بانک سوال: ${prefilled.testBankTitle || prefilled.testBankId || "شناسه یا عنوان بانک سوال (یا رد)"}`,
      `دیتاست: ${prefilled.datasetTitle || prefilled.datasetId || "شناسه یا عنوان دیتاست (یا رد)"}`,
      `گروه آزمون: ${prefilled.testGroupTitle || prefilled.testGroupId || "شناسه یا نام گروه (یا رد)"}`,
      `شروع ثبت‌نام: ${prefilled.registrationStartDate || "مثال: 1405-05-20 (یا رد)"}`,
      `پایان ثبت‌نام: ${prefilled.registrationEndDate || "مثال: 1405-05-25 (یا رد)"}`,
      "```",
      "",
      "> فیلدهای مهم: **عنوان، تاریخ، ساعت، مدت**",
      "> بقیه فیلدها اختیاری هستند.",
      "> اگر بانک سوال انتخاب کنید، سوالات آزمون از همان بانک پر می‌شوند.",
      "",
      "**مثال کوتاه:**",
      "```",
      "عنوان: آزمون فیزیک",
      "تاریخ: فردا",
      "ساعت: 10:00",
      "مدت: 90",
      "```",
    ].join("\n");
  }

  return [
    "📝 **Exam Creation Form**",
    "",
    "Please send all exam information in one message:",
    "",
    "```",
    `title: ${prefilled.title || "Example: Physics Midterm"}`,
    `description: ${prefilled.description || "Short description (or skip)"}`,
    `public description: ${prefilled.publicDescription || "Public text (or skip)"}`,
    `organization: ${prefilled.organization || "Organization name (or skip)"}`,
    `category: ${prefilled.category || "General (or skip)"}`,
    `test code: ${prefilled.testCode || "Example: 1382@ (or skip)"}`,
    `date: ${prefilled.testDate || today}`,
    `time: ${prefilled.startClock || "09:00"}`,
    `delay: ${prefilled.delayMinutes ?? 0}`,
    `duration: ${prefilled.duration || "60"}`,
    `pass threshold: ${prefilled.passThreshold ?? 60}`,
    `public: ${prefilled.isPublic !== undefined ? (prefilled.isPublic ? "yes" : "no") : "no"}`,
    `self registration: ${prefilled.allowSelfRegistration !== undefined ? (prefilled.allowSelfRegistration ? "yes" : "no") : "no"}`,
    `capacity: ${prefilled.maxCapacity ?? "40 (or skip)"}`,
    `question bank: ${prefilled.testBankTitle || prefilled.testBankId || "Bank ID or title (or skip)"}`,
    `dataset: ${prefilled.datasetTitle || prefilled.datasetId || "Dataset ID or title (or skip)"}`,
    `test group: ${prefilled.testGroupTitle || prefilled.testGroupId || "Group ID or name (or skip)"}`,
    `registration start: ${prefilled.registrationStartDate || "YYYY-MM-DD (or skip)"}`,
    `registration end: ${prefilled.registrationEndDate || "YYYY-MM-DD (or skip)"}`,
    "```",
  ].join("\n");
}

// ════════════════════════════════════════════════════════
// Parse form
// ════════════════════════════════════════════════════════

function parseSingleFormMessage(message, language = "fa") {
  const lines = normalizeMessageToLines(message);
  const fieldMap = buildFieldMap(lines);
  const result = {};

  const titleVal = pickField(fieldMap, [
    "عنوان",
    "عنوان آزمون",
    "نام آزمون",
    "title",
    "exam title",
  ]);
  if (titleVal) result.title = titleVal;

  const descVal = pickField(fieldMap, ["توضیحات", "توضیح", "description"]);
  if (descVal) result.description = descVal;

  const pubDescVal = pickField(fieldMap, [
    "توضیحات عمومی",
    "public description",
  ]);
  if (pubDescVal) result.publicDescription = pubDescVal;

  const orgVal = pickField(fieldMap, ["سازمان", "موسسه", "organization"]);
  if (orgVal) result.organization = orgVal;

  const catVal = pickField(fieldMap, [
    "دسته‌بندی",
    "دسته بندی",
    "دسته",
    "category",
  ]);
  if (catVal) result.category = catVal;

  const codeVal = pickField(fieldMap, ["کد آزمون", "test code"]);
  if (codeVal) result.testCode = codeVal;

  const dateVal = pickField(fieldMap, ["تاریخ", "date"]);
  if (dateVal) {
    const parsed = Jalali.parseDate(dateVal.trim());
    if (parsed.ok) {
      result.testDate = parsed.iso;
      result._testDateDisplay = parsed.jalaliText;
    }
  }

  const timeVal = pickField(fieldMap, ["ساعت", "زمان", "time"]);
  if (timeVal) {
    const parsed = Jalali.parseTime(timeVal);
    if (parsed.ok) result.startClock = parsed.text;
  }

  const delayVal = pickField(fieldMap, ["تاخیر شروع", "تاخیر", "delay"]);
  if (delayVal) {
    const n = parseInt(String(delayVal).replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n) && n >= 0) result.delayMinutes = n;
  }

  const durVal = pickField(fieldMap, ["مدت زمان", "مدت", "duration"]);
  if (durVal) {
    const n = parseInt(String(durVal).replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n) && n > 0) result.duration = n;
  }

  const passVal = pickField(fieldMap, [
    "نمره قبولی",
    "قبولی",
    "pass threshold",
  ]);
  if (passVal) {
    const n = parseInt(String(passVal).replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n) && n >= 0 && n <= 100) result.passThreshold = n;
  }

  const publicVal = pickField(fieldMap, ["عمومی", "public"]);
  if (publicVal) {
    const r = parseBoolean(publicVal);
    if (r.ok) result.isPublic = r.value;
  }

  const selfRegVal = pickField(fieldMap, [
    "ثبت‌نام آزاد",
    "ثبت نام آزاد",
    "self registration",
  ]);
  if (selfRegVal) {
    const r = parseBoolean(selfRegVal);
    if (r.ok) result.allowSelfRegistration = r.value;
  }

  const capacityVal = pickField(fieldMap, ["ظرفیت", "capacity"]);
  if (capacityVal) {
    const n = parseInt(String(capacityVal).replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n) && n > 0) result.maxCapacity = n;
  }

  const bankVal = pickField(fieldMap, ["بانک سوال", "question bank", "bank"]);
  if (bankVal) {
    if (looksLikeObjectId(bankVal)) result.testBankId = bankVal;
    else result.testBankTitle = bankVal;
  }

  const datasetVal = pickField(fieldMap, ["دیتاست", "dataset"]);
  if (datasetVal) {
    if (looksLikeObjectId(datasetVal)) result.datasetId = datasetVal;
    else result.datasetTitle = datasetVal;
  }

  const groupVal = pickField(fieldMap, ["گروه آزمون", "test group"]);
  if (groupVal) {
    if (looksLikeObjectId(groupVal)) result.testGroupId = groupVal;
    else result.testGroupTitle = groupVal;
  }

  const regStartVal = pickField(fieldMap, [
    "شروع ثبت‌نام",
    "شروع ثبت نام",
    "registration start",
  ]);
  if (regStartVal && !isSkip(regStartVal)) {
    const parsed = Jalali.parseDate(regStartVal.trim());
    result.registrationStartDate = parsed.ok ? parsed.iso : regStartVal.trim();
  }

  const regEndVal = pickField(fieldMap, [
    "پایان ثبت‌نام",
    "پایان ثبت نام",
    "registration end",
  ]);
  if (regEndVal && !isSkip(regEndVal)) {
    const parsed = Jalali.parseDate(regEndVal.trim());
    result.registrationEndDate = parsed.ok ? parsed.iso : regEndVal.trim();
  }

  const countVal = pickField(fieldMap, ["تعداد سوالات", "question count"]);
  if (countVal) {
    const n = parseInt(String(countVal).replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n) && n > 0) result.requestedQuestionCount = n;
  }

  return result;
}

// ════════════════════════════════════════════════════════
// Validate
// ════════════════════════════════════════════════════════

function validateExamParams(params) {
  const missing = [];
  const errors = [];

  if (!params.title || String(params.title).trim().length < 2) {
    missing.push("عنوان آزمون");
  }
  if (!params.testDate) {
    missing.push("تاریخ آزمون");
  }
  if (!params.startClock) {
    missing.push("ساعت شروع");
  }
  if (!params.duration) {
    missing.push("مدت زمان (دقیقه)");
  }

  return { missing, errors, valid: missing.length === 0 };
}

// ════════════════════════════════════════════════════════
// Build payload
// ════════════════════════════════════════════════════════

function buildPayloadFromParams(params) {
  if (!params.testDate || !params.startClock) {
    return { ok: false, error: "تاریخ یا ساعت آزمون مشخص نشده است." };
  }

  const combined = Jalali.combineDateTime(params.testDate, params.startClock);
  if (!combined.ok) return { ok: false, error: combined.error };

  const payload = {
    title: params.title,
    description: params.description || params.title,
    publicDescription: params.publicDescription || null,
    organization: params.organization || "",
    category: params.category || "عمومی",
    testCode: params.testCode || undefined,

    startTime: combined.date,
    testDate: combined.testDate,
    duration: params.duration || 60,
    delayMinutes: params.delayMinutes || 0,

    testBankId: params.testBankId || null,
    testBankTitle: params.testBankTitle || null,

    datasetId: params.datasetId || null,
    datasetTitle: params.datasetTitle || null,

    testGroupId: params.testGroupId || null,
    testGroupTitle: params.testGroupTitle || null,

    passThreshold: params.passThreshold ?? 60,
    isActive: params.isActive ?? true,
    isPublic:
      params.allowSelfRegistration === true ? true : (params.isPublic ?? false),
    allowSelfRegistration: params.allowSelfRegistration ?? false,
    maxCapacity: params.maxCapacity || null,

    registrationStartDate: params.registrationStartDate || null,
    registrationEndDate: params.registrationEndDate || null,

    requestedQuestionCount: params.requestedQuestionCount || null,

    createdBy: "ai-agent",
  };

  return { ok: true, payload };
}

// ════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════

function buildConfirmationSummary(params, language = "fa") {
  const isFa = language === "fa";
  const lines = isFa
    ? ["📋 **خلاصه آزمون برای تأیید:**", ""]
    : ["📋 **Exam Summary for Confirmation:**", ""];

  if (params.title)
    lines.push(
      isFa ? `📌 عنوان: **${params.title}**` : `📌 Title: **${params.title}**`,
    );
  if (params.description)
    lines.push(
      isFa
        ? `📝 توضیحات: ${params.description}`
        : `📝 Description: ${params.description}`,
    );
  if (params.publicDescription)
    lines.push(
      isFa
        ? `🌐 توضیحات عمومی: ${params.publicDescription}`
        : `🌐 Public Description: ${params.publicDescription}`,
    );
  if (params.organization)
    lines.push(
      isFa
        ? `🏢 سازمان: ${params.organization}`
        : `🏢 Organization: ${params.organization}`,
    );
  if (params.category)
    lines.push(
      isFa
        ? `🏷️ دسته‌بندی: ${params.category}`
        : `🏷️ Category: ${params.category}`,
    );
  if (params.testCode)
    lines.push(
      isFa
        ? `🔑 کد آزمون: ${params.testCode}`
        : `🔑 Test Code: ${params.testCode}`,
    );

  if (params.testDate && params.startClock) {
    const combined = Jalali.combineDateTime(params.testDate, params.startClock);
    if (combined.ok) {
      lines.push(
        isFa
          ? `📅 زمان شروع: **${Jalali.formatJalali(combined.date)}**`
          : `📅 Start: **${Jalali.formatJalali(combined.date)}**`,
      );
    }
  }

  if (params.delayMinutes !== undefined) {
    lines.push(
      isFa
        ? `⏳ تاخیر شروع: ${params.delayMinutes} دقیقه`
        : `⏳ Delay: ${params.delayMinutes} min`,
    );
  }
  if (params.duration) {
    lines.push(
      isFa
        ? `⏱️ مدت: **${params.duration} دقیقه**`
        : `⏱️ Duration: **${params.duration} min**`,
    );
  }
  if (params.passThreshold !== undefined) {
    lines.push(
      isFa
        ? `💯 نمره قبولی: ${params.passThreshold}٪`
        : `💯 Pass: ${params.passThreshold}%`,
    );
  }
  if (params.isPublic !== undefined) {
    lines.push(
      isFa
        ? `🌍 عمومی: ${params.isPublic ? "بله" : "نه"}`
        : `🌍 Public: ${params.isPublic ? "Yes" : "No"}`,
    );
  }
  if (params.allowSelfRegistration !== undefined) {
    lines.push(
      isFa
        ? `📖 ثبت‌نام آزاد: ${params.allowSelfRegistration ? "بله" : "نه"}`
        : `📖 Self Registration: ${params.allowSelfRegistration ? "Yes" : "No"}`,
    );
  }
  if (params.maxCapacity) {
    lines.push(
      isFa
        ? `👥 ظرفیت: ${params.maxCapacity}`
        : `👥 Capacity: ${params.maxCapacity}`,
    );
  }
  if (params.testBankTitle || params.testBankId) {
    lines.push(
      isFa
        ? `📚 بانک سوال: ${params.testBankTitle || params.testBankId}`
        : `📚 Question Bank: ${params.testBankTitle || params.testBankId}`,
    );
  }
  if (params.datasetTitle || params.datasetId) {
    lines.push(
      isFa
        ? `📊 دیتاست: ${params.datasetTitle || params.datasetId}`
        : `📊 Dataset: ${params.datasetTitle || params.datasetId}`,
    );
  }
  if (params.testGroupTitle || params.testGroupId) {
    lines.push(
      isFa
        ? `🧩 گروه آزمون: ${params.testGroupTitle || params.testGroupId}`
        : `🧩 Test Group: ${params.testGroupTitle || params.testGroupId}`,
    );
  }
  if (params.registrationStartDate) {
    lines.push(
      isFa
        ? `🟢 شروع ثبت‌نام: ${params.registrationStartDate}`
        : `🟢 Registration Start: ${params.registrationStartDate}`,
    );
  }
  if (params.registrationEndDate) {
    lines.push(
      isFa
        ? `🔴 پایان ثبت‌نام: ${params.registrationEndDate}`
        : `🔴 Registration End: ${params.registrationEndDate}`,
    );
  }
  if (params.requestedQuestionCount) {
    lines.push(
      isFa
        ? `❓ تعداد سوال درخواستی: ${params.requestedQuestionCount}`
        : `❓ Requested Question Count: ${params.requestedQuestionCount}`,
    );
  }

  lines.push("");
  lines.push(
    isFa
      ? "---\n✅ **آیا تأیید می‌کنید؟**\n\n**بله** — بساز | **نه** — لغو"
      : "---\n✅ **Do you confirm?**\n\n**yes** — create | **no** — cancel",
  );

  return lines.join("\n");
}

module.exports = {
  buildSingleFormMessage,
  parseSingleFormMessage,
  validateExamParams,
  buildPayloadFromParams,
  buildConfirmationSummary,
  isSkip,
  parseBoolean,
  parseInteger,
};
