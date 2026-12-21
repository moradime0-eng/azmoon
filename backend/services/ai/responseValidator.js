"use strict";

// ════════════════════════════════════════════════════════
// Constants
// ════════════════════════════════════════════════════════

const VALID_QUESTION_TYPES = ["test", "descriptive", "numerical"];
const MAX_QUESTIONS = 100;
const MAX_QUESTION_LENGTH = 5000;
const MAX_OPTION_LENGTH = 1000;

let MathVerifier = null;
try {
  MathVerifier = require("../../utils/mathVerificationEngine");
} catch (e) {
  MathVerifier = null;
}

// ════════════════════════════════════════════════════════
// Type Normalizer
// ════════════════════════════════════════════════════════

function normalizeQuestionType(type) {
  const t = String(type || "").trim().toLowerCase();

  if (
    [
      "numerical",
      "numberical",
      "numeric",
      "numberic",
      "عددی",
      "number",
    ].includes(t)
  ) {
    return "numerical";
  }

  if (
    [
      "test",
      "mcq",
      "multiple-choice",
      "multiple_choice",
      "چهارگزینه‌ای",
      "تستی",
    ].includes(t)
  ) {
    return "test";
  }

  if (
    [
      "descriptive",
      "essay",
      "open",
      "open-ended",
      "open_ended",
      "تشریحی",
    ].includes(t)
  ) {
    return "descriptive";
  }

  return t;
}

// ════════════════════════════════════════════════════════
// JSON extraction helpers
// ════════════════════════════════════════════════════════

function parseAIResponse(raw) {
  if (!raw || typeof raw !== "string") {
    throw new Error("AI response is empty or not a string");
  }

  try {
    return JSON.parse(raw.trim());
  } catch (_) {}

  const cleaned = raw
    .replace(/^\uFEFF/, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch (_) {}

  const extracted = extractFirstJSON(cleaned);
  if (extracted) {
    try {
      return JSON.parse(extracted);
    } catch (_) {}
  }

  const preview = raw.slice(0, 300).replace(/\n/g, "\\n");
  throw new Error(`AI response is not valid JSON. Preview: "${preview}"`);
}

function extractFirstJSON(text) {
  const openers = { "{": "}", "[": "]" };
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((i) => i !== -1);
  if (!starts.length) return null;

  const startIdx = Math.min(...starts);
  const openChar = text[startIdx];
  const closeChar = openers[openChar];

  let depth = 0;
  let inStr = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inStr) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;

    if (ch === openChar) depth++;
    if (ch === closeChar) depth--;

    if (depth === 0) return text.slice(startIdx, i + 1);
  }

  return null;
}

// ════════════════════════════════════════════════════════
// Root normalizer
// ════════════════════════════════════════════════════════

function normalizeRoot(parsed) {
  if (parsed && typeof parsed === "object" && Array.isArray(parsed.questions)) {
    return parsed;
  }
  if (Array.isArray(parsed)) {
    return { questions: parsed };
  }
  if (parsed?.data && Array.isArray(parsed.data.questions)) {
    return { questions: parsed.data.questions };
  }
  if (parsed?.data && Array.isArray(parsed.data)) {
    return { questions: parsed.data };
  }
  if (
    parsed &&
    typeof parsed === "object" &&
    typeof parsed.questionText === "string"
  ) {
    return { questions: [parsed] };
  }
  return parsed;
}

// ════════════════════════════════════════════════════════
// Individual validators
// ════════════════════════════════════════════════════════

function validateMultipleChoiceQuestion(q, index) {
  const errors = [];

  if (!q.questionText?.trim()) {
    errors.push(`Question[${index}]: questionText is required`);
  } else if (q.questionText.length > MAX_QUESTION_LENGTH) {
    errors.push(`Question[${index}]: questionText too long`);
  }

  if (!Array.isArray(q.options) || q.options.length < 2) {
    errors.push(`Question[${index}]: must have at least 2 options`);
  } else {
    const correctCount = q.options.filter((o) => o.isCorrect === true).length;

    if (correctCount !== 1) {
      errors.push(
        `Question[${index}]: exactly 1 option must be correct (found ${correctCount})`,
      );
    }

    q.options.forEach((opt, oi) => {
      if (!opt.text?.trim()) {
        errors.push(`Question[${index}].options[${oi}]: text is required`);
      } else if (opt.text.length > MAX_OPTION_LENGTH) {
        errors.push(`Question[${index}].options[${oi}]: text too long`);
      }

      if (typeof opt.isCorrect !== "boolean") {
        errors.push(
          `Question[${index}].options[${oi}]: isCorrect must be boolean`,
        );
      }
    });
  }

  return errors;
}

