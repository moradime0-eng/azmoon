"use strict";

const ExcelJS = require("exceljs");
const SurveyResponse = require("../models/SurveyResponse");

// ═══════════════════════════════════════════════════════════
// Label Maps (Persian labels for enum values)
// ═══════════════════════════════════════════════════════════

const DEMOGRAPHIC_LABELS = {
  gender: {
    male: "مرد",
    female: "زن",
  },
  education: {
    below_diploma: "زیر دیپلم",
    diploma: "دیپلم",
    associate: "کاردانی",
    bachelor: "کارشناسی",
    master: "کارشناسی ارشد",
    phd: "دکتری",
  },
  ageGroup: {
    under30: "زیر ۳۰ سال",
    "30-35": "۳۰ تا ۳۵",
    "36-40": "۳۶ تا ۴۰",
    "41-45": "۴۱ تا ۴۵",
    "46-50": "۴۶ تا ۵۰",
    "51-55": "۵۱ تا ۵۵",
    "56-60": "۵۶ تا ۶۰",
    "61-65": "۶۱ تا ۶۵",
  },
  department: {
    production: "تولید و عملیات",
    development: "توسعه",
    technical_maintenance: "فنی و نگهداری",
    engineering: "مهندسی",
    lab_qc: "آزمایشگاه و کنترل کیفیت",
    hse: "HSE",
    hr_admin: "منابع انسانی و اداری",
    finance: "مالی",
    procurement: "بازرگانی/خرید",
    it: "فناوری اطلاعات",
    security: "حراست",
    other: "سایر",
  },
  orgLevel: {
    ceo: "مدیرعامل",
    senior_manager: "مدیر ارشد",
    middle_manager: "مدیران میانی",
    head: "روسا",
    supervisor: "سرپرست",
    senior_expert: "کارشناس مسئول",
    expert: "کارشناس",
    technician: "تکنسین",
    operator: "اپراتور",
  },
  tenure: {
    less_than_5: "کمتر از ۵ سال",
    "5-10": "۵ تا ۱۰ سال",
    "10-15": "۱۰ تا ۱۵ سال",
    "15-20": "۱۵ تا ۲۰ سال",
    "20-25": "۲۰ تا ۲۵ سال",
    "25-30": "۲۵ تا ۳۰ سال",
    more_than_30: "بیشتر از ۳۰ سال",
  },
  location: {
    site: "سایت",
    headquarters: "ستاد",
  },
  shiftType: {
    fixed_day: "ثابت روزکار",
    shift: "شیفت",
    rotational: "نوبت کار",
    other: "سایر",
  },
  contractType: {
    permanent: "رسمی",
    direct_contract: "قرارداد مستقیم",
    contractor: "پیمانکاری",
  },
};

const LIKERT_LABELS = {
  1: "کاملاً مخالفم",
  2: "مخالفم",
  3: "نه مخالفم و نه موافق",
  4: "موافقم",
  5: "کاملاً موافقم",
  0: "تجربه نکرده‌ام",
};

const IMPACT_LABELS = {
  1: "بسیار کم",
  2: "کم",
  3: "متوسط",
  4: "زیاد",
  5: "بسیار زیاد",
};

const STATUS_LABELS = {
  not_started: "شروع نشده",
  in_progress: "در حال انجام",
  paused: "متوقف شده",
  completed: "تکمیل شده",
};

// ═══════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════

function getLabel(map, key) {
  if (key === null || key === undefined || key === "") return "";
  return map[key] !== undefined ? map[key] : key;
}

