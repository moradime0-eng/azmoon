'use strict';

const mongoose = require('mongoose');
const Dataset = require('../models/Dataset');


function normalizeText(text) {
  if (!text) return '';
  return String(text)
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // حذف کاراکترهای مخفی و Zero-width
    .replace(/ي/g, 'ی')                   // تبدیل ی عربی به فارسی
    .replace(/ك/g, 'ک')                   // تبدیل ک عربی به فارسی
    .replace(/\s+/g, ' ')                  // یکپارچه‌سازی فاصله‌ها
    .trim();
}

/**
 * تصحیح دقیق و هوشمند پاسخ‌های شرکت‌کننده
 *
 * @param {Object}      test      
 * @param {Array}       answers   
 * @param {string|Object|null} datasetId 
 * @returns {Promise<{ gradedAnswers, correctAnswers, totalScore, percentage, maxScore }>}
 */
async function gradeAnswers(test, answers, datasetId) {

  // استخراج رشته تمیز شناسه دیتاست
  const cleanDatasetId = datasetId && typeof datasetId === 'object'
    ? (datasetId._id || datasetId.id)
    : datasetId;

  let dataset = null;
  
  // نقشه‌های نگاشت پیشرفته برای خنثی کردن باگ تغییر شناسه دیتابیس
  const datasetQuestionsMap = new Map();     // بر اساس شناسه سوال
  const datasetQuestionsTextMap = new Map(); // بر اساس متن سوال
  const datasetQuestionsOrderMap = new Map(); // بر اساس ترتیب سوال
  
  const datasetAnswerMap = new Map();        // بر اساس شناسه سوال (Legacy)
  const datasetAnswerTextMap = new Map();    // بر اساس متن سوال (Legacy)
  
  let hasModernQuestions = false;

  if (cleanDatasetId && mongoose.Types.ObjectId.isValid(String(cleanDatasetId))) {
    try {
      const DatasetQuestion = mongoose.models.DatasetQuestion || mongoose.model('DatasetQuestion');
      const dqs = await DatasetQuestion.find({ datasetId: cleanDatasetId }).lean();
      
      if (dqs && dqs.length > 0) {
        hasModernQuestions = true;
        for (const dq of dqs) {
          if (dq.questionId) {
            datasetQuestionsMap.set(String(dq.questionId), dq);
          }
          if (dq.questionText) {
            datasetQuestionsTextMap.set(normalizeText(dq.questionText), dq);
          }
          if (dq.order !== undefined && dq.order !== null) {
            datasetQuestionsOrderMap.set(Number(dq.order), dq);
          }
        }
      } else {
        dataset = await Dataset.findById(cleanDatasetId).select('+answers').lean();
        if (dataset && Array.isArray(dataset.answers)) {
          for (const a of dataset.answers) {
            if (a.questionId) {
              datasetAnswerMap.set(String(a.questionId), a);
            }
            if (a.questionText) {
              datasetAnswerTextMap.set(normalizeText(a.questionText), a);
            }
          }
        }
      }
    } catch (err) {
      console.error('gradeAnswers: error loading dataset answers:', err.message);
    }
  }

  const questionMap = new Map();
  for (const q of (test.questions || [])) {
    questionMap.set(String(q._id), q);
  }

  const gradedAnswers = [];
  let correctAnswers = 0;
  let totalScore = 0;

  for (const answer of answers) {
    const question = questionMap.get(String(answer.questionId));

    if (!question) {
      gradedAnswers.push({ ...answer });
      continue;
    }

    const weight = Number(question.weight) || 1;
    const graded = { ...answer };
    const normalizedQText = normalizeText(question.questionText);
    const qOrder = question.order !== undefined ? Number(question.order) : null;

    // ── ۱. سوالات تستی (Multiple Choice) ───────────────────────────────
    if (answer.questionType === 'test') {
      if (
        answer.selectedOptionIndex === null ||
        answer.selectedOptionIndex === undefined
      ) {
        graded.isCorrect = false;

      } else {
        let correctOptionIndex = null;
        let hasDatasetAnswer = false;

        if (cleanDatasetId) {
          if (hasModernQuestions) {
            // جستجوی هوشمند در ساختار جدید بر اساس شناسه، متن یا ترتیب سوال
            let dq = datasetQuestionsMap.get(String(answer.questionId));
            if (!dq && normalizedQText) dq = datasetQuestionsTextMap.get(normalizedQText);
            if (!dq && qOrder !== null) dq = datasetQuestionsOrderMap.get(qOrder);

            if (dq && dq.selectedOption !== null && dq.selectedOption !== undefined) {
              correctOptionIndex = Number(dq.selectedOption);
              hasDatasetAnswer = true;
            }
          } else {
            // جستجوی هوشمند در ساختار سنتی بر اساس شناسه یا متن سوال
            let da = datasetAnswerMap.get(String(answer.questionId));
            if (!da && normalizedQText) da = datasetAnswerTextMap.get(normalizedQText);

            if (da && da.selectedOption !== null && da.selectedOption !== undefined) {
              correctOptionIndex = Number(da.selectedOption);
              hasDatasetAnswer = true;
            }
          }
        }

        // فال‌بک: اگر در دیتاست جوابی نبود، گزینه‌های پیش‌فرض آزمون را چک کن
        if (!hasDatasetAnswer) {
          const correctIdx = question.options.findIndex((o) => o.isCorrect === true || String(o.isCorrect) === 'true');
          if (correctIdx !== -1) {
            correctOptionIndex = correctIdx;
          }
        }

        graded.isCorrect =
          correctOptionIndex !== null && correctOptionIndex !== undefined
            ? Number(answer.selectedOptionIndex) === correctOptionIndex
            : false;
      }

      if (graded.isCorrect) {
        correctAnswers++;
        totalScore += weight;
      }
    }

    // ── ۲. سوالات عددی (Numerical) ─────────────────────────────────────
    else if (answer.questionType === 'numerical') {
      if (
        answer.numericalAnswer === null ||
        answer.numericalAnswer === undefined
      ) {
        graded.numericalIsCorrect = false;
        graded.isCorrect = false;

      } else {
        let expected = null;
        let tolerance = 0;
        let hasNumericalKey = false;

        if (cleanDatasetId) {
          if (hasModernQuestions) {
            let dq = datasetQuestionsMap.get(String(answer.questionId));
            if (!dq && normalizedQText) dq = datasetQuestionsTextMap.get(normalizedQText);
            if (!dq && qOrder !== null) dq = datasetQuestionsOrderMap.get(qOrder);

            if (dq && dq.numericalAnswer !== null && dq.numericalAnswer !== undefined) {
              expected = Number(dq.numericalAnswer);
              tolerance = Number(dq.tolerance || 0);
              hasNumericalKey = true;
            }
          } else {
            let da = datasetAnswerMap.get(String(answer.questionId));
            if (!da && normalizedQText) da = datasetAnswerTextMap.get(normalizedQText);

            if (da && da.numericalAnswer !== null && da.numericalAnswer !== undefined) {
              expected = Number(da.numericalAnswer);
              tolerance = Number(da.tolerance || 0);
              hasNumericalKey = true;
            }
          }
        }

        // فال‌بک عددی: اگر در دیتاست کلیدی نبود، فیلد correctAnswer سوال اصلی را چک کن
        if (!hasNumericalKey) {
          if (question.correctAnswer !== null && question.correctAnswer !== undefined) {
            expected = Number(question.correctAnswer);
            tolerance = Number(question.numericalTolerance || 0);
            hasNumericalKey = true;
          }
        }

        if (hasNumericalKey) {
          const userVal = Number(answer.numericalAnswer);
          const correct = Math.abs(userVal - expected) <= tolerance;
          graded.numericalIsCorrect = correct;
          graded.isCorrect = correct;
        } else {
          graded.numericalIsCorrect = false;
          graded.isCorrect = false;
        }
      }

      if (graded.isCorrect) {
        correctAnswers++;
        totalScore += weight;
      }
    }

    // ── ۳. سوالات تشریحی (Descriptive) ───────────────────────────────
    else if (answer.questionType === 'descriptive') {
      graded.isCorrect = null;
      graded.descriptiveScore = null;
      graded.isGraded = false;
    }

    gradedAnswers.push(graded);
  }

  const maxScore = (test.questions || []).reduce(
    (sum, q) => sum + (Number(q.weight) || 1),
    0
  );

  const percentage = maxScore > 0
    ? Math.round((totalScore / maxScore) * 100 * 10) / 10
    : 0;

  return {
    gradedAnswers,
    correctAnswers,
    totalScore: Math.round(totalScore * 100) / 100,
    percentage,
    maxScore,
  };
}

module.exports = { gradeAnswers };