function validateDescriptiveQuestion(q, index) {
  const errors = [];
  if (!q.questionText?.trim()) {
    errors.push(`Question[${index}]: questionText is required`);
  }
  return errors;
}

function validateNumericalQuestion(q, index) {
  const errors = [];

  if (!q.questionText?.trim()) {
    errors.push(`Question[${index}]: questionText is required`);
  } else if (q.questionText.length > MAX_QUESTION_LENGTH) {
    errors.push(`Question[${index}]: questionText too long`);
  }

  // correctAnswer on question is not allowed in architecture
  if (q.correctAnswer !== null && q.correctAnswer !== undefined) {
    console.warn(
      `[Validator] Question[${index}] (numerical): AI provided correctAnswer=${q.correctAnswer}. ` +
        `This will be stripped — correctAnswer belongs to Dataset, not Question.`,
    );
  }

  const tol =
    q.numericalTolerance ?? q.numbericalTolerance ?? q.tolerance ?? 0;
  if (!Number.isFinite(Number(tol)) || Number(tol) < 0) {
    errors.push(
      `Question[${index}]: numericalTolerance must be a non-negative number`,
    );
  }

  if (Array.isArray(q.options) && q.options.length > 0) {
    errors.push(
      `Question[${index}]: numerical questions must not have options`,
    );
  }

  return errors;
}

function validateSingleQuestion(q, index) {
  if (!q || typeof q !== "object") {
    return [`Question[${index}]: must be an object`];
  }

  const normalizedType = normalizeQuestionType(q.questionType);

  if (!VALID_QUESTION_TYPES.includes(normalizedType)) {
    return [
      `Question[${index}]: invalid questionType "${q.questionType}". ` +
        `Must be one of: ${VALID_QUESTION_TYPES.join(", ")}`,
    ];
  }

  const nq = { ...q, questionType: normalizedType };
  let errors = [];

  switch (normalizedType) {
    case "test":
      errors = validateMultipleChoiceQuestion(nq, index);
      break;
    case "descriptive":
      errors = validateDescriptiveQuestion(nq, index);
      break;
    case "numerical":
      errors = validateNumericalQuestion(nq, index);
      break;
  }

  if (nq.weight !== undefined) {
    const w = Number(nq.weight);
    if (!Number.isFinite(w) || w <= 0) {
      errors.push(`Question[${index}]: weight must be a positive number`);
    }
  }

  return errors;
}

// ════════════════════════════════════════════════════════
// Sanitizer
// ════════════════════════════════════════════════════════

function sanitizeQuestion(q, index) {
  const normalizedType = normalizeQuestionType(q.questionType);

  const sanitized = {
    questionText: String(q.questionText || "").trim(),
    questionType: normalizedType,
    options: [],
    weight:
      Number.isFinite(Number(q.weight)) && Number(q.weight) > 0
        ? Number(q.weight)
        : 1,
    order: Number.isFinite(Number(q.order)) ? Number(q.order) : index,
    answerGuide: String(q.answerGuide || "").trim(),
  };

  if (normalizedType === "test") {
    sanitized.options = (q.options || []).map((opt) => ({
      text: String(opt.text || "").trim(),
      isCorrect: opt.isCorrect === true,
    }));
  } else if (normalizedType === "numerical") {
    const tol =
      q.numericalTolerance ?? q.numbericalTolerance ?? q.tolerance ?? 0;
    sanitized.numericalTolerance = Math.max(0, Number(tol) || 0);
    sanitized.unit = String(q.unit || "").trim();
    sanitized.options = [];
  } else {
    sanitized.options = [];
  }

  return sanitized;
}

// ════════════════════════════════════════════════════════
// Conceptual numerical detector
// ════════════════════════════════════════════════════════

