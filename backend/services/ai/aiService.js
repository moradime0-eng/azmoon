"use strict";

const { chatCompletionText } = require("./openRouterClient");
const {
  systemPrompt,
  buildGenerateQuestionsPrompt,
  buildImproveQuestionPrompt,
  buildTranslateQuestionPrompt,
  buildAdjustDifficultyPrompt,
  buildExplainQuestionPrompt,
  buildTestBankGenerationPrompt,
  buildChatPrompt,
} = require("./promptBuilder");
const {
  parseAIResponse,
  validateQuestions,
  validateImprovement,
  validateTranslation,
  validateDifficultyAdjustment,
  validateExplanation,
} = require("./responseValidator");

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════

function buildMessages(userContent) {
  return [
    { role: "system", content: systemPrompt() },
    { role: "user", content: userContent },
  ];
}

function buildChatMessages(systemContent, history, userMessage) {
  const messages = [{ role: "system", content: systemContent }];

  const recentHistory = (history || []).slice(-20);
  for (const h of recentHistory) {
    if (h.role === "user" || h.role === "assistant") {
      messages.push({ role: h.role, content: String(h.content || "") });
    }
  }

  messages.push({ role: "user", content: userMessage });
  return messages;
}

function clampCount(count, min = 1, max = 500) {
  const n = parseInt(count, 10);
  if (!Number.isFinite(n)) return 5;
  return Math.min(max, Math.max(min, n));
}

function normalizeLanguage(lang) {
  return lang === "fa" ? "fa" : "en";
}

function normalizeDifficulty(diff) {
  const allowed = ["easy", "medium", "hard"];
  return allowed.includes(diff) ? diff : "medium";
}



const BATCH_SIZE = 3;

async function generateSingleBatch(params, count) {
  const userContent = buildGenerateQuestionsPrompt({
    topic: String(params.topic || "").trim(),
    questionType: params.questionType || "test",
    count,
    difficulty: params.difficulty,
    language: params.language,
    context: params.context || "",
    testBankTitle: params.testBankTitle || "",
    testType: params.testType || "",
  });

const overrides = { maxTokens: 8192 };
  if (params.model) overrides.model = params.model;

  const raw = await chatCompletionText(buildMessages(userContent), overrides);
  const parsed = parseAIResponse(raw);
  return validateQuestions(parsed, count);
}

async function generateTestBankSingleBatch(params, count) {
  const userContent = buildTestBankGenerationPrompt({
    topic: String(params.topic || "").trim(),
    questionType: params.questionType || "mixed",
    count,
    difficulty: params.difficulty,
    language: params.language,
    context: params.context || "",
    testBankTitle: params.testBankTitle || "",
    testType: params.testType || "",
  });

const overrides = { maxTokens: 8192 };
  if (params.model) overrides.model = params.model;

  const raw = await chatCompletionText(buildMessages(userContent), overrides);
  const parsed = parseAIResponse(raw);
  return validateQuestions(parsed, count);
}

