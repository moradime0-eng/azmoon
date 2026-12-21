"use strict";

const TestBank = require("../../../models/TestBank");
const { chatCompletion } = require("../../ai/openRouterClient");
const {
  parseAIResponse,
  validateQuestions,
} = require("../../ai/responseValidator");

// ════════════════════════════════════════════════════════
// fileContext sampler
// ════════════════════════════════════════════════════════

function _sampleFileContext(rawText, maxTotalChars = 20000) {
  if (!rawText || rawText.length === 0) return null;
  if (rawText.length <= maxTotalChars) return rawText;

  if (rawText.includes("--- آغاز فایل") || rawText.includes("--- بخش")) {
    console.log(
      `[questionBankAction] fileContext already sampled (${rawText.length} chars), using as-is`,
    );
    return rawText;
  }

  const totalLen = rawText.length;

  const headSize = 5000;
  const head = rawText.slice(0, headSize);

  const remainingSize = maxTotalChars - headSize;
  const chunkSize = Math.floor(remainingSize / 6);
  const positions = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];

  const parts = [
    `--- آغاز فایل / عنوان / فهرست مطالب ---\n${head}`,
    ...positions.map((pos, idx) => {
      const start = Math.floor(totalLen * pos);
      const chunk = rawText.slice(start, start + chunkSize);
      return `--- بخش ${idx + 2} (موقعیت ${Math.round(pos * 100)}٪ فایل) ---\n${chunk}`;
    }),
  ];

  const sampled = parts.join("\n\n");

  console.log(
    `[questionBankAction] fileContext sampled: ` +
      `original=${rawText.length} chars → ` +
      `sampled=${sampled.length} chars (head=${headSize} + 6 sections × ${chunkSize} chars)`,
  );

  return sampled;
}
// ════════════════════════════════════════════════════════
// Deduplication
// ════════════════════════════════════════════════════════

