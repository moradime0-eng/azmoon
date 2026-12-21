"use strict";

/**
 * SurveyTemplate actions for the AI agent.
 * Previously the agent could not create / edit / list surveys at all,
 * even though the admin UI has a full survey module.
 */

const mongoose = require("mongoose");
const SurveyTemplate = require("../../../models/SurveyTemplate");
const SurveyResponse = require("../../../models/SurveyResponse");

function isValidId(id) {
  return !!id && mongoose.Types.ObjectId.isValid(String(id));
}

function escapeRegex(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function ok(data, message) {
  return { success: true, message: message || "انجام شد.", ...data };
}

function slugifyTitle(title) {
  const ascii = String(title || "")
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (ascii) return ascii;
  // Persian-only titles produce an empty latin slug — fall back to a
  // stable unique suffix so the required `slug` field is satisfied.
  return `survey-${Date.now().toString(36)}`;
}

async function _uniqueSlug(base) {
  let slug = base;
  let n = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const exists = await SurveyTemplate.exists({ slug });
    if (!exists) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

function _slim(t) {
  return {
    id: String(t._id),
    title: t.title,
    slug: t.slug,
    organization: t.organization || "",
    isActive: !!t.isActive,
    isPublic: !!t.isPublic,
    accessMode: t.accessMode || "public",
    questionCount: (t.questions || []).filter((q) => q.isActive !== false)
      .length,
    mtmCount: (t.mtmQuestions || []).filter((q) => q.isActive !== false)
      .length,
    stageCount: (t.stages || []).length,
    participantCount: (t.participants || []).filter(
      (p) => p.isActive !== false
    ).length,
    createdAt: t.createdAt,
  };
}

async function resolveSurvey(ref = {}) {
  const { id, slug, title } = ref || {};
  if (id && isValidId(id)) {
    const t = await SurveyTemplate.findById(String(id));
    if (t) return t;
  }
  if (slug) {
    const t = await SurveyTemplate.findOne({ slug: String(slug).trim() });
    if (t) return t;
  }
  if (title) {
    const t = await SurveyTemplate.findOne({
      title: new RegExp(`^${escapeRegex(String(title).trim())}$`, "i"),
    });
    if (t) return t;
    // partial match, most recent first
    const partial = await SurveyTemplate.find({
      title: new RegExp(escapeRegex(String(title).trim()), "i"),
    })
      .sort({ createdAt: -1 })
      .limit(1);
    if (partial.length) return partial[0];
  }
  return null;
}

async function listSurveys({ limit = 20, search, isActive } = {}) {
  const filter = {};
  if (search)
    filter.title = new RegExp(escapeRegex(String(search)), "i");
  if (isActive !== undefined) filter.isActive = !!isActive;
  const items = await SurveyTemplate.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 20, 100))
    .lean();
  return ok({
    resourceType: "survey",
    count: items.length,
    items: items.map(_slim),
  });
}

async function getSurvey(ref = {}) {
  const t = await resolveSurvey(ref);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  return ok({
    resourceType: "survey",
    resourceId: String(t._id),
    title: t.title,
    item: { ..._slim(t), slug: t.slug, description: t.description || "" },
  });
}

// ── Optional AI generation of survey questions ─────────────
async function _generateSurveyQuestions({ topic, count, language, model }) {
  const { chatCompletionText } = require("../../ai/openRouterClient");
  const isFa = language !== "en";
  const n = Math.max(1, Math.min(30, parseInt(count, 10) || 10));
  const prompt = isFa
    ? [
        "شما طراح پرسشنامه حرفه‌ای هستید. بر اساس موضوع زیر یک پرسشنامه لیکرت بسازید.",
        "🚫 فقط JSON خروجی دهید. بدون متن اضافی و بدون تفکر.",
        `موضوع پرسشنامه: ${topic}`,
        `تعداد سوال: ${n}`,
        'خروجی دقیقاً با این ساختار:',
        JSON.stringify({
          stages: [{ key: "main", label: "بخش اصلی", icon: "📌", order: 0 }],
          questions: [
            {
              code: "Q1",
              text: "متن سوال",
              stageKey: "main",
              responseType: "likert",
            },
          ],
        }),
        "هر سوال حتماً code یکتا (Q1,Q2,...) و stageKey موجود در stages داشته باشد.",
      ].join("\n")
    : [
        "You are a professional survey designer. Build a Likert survey on this topic.",
        "🚫 Output ONLY JSON. No extra text.",
        `Topic: ${topic}`,
        `Questions: ${n}`,
        'Output exactly:',
        JSON.stringify({
          stages: [{ key: "main", label: "Main", icon: "📌", order: 0 }],
          questions: [
            { code: "Q1", text: "Question text", stageKey: "main", responseType: "likert" },
          ],
        }),
      ].join("\n");
  const raw = await chatCompletionText(
    [{ role: "user", content: prompt }],
    { temperature: 0.5, maxTokens: 4096, ...(model ? { model } : {}) }
  );
  const stripped = String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  let parsed = null;
  try {
    parsed = JSON.parse(stripped);
  } catch (_) {
    const m = stripped.match(/\{[\s\S]*\}/);
    if (m) parsed = JSON.parse(m[0]);
  }
  if (!parsed || !Array.isArray(parsed.questions)) {
    throw new Error("هوش مصنوعی نتوانست سوالات پرسشنامه تولید کند.");
  }
  const stages = (Array.isArray(parsed.stages) && parsed.stages.length
    ? parsed.stages
    : [{ key: "main", label: isFa ? "بخش اصلی" : "Main" }]
  ).map((s, i) => ({
    key: String(s.key || `stage${i + 1}`).trim(),
    label: String(s.label || s.key || `بخش ${i + 1}`).trim(),
    icon: s.icon ? String(s.icon) : "📌",
    color: s.color ? String(s.color) : "#6366F1",
    order: Number.isFinite(Number(s.order)) ? Number(s.order) : i,
    description: s.description ? String(s.description) : "",
  }));
  const stageKeys = new Set(stages.map((s) => s.key));
  const questions = parsed.questions.slice(0, n).map((q, i) => ({
    code: String(q.code || `Q${i + 1}`).trim(),
    text: String(q.text || q.questionText || "").trim(),
    stageKey: stageKeys.has(q.stageKey) ? q.stageKey : stages[0].key,
    responseType: [
      "likert",
      "single_select",
      "multi_select",
      "text",
      "number",
      "rating",
    ].includes(q.responseType)
      ? q.responseType
      : "likert",
    order: i,
    isActive: true,
  }));
  return { stages, questions: questions.filter((q) => q.text) };
}