function looksConceptualNumericalQuestion(text) {
  const t = String(text || "").trim().toLowerCase();

  const conceptualPatterns = [
    /چه نوعی است/,
    /کدام دسته/,
    /در چه بازه/,
    /what type/i,
    /which category/i,
    /which class/i,
    /in what range/i,
    /صحیح است/,
    /کدام یک/,
  ];

  const hasConceptualPhrase = conceptualPatterns.some((p) => p.test(t));

  const hasMathSignal =
    /[\+\-\*\/=]/.test(t) ||
    /درصد|percentage|mean|median|variance|sum|average|بیت|byte|mmhg|ml|min|kg|cm|m\/s/i.test(
      t,
    );

  return hasConceptualPhrase && !hasMathSignal;
}

// ════════════════════════════════════════════════════════
// Option normalizer
// ════════════════════════════════════════════════════════

function _normalizeOption(opt, oi) {
  if (typeof opt === "string") {
    return { text: opt.trim(), isCorrect: false };
  }

  if (typeof opt === "number") {
    return { text: String(opt), isCorrect: false };
  }

  if (opt && typeof opt === "object") {
    const text =
      typeof opt.text === "string"
        ? opt.text.trim()
        : typeof opt.text === "number"
        ? String(opt.text)
        : typeof opt.label === "string"
        ? opt.label.trim()
        : typeof opt.value === "string"
        ? opt.value.trim()
        : `گزینه ${oi + 1}`;

    return {
      text,
      isCorrect:
        opt.isCorrect === true ||
        opt.correct === true ||
        opt.is_correct === true,
    };
  }

  return null;
}

// ════════════════════════════════════════════════════════
// Repair
// ════════════════════════════════════════════════════════

function repairQuestions(questions) {
  const repaired = [];
  const warnings = [];

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const type = normalizeQuestionType(q.questionType);

    // ── TEST ────────────────────────────────────────────
    if (type === "test") {
      let opts = Array.isArray(q.options)
        ? q.options.map(_normalizeOption).filter(Boolean)
        : [];

      if (opts.length === 0) {
        warnings.push(
          `Question[${i}]: test question has no options — converted to descriptive`,
        );
        repaired.push({ ...q, questionType: "descriptive", options: [] });
        continue;
      }

      const correctCount = opts.filter((o) => o.isCorrect === true).length;

      if (correctCount === 0) {
        warnings.push(
          `Question[${i}]: no correct option found — setting first option as correct`,
        );
        opts = opts.map((o, oi) => ({ ...o, isCorrect: oi === 0 }));
        repaired.push({ ...q, questionType: "test", options: opts });
        continue;
      }

      if (correctCount > 1) {
        warnings.push(
          `Question[${i}]: ${correctCount} correct options — keeping only first`,
        );
        let kept = false;
        opts = opts.map((o) => {
          if (o.isCorrect && !kept) {
            kept = true;
            return { ...o, isCorrect: true };
          }
          return { ...o, isCorrect: false };
        });
        repaired.push({ ...q, questionType: "test", options: opts });
        continue;
      }

      repaired.push({ ...q, options: opts });
      continue;
    }

    // ── NUMERICAL ───────────────────────────────────────
    if (type === "numerical") {
      // ✅ اگر سوال مفهومی است، descriptive کن
      if (looksConceptualNumericalQuestion(q.questionText)) {
        warnings.push(
          `Question[${i}]: conceptual question cannot be numerical — converted to descriptive`,
        );
        repaired.push({
          ...q,
          questionType: "descriptive",
          options: [],
        });
        continue;
      }

      const {
        correctAnswer,
        correct_answer,
        numericalAnswer,
        selectedOption,
        ...rest
      } = q;

      if (
        correctAnswer !== undefined ||
        correct_answer !== undefined ||
        numericalAnswer !== undefined
      ) {
        warnings.push(
          `Question[${i}]: stripped answer fields from numerical question ` +
            `(correctAnswer=${correctAnswer ?? correct_answer ?? numericalAnswer}) ` +
            `— answers belong to Dataset`,
        );
      }

      const tol =
        rest.numericalTolerance ??
        rest.numbericalTolerance ??
        rest.tolerance ??
        0;

      repaired.push({
        ...rest,
        questionType: "numerical",
        options: [],
        numericalTolerance: Math.max(0, Number(tol) || 0),
        unit: String(rest.unit || "").trim(),
      });
      continue;
    }

    // ── DESCRIPTIVE ─────────────────────────────────────
    if (type === "descriptive") {
      repaired.push({ ...q, questionType: "descriptive", options: [] });
      continue;
    }

    repaired.push(q);
  }

  return { questions: repaired, warnings };
}