function formatDate(date) {
  if (!date) return "";
  try {
    return new Date(date).toLocaleString("fa-IR", {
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

function formatDurationMinutes(seconds) {
  if (!seconds || seconds < 0) return "";
  return Math.round(seconds / 60);
}

// ═══════════════════════════════════════════════════════════
// Build all 134 question column keys
// ═══════════════════════════════════════════════════════════

function generateQuestionIds() {
  const ids = [];
  for (let i = 1; i <= 134; i++) {
    ids.push(`Q${String(i).padStart(3, "0")}`);
  }
  return ids;
}

function generateMTMIds() {
  const ids = [];
  for (let i = 1; i <= 10; i++) {
    ids.push(`MTM-${String(i).padStart(2, "0")}`);
  }
  return ids;
}

// ═══════════════════════════════════════════════════════════
// MAIN EXPORT: Build workbook with 2 sheets
// ═══════════════════════════════════════════════════════════

async function buildWorkbook(filter = {}) {
  const responses = await SurveyResponse.find(filter)
    .sort({ createdAt: -1 })
    .lean();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Employee Experience Survey";
  workbook.created = new Date();

  // ── Sheet 1: All Responses (Raw Data) ─────────────────
  const dataSheet = workbook.addWorksheet("پاسخ‌های خام", {
    views: [{ rightToLeft: true }],
  });

  const questionIds = generateQuestionIds();
  const mtmIds = generateMTMIds();

  // Build column definitions
  const columns = [
    { header: "شناسه جلسه", key: "sessionToken", width: 20 },
    { header: "وضعیت", key: "status", width: 15 },
    { header: "شروع در", key: "startedAt", width: 20 },
    { header: "تکمیل در", key: "completedAt", width: 20 },
    { header: "مدت (دقیقه)", key: "durationMin", width: 12 },
    { header: "تعداد از سرگیری", key: "resumeCount", width: 15 },

    // Demographics
    { header: "جنسیت", key: "gender", width: 12 },
    { header: "تحصیلات", key: "education", width: 18 },
    { header: "گروه سنی", key: "ageGroup", width: 15 },
    { header: "حوزه فعالیت", key: "department", width: 22 },
    { header: "سطح سازمانی", key: "orgLevel", width: 18 },
    { header: "سابقه خدمت", key: "tenure", width: 18 },
    { header: "محل خدمت", key: "location", width: 12 },
    { header: "شیفت کاری", key: "shiftType", width: 15 },
    { header: "نوع همکاری", key: "contractType", width: 18 },
  ];

  // Add 134 main question columns
  questionIds.forEach((qid) => {
    columns.push({ header: qid, key: qid, width: 8 });
  });

  // Add MTM columns (Moment + Impact for each)
  mtmIds.forEach((mid) => {
    columns.push({ header: `${mid}_Moment`, key: `${mid}_moment`, width: 15 });
    columns.push({ header: `${mid}_Impact`, key: `${mid}_impact`, width: 12 });
  });

  dataSheet.columns = columns;

  // Style header row
  const headerRow = dataSheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF6366F1" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };
  headerRow.height = 28;

  // Add data rows
  responses.forEach((resp) => {
    const row = {
      sessionToken: resp.sessionToken || "",
      status: getLabel(STATUS_LABELS, resp.status),
      startedAt: formatDate(resp.startedAt),
      completedAt: formatDate(resp.completedAt),
      durationMin: formatDurationMinutes(resp.metadata?.totalTimeSeconds),
      resumeCount: resp.metadata?.resumeCount || 0,

      gender: getLabel(DEMOGRAPHIC_LABELS.gender, resp.demographics?.gender),
      education: getLabel(
        DEMOGRAPHIC_LABELS.education,
        resp.demographics?.education,
      ),
      ageGroup: getLabel(
        DEMOGRAPHIC_LABELS.ageGroup,
        resp.demographics?.ageGroup,
      ),
      department: getLabel(
        DEMOGRAPHIC_LABELS.department,
        resp.demographics?.department,
      ),
      orgLevel: getLabel(
        DEMOGRAPHIC_LABELS.orgLevel,
        resp.demographics?.orgLevel,
      ),
      tenure: getLabel(DEMOGRAPHIC_LABELS.tenure, resp.demographics?.tenure),
      location: getLabel(
        DEMOGRAPHIC_LABELS.location,
        resp.demographics?.location,
      ),
      shiftType: getLabel(
        DEMOGRAPHIC_LABELS.shiftType,
        resp.demographics?.shiftType,
      ),
      contractType: getLabel(
        DEMOGRAPHIC_LABELS.contractType,
        resp.demographics?.contractType,
      ),
    };

    // Fill main question responses
    const mainResp = resp.mainResponses || {};
    // Handle both Map and plain object
    const mainRespObj =
      mainResp instanceof Map ? Object.fromEntries(mainResp) : mainResp;

    questionIds.forEach((qid) => {
      const value = mainRespObj[qid];
      row[qid] = value !== undefined && value !== null ? value : "";
    });

    // Fill MTM responses
    const mtmMap = {};
    (resp.mtmResponses || []).forEach((m) => {
      mtmMap[m.questionId] = m;
    });

    mtmIds.forEach((mid) => {
      const mtm = mtmMap[mid];
      if (mtm) {
        row[`${mid}_moment`] = mtm.selectedMoment || "";
        row[`${mid}_impact`] =
          mtm.impactLevel !== null && mtm.impactLevel !== undefined
            ? mtm.impactLevel
            : "NA";
      } else {
        row[`${mid}_moment`] = "";
        row[`${mid}_impact`] = "";
      }
    });

    dataSheet.addRow(row);
  });

  // Freeze header row
  dataSheet.views = [{ state: "frozen", ySplit: 1, rightToLeft: true }];

  // ── Sheet 2: Summary Statistics ───────────────────────
  const statsSheet = workbook.addWorksheet("خلاصه آماری", {
    views: [{ rightToLeft: true }],
  });

  statsSheet.columns = [
    { header: "شاخص", key: "metric", width: 30 },
    { header: "مقدار", key: "value", width: 20 },
  ];

  const statsHeaderRow = statsSheet.getRow(1);
  statsHeaderRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 12 };
  statsHeaderRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF10B981" },
  };
  statsHeaderRow.alignment = { vertical: "middle", horizontal: "center" };
  statsHeaderRow.height = 28;

  const completed = responses.filter((r) => r.status === "completed").length;
  const inProgress = responses.filter((r) => r.status === "in_progress").length;
  const paused = responses.filter((r) => r.status === "paused").length;

  const completedResponses = responses.filter(
    (r) => r.status === "completed" && r.metadata?.totalTimeSeconds,
  );
  const avgTimeSec =
    completedResponses.length > 0
      ? completedResponses.reduce(
          (sum, r) => sum + r.metadata.totalTimeSeconds,
          0,
        ) / completedResponses.length
      : 0;

  statsSheet.addRow({ metric: "کل پاسخ‌ها", value: responses.length });
  statsSheet.addRow({ metric: "تکمیل شده", value: completed });
  statsSheet.addRow({ metric: "در حال انجام", value: inProgress });
  statsSheet.addRow({ metric: "متوقف شده", value: paused });
  statsSheet.addRow({
    metric: "میانگین زمان (دقیقه)",
    value: Math.round(avgTimeSec / 60),
  });
  statsSheet.addRow({ metric: "", value: "" });

  // Department breakdown
  statsSheet.addRow({ metric: "── تفکیک بر اساس حوزه فعالیت ──", value: "" });
  const deptCount = {};
  responses
    .filter((r) => r.status === "completed" && r.demographics?.department)
    .forEach((r) => {
      const dept = r.demographics.department;
      deptCount[dept] = (deptCount[dept] || 0) + 1;
    });
  Object.entries(deptCount).forEach(([dept, count]) => {
    statsSheet.addRow({
      metric: getLabel(DEMOGRAPHIC_LABELS.department, dept),
      value: count,
    });
  });

  return workbook;
}

// ═══════════════════════════════════════════════════════════
// Exported: Generate Excel Buffer
// ═══════════════════════════════════════════════════════════

async function generateExcel(filter = {}) {
  const workbook = await buildWorkbook(filter);
  const buffer = await workbook.xlsx.writeBuffer();
  return buffer;
}

// ═══════════════════════════════════════════════════════════
// Exported: Generate CSV String (simplified for main responses)
// ═══════════════════════════════════════════════════════════

async function generateCSV(filter = {}) {
  const responses = await SurveyResponse.find(filter)
    .sort({ createdAt: -1 })
    .lean();

  const questionIds = generateQuestionIds();
  const mtmIds = generateMTMIds();

  const headers = [
    "sessionToken",
    "status",
    "startedAt",
    "completedAt",
    "durationMin",
    "gender",
    "education",
    "ageGroup",
    "department",
    "orgLevel",
    "tenure",
    "location",
    "shiftType",
    "contractType",
    ...questionIds,
    ...mtmIds.flatMap((mid) => [`${mid}_moment`, `${mid}_impact`]),
  ];

  const rows = [headers.join(",")];

  responses.forEach((resp) => {
    const mainResp =
      resp.mainResponses instanceof Map
        ? Object.fromEntries(resp.mainResponses)
        : resp.mainResponses || {};

    const mtmMap = {};
    (resp.mtmResponses || []).forEach((m) => {
      mtmMap[m.questionId] = m;
    });

    const row = [
      resp.sessionToken || "",
      resp.status || "",
      resp.startedAt ? new Date(resp.startedAt).toISOString() : "",
      resp.completedAt ? new Date(resp.completedAt).toISOString() : "",
      formatDurationMinutes(resp.metadata?.totalTimeSeconds),
      resp.demographics?.gender || "",
      resp.demographics?.education || "",
      resp.demographics?.ageGroup || "",
      resp.demographics?.department || "",
      resp.demographics?.orgLevel || "",
      resp.demographics?.tenure || "",
      resp.demographics?.location || "",
      resp.demographics?.shiftType || "",
      resp.demographics?.contractType || "",
      ...questionIds.map((qid) => mainResp[qid] ?? ""),
      ...mtmIds.flatMap((mid) => {
        const m = mtmMap[mid];
        return [
          m?.selectedMoment || "",
          m?.impactLevel !== null && m?.impactLevel !== undefined
            ? m.impactLevel
            : "",
        ];
      }),
    ];

    // Escape CSV cells
    const escaped = row.map((cell) => {
      const str = String(cell);
      if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    });

    rows.push(escaped.join(","));
  });

  return "\uFEFF" + rows.join("\n"); // UTF-8 BOM for Excel
}

module.exports = {
  generateExcel,
  generateCSV,
  buildWorkbook,
};
