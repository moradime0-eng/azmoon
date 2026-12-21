"use strict";

const mongoose = require("mongoose");

const TestBank = require("../../../models/TestBank");
const Dataset = require("../../../models/Dataset");
const Test = require("../../../models/Test");
const TestGroup = require("../../../models/TestGroup");
const Participant = require("../../../models/Participant");
const TestResult = require("../../../models/TestResult");

const Jalali = require("../../../utils/jalali");

// ─── کمکی‌ها ─────────────────────────────────────────────

function isValidId(id) {
  return !!id && mongoose.Types.ObjectId.isValid(String(id));
}

function assertId(id, label) {
  if (!isValidId(id)) throw new Error(`${label} نامعتبر است: ${id}`);
  return String(id);
}

function ok(data, message) {
  return { success: true, message: message || "انجام شد.", ...data };
}

// ═══════════════════════════════════════════════════════════
// TestBank — بانک سوال
// ═══════════════════════════════════════════════════════════

async function listTestBanks({ limit = 20, search } = {}) {
  const filter = {};
  if (search) {
    filter.title = new RegExp(
      String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
  }
  const items = await TestBank.find(filter)
    .select("title testType questionMode questions isActive createdAt")
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();

  return ok({
    resourceType: "testbank",
    count: items.length,
    items: items.map((b) => ({
      id: String(b._id),
      title: b.title,
      testType: b.testType,
      questionMode: b.questionMode,
      questionCount: (b.questions || []).length,
      isActive: b.isActive,
    })),
  });
}

async function getTestBank({ id }) {
  const _id = assertId(id, "شناسه بانک سوال");
  const bank = await TestBank.findById(_id).lean();
  if (!bank) throw new Error("بانک سوال یافت نشد.");
  return ok({
    resourceType: "testbank",
    resourceId: String(bank._id),
    title: bank.title,
    item: {
      ...bank,
      _id: String(bank._id),
      questionCount: (bank.questions || []).length,
    },
  });
}

async function updateTestBank({
  id,
  title,
  testType,
  questionMode,
  description,
  isActive,
}) {
  const _id = assertId(id, "شناسه بانک سوال");
  const update = {};
  if (title !== undefined) update.title = String(title).trim();
  if (testType !== undefined) update.testType = String(testType).trim();
  if (questionMode !== undefined) {
    const allowed = ["test", "descriptive", "numerical", "mixed"];
    if (!allowed.includes(questionMode)) {
      throw new Error(
        `questionMode باید یکی از این‌ها باشد: ${allowed.join(", ")}`,
      );
    }
    update.questionMode = questionMode;
  }
  if (description !== undefined)
    update.description = String(description).trim();
  if (isActive !== undefined) update.isActive = !!isActive;

  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");

  const bank = await TestBank.findByIdAndUpdate(
    _id,
    { $set: update },
    { new: true, runValidators: true },
  ).lean();
  if (!bank) throw new Error("بانک سوال یافت نشد.");

  return ok(
    {
      resourceType: "testbank",
      resourceId: String(bank._id),
      title: bank.title,
      updatedFields: Object.keys(update),
    },
    `بانک سوال «${bank.title}» بروزرسانی شد.`,
  );
}

async function deleteTestBank({ id, force = false }) {
  const _id = assertId(id, "شناسه بانک سوال");
  const bank = await TestBank.findById(_id).select("title").lean();
  if (!bank) throw new Error("بانک سوال یافت نشد.");

  // بررسی وابستگی‌ها — جلوگیری از حذف داده‌ای که در استفاده است
  const [datasetCount, examCount] = await Promise.all([
    Dataset.countDocuments({ testBankId: _id }),
    Test.countDocuments({ testBankId: _id }),
  ]);

  if ((datasetCount > 0 || examCount > 0) && !force) {
    throw new Error(
      `این بانک سوال در حال استفاده است:\n` +
        `  • ${datasetCount} دیتاست\n` +
        `  • ${examCount} آزمون\n` +
        `برای حذف اجباری، دوباره درخواست دهید و «حذف اجباری» را ذکر کنید.`,
    );
  }

  await TestBank.findByIdAndDelete(_id);
  if (force && datasetCount > 0) await Dataset.deleteMany({ testBankId: _id });

  return ok(
    {
      resourceType: "testbank",
      resourceId: _id,
      title: bank.title,
      deletedDatasets: force ? datasetCount : 0,
    },
    `بانک سوال «${bank.title}» حذف شد.`,
  );
}

// ═══════════════════════════════════════════════════════════
// Dataset — پاسخ‌نامه
// ═══════════════════════════════════════════════════════════

async function listDatasets({ testBankId, limit = 20 } = {}) {
  const filter = {};
  if (testBankId) filter.testBankId = assertId(testBankId, "شناسه بانک سوال");

  const items = await Dataset.find(filter)
    .select("title description testBankId answers createdAt")
    .populate("testBankId", "title")
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();

  return ok({
    resourceType: "dataset",
    count: items.length,
    items: items.map((d) => ({
      id: String(d._id),
      title: d.title,
      testBankTitle: d.testBankId?.title || "—",
      answerCount: (d.answers || []).length,
    })),
  });
}

async function getDataset({ id }) {
  const _id = assertId(id, "شناسه دیتاست");
  const ds = await Dataset.findById(_id).populate("testBankId", "title").lean();
  if (!ds) throw new Error("دیتاست یافت نشد.");
  return ok({
    resourceType: "dataset",
    resourceId: String(ds._id),
    title: ds.title,
    item: {
      ...ds,
      _id: String(ds._id),
      answerCount: (ds.answers || []).length,
    },
  });
}

async function updateDataset({ id, title, description }) {
  const _id = assertId(id, "شناسه دیتاست");
  const update = {};
  if (title !== undefined) update.title = String(title).trim();
  if (description !== undefined)
    update.description = String(description).trim();
  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");

  const ds = await Dataset.findByIdAndUpdate(
    _id,
    { $set: update },
    { new: true, runValidators: true },
  ).lean();
  if (!ds) throw new Error("دیتاست یافت نشد.");

  return ok(
    {
      resourceType: "dataset",
      resourceId: String(ds._id),
      title: ds.title,
      updatedFields: Object.keys(update),
    },
    `دیتاست «${ds.title}» بروزرسانی شد.`,
  );
}

async function deleteDataset({ id, force = false }) {
  const _id = assertId(id, "شناسه دیتاست");
  const ds = await Dataset.findById(_id).select("title").lean();
  if (!ds) throw new Error("دیتاست یافت نشد.");

  const examCount = await Test.countDocuments({ datasetId: _id });
  if (examCount > 0 && !force) {
    throw new Error(
      `این دیتاست در ${examCount} آزمون استفاده شده است. برای حذف اجباری «حذف اجباری» را ذکر کنید.`,
    );
  }

  await Dataset.findByIdAndDelete(_id);
  if (force && examCount > 0) {
    await Test.updateMany({ datasetId: _id }, { $set: { datasetId: null } });
  }

  return ok(
    { resourceType: "dataset", resourceId: _id, title: ds.title },
    `دیتاست «${ds.title}» حذف شد.`,
  );
}

// ═══════════════════════════════════════════════════════════
// Test / Exam — آزمون
// ═══════════════════════════════════════════════════════════

async function listExams({ limit = 20, search, isActive } = {}) {
  const filter = {};
  if (search)
    filter.title = new RegExp(
      String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
  if (isActive !== undefined) filter.isActive = !!isActive;

  const items = await Test.find(filter)
    .select(
      "title testCode startTime testDate duration isActive participants questions category organization",
    )
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();

  return ok({
    resourceType: "exam",
    count: items.length,
    items: items.map((t) => ({
      id: String(t._id),
      title: t.title,
      testCode: t.testCode,
      startTime: t.startTime,
      startTimeJalali: Jalali.formatJalali(t.startTime),
      duration: t.duration,
      isActive: t.isActive,
      questionCount: (t.questions || []).length,
      participantCount: (t.participants || []).length,
    })),
  });
}

async function getExam({ id }) {
  const _id = assertId(id, "شناسه آزمون");
  const t = await Test.findById(_id)
    .populate("testBankId", "title")
    .populate("datasetId", "title")
    .populate("testGroupId", "name organization")
    .lean();
  if (!t) throw new Error("آزمون یافت نشد.");

  return ok({
    resourceType: "exam",
    resourceId: String(t._id),
    title: t.title,
    item: {
      ...t,
      _id: String(t._id),
      startTimeJalali: Jalali.formatJalali(t.startTime),
      questionCount: (t.questions || []).length,
      participantCount: (t.participants || []).length,
      questions: undefined,
      participants: undefined,
    },
  });
}

async function updateExam(params) {
  const _id = assertId(params.id, "شناسه آزمون");
  const existing = await Test.findById(_id).lean();
  if (!existing) throw new Error("آزمون یافت نشد.");

  const update = {};
  const simple = [
    "title",
    "description",
    "publicDescription",
    "organization",
    "category",
  ];
  for (const f of simple) {
    if (params[f] !== undefined)
      update[f] = params[f] === null ? null : String(params[f]).trim();
  }
  if (params.duration !== undefined) {
    const d = parseInt(params.duration, 10);
    if (!Number.isFinite(d) || d < 1)
      throw new Error("مدت زمان باید حداقل ۱ دقیقه باشد.");
    update.duration = d;
  }
  if (params.delayMinutes !== undefined) {
    const d = parseInt(params.delayMinutes, 10);
    if (!Number.isFinite(d) || d < 0)
      throw new Error("تاخیر نمی‌تواند منفی باشد.");
    update.delayMinutes = d;
  }
  if (params.passThreshold !== undefined) {
    const p = parseInt(params.passThreshold, 10);
    if (!Number.isFinite(p) || p < 0 || p > 100)
      throw new Error("نمره قبولی باید بین ۰ تا ۱۰۰ باشد.");
    update.passThreshold = p;
  }
  if (params.isActive !== undefined) update.isActive = !!params.isActive;
  if (params.isPublic !== undefined) update.isPublic = !!params.isPublic;
  if (params.allowSelfRegistration !== undefined) {
    update.allowSelfRegistration = !!params.allowSelfRegistration;
    if (update.allowSelfRegistration) update.isPublic = true;
  }
  if (params.maxCapacity !== undefined) {
    update.maxCapacity =
      params.maxCapacity === null
        ? null
        : Math.max(1, parseInt(params.maxCapacity, 10));
  }

  const newDate = params.testDate ?? null;
  const newClock = params.startClock ?? params.startTimeClock ?? null;
  if (newDate || newClock) {
    const dateSrc = newDate || existing.testDate;
    const clockSrc =
      newClock ||
      (() => {
        const d = new Date(existing.startTime);
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      })();

    const combined = Jalali.combineDateTime(dateSrc, clockSrc);
    if (!combined.ok) throw new Error(combined.error);
    update.startTime = combined.date;
    update.testDate = combined.testDate;
  }

  for (const ref of ["testBankId", "datasetId", "testGroupId"]) {
    if (params[ref] !== undefined) {
      update[ref] = params[ref] === null ? null : assertId(params[ref], ref);
    }
  }

  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");

  const t = await Test.findByIdAndUpdate(
    _id,
    { $set: update },
    { new: true, runValidators: true },
  ).lean();

  return ok(
    {
      resourceType: "exam",
      resourceId: String(t._id),
      title: t.title,
      updatedFields: Object.keys(update),
      startTimeJalali: Jalali.formatJalali(t.startTime),
    },
    `آزمون «${t.title}» بروزرسانی شد.`,
  );
}

async function deleteExam({ id, force = false }) {
  const _id = assertId(id, "شناسه آزمون");
  const t = await Test.findById(_id).select("title testGroupId").lean();
  if (!t) throw new Error("آزمون یافت نشد.");

  const resultCount = await TestResult.countDocuments({ testId: _id });
  if (resultCount > 0 && !force) {
    throw new Error(
      `این آزمون ${resultCount} نتیجه ثبت‌شده دارد. برای حذف اجباری «حذف اجباری» را ذکر کنید.`,
    );
  }

  await Test.findByIdAndDelete(_id);
  if (t.testGroupId) {
    await TestGroup.findByIdAndUpdate(t.testGroupId, {
      $pull: { testIds: _id },
    });
  }
  if (force && resultCount > 0) await TestResult.deleteMany({ testId: _id });

  return ok(
    {
      resourceType: "exam",
      resourceId: _id,
      title: t.title,
      deletedResults: force ? resultCount : 0,
    },
    `آزمون «${t.title}» حذف شد.`,
  );
}

// ═══════════════════════════════════════════════════════════
// Participants — شرکت‌کنندگان
// ═══════════════════════════════════════════════════════════

async function listParticipants({ examId, limit = 50 } = {}) {
  // شرکت‌کنندگان یک آزمون مشخص
  if (examId) {
    const _id = assertId(examId, "شناسه آزمون");
    const t = await Test.findById(_id).select("title participants").lean();
    if (!t) throw new Error("آزمون یافت نشد.");
    return ok({
      resourceType: "participant",
      examTitle: t.title,
      count: (t.participants || []).length,
      items: (t.participants || []).slice(0, limit).map((p) => ({
        id: String(p._id),
        fullName: p.fullName,
        phoneNumber: p.phoneNumber,
        nationalCode: p.nationalCode,
      })),
    });
  }

  const items = await Participant.find({ isActive: { $ne: false } })
    .select("fullName phoneNumber nationalCode")
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 50, 200))
    .lean();

  return ok({
    resourceType: "participant",
    count: items.length,
    items: items.map((p) => ({
      id: String(p._id),
      fullName: p.fullName,
      phoneNumber: p.phoneNumber,
      nationalCode: p.nationalCode,
    })),
  });
}