async function createSurvey(params = {}) {
  const title = String(params.title || "").trim();
  if (title.length < 2) throw new Error("عنوان پرسشنامه الزامی است (حداقل ۲ حرف).");

  const slug = await _uniqueSlug(
    String(params.slug || "").trim() || slugifyTitle(title)
  );

  let stages = Array.isArray(params.stages) ? params.stages : [];
  let questions = Array.isArray(params.questions) ? params.questions : [];

  if (params.generateQuestions) {
    const gen = await _generateSurveyQuestions({
      topic: params.topics || params.topic || title,
      count: params.questionCount || params.count || 10,
      language: params.language || "fa",
      model: params.model,
    });
    if (!stages.length) stages = gen.stages;
    if (!questions.length) questions = gen.questions;
  }

  const doc = await SurveyTemplate.create({
    title,
    slug,
    organization: params.organization ? String(params.organization).trim() : "",
    description: params.description
      ? String(params.description).trim()
      : params.topics
        ? String(params.topics).trim()
        : "",
    isActive: params.isActive !== undefined ? !!params.isActive : false,
    isPublic: params.isPublic !== undefined ? !!params.isPublic : false,
    estimatedMinutes:
      Number(params.estimatedMinutes) > 0
        ? Number(params.estimatedMinutes)
        : 30,
    accessMode:
      params.accessMode === "restricted" ? "restricted" : "public",
    hasMTM: !!params.hasMTM,
    stages,
    questions,
  });

  return ok(
    {
      resourceType: "survey",
      resourceId: String(doc._id),
      title: doc.title,
      slug: doc.slug,
      questionCount: (doc.questions || []).length,
      stageCount: (doc.stages || []).length,
    },
    `پرسشنامه «${doc.title}» با ${doc.questions.length} سوال ایجاد شد`
  );
}

async function updateSurvey(params = {}) {
  const t = await resolveSurvey(params);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  const update = {};
  const simple = ["title", "description", "organization", "slug"];
  for (const f of simple) {
    if (params[f] !== undefined)
      update[f] = params[f] === null ? null : String(params[f]).trim();
  }
  if (params.isActive !== undefined) update.isActive = !!params.isActive;
  if (params.isPublic !== undefined) update.isPublic = !!params.isPublic;
  if (params.hasMTM !== undefined) update.hasMTM = !!params.hasMTM;
  if (params.accessMode !== undefined)
    update.accessMode = params.accessMode === "restricted" ? "restricted" : "public";
  if (params.estimatedMinutes !== undefined) {
    const m = parseInt(params.estimatedMinutes, 10);
    if (!Number.isFinite(m) || m < 1)
      throw new Error("زمان تخمینی باید حداقل ۱ دقیقه باشد.");
    update.estimatedMinutes = m;
  }
  if (Object.keys(update).length === 0)
    throw new Error("هیچ فیلدی برای بروزرسانی مشخص نشد.");
  if (update.slug && update.slug !== t.slug) {
    const dup = await SurveyTemplate.exists({
      slug: update.slug,
      _id: { $ne: t._id },
    });
    if (dup) throw new Error("این slug قبلاً استفاده شده است.");
  }
  const updated = await SurveyTemplate.findByIdAndUpdate(
    t._id,
    { $set: update },
    { new: true, runValidators: true }
  );
  return ok(
    {
      resourceType: "survey",
      resourceId: String(updated._id),
      title: updated.title,
      slug: updated.slug,
      updatedFields: Object.keys(update),
    },
    `پرسشنامه «${updated.title}» بروزرسانی شد.`
  );
}