// ════════════════════════════════════════════════════════
// Public validators
// ════════════════════════════════════════════════════════

function validateQuestions(parsed, expectedCount) {
  const normalized = normalizeRoot(parsed);

  if (!normalized || typeof normalized !== "object") {
    throw new Error("AI response root must be an object");
  }

  const rawQuestions = normalized.questions;

  if (!Array.isArray(rawQuestions)) {
    throw new Error(
      'AI response must contain a "questions" array. ' +
        `Got keys: ${Object.keys(normalized || {}).join(", ")}`,
    );
  }

  if (rawQuestions.length === 0) {
    throw new Error("AI returned 0 questions");
  }

  if (rawQuestions.length > MAX_QUESTIONS) {
    throw new Error(
      `AI returned too many questions (${rawQuestions.length} > ${MAX_QUESTIONS})`,
    );
  }

  const warnings = [];

  if (rawQuestions.length !== expectedCount) {
    warnings.push(
      `Requested ${expectedCount} questions but AI returned ${rawQuestions.length}`,
    );
  }

  const {
    questions: repairedQuestions,
    warnings: repairWarnings,
  } = repairQuestions(rawQuestions);

  warnings.push(...repairWarnings);

  const allErrors = [];
  repairedQuestions.forEach((q, i) => {
    const errs = validateSingleQuestion(q, i);
    allErrors.push(...errs);
  });

  if (allErrors.length > 0) {
    throw new Error(
      `AI response failed validation:\n${allErrors
        .map((e) => `  • ${e}`)
        .join("\n")}`,
    );
  }

  const questions = repairedQuestions.map((q, i) => sanitizeQuestion(q, i));
  return { questions, warnings };
}

function validateImprovement(parsed) {
  const norm = normalizeRoot(parsed);

  if (norm?.improved && typeof norm.improved === "object") {
    const errors = validateSingleQuestion(norm.improved, 0);
    if (errors.length > 0) {
      throw new Error(
        `Improved question failed validation:\n${errors.join("\n")}`,
      );
    }
    return {
      improved: sanitizeQuestion(norm.improved, 0),
      changes: Array.isArray(norm.changes) ? norm.changes.map(String) : [],
      reasoning: typeof norm.reasoning === "string" ? norm.reasoning : "",
    };
  }

  if (norm?.questions?.[0]) {
    const q = norm.questions[0];
    const errors = validateSingleQuestion(q, 0);
    if (errors.length > 0) {
      throw new Error(
        `Improved question failed validation:\n${errors.join("\n")}`,
      );
    }
    return { improved: sanitizeQuestion(q, 0), changes: [], reasoning: "" };
  }

  throw new Error('AI improvement response must contain "improved" object');
}

function validateTranslation(parsed) {
  const norm = normalizeRoot(parsed);

  if (norm?.translated && typeof norm.translated === "object") {
    const errors = validateSingleQuestion(norm.translated, 0);
    if (errors.length > 0) {
      throw new Error(
        `Translated question failed validation:\n${errors.join("\n")}`,
      );
    }
    return { translated: sanitizeQuestion(norm.translated, 0) };
  }

  if (norm?.questions?.[0]) {
    const q = norm.questions[0];
    const errors = validateSingleQuestion(q, 0);
    if (errors.length > 0) {
      throw new Error(
        `Translated question failed validation:\n${errors.join("\n")}`,
      );
    }
    return { translated: sanitizeQuestion(q, 0) };
  }

  throw new Error('AI translation response must contain "translated" object');
}