async function addParticipant({ examId, fullName, phoneNumber, nationalCode }) {
  const {
    normalizePhoneNumber,
    normalizeNationalCode,
    validatePhoneNumber,
    validateNationalCode,
  } = require("../../../utils/validators");

  const name = String(fullName || "").trim();
  if (!name) throw new Error("نام کامل الزامی است.");

  const phone = normalizePhoneNumber(phoneNumber);
  if (!validatePhoneNumber(phone))
    throw new Error(`شماره تلفن نامعتبر است: ${phoneNumber}`);

  const code = normalizeNationalCode(nationalCode);
  if (!validateNationalCode(code))
    throw new Error(`کد ملی نامعتبر است: ${nationalCode}`);

  const participant = await Participant.findOneAndUpdate(
    { phoneNumber: phone, nationalCode: code },
    {
      $set: {
        fullName: name,
        phoneNumber: phone,
        nationalCode: code,
        isActive: true,
      },
    },
    { upsert: true, new: true, runValidators: true },
  );

  let attachedTo = null;
  if (examId) {
    const _id = assertId(examId, "شناسه آزمون");
    const test = await Test.findById(_id)
      .select("title participants datasetId")
      .lean();
    if (!test) throw new Error("آزمون یافت نشد.");

    const exists = (test.participants || []).some(
      (p) => p.phoneNumber === phone && p.nationalCode === code,
    );
    if (!exists) {
      await Test.findByIdAndUpdate(_id, {
        $push: {
          participants: {
            fullName: name,
            phoneNumber: phone,
            nationalCode: code,
            datasetId: test.datasetId || null,
          },
        },
      });
    }
    attachedTo = test.title;
  }

  return ok(
    {
      resourceType: "participant",
      resourceId: String(participant._id),
      title: name,
      attachedTo,
    },
    attachedTo
      ? `«${name}» به آزمون «${attachedTo}» اضافه شد.`
      : `«${name}» به مخزن شرکت‌کنندگان اضافه شد.`,
  );
}