function _deduplicateQuestions(questions) {
  const seen = new Set();
  const result = [];

  for (const q of questions) {
    const key = String(q.questionText || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .slice(0, 120);

    if (!seen.has(key)) {
      seen.add(key);
      result.push(q);
    } else {
      console.warn(
        `[questionBankAction] Duplicate removed: "${key.slice(0, 60)}"`,
      );
    }
  }

  return result;
}

// ════════════════════════════════════════════════════════
// Binary/string answer validator
// ════════════════════════════════════════════════════════

function _isStringAnswerQuestion(questionText) {
  const t = String(questionText || "").toLowerCase();
  return (
    /(?:باینری|binary|دودویی|هگزادسیمال|hex|hexadecimal|اکتال|octal)\s*(?:تبدیل|convert|بنویس|نمایش)/i.test(t) &&
    !/(?:به\s*دسیمال|به\s*دهدهی|to\s*decimal|به\s*عدد\s*ده)/i.test(t)
  );
}

// ════════════════════════════════════════════════════════
// Schema example text cleaner — جلوگیری از ثبت مثال‌ها
// ════════════════════════════════════════════════════════

function _isExampleQuestion(questionText) {
  const t = String(questionText || "").trim();
  const tLower = t.toLowerCase();

  const exampleMarkers = [
    "real_test_question",
    "real_question_here",
    "real_descriptive_question",
    "real_numerical_question",
    "example_test",
    "example_desc",
    "example_num",
    "replace with actual",
    "replace with real",
    "[replace",
    "سوال نمونه",
    "سوال تستی نمونه",
    "سوال تشریحی نمونه",
    "سوال عددی نمونه",
    "if x equals y",
    "اگر x برابر y",
    "حاصل z چقدر",
    "option_a",
    "option_b",
    "real_test",
    "real_desc",
    "real_num",
  ];

  return exampleMarkers.some((marker) => tLower.includes(marker));
}

// ════════════════════════════════════════════════════════
// Prompt builder
// ════════════════════════════════════════════════════════

function buildPrompt(params, batchIndex = 0) {
  const {
    title,
    testType,
    topics,
    count,
    difficulty,
    questionMode,
    language,
    fileContext,
    description,
    allGeneratedSoFar = [],
  } = params;

  const langLabel = language === "fa" ? "Persian (Farsi)" : "English";
  const diffLabel =
    { easy: "Easy", medium: "Medium", hard: "Hard" }[difficulty] || "Medium";

  let typeInstruction = "";
  let schemaExample = "";

  switch (questionMode) {
    case "test": {
      typeInstruction = [
        `ALL ${count} questions MUST be type "test" (multiple-choice).`,
        "Each question MUST have exactly 4 options.",
        "Exactly 1 option must have isCorrect: true, others isCorrect: false.",
        '"options" array must NEVER be empty.',
      ].join("\n");

      schemaExample = JSON.stringify({
        questions: [
          {
            questionText: "REAL_QUESTION_HERE — replace with actual content from source",
            questionType: "test",
            options: [
              { text: "option_a", isCorrect: false },
              { text: "option_b", isCorrect: true },
              { text: "option_c", isCorrect: false },
              { text: "option_d", isCorrect: false },
            ],
            weight: 1,
            order: 0,
            answerGuide: "explanation of correct answer",
          },
        ],
      });
      break;
    }

    case "descriptive": {
      typeInstruction = [
        `ALL ${count} questions MUST be type "descriptive".`,
        '"options" array must be empty [].',
        'Provide a detailed model answer in "answerGuide".',
      ].join("\n");

      schemaExample = JSON.stringify({
        questions: [
          {
            questionText: "REAL_QUESTION_HERE — replace with actual content from source",
            questionType: "descriptive",
            options: [],
            weight: 1,
            order: 0,
            answerGuide: "detailed model answer",
          },
        ],
      });
      break;
    }

    case "numerical": {
      typeInstruction = [
        `ALL ${count} questions MUST be type "numerical".`,
        '"options" array must be empty [].',
        "",
        "⚠️ CRITICAL: NUMERICAL TYPE ONLY WHEN ANSWER IS A SINGLE DECIMAL NUMBER.",
        "✅ ALLOWED: counting items, rows, columns, records, bytes, characters from source",
        "✅ ALLOWED: questions where the answer is a precise countable number from the source",
        "❌ FORBIDDEN: questions where the answer is text, code, or a string",
        "❌ FORBIDDEN: questions without all required values in the question text",
        "",
        '"unit" = measurement unit string (empty if unitless)',
        '"numericalTolerance" = 0 for exact answers',
      ].join("\n");

      schemaExample = JSON.stringify({
        questions: [
          {
            questionText: "REAL_QUESTION_HERE with all values included — replace with actual content from source",
            questionType: "numerical",
            options: [],
            weight: 1,
            order: 0,
            unit: "",
            numericalTolerance: 0,
            answerGuide: "step-by-step calculation",
          },
        ],
      });
      break;
    }

    case "mixed":
    default: {
      const testCount = Math.ceil(count * 0.5);
      const descCount = Math.max(1, Math.floor(count * 0.25));
      const numericalCount = Math.max(1, count - testCount - descCount);

      typeInstruction = [
        `Generate a MIX of EXACTLY ${count} questions — THREE types REQUIRED:`,
        ``,
        `TYPE DISTRIBUTION (MUST follow exactly):`,
        `  - EXACTLY ${testCount} questions of type "test"`,
        `  - EXACTLY ${descCount} questions of type "descriptive"`,
        `  - EXACTLY ${numericalCount} questions of type "numerical"`,
        ``,
        `⚠️ ALL THREE types MUST appear in your output. Missing any type is a CRITICAL ERROR.`,
        `⚠️ Count each type carefully before outputting.`,
        ``,
        `"test" rules:`,
        `  - Exactly 4 options`,
        `  - Exactly 1 option with isCorrect: true`,
        ``,
        `"descriptive" rules:`,
        `  - options must be exactly []`,
        `  - answerGuide must contain a detailed model answer`,
        ``,
        `"numerical" rules:`,
        `  - options must be exactly []`,
        `  - Answer must be a single decimal number derivable from source`,
        `  - Include ALL values needed in the question text`,
      ].join("\n");

      schemaExample = JSON.stringify({
        questions: [
          {
            questionText: "REAL_TEST_QUESTION — replace with actual content from source",
            questionType: "test",
            options: [
              { text: "option_a", isCorrect: false },
              { text: "option_b", isCorrect: true },
              { text: "option_c", isCorrect: false },
              { text: "option_d", isCorrect: false },
            ],
            weight: 1,
            order: 0,
            answerGuide: "explanation",
          },
          {
            questionText: "REAL_DESCRIPTIVE_QUESTION — replace with actual content from source",
            questionType: "descriptive",
            options: [],
            weight: 1,
            order: 1,
            answerGuide: "detailed answer",
          },
          {
            questionText: "REAL_NUMERICAL_QUESTION with all values — replace with actual content from source",
            questionType: "numerical",
            options: [],
            weight: 1,
            order: 2,
            unit: "",
            numericalTolerance: 0,
            answerGuide: "calculation steps",
          },
        ],
      });
      break;
    }
  }

  const lines = [
    "You are a JSON-only API. Output ONLY a raw JSON object. No markdown, no explanation, no thinking.",
    "Start your response with { and end with }.",
    "",
    `TASK: Generate exactly ${count} exam questions for batch #${batchIndex + 1}.`,
    `TOPIC: "${topics || title}"`,
    `TEST TYPE / SUBJECT: ${testType}`,
    `LANGUAGE: ${langLabel} — write ALL question text in ${langLabel}`,
    `DIFFICULTY: ${diffLabel}`,
    "",
    "QUESTION TYPE RULES:",
    typeInstruction,
    "",
  ];

  // ✅ source-lock
if (fileContext) {
  // ✅ SOURCE-LOCK (CRITICAL)
  lines.push("⚠️ SOURCE-LOCK (CRITICAL):");
  lines.push("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  lines.push("- You MUST generate questions EXCLUSIVELY from the source material below.");
  lines.push("- Every question must be directly answerable from this source.");
  lines.push("- First read the source, identify its ACTUAL subject/domain, then create questions about THAT domain.");
  lines.push("- NEVER assume the subject — infer it strictly from the source text itself.");
  lines.push("- NEVER switch to unrelated domains from previous conversations.");
  lines.push("- If the source is about Python → all questions must be about Python.");
  lines.push("- If the source is about SQL/Database/Oracle → questions must be about SQL/Database/Oracle.");
  lines.push("- Use ONLY section titles, definitions, commands, syntax, examples, concepts found in this source.");
  lines.push("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  lines.push("");

  lines.push("SOURCE MATERIAL:");
  lines.push(fileContext);

  lines.push("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  lines.push("");

  // ✅ FIX: SQL/DATABASE SPECIFIC RULES
  lines.push("⚠️ SQL/DATABASE SPECIFIC RULES:");
  lines.push("- Do NOT generate multiple questions about the same data type.");
  lines.push("- Do NOT generate more than ONE question about trigger syntax/structure.");
  lines.push("- Do NOT generate math questions about data type combinations (4^254 etc.).");
  lines.push("- For each Oracle data type (char, varchar2, number, date) → MAX ONE question.");
  lines.push("- For triggers → cover different operations: INSERT vs UPDATE vs DELETE vs structure.");
  lines.push("- Cover diverse SQL topics: SELECT, INSERT, UPDATE, DELETE, JOINs, subqueries, views, constraints, PL/SQL, procedures, functions, packages, triggers, system architecture.");
  lines.push("");
}

  if (description) {
    lines.push(`Additional context: ${description}`);
    lines.push("");
  }

if (allGeneratedSoFar.length > 0) {
  function _detectTopic(questionText) {
    const t = String(questionText || "").toLowerCase();

    // ── فیبوناچی ───────────────────────────────────────
    if (/fib|فیبوناچی/.test(t)) return "fibonacci/fib function";

    // ── logging ────────────────────────────────────────
    if (/logging|debug|info.*warning|warning.*error|critical/.test(t))
      return "logging module levels";

    // ── scope/namespace ────────────────────────────────
    if (/scope|namespace|فضای نام|اسکوپ/.test(t))
      return "scope and namespace";

    // ── list methods ───────────────────────────────────
    if (/list\.pop|\.pop\s*\(/.test(t)) return "list.pop()";
    if (/list\.sort|\.sort\s*\(/.test(t)) return "list.sort()";
    if (/list\.reverse|\.reverse\s*\(/.test(t)) return "list.reverse()";
    if (/list\.index|\.index\s*\(/.test(t)) return "list.index()";
    if (/list\.append|\.append\s*\(/.test(t)) return "list.append()";
    if (/list\.extend|\.extend\s*\(/.test(t)) return "list.extend()";
    if (/list\.remove|\.remove\s*\(/.test(t)) return "list.remove()";
    if (/list\.count|\.count\s*\(/.test(t)) return "list.count()";
    if (/list\.copy|\.copy\s*\(/.test(t)) return "list.copy()";
    if (/list\.insert|\.insert\s*\(/.test(t)) return "list.insert()";
    if (/list\.clear|\.clear\s*\(/.test(t)) return "list.clear()";

    // ── exception/try/except ───────────────────────────
    if (/try|except|exception|استثنا|lbyl|eafp/.test(t))
      return "exception handling / try-except";

    // ── return ─────────────────────────────────────────
    if (/\breturn\b/.test(t) && /تابع|function|def/.test(t))
      return "function return statement";

    // ── weakref ────────────────────────────────────────
    if (/weakref|weak\s*reference|ضعیف/.test(t)) return "weakref";

    // ── range ──────────────────────────────────────────
    if (/\brange\s*\(/.test(t)) return "range() function";

    // ── for loop ───────────────────────────────────────
    if (/\bfor\b.*(loop|حلقه|پیمایش|iterate)/.test(t)) return "for loop";

    // ── default arguments ──────────────────────────────
    if (/default.*arg|پیش.?فرض.*آرگومان|argument.*default/.test(t))
      return "default argument values";

    // ── generator ─────────────────────────────────────
    if (/generator|yield|expression.*generator/.test(t))
      return "generator expressions";

    // ── del statement ──────────────────────────────────
    if (/\bdel\b/.test(t)) return "del statement";

    // ── sys.path ───────────────────────────────────────
    if (/sys\.path|sys\s*ماژول/.test(t)) return "sys module";

    // ── file types ─────────────────────────────────────
    if (/raw.*file|binary.*file|text.*file|نوع.*فایل/.test(t))
      return "file types";

    // ── dir() ─────────────────────────────────────────
    if (/\bdir\s*\(/.test(t)) return "dir() function";

    // ── interpreter exit ──────────────────────────────
    if (/مفسر|interpreter|خروج.*مفسر|exit\(\)|quit\(\)/.test(t))
      return "interpreter exit";

    // fallback: اول 50 کاراکتر متن
    return String(questionText || "").slice(0, 50).toLowerCase().trim();
  }

  const topicsSeen = new Map(); // topic → count
  allGeneratedSoFar.forEach((q) => {
    const topic = _detectTopic(q.questionText);
    topicsSeen.set(topic, (topicsSeen.get(topic) || 0) + 1);
  });

  lines.push("⚠️ TOPICS ALREADY COVERED — DO NOT GENERATE MORE ON THESE:");
  lines.push("(Number in parentheses = how many questions already exist on this topic)");
  lines.push("");

  const sortedTopics = [...topicsSeen.entries()].sort((a, b) => b[1] - a[1]);
  sortedTopics.forEach(([topic, count]) => {
    lines.push(`  ✗ ${topic} (${count} question${count > 1 ? "s" : ""} already)`);
  });

  lines.push("");
  lines.push("⚠️ CRITICAL ANTI-REPETITION RULES:");
  lines.push("- Do NOT generate another question about any topic listed above.");
  lines.push("- Each batch must cover a COMPLETELY DIFFERENT aspect of the source.");
  lines.push("- If fib2/fibonacci is already covered → skip it entirely.");
  lines.push("- If logging levels are covered → do NOT ask about logging again.");
  lines.push("- If scope/namespace is covered twice → do NOT generate more scope questions.");
  lines.push("- Choose topics from DIFFERENT chapters or sections of the source.");
  lines.push("");

  lines.push("Last 8 generated questions (for reference):");
  allGeneratedSoFar.slice(-8).forEach((q, i) => {
    lines.push(`  ${i + 1}. [${_detectTopic(q.questionText)}] ${String(q.questionText || "").slice(0, 80)}`);
  });
  lines.push("");
}


  lines.push("IMPORTANT RULES:");
  lines.push(`- Generate EXACTLY ${count} questions`);
  lines.push('- "order" starts at 0 and increments by 1');
  lines.push('- "weight" is a positive number (default 1)');
  lines.push('- "answerGuide" must be non-empty and explain the answer clearly');
  lines.push("");
  lines.push("⚠️ ANTI-REPETITION (CRITICAL):");
  lines.push("- Every question MUST cover a DIFFERENT concept or sub-topic from the source");
  lines.push("- Do NOT repeat the same concept with different wording");
  lines.push("");
  // ✅ FIX: هشدار صریح برای schema example
  lines.push("⚠️ SCHEMA EXAMPLE BELOW IS FORMAT REFERENCE ONLY:");
  lines.push("⚠️ Do NOT copy or use any text from the schema example as actual questions.");
  lines.push("⚠️ Replace ALL placeholder text (REAL_QUESTION_HERE, option_a, etc.) with actual content.");
  lines.push("⚠️ Every question must be unique and based on the source material.");
  lines.push("");
  lines.push("JSON SCHEMA EXAMPLE (FORMAT ONLY — DO NOT COPY CONTENT):");
  lines.push(schemaExample);
  lines.push("");
  lines.push(`OUTPUT: ONLY the JSON object with exactly ${count} questions. Start with {`);

  return lines.join("\n");
}

// ════════════════════════════════════════════════════════
// Single batch generator
// ════════════════════════════════════════════════════════

async function generateBatch(params, count, batchIndex = 0) {
  const prompt = buildPrompt({ ...params, count }, batchIndex);

  const overrides = { maxTokens: 8192, temperature: 0.3 };
  if (params.model) overrides.model = params.model;

  const raw = await chatCompletion(
    [
      {
        role: "system",
        content:
          "You are a JSON-only API. Output ONLY valid JSON starting with {. " +
          "No thinking, no explanation, no markdown. " +
          "Never include placeholder text like REAL_QUESTION_HERE in your output.",
      },
      { role: "user", content: prompt },
    ],
    overrides,
  );

  const parsed = parseAIResponse(raw);
  return validateQuestions(parsed, count);
}

// ════════════════════════════════════════════════════════
// Main executor
// ════════════════════════════════════════════════════════

async function execute(params) {
  // ✅ FIX: پاک کردن کاراکترهای اضافی از عنوان
  const rawTitle = String(params.title || "").trim();
  const title = rawTitle
    .replace(/^[:：\s]+/, "")
    .replace(/[:：\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  const testType = String(
    params.testType ||
      (params.fileContext ? "محتوای فایل آپلود‌شده" : "عمومی"),
  ).trim();

  const topics = String(
    params.topics ||
      (params.fileContext
        ? "موضوعات استخراج‌شده از فایل آپلود‌شده"
        : title),
  ).trim();

  const count = Math.min(Math.max(1, parseInt(params.count, 10) || 10), 100);
  const difficulty = ["easy", "medium", "hard"].includes(params.difficulty)
    ? params.difficulty
    : "medium";
  const language = params.language === "en" ? "en" : "fa";
  const model = params.model || undefined;
  const description = params.description || "";

  let questionMode = params.questionMode || "test";
  if (!["test", "descriptive", "numerical", "mixed"].includes(questionMode)) {
    questionMode = "test";
  }

  const rawFileContext = params.fileContext || null;
  const fileContext = rawFileContext
   ? _sampleFileContext(rawFileContext, 20000) 
    : null;

  if (title.length < 2) {
    throw new Error("عنوان بانک سوال الزامی است (حداقل ۲ حرف).");
  }

  const normalizedParams = {
    title,
    testType,
    topics,
    count,
    difficulty,
    questionMode,
    language,
    model,
    fileContext,
    description,
  };

  console.log(
    `[questionBankAction] Starting: title="${title}" mode=${questionMode} ` +
      `count=${count} lang=${language} ` +
      `fileContext=${fileContext ? fileContext.length + " chars" : "none"}`,
  );

  // ════════════════════════════════════════════════════════
  // Batch generation
  // ════════════════════════════════════════════════════════

  const BATCH_SIZE = 3;
  const MAX_RETRIES = 3;
  const MAX_TOTAL_ATTEMPTS = Math.ceil(count / BATCH_SIZE) + 8;

  const allQuestions = [];
  const allWarnings = [];
  let batchNum = 0;
  let totalAttempts = 0;

  while (allQuestions.length < count && totalAttempts < MAX_TOTAL_ATTEMPTS) {
    totalAttempts++;
    const remaining = count - allQuestions.length;
    const thisBatch = Math.min(remaining, BATCH_SIZE);
    batchNum++;

    console.log(
      `[questionBankAction] Batch ${batchNum}: generating ${thisBatch} questions ` +
        `(${allQuestions.length}/${count} done, attempt ${totalAttempts}/${MAX_TOTAL_ATTEMPTS})...`,
    );

    const paramsWithHistory = {
      ...normalizedParams,
      allGeneratedSoFar: allQuestions,
    };

    let success = false;
    let lastErr = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const result = await generateBatch(
          paramsWithHistory,
          thisBatch,
          batchNum - 1,
        );
        const offset = allQuestions.length;

        result.questions.forEach((q, i) => {
          q.order = offset + i;
        });

        const nonExampleQuestions = result.questions.filter(
          (q) => !_isExampleQuestion(q.questionText),
        );

        if (nonExampleQuestions.length < result.questions.length) {
          const exampleCount =
            result.questions.length - nonExampleQuestions.length;
          console.warn(
            `[questionBankAction] Batch ${batchNum}: removed ${exampleCount} example/placeholder questions`,
          );
          allWarnings.push(
            `Batch ${batchNum}: ${exampleCount} placeholder questions removed`,
          );
        }

        // فیلتر تکراری‌ها
        const newUniqueQuestions = nonExampleQuestions.filter((newQ) => {
          const newKey = String(newQ.questionText || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " ")
            .slice(0, 120);
          return !allQuestions.some((existingQ) => {
            const existingKey = String(existingQ.questionText || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " ")
              .slice(0, 120);
            return existingKey === newKey;
          });
        });

        const dupeCount =
          nonExampleQuestions.length - newUniqueQuestions.length;
        if (dupeCount > 0) {
          console.warn(
            `[questionBankAction] Batch ${batchNum}: removed ${dupeCount} inline duplicates`,
          );
          allWarnings.push(
            `Batch ${batchNum}: ${dupeCount} duplicate questions removed`,
          );
        }

        allQuestions.push(...newUniqueQuestions);
        allWarnings.push(...(result.warnings || []));

        console.log(
          `[questionBankAction] ✅ Batch ${batchNum} done: ` +
            `${newUniqueQuestions.length} unique questions (total: ${allQuestions.length}/${count})`,
        );

        success = true;
        break;
      } catch (err) {
        lastErr = err;
        console.warn(
          `[questionBankAction] ❌ Batch ${batchNum} attempt ${attempt} failed: ${err.message}`,
        );

        const isJsonError =
          err.message.includes("validation") || err.message.includes("JSON");

        if (isJsonError && attempt < MAX_RETRIES) {
          const smallBatch = Math.max(1, Math.ceil(thisBatch / 2));
          console.log(
            `[questionBankAction] Retrying with smaller batch (${smallBatch})...`,
          );

          try {
            const result = await generateBatch(
              paramsWithHistory,
              smallBatch,
              batchNum - 1,
            );
            const offset = allQuestions.length;
            result.questions.forEach((q, i) => {
              q.order = offset + i;
            });

            const newUnique = result.questions
              .filter((q) => !_isExampleQuestion(q.questionText))
              .filter((newQ) => {
                const newKey = String(newQ.questionText || "")
                  .trim()
                  .toLowerCase()
                  .replace(/\s+/g, " ")
                  .slice(0, 120);
                return !allQuestions.some((eq) => {
                  const ek = String(eq.questionText || "")
                    .trim()
                    .toLowerCase()
                    .replace(/\s+/g, " ")
                    .slice(0, 120);
                  return ek === newKey;
                });
              });

            allQuestions.push(...newUnique);
            allWarnings.push(...(result.warnings || []));

            console.log(
              `[questionBankAction] ✅ Smaller batch done: ` +
                `${newUnique.length} questions (total: ${allQuestions.length}/${count})`,
            );

            success = true;
            break;
          } catch (smallErr) {
            console.warn(
              "[questionBankAction] Smaller batch also failed:",
              smallErr.message,
            );
          }
        }

        if (attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
    }

    if (!success) {
      allWarnings.push(
        `Batch ${batchNum} failed after ${MAX_RETRIES} attempts: ${lastErr?.message}`,
      );
      console.warn(
        `[questionBankAction] ⚠️ Batch ${batchNum} completely failed, continuing...`,
      );
    }

    if (allQuestions.length < count) {
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  if (allQuestions.length < count) {
    const shortage = count - allQuestions.length;
    console.warn(
      `[questionBankAction] ⚠️ Could only generate ${allQuestions.length}/${count} questions ` +
        `(${shortage} short after ${totalAttempts} attempts)`,
    );
    allWarnings.push(
      `Generated ${allQuestions.length} of ${count} requested questions`,
    );
  }

  if (allQuestions.length === 0) {
    throw new Error(
      "هوش مصنوعی هیچ سوالی تولید نکرد. لطفاً دوباره تلاش کنید.",
    );
  }

  // ✅ FIX: dedup نهایی
  const deduped = _deduplicateQuestions(allQuestions);

  if (deduped.length < allQuestions.length) {
    const removed = allQuestions.length - deduped.length;
    console.warn(
      `[questionBankAction] Final dedup: removed ${removed} duplicates`,
    );
    allWarnings.push(`${removed} duplicate questions removed in final pass`);
  }

  const finalQuestions = deduped.slice(0, count);

  if (finalQuestions.length < deduped.length) {
    console.log(
      `[questionBankAction] Trimmed from ${deduped.length} to ${finalQuestions.length} questions`,
    );
  }

if (finalQuestions.length < count) {
  const shortage = count - finalQuestions.length;
  console.log(
    `[questionBankAction] Shortage of ${shortage} questions — attempting補 fill batch...`,
  );

  const fillParams = {
    ...normalizedParams,
    allGeneratedSoFar: finalQuestions,
    count: shortage,
  };

  try {
    const fillResult = await generateBatch(fillParams, shortage, batchNum);
    const fillQuestions = fillResult.questions
      .filter((q) => !_isExampleQuestion(q.questionText))
      .filter((newQ) => {
        const newKey = String(newQ.questionText || "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ")
          .slice(0, 120);
        return !finalQuestions.some((eq) => {
          const ek = String(eq.questionText || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " ")
            .slice(0, 120);
          return ek === newKey;
        });
      })
      .slice(0, shortage);

    if (fillQuestions.length > 0) {
      finalQuestions.push(...fillQuestions);
      console.log(
        `[questionBankAction] Fill batch added ${fillQuestions.length} questions (total: ${finalQuestions.length}/${count})`,
      );
    }
  } catch (fillErr) {
    console.warn(
      `[questionBankAction] Fill batch failed: ${fillErr.message}`,
    );
  }
}

  // ════════════════════════════════════════════════════
  // Save to database
  // ════════════════════════════════════════════════════

  const questionsToSave = finalQuestions.map((q, i) => {
    const base = {
      questionText: q.questionText,
      questionType: q.questionType,
      options: Array.isArray(q.options) ? q.options : [],
      weight: q.weight || 1,
      order: i,
      answerGuide: q.answerGuide || "",
    };

    if (q.questionType === "numerical") {
      if (_isStringAnswerQuestion(q.questionText)) {
        console.warn(
          `[questionBankAction] Converting string-answer question to descriptive: ` +
            `"${q.questionText?.slice(0, 60)}"`,
        );
        base.questionType = "descriptive";
        allWarnings.push(
          `Converted to descriptive (string answer): "${q.questionText?.slice(0, 60)}"`,
        );
      } else {
        base.unit = q.unit || "";
        base.numericalTolerance = q.numericalTolerance ?? 0;
      }
    }

    return base;
  });

  console.log(
    `[questionBankAction] Saving ${questionsToSave.length} questions to MongoDB...`,
  );

  const savedBank = await TestBank.create({
    title,
    testType,
    description: description || topics || testType,
    questionMode,
    difficulty,
    questions: questionsToSave,
    questionCount: questionsToSave.length,
    isActive: true,
    createdBy: "ai-agent",
  });

  const questionCountInDB = savedBank.questions?.length || 0;

  console.log(
    `[questionBankAction] ✅ Bank saved: "${savedBank.title}" ` +
      `ID=${savedBank._id} questions_in_DB=${questionCountInDB}`,
  );

  if (allWarnings.length > 0) {
    console.warn("[questionBankAction] Warnings:", allWarnings);
  }

  return {
    resourceType: "testbank",
    resourceId: savedBank._id.toString(),
    title: savedBank.title,
    questionCount: questionCountInDB,
    warnings: allWarnings,
  };
}

module.exports = { execute };