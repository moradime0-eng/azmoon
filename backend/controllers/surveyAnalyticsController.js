"use strict";

const SurveyTemplate = require("../models/SurveyTemplate");
const SurveyResponse = require("../models/SurveyResponse");

// ══════════════════════════════════════════════════════════
// Helper: آمار یک سؤال
// ══════════════════════════════════════════════════════════

function calcQuestionStats(question, responses, template) {
  const counts = {};
  let answered = 0;
  let skipped = 0;

  responses.forEach((r) => {
    const mainResp =
      r.mainResponses instanceof Map
        ? Object.fromEntries(r.mainResponses)
        : r.mainResponses || {};

    const val = mainResp[question.code];

    if (val === undefined || val === null || val === "") {
      skipped++;
      return;
    }

    answered++;

    if (Array.isArray(val)) {
      val.forEach((v) => {
        const key = String(v);
        counts[key] = (counts[key] || 0) + 1;
      });
    } else {
      const key = String(val);
      counts[key] = (counts[key] || 0) + 1;
    }
  });

  const total = responses.length;

  // ساخت لیبل‌ها
  const scale = question.customScale?.length
    ? question.customScale
    : template.defaultScale;
  const labelMap = {};
  (scale || []).forEach((s) => {
    labelMap[String(s.value)] = s.label;
  });

  if (template.hasNotExperienced) {
    labelMap[String(template.notExperiencedValue)] =
      template.notExperiencedLabel;
  }

  (question.options || []).forEach((o) => {
    labelMap[String(o.value)] = o.label;
  });

  const distribution = Object.entries(counts)
    .map(([value, count]) => ({
      value,
      label: labelMap[value] || value,
      count,
      percent: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      percentOfAnswered:
        answered > 0 ? Math.round((count / answered) * 1000) / 10 : 0,
    }))
    .sort((a, b) => {
      const numA = parseFloat(a.value);
      const numB = parseFloat(b.value);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return String(a.value).localeCompare(String(b.value));
    });

  // میانگین (فقط برای عددی/لیکرت)
  let mean = null;
  let median = null;
  let stdDev = null;

  const numericType = ["likert", "rating", "number"].includes(
    question.responseType,
  );
  if (numericType && answered > 0) {
    const numericValues = [];
    responses.forEach((r) => {
      const mainResp =
        r.mainResponses instanceof Map
          ? Object.fromEntries(r.mainResponses)
          : r.mainResponses || {};
      const val = mainResp[question.code];
      if (val !== undefined && val !== null && val !== "") {
        const n = parseFloat(val);
        if (!isNaN(n) && n !== template.notExperiencedValue) {
          numericValues.push(n);
        }
      }
    });

    if (numericValues.length > 0) {
      mean =
        Math.round(
          (numericValues.reduce((a, b) => a + b, 0) / numericValues.length) *
            100,
        ) / 100;

      const sorted = [...numericValues].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      median =
        sorted.length % 2 === 0
          ? (sorted[mid - 1] + sorted[mid]) / 2
          : sorted[mid];

      const variance =
        numericValues.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) /
        numericValues.length;
      stdDev = Math.round(Math.sqrt(variance) * 100) / 100;
    }
  }

  return {
    code: question.code,
    text: question.text,
    stageKey: question.stageKey,
    substage: question.substage,
    responseType: question.responseType,
    total,
    answered,
    skipped,
    answerRate: total > 0 ? Math.round((answered / total) * 1000) / 10 : 0,
    distribution,
    mean,
    median,
    stdDev,
  };
}

// ══════════════════════════════════════════════════════════
// Helper: آمار یک MTM
// ══════════════════════════════════════════════════════════