async function removeParticipant({
  examId,
  participantId,
  phoneNumber,
  nationalCode,
}) {
  if (examId) {
    const _id = assertId(examId, "شناسه آزمون");
    const test = await Test.findById(_id).select("title participants").lean();
    if (!test) throw new Error("آزمون یافت نشد.");

    let pull;
    if (participantId && isValidId(participantId)) {
      pull = { _id: new mongoose.Types.ObjectId(String(participantId)) };
    } else if (phoneNumber || nationalCode) {
      const {
        normalizePhoneNumber,
        normalizeNationalCode,
      } = require("../../../utils/validators");
      pull = {};
      if (phoneNumber) pull.phoneNumber = normalizePhoneNumber(phoneNumber);
      if (nationalCode) pull.nationalCode = normalizeNationalCode(nationalCode);
    } else {
      throw new Error(
        "برای حذف، شناسه یا شماره تلفن/کد ملی شرکت‌کننده لازم است.",
      );
    }

    const before = (test.participants || []).length;
    const updated = await Test.findByIdAndUpdate(
      _id,
      { $pull: { participants: pull } },
      { new: true },
    )
      .select("participants")
      .lean();
    const removed = before - (updated.participants || []).length;

    if (removed === 0)
      throw new Error("شرکت‌کننده‌ای با این مشخصات در این آزمون یافت نشد.");

    return ok(
      { resourceType: "participant", removed, examTitle: test.title },
      `${removed} شرکت‌کننده از آزمون «${test.title}» حذف شد.`,
    );
  }

  // حذف از مخزن سراسری
  const _pid = assertId(participantId, "شناسه شرکت‌کننده");
  const p = await Participant.findByIdAndDelete(_pid).lean();
  if (!p) throw new Error("شرکت‌کننده یافت نشد.");
  return ok(
    { resourceType: "participant", resourceId: _pid, title: p.fullName },
    `شرکت‌کننده «${p.fullName}» حذف شد.`,
  );
}

