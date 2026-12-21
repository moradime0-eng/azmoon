"use strict";

const SurveyTemplate = require("../models/SurveyTemplate");
const SurveyResponse = require("../models/SurveyResponse");
const Participant = require("../models/Participant");
const ExcelJS = require("exceljs");

// ══════════════════════════════════════════
// TEMPLATE CRUD
// ══════════════════════════════════════════

exports.listTemplates = async (req, res) => {
  try {
    const templates = await SurveyTemplate.find()
      .select(
        `
        title
        slug
        organization
        isActive
        isPublic
        startDate
        endDate
        estimatedMinutes
        createdAt
        questions
        mtmQuestions
        demographics
        accessMode
        participants
      `,
      )
      .sort({ createdAt: -1 })
      .lean();

    const enriched = await Promise.all(
      templates.map(async (t) => {
        const responseCount = await SurveyResponse.countDocuments({
          templateId: t._id,
        });
        const completedCount = await SurveyResponse.countDocuments({
          templateId: t._id,
          status: "completed",
        });

        const questionCount = (t.questions || []).filter(
          (q) => q.isActive !== false,
        ).length;
        const mtmCount = (t.mtmQuestions || []).filter(
          (q) => q.isActive !== false,
        ).length;
        const demographicCount = (t.demographics || []).filter(
          (d) => d.isActive !== false,
        ).length;

        const participantCount = (t.participants || []).filter(
          (p) => p.isActive !== false,
        ).length;

        return {
          ...t,
          questionCount,
          mtmCount,
          demographicCount,
          totalQuestionCount: questionCount + mtmCount,
          responseCount,
          completedCount,
          participantCount,
        };
      }),
    );

    res.json({ success: true, templates: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getTemplate = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });
    res.json({ success: true, template });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.createTemplate = async (req, res) => {
  try {
    const template = await SurveyTemplate.create(req.body);
    res.status(201).json({ success: true, template });
  } catch (err) {
    if (err.code === 11000) {
      return res
        .status(400)
        .json({ success: false, message: "این slug قبلاً استفاده شده" });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateTemplate = async (req, res) => {
  try {
    const template = await SurveyTemplate.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true },
    );
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });
    res.json({ success: true, template });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteTemplate = async (req, res) => {
  try {
    const responseCount = await SurveyResponse.countDocuments({
      templateId: req.params.id,
    });
    if (responseCount > 0) {
      return res.status(400).json({
        success: false,
        message: `این پرسشنامه ${responseCount} پاسخ دارد. ابتدا پاسخ‌ها را حذف کنید.`,
      });
    }
    await SurveyTemplate.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.duplicateTemplate = async (req, res) => {
  try {
    const original = await SurveyTemplate.findById(req.params.id).lean();
    if (!original) return res.status(404).json({ success: false });

    delete original._id;
    delete original.__v;
    original.title += " (کپی)";
    original.slug += "-copy-" + Date.now();
    original.isActive = false;
    original.participants = [];
    original.createdAt = new Date();
    original.updatedAt = new Date();

    const copy = await SurveyTemplate.create(original);
    res.status(201).json({ success: true, template: copy });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ══════════════════════════════════════════
// DEMOGRAPHICS
// ══════════════════════════════════════════

exports.addDemographic = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.demographics.push(req.body);
    await template.save();
    res.json({ success: true, demographics: template.demographics });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateDemographic = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    const field = template.demographics.id(req.params.fieldId);
    if (!field)
      return res.status(404).json({ success: false, message: "فیلد یافت نشد" });
    Object.assign(field, req.body);
    await template.save();
    res.json({ success: true, demographics: template.demographics });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteDemographic = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.demographics.pull(req.params.fieldId);
    await template.save();
    res.json({ success: true, demographics: template.demographics });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.bulkImportDemographics = async (req, res) => {
  try {
    const { demographics } = req.body;
    if (!Array.isArray(demographics)) {
      return res
        .status(400)
        .json({ success: false, message: "آرایه demographics ارسال کنید" });
    }
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.demographics.push(...demographics);
    await template.save();
    res.json({
      success: true,
      count: demographics.length,
      total: template.demographics.length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Paginated Demographics
exports.listDemographicsPaginated = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("demographics")
      .lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const {
      page = 1,
      limit = 20,
      search = "",
      sortBy = "order",
      sortDir = "asc",
      section = "",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let items = (template.demographics || []).filter(
      (d) => d.isActive !== false,
    );

    if (section.trim()) {
      items = items.filter((d) => d.section === section.trim());
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (d) =>
          (d.label || "").toLowerCase().includes(q) ||
          (d.key || "").toLowerCase().includes(q) ||
          (d.section || "").toLowerCase().includes(q),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;
    items.sort((a, b) => {
      const aVal = a[sortBy] ?? "";
      const bVal = b[sortBy] ?? "";
      if (typeof aVal === "number" && typeof bVal === "number") {
        return (aVal - bVal) * dir;
      }
      return String(aVal).localeCompare(String(bVal)) * dir;
    });

    const total = items.length;
    const pages = Math.ceil(total / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedItems = items.slice(skip, skip + limitNum);

    // ★ Build both sectionCounts AND sections array
    const sectionCounts = {};
    const sectionsSet = new Set();
    (template.demographics || [])
      .filter((d) => d.isActive !== false)
      .forEach((d) => {
        const sec = d.section || "عمومی";
        sectionCounts[sec] = (sectionCounts[sec] || 0) + 1;
        sectionsSet.add(sec);
      });

    res.json({
      success: true,
      items: paginatedItems,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: pages,
        hasNext: pageNum < pages,
        hasPrev: pageNum > 1,
      },
      sectionCounts,
      sections: Array.from(sectionsSet), // ★ ADDED
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
exports.listDemographics = exports.listDemographicsPaginated;

// ══════════════════════════════════════════
// STAGES
// ══════════════════════════════════════════

exports.addStage = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.stages.push(req.body);
    await template.save();
    res.json({ success: true, stages: template.stages });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateStage = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    const stage = template.stages.id(req.params.stageId);
    if (!stage) return res.status(404).json({ success: false });
    Object.assign(stage, req.body);
    await template.save();
    res.json({ success: true, stages: template.stages });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteStage = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.stages.pull(req.params.stageId);
    await template.save();
    res.json({ success: true, stages: template.stages });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Paginated Stages
exports.listStagesPaginated = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("stages questions")
      .lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const {
      page = 1,
      limit = 20,
      search = "",
      sortBy = "order",
      sortDir = "asc",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let items = (template.stages || []).filter((s) => s.isActive !== false);

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (s) =>
          (s.label || "").toLowerCase().includes(q) ||
          (s.key || "").toLowerCase().includes(q) ||
          (s.description || "").toLowerCase().includes(q),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;
    items.sort((a, b) => {
      const aVal = a[sortBy] ?? "";
      const bVal = b[sortBy] ?? "";
      if (typeof aVal === "number" && typeof bVal === "number") {
        return (aVal - bVal) * dir;
      }
      return String(aVal).localeCompare(String(bVal)) * dir;
    });

    const total = items.length;
    const pages = Math.ceil(total / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedItems = items.slice(skip, skip + limitNum);

    const allQuestions = (template.questions || []).filter(
      (q) => q.isActive !== false,
    );
    const enriched = paginatedItems.map((s) => ({
      ...s,
      questionCount: allQuestions.filter((q) => q.stageKey === s.key).length,
    }));

    res.json({
      success: true,
      items: enriched,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: pages,
        hasNext: pageNum < pages,
        hasPrev: pageNum > 1,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
exports.listStages = exports.listStagesPaginated;

// ══════════════════════════════════════════
// QUESTIONS
// ══════════════════════════════════════════

exports.addQuestion = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.questions.push(req.body);
    await template.save();
    res.json({ success: true, questions: template.questions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateQuestion = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    const q = template.questions.id(req.params.questionId);
    if (!q) return res.status(404).json({ success: false });
    Object.assign(q, req.body);
    await template.save();
    res.json({ success: true, question: q });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteQuestion = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.questions.pull(req.params.questionId);
    await template.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.bulkImportQuestions = async (req, res) => {
  try {
    const { questions } = req.body;
    if (!Array.isArray(questions)) {
      return res
        .status(400)
        .json({ success: false, message: "آرایه سؤالات ارسال کنید" });
    }
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.questions.push(...questions);
    await template.save();
    res.json({
      success: true,
      count: questions.length,
      total: template.questions.length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.reorderQuestions = async (req, res) => {
  try {
    const { orderedIds } = req.body;
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    orderedIds.forEach((id, idx) => {
      const q = template.questions.id(id);
      if (q) q.order = idx + 1;
    });
    await template.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Paginated Questions
exports.listQuestionsPaginated = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("questions stages")
      .lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const {
      page = 1,
      limit = 20,
      search = "",
      sortBy = "order",
      sortDir = "asc",
      stageKey = "",
      responseType = "",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let items = (template.questions || []).filter((q) => q.isActive !== false);

    if (stageKey.trim()) {
      items = items.filter((q) => q.stageKey === stageKey.trim());
    }

    if (responseType.trim()) {
      items = items.filter((q) => q.responseType === responseType.trim());
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (item) =>
          (item.text || "").toLowerCase().includes(q) ||
          (item.code || "").toLowerCase().includes(q) ||
          (item.substage || "").toLowerCase().includes(q),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;
    items.sort((a, b) => {
      const aVal = a[sortBy] ?? "";
      const bVal = b[sortBy] ?? "";
      if (typeof aVal === "number" && typeof bVal === "number") {
        return (aVal - bVal) * dir;
      }
      return String(aVal).localeCompare(String(bVal)) * dir;
    });

    const total = items.length;
    const pages = Math.ceil(total / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedItems = items.slice(skip, skip + limitNum);

    const stageLabelMap = {};
    (template.stages || []).forEach((s) => {
      stageLabelMap[s.key] = { label: s.label, icon: s.icon, color: s.color };
    });

    const enriched = paginatedItems.map((q) => ({
      ...q,
      stageLabel: stageLabelMap[q.stageKey]?.label || q.stageKey,
      stageIcon: stageLabelMap[q.stageKey]?.icon || "📌",
      stageColor: stageLabelMap[q.stageKey]?.color || "#6366f1",
    }));

    const stageCounts = {};
    const responseTypesSet = new Set();
    (template.questions || [])
      .filter((q) => q.isActive !== false)
      .forEach((q) => {
        stageCounts[q.stageKey] = (stageCounts[q.stageKey] || 0) + 1;
        if (q.responseType) responseTypesSet.add(q.responseType);
      });

    res.json({
      success: true,
      items: enriched,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: pages,
        hasNext: pageNum < pages,
        hasPrev: pageNum > 1,
      },
      stages: template.stages || [],
      stageCounts,
      responseTypes: Array.from(responseTypesSet), // ★ ADDED
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
exports.listQuestions = exports.listQuestionsPaginated;

// ══════════════════════════════════════════
// MTM QUESTIONS
// ══════════════════════════════════════════

exports.addMTM = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.mtmQuestions.push(req.body);
    await template.save();
    res.json({ success: true, mtmQuestions: template.mtmQuestions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateMTM = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    const m = template.mtmQuestions.id(req.params.mtmId);
    if (!m) return res.status(404).json({ success: false });
    Object.assign(m, req.body);
    await template.save();
    res.json({ success: true, mtm: m });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteMTM = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.mtmQuestions.pull(req.params.mtmId);
    await template.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.bulkImportMTM = async (req, res) => {
  try {
    const { mtmQuestions } = req.body;
    if (!Array.isArray(mtmQuestions)) {
      return res
        .status(400)
        .json({ success: false, message: "آرایه MTM ارسال کنید" });
    }
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });
    template.mtmQuestions.push(...mtmQuestions);
    await template.save();
    res.json({ success: true, count: mtmQuestions.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Paginated MTM Questions
exports.listMTMPaginated = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("mtmQuestions")
      .lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const {
      page = 1,
      limit = 20,
      search = "",
      sortBy = "order",
      sortDir = "asc",
      stage = "",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let items = (template.mtmQuestions || []).filter(
      (m) => m.isActive !== false,
    );

    if (stage.trim()) {
      items = items.filter((m) => m.stage === stage.trim());
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (m) =>
          (m.questionText || "").toLowerCase().includes(q) ||
          (m.code || "").toLowerCase().includes(q) ||
          (m.topic || "").toLowerCase().includes(q) ||
          (m.stage || "").toLowerCase().includes(q),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;
    items.sort((a, b) => {
      const aVal = a[sortBy] ?? "";
      const bVal = b[sortBy] ?? "";
      if (typeof aVal === "number" && typeof bVal === "number") {
        return (aVal - bVal) * dir;
      }
      return String(aVal).localeCompare(String(bVal)) * dir;
    });

    const total = items.length;
    const pages = Math.ceil(total / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedItems = items.slice(skip, skip + limitNum);

    // ★ Build stages array for filter chips
    const stagesSet = new Set();
    (template.mtmQuestions || [])
      .filter((m) => m.isActive !== false)
      .forEach((m) => {
        if (m.stage) stagesSet.add(m.stage);
      });

    res.json({
      success: true,
      items: paginatedItems,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: pages,
        hasNext: pageNum < pages,
        hasPrev: pageNum > 1,
      },
      stages: Array.from(stagesSet), // ★ ADDED
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
exports.listMTMQuestions = exports.listMTMPaginated;

// ══════════════════════════════════════════
// PARTICIPANTS MANAGEMENT
// ══════════════════════════════════════════

exports.addParticipant = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    if (template.accessMode !== "restricted") {
      return res.status(400).json({
        success: false,
        message:
          "این پرسشنامه عمومی است. ابتدا حالت دسترسی را به محدود تغییر دهید.",
      });
    }

    const { fullName, phoneNumber, nationalCode } = req.body;
    if (!fullName || !phoneNumber || !nationalCode) {
      return res.status(400).json({
        success: false,
        message: "نام، شماره تلفن و کد ملی الزامی هستند",
      });
    }

    const exists = template.participants.find(
      (p) =>
        p.phoneNumber === phoneNumber &&
        p.nationalCode === nationalCode &&
        p.isActive,
    );
    if (exists) {
      return res.status(400).json({
        success: false,
        message: "این شرکت‌کننده قبلاً اضافه شده است",
      });
    }

    let participantId = null;
    const globalParticipant = await Participant.findOne({
      phoneNumber,
      nationalCode,
    });
    if (globalParticipant) {
      participantId = globalParticipant._id;
    }

    template.participants.push({
      participantId,
      fullName: fullName.trim(),
      phoneNumber: phoneNumber.trim(),
      nationalCode: nationalCode.trim(),
    });
    await template.save();

    res.json({
      success: true,
      participants: template.participants,
      totalParticipants: template.participants.filter((p) => p.isActive).length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateParticipant = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    const participant = template.participants.id(req.params.participantId);
    if (!participant) {
      return res
        .status(404)
        .json({ success: false, message: "شرکت‌کننده یافت نشد" });
    }

    Object.assign(participant, req.body);
    await template.save();

    res.json({ success: true, participants: template.participants });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteParticipant = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    const participant = template.participants.id(req.params.participantId);
    if (participant) {
      const hasResponse = await SurveyResponse.findOne({
        templateId: template._id,
        "participantInfo.phoneNumber": participant.phoneNumber,
        "participantInfo.nationalCode": participant.nationalCode,
      });
      if (hasResponse) {
        return res.status(400).json({
          success: false,
          message: "این شرکت‌کننده پاسخ ثبت‌شده دارد. ابتدا پاسخ را حذف کنید.",
        });
      }
    }

    template.participants.pull(req.params.participantId);
    await template.save();

    res.json({
      success: true,
      participants: template.participants,
      totalParticipants: template.participants.filter((p) => p.isActive).length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.bulkImportParticipants = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    if (template.accessMode !== "restricted") {
      return res.status(400).json({
        success: false,
        message: "ابتدا حالت دسترسی پرسشنامه را به محدود تغییر دهید",
      });
    }

    const { participants } = req.body;
    if (!Array.isArray(participants) || participants.length === 0) {
      return res.status(400).json({
        success: false,
        message: "لیست شرکت‌کنندگان الزامی است",
      });
    }

    const added = [];
    const skipped = [];
    const invalid = [];

    for (const p of participants) {
      const fullName = String(p.fullName || "").trim();
      const phoneNumber = String(p.phoneNumber || "").trim();
      const nationalCode = String(p.nationalCode || "").trim();

      if (!fullName || !phoneNumber || !nationalCode) {
        invalid.push({ raw: p, reason: "اطلاعات ناقص" });
        continue;
      }

      const exists = template.participants.find(
        (ep) =>
          ep.phoneNumber === phoneNumber &&
          ep.nationalCode === nationalCode &&
          ep.isActive,
      );
      if (exists) {
        skipped.push({ raw: p, reason: "تکراری" });
        continue;
      }

      let participantId = null;
      const globalP = await Participant.findOne({ phoneNumber, nationalCode });
      if (globalP) participantId = globalP._id;

      template.participants.push({
        participantId,
        fullName,
        phoneNumber,
        nationalCode,
      });
      added.push({ fullName, phoneNumber, nationalCode });
    }

    await template.save();

    res.json({
      success: true,
      added: added.length,
      skipped: skipped.length,
      invalid: invalid.length,
      skippedList: skipped,
      invalidList: invalid,
      totalParticipants: template.participants.filter((p) => p.isActive).length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.importFromGlobalParticipants = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ success: false });

    if (template.accessMode !== "restricted") {
      return res.status(400).json({
        success: false,
        message: "ابتدا حالت دسترسی پرسشنامه را به محدود تغییر دهید",
      });
    }

    const { participantIds } = req.body;
    if (!Array.isArray(participantIds) || participantIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "لیست شناسه‌های شرکت‌کنندگان الزامی است",
      });
    }

    const globalParticipants = await Participant.find({
      _id: { $in: participantIds },
      isActive: true,
    });

    let added = 0;
    let skipped = 0;

    for (const gp of globalParticipants) {
      const exists = template.participants.find(
        (ep) =>
          ep.phoneNumber === gp.phoneNumber &&
          ep.nationalCode === gp.nationalCode &&
          ep.isActive,
      );
      if (exists) {
        skipped++;
        continue;
      }

      template.participants.push({
        participantId: gp._id,
        fullName: gp.fullName,
        phoneNumber: gp.phoneNumber,
        nationalCode: gp.nationalCode,
      });
      added++;
    }

    await template.save();

    res.json({
      success: true,
      added,
      skipped,
      totalParticipants: template.participants.filter((p) => p.isActive).length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.listParticipants = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("participants accessMode")
      .lean();
    if (!template) return res.status(404).json({ success: false });

    const participants = (template.participants || []).filter(
      (p) => p.isActive !== false,
    );

    const enriched = await Promise.all(
      participants.map(async (p) => {
        const response = await SurveyResponse.findOne({
          templateId: template._id,
          "participantInfo.phoneNumber": p.phoneNumber,
          "participantInfo.nationalCode": p.nationalCode,
        })
          .select("status completedAt startedAt")
          .lean();

        return {
          ...p,
          hasResponded: !!response,
          responseStatus: response?.status || null,
          respondedAt: response?.completedAt || response?.startedAt || null,
        };
      }),
    );

    res.json({
      success: true,
      accessMode: template.accessMode,
      participants: enriched,
      totalParticipants: participants.length,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Paginated Participants
exports.listParticipantsPaginated = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id)
      .select("participants accessMode")
      .lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const {
      page = 1,
      limit = 20,
      search = "",
      sortBy = "addedAt",
      sortDir = "desc",
      status = "",
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    let participants = (template.participants || []).filter(
      (p) => p.isActive !== false,
    );

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      participants = participants.filter(
        (p) =>
          (p.fullName || "").toLowerCase().includes(q) ||
          (p.phoneNumber || "").includes(q) ||
          (p.nationalCode || "").includes(q),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;
    participants.sort((a, b) => {
      const aVal = a[sortBy] ?? "";
      const bVal = b[sortBy] ?? "";
      if (sortBy === "addedAt" || sortBy === "respondedAt") {
        const aDate = new Date(aVal || 0).getTime();
        const bDate = new Date(bVal || 0).getTime();
        return (aDate - bDate) * dir;
      }
      if (typeof aVal === "number" && typeof bVal === "number") {
        return (aVal - bVal) * dir;
      }
      return String(aVal).localeCompare(String(bVal)) * dir;
    });

    const enrichedAll = await Promise.all(
      participants.map(async (p) => {
        const response = await SurveyResponse.findOne({
          templateId: template._id,
          "participantInfo.phoneNumber": p.phoneNumber,
          "participantInfo.nationalCode": p.nationalCode,
        })
          .select("status completedAt startedAt")
          .lean();

        return {
          ...p,
          hasResponded: !!response,
          responseStatus: response?.status || null,
          respondedAt: response?.completedAt || response?.startedAt || null,
        };
      }),
    );

    let filteredItems = enrichedAll;
    if (status.trim()) {
      if (status === "not_responded") {
        filteredItems = enrichedAll.filter((p) => !p.hasResponded);
      } else if (status === "responded") {
        filteredItems = enrichedAll.filter((p) => p.hasResponded);
      } else {
        filteredItems = enrichedAll.filter((p) => p.responseStatus === status);
      }
    }

    const total = filteredItems.length;
    const pages = Math.ceil(total / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedItems = filteredItems.slice(skip, skip + limitNum);

    const respondedCount = enrichedAll.filter((p) => p.hasResponded).length;
    const completedCount = enrichedAll.filter(
      (p) => p.responseStatus === "completed",
    ).length;

    res.json({
      success: true,
      items: paginatedItems,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: pages,
        hasNext: pageNum < pages,
        hasPrev: pageNum > 1,
      },
      stats: {
        totalAll: enrichedAll.length,
        respondedCount,
        completedCount,
        notRespondedCount: enrichedAll.length - respondedCount,
        participationRate:
          enrichedAll.length > 0
            ? Math.round((completedCount / enrichedAll.length) * 100)
            : 0,
      },
      accessMode: template.accessMode,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ══════════════════════════════════════════
// RESPONSES (admin view)
// ══════════════════════════════════════════

exports.listResponses = async (req, res) => {
  try {
    const { status, from, to, page = 1, limit = 20 } = req.query;
    const filter = { templateId: req.params.id };
    if (status) filter.status = status;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const [total, items] = await Promise.all([
      SurveyResponse.countDocuments(filter),
      SurveyResponse.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .select("-mainResponses -mtmResponses")
        .lean(),
    ]);

    res.json({
      success: true,
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
      items,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ══════════════════════════════════════════════════
// EXPORT
// ══════════════════════════════════════════════════

exports.exportResponses = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id).lean();
    if (!template) {
      return res.status(404).json({ success: false, message: "یافت نشد" });
    }

    const { format = "xlsx", status } = req.query;
    const filter = { templateId: template._id };
    if (status) filter.status = status;

    const responses = await SurveyResponse.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    const questions = (template.questions || [])
      .filter((q) => q.isActive !== false)
      .sort((a, b) => a.order - b.order);
    const mtmQuestions = (template.mtmQuestions || [])
      .filter((q) => q.isActive !== false)
      .sort((a, b) => a.order - b.order);
    const demographics = (template.demographics || [])
      .filter((d) => d.isActive !== false)
      .sort((a, b) => a.order - b.order);

    const isRestricted = template.accessMode === "restricted";

    const demoLabelMap = {};
    demographics.forEach((d) => {
      demoLabelMap[d.key] = {
        label: d.label,
        options: (d.options || []).reduce((acc, o) => {
          acc[o.value] = o.label;
          return acc;
        }, {}),
      };
    });

    const questionLabelMap = {};
    questions.forEach((q) => {
      const scale = q.customScale?.length
        ? q.customScale
        : template.defaultScale;
      const map = {};
      (scale || []).forEach((s) => {
        map[s.value] = s.label;
      });
      if (template.hasNotExperienced) {
        map[template.notExperiencedValue] = template.notExperiencedLabel;
      }
      questionLabelMap[q.code] = { text: q.text, options: map };
    });

    const mtmOptionMap = {};
    mtmQuestions.forEach((m) => {
      const map = {};
      (m.options || []).forEach((o) => {
        map[o.value] = o.label;
      });
      if (m.notExperiencedValue) {
        map[m.notExperiencedValue] = m.notExperiencedLabel || "تجربه نکرده‌ام";
      }
      mtmOptionMap[m.code] = map;
    });

    // ══════════ CSV ══════════
    if (format === "csv") {
      const headers = [
        "شناسه",
        ...(isRestricted ? ["نام شرکت‌کننده", "شماره تلفن", "کد ملی"] : []),
        "وضعیت",
        "شروع",
        "پایان",
        "مدت (دقیقه)",
        ...demographics.map((d) => d.label),
        ...questions.map((q) => q.code),
        ...mtmQuestions.flatMap((m) => [`${m.code}_لحظه`, `${m.code}_تأثیر`]),
      ];

      const rows = [headers.map(csvEscape).join(",")];
      responses.forEach((r) => {
        const demoMap = r.demographics || {};
        const mainMap =
          r.mainResponses instanceof Map
            ? Object.fromEntries(r.mainResponses)
            : r.mainResponses || {};
        const mtmMap = {};
        (r.mtmResponses || []).forEach((m) => {
          mtmMap[m.questionCode] = m;
        });

        const row = [
          r.sessionToken?.slice(0, 8) || "",
          ...(isRestricted
            ? [
                r.participantInfo?.fullName || "",
                r.participantInfo?.phoneNumber || "",
                r.participantInfo?.nationalCode || "",
              ]
            : []),
          statusLabel(r.status),
          formatDate(r.startedAt),
          formatDate(r.completedAt),
          r.metadata?.totalTimeSeconds
            ? Math.round(r.metadata.totalTimeSeconds / 60)
            : "",
          ...demographics.map((d) => {
            const val = demoMap[d.key];
            return demoLabelMap[d.key]?.options[val] || val || "";
          }),
          ...questions.map((q) => {
            const val = mainMap[q.code];
            if (val === undefined || val === null || val === "") return "";
            return questionLabelMap[q.code]?.options[val] ?? val;
          }),
          ...mtmQuestions.flatMap((m) => {
            const item = mtmMap[m.code];
            return [
              item
                ? mtmOptionMap[m.code][item.selectedMoment] ||
                  item.selectedMoment
                : "",
              item?.impactLevel != null ? item.impactLevel : "",
            ];
          }),
        ];
        rows.push(row.map(csvEscape).join(","));
      });

      const filename = `${template.slug}-${Date.now()}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`,
      );
      return res.send("\uFEFF" + rows.join("\n"));
    }

    // ══════════ XLSX ══════════
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Survey Platform";
    workbook.created = new Date();

    const dataSheet = workbook.addWorksheet("پاسخ‌ها", {
      views: [{ rightToLeft: true }],
    });

    const columns = [
      { header: "شناسه", key: "token", width: 12 },
      ...(isRestricted
        ? [
            { header: "نام شرکت‌کننده", key: "pName", width: 20 },
            { header: "شماره تلفن", key: "pPhone", width: 16 },
            { header: "کد ملی", key: "pNationalCode", width: 14 },
          ]
        : []),
      { header: "وضعیت", key: "status", width: 14 },
      { header: "شروع", key: "startedAt", width: 18 },
      { header: "پایان", key: "completedAt", width: 18 },
      { header: "مدت (دقیقه)", key: "duration", width: 12 },
      ...demographics.map((d) => ({
        header: d.label,
        key: `demo_${d.key}`,
        width: 20,
      })),
      ...questions.map((q) => ({
        header: q.code,
        key: `q_${q.code}`,
        width: 20,
      })),
      ...mtmQuestions.flatMap((m) => [
        { header: `${m.code}_لحظه`, key: `mtm_${m.code}_m`, width: 30 },
        { header: `${m.code}_تأثیر`, key: `mtm_${m.code}_i`, width: 12 },
      ]),
    ];
    dataSheet.columns = columns;

    const headerRow = dataSheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF6366F1" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 30;

    responses.forEach((r) => {
      const demoMap = r.demographics || {};
      const mainMap =
        r.mainResponses instanceof Map
          ? Object.fromEntries(r.mainResponses)
          : r.mainResponses || {};
      const mtmMap = {};
      (r.mtmResponses || []).forEach((m) => {
        mtmMap[m.questionCode] = m;
      });

      const row = {
        token: r.sessionToken?.slice(0, 8) || "",
        ...(isRestricted && {
          pName: r.participantInfo?.fullName || "",
          pPhone: r.participantInfo?.phoneNumber || "",
          pNationalCode: r.participantInfo?.nationalCode || "",
        }),
        status: statusLabel(r.status),
        startedAt: formatDate(r.startedAt),
        completedAt: formatDate(r.completedAt),
        duration: r.metadata?.totalTimeSeconds
          ? Math.round(r.metadata.totalTimeSeconds / 60)
          : "",
      };

      demographics.forEach((d) => {
        const val = demoMap[d.key];
        row[`demo_${d.key}`] = demoLabelMap[d.key]?.options[val] || val || "";
      });

      questions.forEach((q) => {
        const val = mainMap[q.code];
        row[`q_${q.code}`] =
          val === undefined || val === null || val === ""
            ? ""
            : (questionLabelMap[q.code]?.options[val] ?? val);
      });

      mtmQuestions.forEach((m) => {
        const item = mtmMap[m.code];
        row[`mtm_${m.code}_m`] = item
          ? mtmOptionMap[m.code][item.selectedMoment] || item.selectedMoment
          : "";
        row[`mtm_${m.code}_i`] =
          item?.impactLevel != null ? item.impactLevel : "";
      });

      dataSheet.addRow(row);
    });

    dataSheet.views = [{ state: "frozen", ySplit: 1, rightToLeft: true }];

    const refSheet = workbook.addWorksheet("راهنمای سؤالات", {
      views: [{ rightToLeft: true }],
    });
    refSheet.columns = [
      { header: "کد", key: "code", width: 12 },
      { header: "مرحله", key: "stage", width: 20 },
      { header: "زیرمرحله", key: "substage", width: 20 },
      { header: "متن سؤال", key: "text", width: 80 },
    ];
    const refHeader = refSheet.getRow(1);
    refHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
    refHeader.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF10B981" },
    };
    refHeader.alignment = { vertical: "middle", horizontal: "center" };

    const stageLabel = {};
    (template.stages || []).forEach((s) => {
      stageLabel[s.key] = s.label;
    });

    questions.forEach((q) => {
      refSheet.addRow({
        code: q.code,
        stage: stageLabel[q.stageKey] || q.stageKey,
        substage: q.substage || "",
        text: q.text,
      });
    });

    mtmQuestions.forEach((m) => {
      refSheet.addRow({
        code: m.code,
        stage: m.stage || "",
        substage: m.substage || "",
        text: m.questionText,
      });
    });

    const summarySheet = workbook.addWorksheet("خلاصه", {
      views: [{ rightToLeft: true }],
    });
    summarySheet.columns = [
      { header: "شاخص", key: "metric", width: 30 },
      { header: "مقدار", key: "value", width: 20 },
    ];
    const sumHeader = summarySheet.getRow(1);
    sumHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
    sumHeader.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF59E0B" },
    };
    sumHeader.alignment = { vertical: "middle", horizontal: "center" };

    const completed = responses.filter((r) => r.status === "completed").length;
    const avgSec = responses
      .filter((r) => r.status === "completed" && r.metadata?.totalTimeSeconds)
      .reduce(
        (sum, r, _, arr) => sum + r.metadata.totalTimeSeconds / arr.length,
        0,
      );

    const summaryRows = [
      { metric: "عنوان پرسشنامه", value: template.title },
      { metric: "سازمان", value: template.organization || "—" },
      {
        metric: "نوع دسترسی",
        value: template.accessMode === "restricted" ? "محدود" : "عمومی",
      },
      { metric: "کل پاسخ‌ها", value: responses.length },
      { metric: "تکمیل شده", value: completed },
      {
        metric: "در حال انجام",
        value: responses.filter((r) => r.status === "in_progress").length,
      },
      { metric: "میانگین زمان (دقیقه)", value: Math.round(avgSec / 60) },
      { metric: "تعداد سؤالات اصلی", value: questions.length },
      { metric: "تعداد سؤالات MTM", value: mtmQuestions.length },
      { metric: "تعداد فیلدهای فردی", value: demographics.length },
    ];

    if (isRestricted) {
      const totalP = (template.participants || []).filter(
        (p) => p.isActive !== false,
      ).length;
      summaryRows.push({
        metric: "تعداد شرکت‌کنندگان مجاز",
        value: totalP,
      });
      summaryRows.push({
        metric: "نرخ مشارکت",
        value: totalP > 0 ? `${Math.round((completed / totalP) * 100)}%` : "—",
      });
    }

    summarySheet.addRows(summaryRows);

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `${template.slug}-${Date.now()}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err) {
    console.error("[Export] error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Helpers ───────────────────────────
function csvEscape(v) {
  const s = String(v ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function statusLabel(s) {
  const map = {
    completed: "تکمیل شده",
    in_progress: "در حال انجام",
    paused: "متوقف",
    not_started: "شروع نشده",
  };
  return map[s] || s;
}

function formatDate(d) {
  if (!d) return "";
  try {
    return new Date(d).toLocaleString("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

exports.deleteResponse = async (req, res) => {
  try {
    await SurveyResponse.findByIdAndDelete(req.params.responseId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getResponseDetail = async (req, res) => {
  try {
    const response = await SurveyResponse.findById(
      req.params.responseId,
    ).lean();
    if (!response) return res.status(404).json({ success: false });
    res.json({ success: true, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getStats = async (req, res) => {
  try {
    const templateId = new (require("mongoose").Types.ObjectId)(req.params.id);

    const template = await SurveyTemplate.findById(templateId)
      .select("accessMode participants")
      .lean();

    const stats = await SurveyResponse.aggregate([
      { $match: { templateId } },
      {
        $facet: {
          total: [{ $count: "count" }],
          completed: [{ $match: { status: "completed" } }, { $count: "count" }],
          inProgress: [
            { $match: { status: "in_progress" } },
            { $count: "count" },
          ],
          paused: [{ $match: { status: "paused" } }, { $count: "count" }],
          avgTime: [
            {
              $match: {
                status: "completed",
                "metadata.totalTimeSeconds": { $gt: 0 },
              },
            },
            {
              $group: {
                _id: null,
                avg: { $avg: "$metadata.totalTimeSeconds" },
              },
            },
          ],
        },
      },
    ]);

    const r = stats[0];
    const result = {
      total: r.total[0]?.count || 0,
      completed: r.completed[0]?.count || 0,
      inProgress: r.inProgress[0]?.count || 0,
      paused: r.paused[0]?.count || 0,
      avgTimeSeconds: Math.round(r.avgTime[0]?.avg || 0),
    };

    if (template && template.accessMode === "restricted") {
      const totalParticipants = (template.participants || []).filter(
        (p) => p.isActive !== false,
      ).length;
      result.accessMode = "restricted";
      result.totalParticipants = totalParticipants;
      result.participationRate =
        totalParticipants > 0
          ? Math.round((result.completed / totalParticipants) * 100)
          : 0;
      result.notStartedParticipants = totalParticipants - result.total;
    } else {
      result.accessMode = "public";
    }

    res.json({ success: true, stats: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