async function generateInBatches(params, batchSize, isTestBank = false) {
  const { count } = params;

  console.log(
    `[AIService] generateInBatches — total=${count} batchSize=${batchSize} isTestBank=${isTestBank}`,
  );

  const allQuestions = [];
  const allWarnings = [];
  let remaining = count;
  let batchNum = 0;

  while (remaining > 0) {
    const thisBatch = Math.min(remaining, batchSize);
    batchNum++;

    console.log(
      `[AIService] Batch ${batchNum}: generating ${thisBatch} questions ` +
        `(${allQuestions.length}/${count} done)...`,
    );

    let batchSuccess = false;
    let retryCount = 0;
    const maxRetries = 3;

    while (!batchSuccess && retryCount < maxRetries) {
      try {
        const result = isTestBank
          ? await generateTestBankSingleBatch(params, thisBatch)
          : await generateSingleBatch(params, thisBatch);

        const offset = allQuestions.length;
        result.questions.forEach((q, i) => {
          q.order = offset + i;
        });

        allQuestions.push(...result.questions);
        allWarnings.push(...result.warnings);

        console.log(
          `[AIService] ✅ Batch ${batchNum} done: ${result.questions.length} questions`,
        );
        batchSuccess = true;
      } catch (err) {
        retryCount++;
        console.error(
          `[AIService] Batch ${batchNum} attempt ${retryCount} failed:`,
          err.message,
        );

        const isJsonError =
          err.message.includes("JSON") ||
          err.message.includes("truncated") ||
          err.message.includes("extract") ||
          err.message.includes("validation");

        if (isJsonError && retryCount <= maxRetries) {
          const smallerBatch = Math.max(1, Math.ceil(thisBatch / 2));
          console.log(
            `[AIService] JSON error → retrying with smaller batch (${smallerBatch})...`,
          );

          try {
            const result = isTestBank
              ? await generateTestBankSingleBatch(params, smallerBatch)
              : await generateSingleBatch(params, smallerBatch);

            const offset = allQuestions.length;
            result.questions.forEach((q, i) => {
              q.order = offset + i;
            });

            allQuestions.push(...result.questions);
            allWarnings.push(...result.warnings);

            console.log(
              `[AIService] ✅ Smaller batch done: ${result.questions.length} questions`,
            );

            remaining += thisBatch - smallerBatch;
            batchSuccess = true;
          } catch (smallErr) {
            console.error(
              `[AIService] Smaller batch also failed:`,
              smallErr.message,
            );
            await new Promise((r) => setTimeout(r, 1000 * retryCount));
          }
        } else {
          await new Promise((r) => setTimeout(r, 1000 * retryCount));
        }

        if (retryCount >= maxRetries && !batchSuccess) {
          allWarnings.push(
            `Batch ${batchNum} failed after ${maxRetries} attempts: ${err.message}`,
          );
        }
      }
    }

    remaining -= thisBatch;

    if (remaining > 0) {
      console.log(`[AIService] Waiting 800ms before next batch...`);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  if (allQuestions.length === 0) {
    throw new Error("All batches failed — no questions generated");
  }

  console.log(
    `[AIService] ✅ Total generated: ${allQuestions.length}/${count} questions`,
  );

  return { questions: allQuestions, warnings: allWarnings };
}

// ════════════════════════════════════════════════════════
// Public API
// ════════════════════════════════════════════════════════

// ── FREE CHAT ─────────────────────────────────────────────
async function chat(params) {
  const language = normalizeLanguage(params.language);
  const message = String(params.message || "").trim();
  const history = Array.isArray(params.history) ? params.history : [];
  const fileContext = params.fileContext || null;

  if (!message) {
    throw Object.assign(new Error("message is required"), { statusCode: 400 });
  }

  console.log(
    `[AIService] chat — lang=${language} historyLen=${history.length} hasFile=${!!fileContext}`,
  );

  const chatSystemPrompt =
    language === "fa"
      ? [
          "شما یک دستیار هوشمند آموزشی هستید.",
          "به سوالات کاربر به فارسی پاسخ دهید.",
          "اگر فایلی ضمیمه شده، محتوای آن را تحلیل کنید.",
          "پاسخ‌های واضح، مفید و آموزنده ارائه دهید.",
          "از markdown برای قالب‌بندی استفاده کنید.",
        ].join("\n")
      : [
          "You are an intelligent educational assistant.",
          "Answer the user's questions clearly and helpfully.",
          "If a file is attached, analyze its content.",
          "Provide clear, helpful, and educational responses.",
          "Use markdown for formatting.",
        ].join("\n");

  const userMessage = fileContext ? `${message}\n\n${fileContext}` : message;

  const messages = buildChatMessages(chatSystemPrompt, history, userMessage);

  const overrides = {
    temperature: 0.7,
    maxTokens: 2048,
  };
  if (params.model) overrides.model = params.model;

  try {
    const rawReply = await chatCompletionText(messages, overrides);
    return {
      success: true,
      reply: rawReply,
      model: params.model || "default",
    };
  } catch (err) {
    throw err;
  }
}

// ── GENERATE QUESTIONS ────────────────────────────────────
async function generateQuestions(params) {
  const count = clampCount(params.count, 1, 500);
  const language = normalizeLanguage(params.language);
  const difficulty = normalizeDifficulty(params.difficulty);

  console.log(
    `[AIService] generateQuestions — type=${params.questionType} count=${count} ` +
      `lang=${language} model=${params.model || "default"}`,
  );

  const normalizedParams = { ...params, count, language, difficulty };

  if (count > BATCH_SIZE) {
    return generateInBatches(normalizedParams, BATCH_SIZE, false);
  }

  try {
    return await generateSingleBatch(normalizedParams, count);
  } catch (err) {
    if (
      err.message.includes("JSON") ||
      err.message.includes("truncated") ||
      err.message.includes("extract") ||
      err.message.includes("validation")
    ) {
      console.warn(
        "[AIService] Single batch failed → retrying with batch mode...",
      );
      return generateInBatches(
        normalizedParams,
        Math.max(1, Math.ceil(count / 2)),
        false,
      );
    }
    throw err;
  }
}

// ── GENERATE TESTBANK QUESTIONS ───────────────────────────
async function generateTestBankQuestions(params) {
  const count = clampCount(params.count, 1, 500);
  const language = normalizeLanguage(params.language);
  const difficulty = normalizeDifficulty(params.difficulty);

  console.log(
    `[AIService] generateTestBankQuestions — type=${params.questionType} count=${count}`,
  );

  const normalizedParams = { ...params, count, language, difficulty };

  if (count > BATCH_SIZE) {
    return generateInBatches(normalizedParams, BATCH_SIZE, true);
  }

  try {
    return await generateTestBankSingleBatch(normalizedParams, count);
  } catch (err) {
    if (
      err.message.includes("JSON") ||
      err.message.includes("truncated") ||
      err.message.includes("extract") ||
      err.message.includes("validation")
    ) {
      console.warn(
        "[AIService] Single batch failed → retrying with batch mode...",
      );
      return generateInBatches(
        normalizedParams,
        Math.max(1, Math.ceil(count / 2)),
        true,
      );
    }
    throw err;
  }
}

// ── IMPROVE QUESTION ──────────────────────────────────────
async function improveQuestion(params) {
  if (!params.question || typeof params.question !== "object") {
    throw new Error("question object is required");
  }

  const language = normalizeLanguage(params.language);
  const userContent = buildImproveQuestionPrompt({
    question: params.question,
    improvements: params.improvements || [],
    language,
  });

  console.log(
    `[AIService] improveQuestion — type=${params.question.questionType}`,
  );

  // BUG-005 FIX: chatCompletionText
  const raw = await chatCompletionText(buildMessages(userContent), {});
  const parsed = parseAIResponse(raw);
  return validateImprovement(parsed);
}

// ── TRANSLATE QUESTION ────────────────────────────────────
async function translateQuestion(params) {
  if (!params.question || typeof params.question !== "object") {
    throw new Error("question object is required");
  }

  const targetLanguage = normalizeLanguage(params.targetLanguage);
  const userContent = buildTranslateQuestionPrompt({
    question: params.question,
    targetLanguage,
  });

  console.log(`[AIService] translateQuestion → ${targetLanguage}`);

  // BUG-005 FIX: chatCompletionText
  const raw = await chatCompletionText(buildMessages(userContent), {});
  const parsed = parseAIResponse(raw);
  return validateTranslation(parsed);
}

// ── ADJUST DIFFICULTY ─────────────────────────────────────
async function adjustDifficulty(params) {
  if (!params.question || typeof params.question !== "object") {
    throw new Error("question object is required");
  }

  const targetDifficulty = normalizeDifficulty(params.targetDifficulty);
  const language = normalizeLanguage(params.language);
  const userContent = buildAdjustDifficultyPrompt({
    question: params.question,
    targetDifficulty,
    language,
  });

  console.log(`[AIService] adjustDifficulty → ${targetDifficulty}`);

  // BUG-005 FIX: chatCompletionText
  const raw = await chatCompletionText(buildMessages(userContent), {});
  const parsed = parseAIResponse(raw);
  return validateDifficultyAdjustment(parsed);
}

// ── EXPLAIN QUESTION ──────────────────────────────────────
async function explainQuestion(params) {
  if (!params.question || typeof params.question !== "object") {
    throw new Error("question object is required");
  }

  const language = normalizeLanguage(params.language);
  const userContent = buildExplainQuestionPrompt({
    question: params.question,
    language,
  });

  console.log(
    `[AIService] explainQuestion — type=${params.question.questionType}`,
  );

  // BUG-005 FIX: chatCompletionText
  const raw = await chatCompletionText(buildMessages(userContent), {});
  const parsed = parseAIResponse(raw);
  return validateExplanation(parsed);
}

// ── GET AVAILABLE MODELS ──────────────────────────────────
async function getAvailableModels() {
  const { getAvailableModels: fetchModels } = require("./openRouterClient");
  return fetchModels();
}

// ── STUBS ─────────────────────────────────────────────────
async function gradeDescriptiveAnswer() {
  throw new Error("Not yet implemented");
}
async function analyzeTestResults() {
  throw new Error("Not yet implemented");
}
async function extractQuestionsFromPDF() {
  throw new Error("Not yet implemented");
}
async function extractQuestionsFromWord() {
  throw new Error("Not yet implemented");
}

module.exports = {
  chat,
  generateQuestions,
  generateTestBankQuestions,
  improveQuestion,
  translateQuestion,
  adjustDifficulty,
  explainQuestion,
  getAvailableModels,
  gradeDescriptiveAnswer,
  analyzeTestResults,
  extractQuestionsFromPDF,
  extractQuestionsFromWord,
};