// ═══════════════════════════════════════════════════════════
// TestGroup — گروه آزمون
// ═══════════════════════════════════════════════════════════

async function listTestGroups({ limit = 20 } = {}) {
  const items = await TestGroup.find()
    .select("name organization category testIds isActive")
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();

  return ok({
    resourceType: "testgroup",
    count: items.length,
    items: items.map((g) => ({
      id: String(g._id),
      name: g.name,
      organization: g.organization,
      category: g.category,
      testCount: (g.testIds || []).length,
      isActive: g.isActive,
    })),
  });
}

async function createTestGroup({
  name,
  organization,
  description,
  category,
  exclusiveRegistration,
}) {
  if (!name || String(name).trim().length < 2)
    throw new Error("نام گروه الزامی است.");
  if (!organization || String(organization).trim().length < 2)
    throw new Error("نام سازمان الزامی است.");

  const g = await TestGroup.create({
    name: String(name).trim(),
    organization: String(organization).trim(),
    description: description ? String(description).trim() : "",
    category: category ? String(category).trim() : "عمومی",
    exclusiveRegistration:
      exclusiveRegistration !== undefined ? !!exclusiveRegistration : true,
    createdBy: "ai-agent",
  });

  return ok(
    { resourceType: "testgroup", resourceId: String(g._id), title: g.name },
    `گروه آزمون «${g.name}» ایجاد شد.`,
  );
}