function calcMTMStats(mtmQuestion, responses) {
  const momentCounts = {};
  const impactCounts = {};
  let answered = 0;
  let notExperienced = 0;
  const impactValues = [];

  responses.forEach((r) => {
    const mtmResps = r.mtmResponses || [];
    const item = mtmResps.find(
      (m) =>
        m.questionCode === mtmQuestion.code ||
        m.questionId === mtmQuestion.code,
    );

    if (!item) return;
    answered++;

    if (
      item.selectedMoment === mtmQuestion.notExperiencedValue ||
      item.selectedMoment === "not_experienced"
    ) {
      notExperienced++;
    } else {
      const key = String(item.selectedMoment || "");
      momentCounts[key] = (momentCounts[key] || 0) + 1;
    }

    if (item.impactLevel !== null && item.impactLevel !== undefined) {
      const iKey = String(item.impactLevel);
      impactCounts[iKey] = (impactCounts[iKey] || 0) + 1;
      impactValues.push(item.impactLevel);
    }
  });

  const total = responses.length;
  const experiencedCount = answered - notExperienced;

  // لیبل گزینه‌های لحظه
  const optionLabelMap = {};
  (mtmQuestion.options || []).forEach((o) => {
    optionLabelMap[String(o.value)] = o.label;
  });

  const momentDistribution = Object.entries(momentCounts)
    .map(([value, count]) => ({
      value,
      label: optionLabelMap[value] || value,
      count,
      percent: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      percentOfExperienced:
        experiencedCount > 0
          ? Math.round((count / experiencedCount) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // لیبل impactScale
  const impactLabelMap = {};
  (mtmQuestion.impactScale || []).forEach((s) => {
    impactLabelMap[String(s.value)] = s.label;
  });

  const impactDistribution = Object.entries(impactCounts)
    .map(([value, count]) => ({
      value,
      label: impactLabelMap[value] || value,
      count,
      percent: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      percentOfAnswered:
        answered > 0 ? Math.round((count / answered) * 1000) / 10 : 0,
    }))
    .sort((a, b) => parseFloat(a.value) - parseFloat(b.value));

  // میانگین تأثیر
  let meanImpact = null;
  if (impactValues.length > 0) {
    meanImpact =
      Math.round(
        (impactValues.reduce((a, b) => a + b, 0) / impactValues.length) * 100,
      ) / 100;
  }

  return {
    code: mtmQuestion.code,
    questionText: mtmQuestion.questionText,
    stage: mtmQuestion.stage,
    topic: mtmQuestion.topic,
    total,
    answered,
    notExperienced,
    experiencedCount,
    answerRate: total > 0 ? Math.round((answered / total) * 1000) / 10 : 0,
    momentDistribution,
    impactDistribution,
    meanImpact,
  };
}

// ══════════════════════════════════════════════════════════
// Helper: آمار دموگرافیک
// ══════════════════════════════════════════════════════════

function calcDemographicStats(field, responses) {
  const counts = {};

  responses.forEach((r) => {
    const val = r.demographics?.[field.key];
    if (val === undefined || val === null || val === "") return;
    const key = String(val);
    counts[key] = (counts[key] || 0) + 1;
  });

  const total = responses.length;
  const optionLabelMap = {};
  (field.options || []).forEach((o) => {
    optionLabelMap[String(o.value)] = o.label;
  });

  const distribution = Object.entries(counts)
    .map(([value, count]) => ({
      value,
      label: optionLabelMap[value] || value,
      count,
      percent: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    key: field.key,
    label: field.label,
    section: field.section,
    total,
    distribution,
  };
}

// ══════════════════════════════════════════════════════════
// MAIN EXPORT: getFullAnalytics
// ══════════════════════════════════════════════════════════

exports.getFullAnalytics = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id).lean();
    if (!template)
      return res.status(404).json({ success: false, message: "یافت نشد" });

    const { status, from, to, department, orgLevel, gender, location } =
      req.query;

    // ── فیلترها ───────────────────────────────────────────
    const filter = { templateId: template._id };
    if (status) filter.status = status;
    else filter.status = "completed"; // پیش‌فرض فقط تکمیل‌شده

    if (from || to) {
      filter.completedAt = {};
      if (from) filter.completedAt.$gte = new Date(from);
      if (to) filter.completedAt.$lte = new Date(to);
    }

    let responses = await SurveyResponse.find(filter).lean();

    // فیلتر دموگرافیک
    if (department)
      responses = responses.filter(
        (r) => r.demographics?.department === department,
      );
    if (orgLevel)
      responses = responses.filter(
        (r) => r.demographics?.orgLevel === orgLevel,
      );
    if (gender)
      responses = responses.filter((r) => r.demographics?.gender === gender);
    if (location)
      responses = responses.filter(
        (r) => r.demographics?.location === location,
      );

    const total = responses.length;

    // ── سؤالات اصلی ──────────────────────────────────────
    const questions = (template.questions || [])
      .filter((q) => q.isActive !== false)
      .sort((a, b) => a.order - b.order);

    const questionStats = questions.map((q) =>
      calcQuestionStats(q, responses, template),
    );

    // ── MTM ───────────────────────────────────────────────
    const mtmQuestions = (template.mtmQuestions || [])
      .filter((q) => q.isActive !== false)
      .sort((a, b) => a.order - b.order);

    const mtmStats = mtmQuestions.map((m) => calcMTMStats(m, responses));

    // ── دموگرافیک ─────────────────────────────────────────
    const demographics = (template.demographics || [])
      .filter((d) => d.isActive !== false)
      .sort((a, b) => a.order - b.order);

    const demographicStats = demographics.map((d) =>
      calcDemographicStats(d, responses),
    );

    // ── آمار کلی ─────────────────────────────────────────
    const avgTime = responses
      .filter((r) => r.metadata?.totalTimeSeconds)
      .reduce(
        (sum, r, _, arr) => sum + r.metadata.totalTimeSeconds / arr.length,
        0,
      );

    // ── گروه‌بندی بر اساس مرحله ──────────────────────────
    const stages = (template.stages || []).sort((a, b) => a.order - b.order);
    const stageStats = stages.map((stage) => {
      const stageQs = questionStats.filter((q) => q.stageKey === stage.key);
      const validMeans = stageQs
        .filter((q) => q.mean !== null)
        .map((q) => q.mean);
      const stageMean =
        validMeans.length > 0
          ? Math.round(
              (validMeans.reduce((a, b) => a + b, 0) / validMeans.length) * 100,
            ) / 100
          : null;

      return {
        key: stage.key,
        label: stage.label,
        icon: stage.icon,
        color: stage.color,
        questionCount: stageQs.length,
        mean: stageMean,
        questions: stageQs,
      };
    });

    res.json({
      success: true,
      meta: {
        templateId: template._id,
        title: template.title,
        organization: template.organization,
        totalResponses: total,
        avgTimeMinutes: Math.round(avgTime / 60),
        generatedAt: new Date().toISOString(),
        filters: { status, from, to, department, orgLevel, gender, location },
      },
      overview: {
        total,
        avgTimeMinutes: Math.round(avgTime / 60),
        stageCount: stages.length,
        questionCount: questions.length,
        mtmCount: mtmQuestions.length,
      },
      stageStats,
      questionStats,
      mtmStats,
      demographicStats,
    });
  } catch (err) {
    console.error("[Analytics]", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ══════════════════════════════════════════════════════════
// Cross-tabulation: آمار یک سؤال بر اساس یک دموگرافیک
// ══════════════════════════════════════════════════════════

exports.getCrossTab = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id).lean();
    if (!template) return res.status(404).json({ success: false });

    const { questionCode, demographicKey, status = "completed" } = req.query;
    if (!questionCode || !demographicKey) {
      return res
        .status(400)
        .json({
          success: false,
          message: "questionCode و demographicKey الزامی‌اند",
        });
    }

    const responses = await SurveyResponse.find({
      templateId: template._id,
      status,
    }).lean();

    const question = (template.questions || []).find(
      (q) => q.code === questionCode,
    );
    const demoField = (template.demographics || []).find(
      (d) => d.key === demographicKey,
    );

    if (!question || !demoField) {
      return res
        .status(404)
        .json({ success: false, message: "سؤال یا فیلد دموگرافیک یافت نشد" });
    }

    // گروه‌بندی
    const groups = {};
    responses.forEach((r) => {
      const demoVal = String(r.demographics?.[demographicKey] || "نامشخص");
      const mainResp =
        r.mainResponses instanceof Map
          ? Object.fromEntries(r.mainResponses)
          : r.mainResponses || {};
      const qVal = mainResp[questionCode];

      if (!groups[demoVal]) groups[demoVal] = { total: 0, counts: {} };
      groups[demoVal].total++;

      if (qVal !== undefined && qVal !== null && qVal !== "") {
        const key = String(qVal);
        groups[demoVal].counts[key] = (groups[demoVal].counts[key] || 0) + 1;
      }
    });

    // لیبل دموگرافیک
    const demoLabelMap = {};
    (demoField.options || []).forEach((o) => {
      demoLabelMap[o.value] = o.label;
    });

    // لیبل سؤال
    const scale = question.customScale?.length
      ? question.customScale
      : template.defaultScale;
    const qLabelMap = {};
    (scale || []).forEach((s) => {
      qLabelMap[String(s.value)] = s.label;
    });
    if (template.hasNotExperienced) {
      qLabelMap[String(template.notExperiencedValue)] =
        template.notExperiencedLabel;
    }
    (question.options || []).forEach((o) => {
      qLabelMap[String(o.value)] = o.label;
    });

    const result = Object.entries(groups).map(([demoVal, data]) => ({
      demoValue: demoVal,
      demoLabel: demoLabelMap[demoVal] || demoVal,
      total: data.total,
      distribution: Object.entries(data.counts)
        .map(([val, count]) => ({
          value: val,
          label: qLabelMap[val] || val,
          count,
          percent:
            data.total > 0 ? Math.round((count / data.total) * 1000) / 10 : 0,
        }))
        .sort((a, b) => parseFloat(a.value) - parseFloat(b.value)),
      mean: (() => {
        const nums = Object.entries(data.counts)
          .filter(
            ([v]) =>
              !isNaN(parseFloat(v)) &&
              parseFloat(v) !== template.notExperiencedValue,
          )
          .flatMap(([v, c]) => Array(c).fill(parseFloat(v)));
        return nums.length > 0
          ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) /
              100
          : null;
      })(),
    }));

    res.json({
      success: true,
      question: {
        code: question.code,
        text: question.text,
        responseType: question.responseType,
      },
      demographic: { key: demoField.key, label: demoField.label },
      totalResponses: responses.length,
      crossTab: result,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ══════════════════════════════════════════════════════════
// Export Excel Analytics
// ══════════════════════════════════════════════════════════

const ExcelJS = require("exceljs");

exports.exportAnalyticsExcel = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id).lean();
    if (!template) return res.status(404).json({ success: false });

    const { status = "completed", from, to } = req.query;
    const filter = { templateId: template._id, status };
    if (from)
      filter.completedAt = { ...filter.completedAt, $gte: new Date(from) };
    if (to) filter.completedAt = { ...filter.completedAt, $lte: new Date(to) };

    const responses = await SurveyResponse.find(filter).lean();
    const total = responses.length;

    const questions = (template.questions || [])
      .filter((q) => q.isActive !== false)
      .sort((a, b) => a.order - b.order);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Survey Analytics";
    workbook.created = new Date();

    // ── Sheet 1: خلاصه کلی ───────────────────────────────
    const summarySheet = workbook.addWorksheet("خلاصه کلی", {
      views: [{ rightToLeft: true }],
    });
    summarySheet.columns = [
      { header: "شاخص", key: "metric", width: 35 },
      { header: "مقدار", key: "value", width: 20 },
    ];
    styleHeader(summarySheet.getRow(1), "FF6366F1");

    summarySheet.addRows([
      { metric: "عنوان پرسشنامه", value: template.title },
      { metric: "سازمان", value: template.organization || "—" },
      { metric: "کل پاسخ‌های تکمیل‌شده", value: total },
      { metric: "تعداد سؤالات", value: questions.length },
      {
        metric: "تاریخ تولید گزارش",
        value: new Date().toLocaleDateString("fa-IR"),
      },
    ]);

    // ── Sheet 2: آمار سؤالات ─────────────────────────────
    const qSheet = workbook.addWorksheet("آمار سؤالات", {
      views: [{ rightToLeft: true }],
    });
    qSheet.columns = [
      { header: "کد", key: "code", width: 12 },
      { header: "مرحله", key: "stage", width: 20 },
      { header: "متن سؤال", key: "text", width: 60 },
      { header: "نوع", key: "type", width: 14 },
      { header: "پاسخ داده", key: "answered", width: 12 },
      { header: "بی‌پاسخ", key: "skipped", width: 12 },
      { header: "نرخ پاسخ %", key: "answerRate", width: 14 },
      { header: "میانگین", key: "mean", width: 12 },
      { header: "انحراف معیار", key: "stdDev", width: 14 },
    ];
    styleHeader(qSheet.getRow(1), "FF8B5CF6");

    const stageLabel = {};
    (template.stages || []).forEach((s) => {
      stageLabel[s.key] = s.label;
    });

    questions.forEach((q) => {
      const stats = calcQuestionStats(q, responses, template);
      qSheet.addRow({
        code: q.code,
        stage: stageLabel[q.stageKey] || q.stageKey,
        text: q.text,
        type: q.responseType,
        answered: stats.answered,
        skipped: stats.skipped,
        answerRate: stats.answerRate,
        mean: stats.mean ?? "—",
        stdDev: stats.stdDev ?? "—",
      });
    });

    // ── Sheet 3: توزیع پاسخ‌ها ───────────────────────────
    const distSheet = workbook.addWorksheet("توزیع پاسخ‌ها", {
      views: [{ rightToLeft: true }],
    });
    distSheet.columns = [
      { header: "کد سؤال", key: "code", width: 12 },
      { header: "متن سؤال", key: "text", width: 50 },
      { header: "گزینه", key: "option", width: 30 },
      { header: "تعداد", key: "count", width: 10 },
      { header: "درصد از کل %", key: "percentTotal", width: 16 },
      { header: "درصد از پاسخ‌ها %", key: "percentAnswered", width: 20 },
    ];
    styleHeader(distSheet.getRow(1), "FF10B981");

    questions.forEach((q) => {
      const stats = calcQuestionStats(q, responses, template);
      stats.distribution.forEach((d) => {
        distSheet.addRow({
          code: q.code,
          text: q.text,
          option: d.label,
          count: d.count,
          percentTotal: d.percent,
          percentAnswered: d.percentOfAnswered,
        });
      });
    });

    // ── Sheet 4: آمار MTM ─────────────────────────────────
    if (template.hasMTM && template.mtmQuestions?.length) {
      const mtmSheet = workbook.addWorksheet("آمار MTM", {
        views: [{ rightToLeft: true }],
      });
      mtmSheet.columns = [
        { header: "کد", key: "code", width: 14 },
        { header: "متن سؤال", key: "text", width: 50 },
        { header: "لحظه انتخاب‌شده", key: "moment", width: 40 },
        { header: "تعداد", key: "count", width: 10 },
        { header: "درصد از کل %", key: "percent", width: 16 },
        { header: "میانگین تأثیر", key: "meanImpact", width: 14 },
      ];
      styleHeader(mtmSheet.getRow(1), "FFF59E0B");

      const mtmQs = (template.mtmQuestions || []).filter(
        (q) => q.isActive !== false,
      );
      mtmQs.forEach((m) => {
        const stats = calcMTMStats(m, responses);
        stats.momentDistribution.forEach((d) => {
          mtmSheet.addRow({
            code: m.code,
            text: m.questionText,
            moment: d.label,
            count: d.count,
            percent: d.percent,
            meanImpact: stats.meanImpact ?? "—",
          });
        });
      });
    }

    // ── Sheet 5: آمار دموگرافیک ──────────────────────────
    const demoSheet = workbook.addWorksheet("اطلاعات فردی", {
      views: [{ rightToLeft: true }],
    });
    demoSheet.columns = [
      { header: "فیلد", key: "field", width: 20 },
      { header: "گزینه", key: "option", width: 30 },
      { header: "تعداد", key: "count", width: 10 },
      { header: "درصد %", key: "percent", width: 12 },
    ];
    styleHeader(demoSheet.getRow(1), "FF06B6D4");

    const demoFields = (template.demographics || []).filter(
      (d) => d.isActive !== false,
    );
    demoFields.forEach((d) => {
      const stats = calcDemographicStats(d, responses);
      stats.distribution.forEach((item) => {
        demoSheet.addRow({
          field: d.label,
          option: item.label,
          count: item.count,
          percent: item.percent,
        });
      });
    });

    // ── ارسال ─────────────────────────────────────────────
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `analytics-${template.slug}-${Date.now()}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err) {
    console.error("[Analytics Excel]", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

function styleHeader(row, colorArgb) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: colorArgb },
  };
  row.alignment = { vertical: "middle", horizontal: "center" };
  row.height = 28;
}
