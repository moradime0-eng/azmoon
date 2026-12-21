"use strict";

const mongoose = require("mongoose");
const Test = require("../../../models/Test");
const TestBank = require("../../../models/TestBank");
const Dataset = require("../../../models/Dataset");
const TestGroup = require("../../../models/TestGroup");
const Jalali = require("../../../utils/jalali");

function isValidId(v) {
  return !!v && mongoose.Types.ObjectId.isValid(String(v));
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeRefText(v) {
  return String(v || "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[،]/g, ",")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

async function resolveTestBank(ref) {
  if (!ref) return null;

  if (isValidId(ref)) {
    return TestBank.findById(ref).lean();
  }

  const raw = String(ref).trim();

  let found = await TestBank.findOne({
    title: new RegExp(`^${escapeRegex(raw)}$`, "i"),
  }).lean();

  if (found) return found;

  const candidates = await TestBank.find()
    .select("title testType questionMode questions description isActive")
    .lean();

  const wanted = normalizeRefText(raw);
  return candidates.find((x) => normalizeRefText(x.title) === wanted) || null;
}

async function resolveDataset(ref) {
  if (!ref) return null;

  if (isValidId(ref)) {
    return Dataset.findById(ref).lean();
  }

  const raw = String(ref).trim();

  let found = await Dataset.findOne({
    title: new RegExp(`^${escapeRegex(raw)}$`, "i"),
  }).lean();

  if (found) return found;

  const candidates = await Dataset.find()
    .select("title testBankId description answers")
    .lean();

  const wanted = normalizeRefText(raw);
  return candidates.find((x) => normalizeRefText(x.title) === wanted) || null;
}

async function resolveTestGroup(ref) {
  if (!ref) return null;

  if (isValidId(ref)) {
    return TestGroup.findById(ref).lean();
  }

  const raw = String(ref).trim();

  let found = await TestGroup.findOne({
    name: new RegExp(`^${escapeRegex(raw)}$`, "i"),
  }).lean();

  if (found) return found;

  const candidates = await TestGroup.find()
    .select("name organization category")
    .lean();

  const wanted = normalizeRefText(raw);
  return candidates.find((x) => normalizeRefText(x.name) === wanted) || null;
}

function parseOptionalDateLike(value, endOfDay = false) {
  if (!value) return null;

  if (value instanceof Date && !isNaN(value.getTime())) {
    return value;
  }

  const s = String(value).trim();
  if (!s) return null;

  const native = new Date(s);
  if (
    !isNaN(native.getTime()) &&
    (/T/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s))
  ) {
    if (/T/.test(s)) return native;
  }

  const parsed = Jalali.parseDate(s);
  if (!parsed.ok) return null;

  return new Date(
    parsed.gregorian.year,
    parsed.gregorian.month - 1,
    parsed.gregorian.day,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  );
}

function startOfLocalDayFromISO(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function endOfLocalDayFromISO(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

async function execute(params) {
  const title = String(params.title || "").trim();
  if (title.length < 3) throw new Error("عنوان آزمون الزامی است.");

  // ── زمان‌بندی ─────────────────────────────────────────
  let startTime;
  let testDate;

  if (params.startTime instanceof Date) {
    startTime = params.startTime;
    testDate = params.testDate || startTime.toISOString().split("T")[0];
  } else if (params.testDate && params.startClock) {
    const r = Jalali.combineDateTime(params.testDate, params.startClock);
    if (!r.ok) throw new Error(r.error);
    startTime = r.date;
    testDate = r.testDate;
  } else if (params.testDate && params.startTime) {
    startTime = new Date(params.startTime);
    testDate = params.testDate;
  } else {
    throw new Error("تاریخ و ساعت آزمون مشخص نشده است.");
  }

  if (!startTime || isNaN(startTime.getTime())) {
    throw new Error("تاریخ/ساعت آزمون نامعتبر است.");
  }

  const duration = Math.max(1, parseInt(params.duration, 10) || 60);
  const delayMinutes = Math.max(0, parseInt(params.delayMinutes, 10) || 0);
  const passThreshold = Math.min(
    100,
    Math.max(0, parseInt(params.passThreshold, 10) || 60),
  );
  const allowSelfRegistration = !!params.allowSelfRegistration;
  const isPublic = allowSelfRegistration ? true : !!params.isPublic;

  let maxCapacity = params.maxCapacity;
  if (maxCapacity !== null && maxCapacity !== undefined && maxCapacity !== "") {
    maxCapacity = Math.max(1, parseInt(maxCapacity, 10));
  } else {
    maxCapacity = null;
  }

  // ── Resolve refs ──────────────────────────────────────
  const [testBank, dataset, testGroup] = await Promise.all([
    resolveTestBank(params.testBankId || params.testBankTitle),
    resolveDataset(params.datasetId || params.datasetTitle),
    resolveTestGroup(params.testGroupId || params.testGroupTitle),
  ]);

  let resolvedTestBank = testBank;

  if (!resolvedTestBank && dataset?.testBankId) {
    resolvedTestBank = await TestBank.findById(dataset.testBankId).lean();
  }

  // ── Registration window ───────────────────────────────
  let registrationStartDate = parseOptionalDateLike(
    params.registrationStartDate,
    false,
  );
  let registrationEndDate = parseOptionalDateLike(
    params.registrationEndDate,
    true,
  );

  if (allowSelfRegistration || isPublic) {
    if (!registrationStartDate) {
      registrationStartDate = startOfLocalDayFromISO(testDate);
      registrationStartDate.setDate(registrationStartDate.getDate() - 1);
    }
    if (!registrationEndDate) {
      registrationEndDate = endOfLocalDayFromISO(testDate);
    }
    if (registrationStartDate > registrationEndDate) {
      throw new Error("شروع ثبت‌نام نمی‌تواند بعد از پایان ثبت‌نام باشد.");
    }
  } else {
    registrationStartDate = null;
    registrationEndDate = null;
  }

  // ── testCode ──────────────────────────────────────────
  const testCodeValue = params.testCode
    ? String(params.testCode).trim().toUpperCase()
    : undefined;

  const examData = {
    title,
    description: params.description || title,
    publicDescription: params.publicDescription
      ? String(params.publicDescription).trim()
      : isPublic
        ? params.description || title
        : null,
    organization: params.organization ? String(params.organization).trim() : "",
    category: params.category ? String(params.category).trim() : "عمومی",

    ...(testCodeValue ? { testCode: testCodeValue } : {}),

    testDate,
    startTime,
    duration,
    delayMinutes,

    datasetId: dataset?._id || null,
    testBankId: resolvedTestBank?._id || null,
    testGroupId: testGroup?._id || null,

    isActive: true,
    createdBy: params.createdBy || "ai-agent",

    isPublic,
    allowSelfRegistration,
    maxCapacity,
    currentEnrolled: 0,
    passThreshold,
    registrationStartDate,
    registrationEndDate,

    questions: [],
    participants: [],
  };

  // ── سوالات از بانک سوال ───────────────────────────────
  if (resolvedTestBank) {
    examData.questions = (resolvedTestBank.questions || []).map((q, i) => ({
      questionText: q.questionText,
      questionType: q.questionType,
      options: q.options || [],
      weight: q.weight || 1,
      order: i,
      unit: q.unit || "",
      correctAnswer: q.correctAnswer ?? null,
      numericalTolerance: q.numericalTolerance ?? 0,
      answerGuide: q.answerGuide || "",
    }));
  }

  // ── ساخت آزمون ────────────────────────────────────────
  try {
    const test = await Test.create(examData);

    return {
      resourceType: "exam",
      resourceId: test._id.toString(),
      title: test.title,
      questionCount: examData.questions.length,
      participantCount: 0,
      startTimeJalali: Jalali.formatJalali(test.startTime),
      startTimeISO: test.startTime.toISOString(),
      testCode: test.testCode || null,

      resolvedTestBankId: resolvedTestBank?._id
        ? String(resolvedTestBank._id)
        : null,
      resolvedTestBankTitle: resolvedTestBank?.title || null,

      resolvedDatasetId: dataset?._id ? String(dataset._id) : null,
      resolvedDatasetTitle: dataset?.title || null,

      resolvedTestGroupId: testGroup?._id ? String(testGroup._id) : null,
      resolvedTestGroupTitle: testGroup?.name || null,

      isPublic: test.isPublic,
      allowSelfRegistration: test.allowSelfRegistration,
      maxCapacity: test.maxCapacity,
      registrationStartDate: test.registrationStartDate,
      registrationEndDate: test.registrationEndDate,
    };
  } catch (err) {
    if (err.code === 11000 && String(err.message).includes("testCode")) {
      throw new Error("کد آزمون تکراری است. لطفاً کد دیگری انتخاب کنید.");
    }
    throw err;
  }
}

module.exports = { execute };
