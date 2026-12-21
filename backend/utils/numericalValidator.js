"use strict";

const MathVerifier = require("./mathVerificationEngine");

const {
  normalizeNumber,
  areEquivalent,
  computeExpectedAnswer: extractExpectedAnswerFull,
  verify,
  verifyAndCorrect,
  MATH_CONSTANTS,
} = MathVerifier;

/**
 * @deprecated Use mathVerificationEngine.normalizeNumber instead
 */
function normalizeNumberLegacy(value) {
  return normalizeNumber(value);
}

/**
 * @deprecated Use mathVerificationEngine.areEquivalent instead
 */
function compareWithTolerance(expected, actual, tolerance = 0) {
  return areEquivalent(expected, actual, tolerance);
}

/**
 * @deprecated Use mathVerificationEngine.areEquivalent instead
 */
function areEquivalentLegacy(expectedStr, actualStr, tolerance = 0) {
  const exp = normalizeNumber(expectedStr);
  const act = normalizeNumber(actualStr);
  if (exp === null || act === null) return false;
  return areEquivalent(exp, act, tolerance);
}

/**
 * @deprecated Use mathVerificationEngine.verify instead
 */
function validateNumericalAnswer({ expected, actual, tolerance = 0 }) {
  const expectedNum = normalizeNumber(expected);
  const actualNum = normalizeNumber(actual);

  if (expectedNum === null) {
    return {
      valid: false,
      error: "Expected not a valid number",
      expected: null,
      actual: actualNum,
      diff: null,
    };
  }
  if (actualNum === null) {
    return {
      valid: false,
      error: "Actual not a valid number",
      expected: expectedNum,
      actual: null,
      diff: null,
    };
  }

  const diff = Math.abs(expectedNum - actualNum);
  return {
    valid: diff <= tolerance,
    expected: expectedNum,
    actual: actualNum,
    diff,
  };
}

/**
 * @deprecated Use mathVerificationEngine.computeExpectedAnswer instead
 */
function extractExpectedAnswer(questionText) {
  const { computed } = extractExpectedAnswerFull(questionText);
  return computed;
}

function validateDatasetAnswers(questions, answers) {
  const errors = [];
  const warnings = [];

  const questionMap = new Map();
  for (const q of questions || []) {
    questionMap.set(String(q._id), q);
  }

  for (const answer of answers || []) {
    if (answer.questionType !== "numerical") continue;
    if (
      answer.numericalAnswer === null ||
      answer.numericalAnswer === undefined
    ) {
      errors.push(`Question ${answer.questionId}: Missing numerical answer`);
      continue;
    }

    const question = questionMap.get(String(answer.questionId));
    if (!question) {
      warnings.push(`Question ${answer.questionId}: Question not found`);
      continue;
    }

    const tolerance = answer.tolerance ?? answer.numericalTolerance ?? 0;
    const result = MathVerifier.verify(
      question.questionText,
      answer.numericalAnswer,
      tolerance,
    );

    if (!result.valid) {
      errors.push(`Question ${answer.questionId}: ${result.reason}`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function generateAlternativeRepresentations(value, count = 4) {
  if (!Number.isFinite(value)) return [String(value)];
  const representations = new Set();
  representations.add(String(value));
  for (let i = 1; i <= 10; i++) representations.add(value.toFixed(i));
  representations.add(value.toExponential(2));
  representations.add(value.toExponential(4));
  const persian = String(value).replace(/[0-9]/g, (d) => {
    const m = {
      0: "۰",
      1: "۱",
      2: "۲",
      3: "۳",
      4: "۴",
      5: "۵",
      6: "۶",
      7: "۷",
      8: "۸",
      9: "۹",
    };
    return m[d] || d;
  });
  representations.add(persian);
  representations.add(value.toFixed(2));
  representations.add(value.toFixed(5));
  return Array.from(representations).slice(0, count);
}

module.exports = {
  normalizeNumber: normalizeNumberLegacy,
  compareWithTolerance,
  areEquivalent: areEquivalentLegacy,
  validateNumericalAnswer,
  extractExpectedAnswer,
  validateDatasetAnswers,
  generateAlternativeRepresentations,
  PERSIAN_DIGITS: {
    "۰": "0",
    "۱": "1",
    "۲": "2",
    "۳": "3",
    "۴": "4",
    "۵": "5",
    "۶": "6",
    "۷": "7",
    "۸": "8",
    "۹": "9",
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
  },
};