async function updateTestGroup({
  id,
  name,
  organization,
  description,
  category,
  isActive,
}) {
  const _id = assertId(id, "شناسه گروه آزمون");
  const update = {};
  if (name !== undefined) update.name = String(name).trim();
  if (organization !== undefined)
    update.organization = String(organization).trim();
  if (description !== undefined)
    update.description = String(description).trim();
  if (category !== undefined) update.category = String(category).trim();
  if (isActive !== undefined) update.isActive = !!isActive;
  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");

  const g = await TestGroup.findByIdAndUpdate(
    _id,
    { $set: update },
    { new: true, runValidators: true },
  ).lean();
  if (!g) throw new Error("گروه آزمون یافت نشد.");

  return ok(
    {
      resourceType: "testgroup",
      resourceId: String(g._id),
      title: g.name,
      updatedFields: Object.keys(update),
    },
    `گروه آزمون «${g.name}» بروزرسانی شد.`,
  );
}

async function deleteTestGroup({ id, force = false }) {
  const _id = assertId(id, "شناسه گروه آزمون");
  const g = await TestGroup.findById(_id).select("name testIds").lean();
  if (!g) throw new Error("گروه آزمون یافت نشد.");

  const testCount = (g.testIds || []).length;
  if (testCount > 0 && !force) {
    throw new Error(
      `این گروه ${testCount} آزمون دارد. برای حذف اجباری «حذف اجباری» را ذکر کنید.`,
    );
  }

  await TestGroup.findByIdAndDelete(_id);
  await Test.updateMany({ testGroupId: _id }, { $set: { testGroupId: null } });

  return ok(
    { resourceType: "testgroup", resourceId: _id, title: g.name },
    `گروه آزمون «${g.name}» حذف شد.`,
  );
}

// ═══════════════════════════════════════════════════════════
// نتایج — فقط خواندنی (مشکل ۸)
// ═══════════════════════════════════════════════════════════

