"use strict";

const TestBank = require("../../../models/TestBank");
const Dataset = require("../../../models/Dataset");
const Test = require("../../../models/Test");
const {
  questionsToExcelBuffer,
  aiQuestionsToDatasetExcelBuffer,
  sendExcelResponse,
} = require("../../../utils/aiExcelGenerator");
const DatasetQuestion = require("../../../models/DatasetQuestion");

/**
 * Export a resource (testbank / dataset / exam) to Excel.
 *
 * @param {object} params
 * @param {string} params.resourceType  'testbank' | 'dataset' | 'exam'
 * @param {string} params.resourceId    MongoDB ObjectId
 * @param {string} [params.format]      'questions' | 'dataset' | 'participants'
 * @returns {Promise<{buffer: Buffer, filename: string, mimeType: string, title: string}>}
 */
async function execute(params) {
  const { resourceType, resourceId, format } = params;

  if (!resourceType || !resourceId) {
    throw new Error("resourceType و resourceId الزامی هستند.");
  }

  switch (resourceType) {
    // ── TestBank → questions Excel ────────────────────────
    case "testbank": {
      const bank = await TestBank.findById(resourceId).lean();
      if (!bank) throw new Error("بانک سوال یافت نشد.");

      if (!bank.questions || bank.questions.length === 0) {
        throw new Error("این بانک سوال هیچ سوالی ندارد.");
      }

      const questions = bank.questions.map((q, i) => ({
        questionText: q.questionText,
        questionType: q.questionType,
        options: q.options || [],
        weight: q.weight || 1,
        order: i,
        answerGuide: q.answerGuide || "",
        correctAnswer: q.correctAnswer ?? null,
        numericalTolerance: q.numericalTolerance ?? 0,
        unit: q.unit || "",
      }));

      const buffer = await questionsToExcelBuffer(questions, {
        topic: bank.title,
        questionType: bank.questionMode || "mixed",
        difficulty: bank.difficulty || "medium",
        language: "fa",
      });

      const filename = `testbank_${bank.title.slice(0, 30).replace(/\s+/g, "_")}.xlsx`;

      return {
        buffer,
        filename,
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        title: bank.title,
        resourceType: "testbank",
        resourceId: String(bank._id),
        questionCount: questions.length,
      };
    }

    // ── Dataset → answer key Excel ────────────────────────
    case "dataset": {
      const ds = await Dataset.findById(resourceId)
        .populate("testBankId")
        .lean();
      if (!ds) throw new Error("دیتاست یافت نشد.");

      const bank = ds.testBankId;
      if (!bank || !bank.questions || bank.questions.length === 0) {
        throw new Error("بانک سوال مرتبط با این دیتاست سوالی ندارد.");
      }

      const dqList = await DatasetQuestion.find({ datasetId: ds._id })
        .sort({ order: 1 })
        .lean();

      const dqMap = new Map(dqList.map((dq) => [String(dq.questionId), dq]));

      const questions = bank.questions.map((q, i) => {
        const answer =
          dqMap.get(String(q._id)) ||
          (ds.answers || []).find(
            (a) => String(a.questionId) === String(q._id),
          );

        return {
          questionText: q.questionText,
          questionType: q.questionType,
          options: (q.options || []).map((opt, oi) => ({
            text: opt.text,
            isCorrect:
              answer?.questionType === "test"
                ? oi === answer.selectedOption
                : opt.isCorrect,
          })),
          weight: q.weight || 1,
          order: i,
          answerGuide: q.answerGuide || "",
          correctAnswer:
            q.questionType === "numerical"
              ? (answer?.numericalAnswerText ??
                (answer?.numericalAnswer !== null &&
                answer?.numericalAnswer !== undefined
                  ? String(answer.numericalAnswer)
                  : null))
              : null,
          numericalTolerance: answer?.tolerance ?? q.numericalTolerance ?? 0,
          unit: q.unit || "",
        };
      });

      const buffer = await aiQuestionsToDatasetExcelBuffer(questions, {
        topic: bank.title,
        datasetTitle: ds.title,
      });

      const filename = `dataset_${ds.title
        .slice(0, 30)
        .replace(/\s+/g, "_")}.xlsx`;

      return {
        buffer,
        filename,
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        title: ds.title,
        resourceType: "dataset",
        resourceId: String(ds._id),
        questionCount: questions.length,
      };
    }
    // ── Exam → questions Excel ────────────────────────────
    case "exam": {
      const exam = await Test.findById(resourceId).lean();
      if (!exam) throw new Error("آزمون یافت نشد.");

      if (!exam.questions || exam.questions.length === 0) {
        throw new Error("این آزمون هیچ سوالی ندارد.");
      }

      const questions = exam.questions.map((q, i) => ({
        questionText: q.questionText,
        questionType: q.questionType,
        options: q.options || [],
        weight: q.weight || 1,
        order: i,
        answerGuide: q.answerGuide || "",
        correctAnswer: q.correctAnswer ?? null,
        numericalTolerance: q.numericalTolerance ?? 0,
        unit: q.unit || "",
      }));

      const buffer = await questionsToExcelBuffer(questions, {
        topic: exam.title,
        questionType: "mixed",
        difficulty: "medium",
        language: "fa",
      });

      const filename = `exam_${exam.title.slice(0, 30).replace(/\s+/g, "_")}.xlsx`;

      return {
        buffer,
        filename,
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        title: exam.title,
        resourceType: "exam",
        resourceId: String(exam._id),
        questionCount: questions.length,
      };
    }

    default:
      throw new Error(`نوع منبع پشتیبانی نمی‌شود: ${resourceType}`);
  }
}

module.exports = { execute };