function validateDifficultyAdjustment(parsed) {
  const norm = normalizeRoot(parsed);

  if (norm?.adjusted && typeof norm.adjusted === "object") {
    const errors = validateSingleQuestion(norm.adjusted, 0);
    if (errors.length > 0) {
      throw new Error(
        `Adjusted question failed validation:\n${errors.join("\n")}`,
      );
    }
    return {
      adjusted: sanitizeQuestion(norm.adjusted, 0),
      reasoning: typeof norm.reasoning === "string" ? norm.reasoning : "",
    };
  }

  if (norm?.questions?.[0]) {
    const q = norm.questions[0];
    const errors = validateSingleQuestion(q, 0);
    if (errors.length > 0) {
      throw new Error(
        `Adjusted question failed validation:\n${errors.join("\n")}`,
      );
    }
    return { adjusted: sanitizeQuestion(q, 0), reasoning: "" };
  }

  throw new Error('AI difficulty response must contain "adjusted" object');
}

function validateExplanation(parsed) {
  const norm = normalizeRoot(parsed);

  if (!norm?.explanation || typeof norm.explanation !== "object") {
    throw new Error('AI explanation response must contain "explanation" object');
  }

  const { summary, steps, commonMistakes, relatedConcepts } = norm.explanation;

  if (!summary || typeof summary !== "string") {
    throw new Error("explanation.summary must be a non-empty string");
  }

  return {
    explanation: {
      summary: String(summary).trim(),
      steps: Array.isArray(steps) ? steps.map(String) : [],
      commonMistakes: Array.isArray(commonMistakes)
        ? commonMistakes.map(String)
        : [],
      relatedConcepts: Array.isArray(relatedConcepts)
        ? relatedConcepts.map(String)
        : [],
    },
  };
}

function validateDatasetNumericalAnswers(questions, answers) {
  if (!MathVerifier) {
    try {
      MathVerifier = require("../../utils/mathVerificationEngine");
    } catch (e) {
      return {
        valid: true,
        errors: [],
        warnings: ["Math verifier not available"],
      };
    }
  }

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
      warnings.push(`Question ${answer.questionId}: No numerical answer set`);
      continue;
    }

    const question = questionMap.get(String(answer.questionId));
    if (!question) {
      warnings.push(
        `Question ${answer.questionId}: Not found in question list`,
      );
      continue;
    }

    const tolerance = answer.tolerance ?? answer.numericalTolerance ?? 0;
    const result = MathVerifier.verify(
      question.questionText,
      answer.numericalAnswer,
      tolerance,
    );

    if (!result.valid) {
      if (result.canVerify) {
        errors.push(`Question ${answer.questionId}: ${result.reason}`);
      } else {
        errors.push(
          `Question ${answer.questionId}: Domain validation failed — ${result.reason}`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

// ── Grading (descriptive answers) ──────────────────────────
// Lenient by design: grading must never hard-fail the whole request just
// because the model wrapped the JSON differently.
function validateGrading(parsed, maxScore = 20) {
  const norm = normalizeRoot(parsed) || {};
  const root =
    norm && typeof norm === "object" && !Array.isArray(norm)
      ? norm.grade && typeof norm.grade === "object"
        ? norm.grade
        : norm
      : {};
  const max = Number(maxScore) > 0 ? Number(maxScore) : 20;
  let score = Number(root.score);
  if (!Number.isFinite(score)) score = 0;
  score = Math.max(0, Math.min(max, score));
  const toStrList = (v) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];
  return {
    score,
    maxScore: Number(root.maxScore) > 0 ? Number(root.maxScore) : max,
    feedback: String(root.feedback || root.summary || "").trim(),
    strengths: toStrList(root.strengths),
    weaknesses: toStrList(root.weaknesses),
    suggestions: toStrList(root.suggestions),
  };
}

// ── Test-result analysis ───────────────────────────────────
function validateAnalysis(parsed) {
  const norm = normalizeRoot(parsed) || {};
  const root =
    norm && typeof norm === "object" && !Array.isArray(norm)
      ? norm.analysis && typeof norm.analysis === "object"
        ? norm.analysis
        : norm
      : {};
  const toStrList = (v) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];
  return {
    summary: String(root.summary || "").trim(),
    insights: toStrList(root.insights),
    recommendations: toStrList(root.recommendations),
    risks: toStrList(root.risks),
  };
}

module.exports = {
  parseAIResponse,
  validateQuestions,
  validateImprovement,
  validateTranslation,
  validateDifficultyAdjustment,
  validateExplanation,
  validateGrading,
  validateAnalysis,
  validateDatasetNumericalAnswers,
  normalizeQuestionType,
  repairQuestions,
  looksConceptualNumericalQuestion,
};