async function listResults({ examId, limit = 20 } = {}) {
  const filter = {};
  if (examId) filter.testId = assertId(examId, "شناسه آزمون");

  const items = await TestResult.find(filter)
    .select(
      "testId participantInfo score maxScore percentage isCompleted isFullyGraded participationStatus createdAt",
    )
    .populate("testId", "title passThreshold")
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();

  return ok({
    resourceType: "result",
    count: items.length,
    items: items.map((r) => {
      const threshold = r.testId?.passThreshold ?? 60;
      return {
        id: String(r._id),
        examTitle: r.testId?.title || "—",
        participantName: r.participantInfo?.fullName || "—",
        nationalCode: r.participantInfo?.nationalCode || "",
        score: r.score,
        maxScore: r.maxScore,
        percentage: r.percentage,
        passed: r.isFullyGraded ? r.percentage >= threshold : null,
        status: r.participationStatus,
        isFullyGraded: r.isFullyGraded,
      };
    }),
  });
}

// ═══════════════════════════════════════════════════════════
// خلاصه وضعیت کل سیستم (مشکل ۸ — Context کامل)
// ═══════════════════════════════════════════════════════════

/**
 * @returns {Promise<object>}
 */
async function getSystemOverview() {
  const [banks, datasets, exams, activeExams, groups, participants, results, surveys, surveyResponses] =
    await Promise.all([
      TestBank.countDocuments(),
      Dataset.countDocuments(),
      Test.countDocuments(),
      Test.countDocuments({ isActive: true }),
      TestGroup.countDocuments(),
      Participant.countDocuments(),
      TestResult.countDocuments(),
      // SurveyTemplate may not be registered yet in some boot orders — lazy.
      (async () => {
        try {
          const SurveyTemplate = require("../../../models/SurveyTemplate");
          return await SurveyTemplate.countDocuments();
        } catch {
          return 0;
        }
      })(),
      (async () => {
        try {
          const SurveyResponse = require("../../../models/SurveyResponse");
          return await SurveyResponse.countDocuments();
        } catch {
          return 0;
        }
      })(),
    ]);

  return ok({
    overview: {
      testBanks: banks,
      datasets,
      exams,
      activeExams,
      testGroups: groups,
      participants,
      results,
      surveys,
      surveyResponses,
    },
  });
}

// ═══════════════════════════════════════════════════════════
// افزودن / حذف سوال تکی داخل بانک — قابلیت جدید برای ایجنت
// ═══════════════════════════════════════════════════════════

function _normalizeBankQuestion(raw) {
  const q = raw && typeof raw === "object" ? raw : {};
  const questionType = ["test", "descriptive", "numerical"].includes(
    q.questionType
  )
    ? q.questionType
    : "test";
  const options = Array.isArray(q.options)
    ? q.options
        .map((o) =>
          typeof o === "string"
            ? { text: o.trim(), isCorrect: false }
            : {
                text: String(o?.text || "").trim(),
                isCorrect: !!o?.isCorrect,
              }
        )
        .filter((o) => o.text)
    : [];
  if (questionType === "test") {
    if (options.length < 2)
      throw new Error("برای سوال تستی حداقل ۲ گزینه لازم است.");
    if (!options.some((o) => o.isCorrect)) options[0].isCorrect = true;
    const correctCount = options.filter((o) => o.isCorrect).length;
    if (correctCount > 1) {
      let seen = false;
      options.forEach((o) => {
        if (o.isCorrect && seen) o.isCorrect = false;
        if (o.isCorrect) seen = true;
      });
    }
  }
  return {
    questionText: String(q.questionText || q.text || "").trim(),
    questionType,
    options: questionType === "test" ? options : [],
    weight: Number(q.weight) > 0 ? Number(q.weight) : 1,
    order: Number.isFinite(Number(q.order)) ? Number(q.order) : 0,
    unit: q.unit ? String(q.unit).trim() : "",
  };
}

