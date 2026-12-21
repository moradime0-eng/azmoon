"use strict";

const mongoose = require("mongoose"); // BUG-009 FIX
const path = require("path");
const XLSX = require("xlsx");

// ════════════════════════════════════════════
//  Header Maps
// ════════════════════════════════════════════
const participantHeaderMap = {
  "نام و نام خانوادگی": "fullName",
  "شماره موبایل": "phoneNumber",
  "کد ملی": "nationalCode",
  fullName: "fullName",
  phoneNumber: "phoneNumber",
  nationalCode: "nationalCode",
};

const questionHeaderMap = {
  "متن سوال": "questionText",
  "نوع سوال": "questionType",
  "گزینه ۱": "option1",
  "گزینه ۲": "option2",
  "گزینه ۳": "option3",
  "گزینه ۴": "option4",
  "گزینه 1": "option1",
  "گزینه 2": "option2",
  "گزینه 3": "option3",
  "گزینه 4": "option4",
  "شماره پاسخ صحیح": "correctOption",
  "پاسخ عددی": "correctAnswer",
  تلرانس: "tolerance",
  واحد: "unit",
  بارم: "weight",
  ترتیب: "order",
  "راهنمای تصحیح": "answerGuide",
  questionText: "questionText",
  questionType: "questionType",
  option1: "option1",
  option2: "option2",
  option3: "option3",
  option4: "option4",
  correctOption: "correctOption",
  correctAnswer: "correctAnswer",
  tolerance: "tolerance",
  unit: "unit",
  weight: "weight",
  order: "order",
  answerGuide: "answerGuide",
};

const testBankQuestionHeaderMap = {
  "متن سوال": "questionText",
  "نوع سوال": "questionType",
  "گزینه ۱": "option1",
  "گزینه ۲": "option2",
  "گزینه ۳": "option3",
  "گزینه ۴": "option4",
  "گزینه 1": "option1",
  "گزینه 2": "option2",
  "گزینه 3": "option3",
  "گزینه 4": "option4",
  واحد: "unit",
  تلرانس: "tolerance",
  بارم: "weight",
  ترتیب: "order",
  questionText: "questionText",
  questionType: "questionType",
  option1: "option1",
  option2: "option2",
  option3: "option3",
  option4: "option4",
  unit: "unit",
  tolerance: "tolerance",
  weight: "weight",
  order: "order",
};

// ════════════════════════════════════════════
//  Helpers
// ════════════════════════════════════════════
function fixPhone(phone) {
  let cleaned = String(phone)
    .trim()
    .replace(/[^0-9]/g, "");
  if (cleaned.length === 10 && cleaned.startsWith("9")) cleaned = "0" + cleaned;
  if (cleaned.startsWith("98") && cleaned.length === 12)
    cleaned = "0" + cleaned.substring(2);
  return cleaned;
}

function fixNationalCode(code) {
  let cleaned = String(code)
    .trim()
    .replace(/[^0-9]/g, "");
  while (cleaned.length < 10) cleaned = "0" + cleaned;
  return cleaned;
}

function normalizeQuestionType(value) {
  const raw = String(value || "")
    .toLowerCase()
    .trim();
  if (raw === "test" || raw === "تستی") return "test";
  if (raw === "descriptive" || raw === "تشریحی") return "descriptive";
  if (raw === "numerical" || raw === "عددی" || raw === "تشریحی عددی")
    return "numerical";
  return null;
}

function parseWeight(value) {
  const num = parseFloat(String(value ?? "").replace(",", "."));
  return !isNaN(num) && num >= 0 ? num : 1;
}

function parseOrder(value, fallback = 0) {
  const num = parseInt(value, 10);
  return !isNaN(num) && num >= 0 ? num : fallback;
}

function parseTolerance(value, fallback = 0) {
  const num = parseFloat(String(value ?? "").replace(",", "."));
  return !isNaN(num) && num >= 0 ? num : fallback;
}

function parseExcel(buffer, headerMap) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawData = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });

  if (!rawData.length) return [];

  return rawData
    .filter((row) => Object.values(row).some((v) => String(v).trim() !== ""))
    .map((row) => {
      const mapped = {};
      Object.keys(row).forEach((key) => {
        const trimmedKey = key.trim();
        const mappedKey = headerMap[trimmedKey];
        if (mappedKey) mapped[mappedKey] = String(row[key]).trim();
      });
      return mapped;
    });
}

// ════════════════════════════════════════════
//  Parse Participants
// ════════════════════════════════════════════
function parseParticipants(buffer) {
  const rows = parseExcel(buffer, participantHeaderMap);
  return rows
    .filter((r) => r.fullName && r.phoneNumber && r.nationalCode)
    .map((r) => ({
      fullName: r.fullName,
      phoneNumber: fixPhone(r.phoneNumber),
      nationalCode: fixNationalCode(r.nationalCode),
    }));
}