async function deleteSurvey(params = {}) {
  const t = await resolveSurvey(params);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  const responseCount = await SurveyResponse.countDocuments({
    templateId: t._id,
  });
  if (responseCount > 0 && !params.force) {
    throw new Error(
      `این پرسشنامه ${responseCount} پاسخ ثبت‌شده دارد و قابل حذف نیست. برای حذف اجباری عبارت «حذف اجباری» را ذکر کنید.`
    );
  }
  if (responseCount > 0 && params.force) {
    await SurveyResponse.deleteMany({ templateId: t._id });
  }
  const title = t.title;
  await SurveyTemplate.findByIdAndDelete(t._id);
  return ok(
    {
      resourceType: "survey",
      resourceId: String(t._id),
      title,
      deletedResponses: params.force ? responseCount : 0,
    },
    `پرسشنامه «${title}» حذف شد.`
  );
}

async function addSurveyQuestion(params = {}) {
  const t = await resolveSurvey(params);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  const text = String(
    params.text || params.questionText || params.question || ""
  ).trim();
  if (!text) throw new Error("متن سوال الزامی است.");
  const stageKey =
    String(params.stageKey || "").trim() ||
    (t.stages && t.stages[0] ? t.stages[0].key : "main");
  if (!t.stages || !t.stages.length) {
    t.stages.push({
      key: stageKey,
      label: "بخش اصلی",
      icon: "📌",
      order: 0,
    });
  } else if (!t.stages.some((s) => s.key === stageKey)) {
    t.stages.push({
      key: stageKey,
      label: stageKey,
      icon: "📌",
      order: t.stages.length,
    });
  }
  const code =
    String(params.code || "").trim() || `Q${(t.questions || []).length + 1}`;
  t.questions.push({
    code,
    text,
    stageKey,
    responseType: [
      "likert",
      "single_select",
      "multi_select",
      "text",
      "number",
      "rating",
    ].includes(params.responseType)
      ? params.responseType
      : "likert",
    order: (t.questions || []).length,
    isActive: true,
    required: params.required !== undefined ? !!params.required : true,
    helpText: params.helpText ? String(params.helpText) : "",
  });
  await t.save();
  return ok(
    {
      resourceType: "survey",
      resourceId: String(t._id),
      title: t.title,
      slug: t.slug,
      questionCount: t.questions.length,
    },
    `سوال «${text.slice(0, 60)}» به پرسشنامه «${t.title}» اضافه شد.`
  );
}

async function addSurveyStage(params = {}) {
  const t = await resolveSurvey(params);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  const label = String(params.label || params.title || "").trim();
  if (!label) throw new Error("نام مرحله/بخش الزامی است.");
  const key =
    String(params.key || "").trim() ||
    `stage${(t.stages || []).length + 1}`;
  if ((t.stages || []).some((s) => s.key === key))
    throw new Error(`مرحله‌ای با کلید «${key}» از قبل وجود دارد.`);
  t.stages.push({
    key,
    label,
    icon: params.icon ? String(params.icon) : "📌",
    color: params.color ? String(params.color) : "#6366F1",
    order: (t.stages || []).length,
    description: params.description ? String(params.description) : "",
  });
  await t.save();
  return ok(
    {
      resourceType: "survey",
      resourceId: String(t._id),
      title: t.title,
      stageCount: t.stages.length,
    },
    `مرحله «${label}» به پرسشنامه «${t.title}» اضافه شد.`
  );
}

async function getSurveyStats(params = {}) {
  const t = await resolveSurvey(params);
  if (!t) throw new Error("پرسشنامه یافت نشد.");
  const [total, completed] = await Promise.all([
    SurveyResponse.countDocuments({ templateId: t._id }),
    SurveyResponse.countDocuments({
      templateId: t._id,
      status: "completed",
    }),
  ]);
  return ok({
    resourceType: "survey",
    resourceId: String(t._id),
    title: t.title,
    slug: t.slug,
    overview: {
      responses: total,
      completed,
      questions: (t.questions || []).length,
      stages: (t.stages || []).length,
      participants: (t.participants || []).length,
      isActive: !!t.isActive,
      isPublic: !!t.isPublic,
    },
  });
}

// Dispatch entry-point used by toolRegistry.executeTool("createSurvey", …)
async function execute(params = {}) {
  switch (params.action) {
    case "list":
      return listSurveys(params);
    case "get":
      return getSurvey(params);
    case "update":
      return updateSurvey(params);
    case "delete":
      return deleteSurvey(params);
    case "addQuestion":
      return addSurveyQuestion(params);
    case "addStage":
      return addSurveyStage(params);
    case "stats":
      return getSurveyStats(params);
    case "create":
    default:
      return createSurvey(params);
  }
}

module.exports = {
  execute,
  listSurveys,
  getSurvey,
  createSurvey,
  updateSurvey,
  deleteSurvey,
  addSurveyQuestion,
  addSurveyStage,
  getSurveyStats,
  resolveSurvey,
  slugifyTitle,
};