async function addQuestionToTestBank({ testBankId, question }) {
  const _id = assertId(testBankId, "شناسه بانک سوال");
  const normalized = _normalizeBankQuestion(question);
  if (!normalized.questionText) throw new Error("متن سوال الزامی است.");
  const bank = await TestBank.findById(_id);
  if (!bank) throw new Error("بانک سوال یافت نشد.");
  normalized.order = (bank.questions || []).length;
  bank.questions.push(normalized);
  await bank.save();
  return ok(
    {
      resourceType: "testbank",
      resourceId: String(bank._id),
      title: bank.title,
      questionCount: bank.questions.length,
      addedQuestion: normalized.questionText,
    },
    `سوال جدید به بانک «${bank.title}» اضافه شد. تعداد سوالات: ${bank.questions.length}`
  );
}

async function removeQuestionFromTestBank({ testBankId, questionId, index }) {
  const _id = assertId(testBankId, "شناسه بانک سوال");
  const bank = await TestBank.findById(_id);
  if (!bank) throw new Error("بانک سوال یافت نشد.");
  let removedText = "";
  if (questionId && isValidId(questionId)) {
    const q = bank.questions.id
      ? bank.questions.id(String(questionId))
      : (bank.questions || []).find(
          (x) => String(x._id) === String(questionId)
        );
    if (!q) throw new Error("سوال موردنظر در این بانک یافت نشد.");
    removedText = q.questionText;
    bank.questions.pull(new mongoose.Types.ObjectId(String(questionId)));
  } else if (Number.isFinite(Number(index))) {
    const i = Number(index) - 1; // users refer to questions 1-based in chat
    if (i < 0 || i >= bank.questions.length)
      throw new Error(
        `شماره سوال نامعتبر است. بانک ${bank.questions.length} سوال دارد.`
      );
    removedText = bank.questions[i].questionText;
    bank.questions.splice(i, 1);
  } else {
    throw new Error("برای حذف سوال، شماره سوال یا شناسه سوال لازم است.");
  }
  bank.questions.forEach((q, i) => {
    q.order = i;
  });
  await bank.save();
  return ok(
    {
      resourceType: "testbank",
      resourceId: String(bank._id),
      title: bank.title,
      questionCount: bank.questions.length,
      removedQuestion: removedText,
    },
    `سوال حذف شد. تعداد باقی‌مانده: ${bank.questions.length}`
  );
}

async function updateParticipant({
  id,
  fullName,
  phoneNumber,
  nationalCode,
  isActive,
}) {
  const _id = assertId(id, "شناسه شرکت‌کننده");
  const {
    normalizePhoneNumber,
    validatePhoneNumber,
    normalizeNationalCode,
    validateNationalCode,
  } = require("../../../utils/validators");
  const update = {};
  if (fullName !== undefined) update.fullName = String(fullName).trim();
  if (phoneNumber !== undefined) {
    const phone = normalizePhoneNumber(phoneNumber);
    if (!validatePhoneNumber(phone))
      throw new Error(`شماره تلفن نامعتبر است: ${phoneNumber}`);
    update.phoneNumber = phone;
  }
  if (
    nationalCode !== undefined &&
    nationalCode !== null &&
    nationalCode !== ""
  ) {
    const code = normalizeNationalCode(nationalCode);
    if (!validateNationalCode(code))
      throw new Error(`کد ملی نامعتبر است: ${nationalCode}`);
    update.nationalCode = code;
  }
  if (isActive !== undefined) update.isActive = !!isActive;
  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");
  const p = await Participant.findByIdAndUpdate(
    _id,
    { $set: update },
    { new: true, runValidators: true }
  ).lean();
  if (!p) throw new Error("شرکت‌کننده یافت نشد.");
  return ok(
    {
      resourceType: "participant",
      resourceId: String(p._id),
      title: p.fullName,
      updatedFields: Object.keys(update),
    },
    `شرکت‌کننده «${p.fullName}» بروزرسانی شد.`
  );
}

module.exports = {
  // TestBank
  listTestBanks,
  getTestBank,
  updateTestBank,
  deleteTestBank,
  addQuestionToTestBank,
  removeQuestionFromTestBank,
  // Dataset
  listDatasets,
  getDataset,
  updateDataset,
  deleteDataset,
  // Exam
  listExams,
  getExam,
  updateExam,
  deleteExam,
  // Participants
  listParticipants,
  addParticipant,
  updateParticipant,
  removeParticipant,
  // TestGroup
  listTestGroups,
  createTestGroup,
  updateTestGroup,
  deleteTestGroup,
  // Results & overview
  listResults,
  getSystemOverview,
};