// ════════════════════════════════════════════
//  Parse Questions (with answer key)
// ════════════════════════════════════════════
function parseQuestions(buffer) {
  const rows = parseExcel(buffer, questionHeaderMap);

  return rows
    .filter((r) => r.questionText && r.questionType)
    .map((r, index) => {
      const questionType = normalizeQuestionType(r.questionType) || "test";

      const question = {
        questionText: r.questionText,
        questionType,
        weight: parseWeight(r.weight),
        order: parseOrder(r.order, index),
        answerGuide: r.answerGuide || "",
      };

      if (questionType === "test") {
        const correctIndex = parseInt(r.correctOption, 10) - 1;
        const options = [];
        ["option1", "option2", "option3", "option4"].forEach((key, i) => {
          const text = String(r[key] || "").trim();
          if (text) options.push({ text, isCorrect: i === correctIndex });
        });
        question.options = options;
      } else if (questionType === "numerical") {
        question.options = [];
        const num = parseFloat(r.correctAnswer);
        question.correctAnswer = isNaN(num) ? null : num;
        question.tolerance = parseTolerance(r.tolerance);
        question.unit = String(r.unit || "").trim();
      } else {
        question.options = [];
      }

      return question;
    });
}

// ════════════════════════════════════════════
//  Parse Test Bank Questions (no answer key)
// ════════════════════════════════════════════
function parseTestBankQuestions(buffer) {
  const rows = parseExcel(buffer, testBankQuestionHeaderMap);

  return rows
    .map((r, index) => {
      const questionText = String(r.questionText || "").trim();
      if (!questionText) return null;
      if (questionText.startsWith("---")) return null;
      if (questionText.startsWith("⚠️")) return null;
      if (questionText.startsWith("🔴")) return null;

      const questionType = normalizeQuestionType(r.questionType);
      if (!questionType) return null;

      const question = {
        questionText,
        questionType,
        weight: parseWeight(r.weight),
        order: parseOrder(r.order, index),
        options: [],
      };

      if (questionType === "test") {
        const optionTexts = ["option1", "option2", "option3", "option4"]
          .map((key) => String(r[key] || "").trim())
          .filter(Boolean);
        if (optionTexts.length < 2) return null;
        question.options = optionTexts.map((text) => ({ text }));
      }

      if (questionType === "numerical") {
        const unit = String(r.unit || "").trim();
        if (unit) question.unit = unit;
        const tol = parseTolerance(r.tolerance);
        if (tol !== undefined) question.numericalTolerance = tol;
      }

      return question;
    })
    .filter(Boolean);
}

const datasetAnswerHeaderMap = {
  "عنوان دیتاست": "datasetTitle",
  توضیحات: "datasetDescription",
  "شماره گزینه": "selectedOption", // For test questions
  "پاسخ عددی": "numericalAnswer", // For numerical questions
  تلرانس: "tolerance",
};

function parseDatasetAnswers(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawData = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });

  if (!rawData.length)
    return { datasetTitle: "", datasetDescription: "", answers: [] };

  const metaRow = rawData[0];
  const datasetTitle = metaRow["عنوان دیتاست"] || metaRow.datasetTitle || "";
  const datasetDescription =
    metaRow["توضیحات"] || metaRow.datasetDescription || "";

  const answers = [];
  for (let i = 1; i < rawData.length; i++) {
    const row = rawData[i];
    const questionId = String(row.questionId || row["شناسه سوال"] || "").trim();
    const questionText = String(
      row.questionText || row["متن سوال"] || "",
    ).trim();
    const questionType =
      normalizeQuestionType(row.questionType || row["نوع سوال"]) || "test";

    if (!questionId && !questionText) continue;

    const answer = {
      questionId: questionId ? new mongoose.Types.ObjectId(questionId) : null,
      questionText,
      questionType,
      selectedOption: null,
      numericalAnswer: null,
      tolerance: 0,
    };

    if (questionType === "test") {
      const opt = parseInt(row["شماره گزینه"] || row.selectedOption, 10);
      if (!isNaN(opt) && opt > 0) answer.selectedOption = opt - 1; // Convert to 0-based
    } else if (questionType === "numerical") {
      const num = parseFloat(row["پاسخ عددی"] || row.numericalAnswer);
      if (!isNaN(num)) answer.numericalAnswer = num;
      answer.tolerance = parseTolerance(row["تلرانس"] || row.tolerance);
    }

    answers.push(answer);
  }

  return { datasetTitle, datasetDescription, answers };
}

module.exports = {
  parseParticipants,
  parseQuestions,
  parseTestBankQuestions,
  parseDatasetAnswers,
  fixPhone,
  fixNationalCode,
};
