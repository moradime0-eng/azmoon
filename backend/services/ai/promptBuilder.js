"use strict";

// ════════════════════════════════════════════════════════
// JSON Schema strings — numerical questions WITHOUT correctAnswer
// ════════════════════════════════════════════════════════

const MC_SCHEMA = JSON.stringify({
  questions: [
    {
      questionText: "string",
      questionType: "test",
      options: [
        { text: "string", isCorrect: false },
        { text: "string", isCorrect: true },
        { text: "string", isCorrect: false },
        { text: "string", isCorrect: false },
      ],
      weight: 1,
      order: 0,
      answerGuide: "string",
    },
  ],
});

const DESCRIPTIVE_SCHEMA = JSON.stringify({
  questions: [
    {
      questionText: "string",
      questionType: "descriptive",
      options: [],
      weight: 1,
      order: 0,
      answerGuide: "string",
    },
  ],
});

const NUMERICAL_SCHEMA = JSON.stringify({
  questions: [
    {
      questionText: "string",
      questionType: "numerical",
      options: [],
      weight: 1,
      order: 0,
      unit: "string",
      numericalTolerance: 0,
      answerGuide: "string",
    },
  ],
});

const MIXED_SCHEMA = JSON.stringify({
  questions: [
    {
      questionText: "سوال تستی",
      questionType: "test",
      options: [
        { text: "الف", isCorrect: false },
        { text: "ب", isCorrect: true },
        { text: "ج", isCorrect: false },
        { text: "د", isCorrect: false },
      ],
      weight: 1,
      order: 0,
      answerGuide: "توضیح",
    },
    {
      questionText: "سوال تشریحی",
      questionType: "descriptive",
      options: [],
      weight: 1,
      order: 1,
      answerGuide: "پاسخ",
    },
    {
      questionText: "یک مثلث قائم‌الزاویه دو ضلع ۳ و ۴ سانتی‌متر دارد. وتر چقدر است؟",
      questionType: "numerical",
      options: [],
      weight: 1,
      order: 2,
      unit: "cm",
      numericalTolerance: 0,
      answerGuide: "با فیثاغورس: √(9+16) = 5",
    },
  ],
});
const IMPROVEMENT_SCHEMA = JSON.stringify({
  improved: {
    questionText: "string",
    questionType: "test",
    options: [{ text: "string", isCorrect: false }],
    weight: 1,
    order: 0,
    answerGuide: "string",
  },
  changes: ["string"],
  reasoning: "string",
});

const TRANSLATION_SCHEMA = JSON.stringify({
  translated: {
    questionText: "string",
    questionType: "test",
    options: [{ text: "string", isCorrect: false }],
    weight: 1,
    order: 0,
    answerGuide: "string",
  },
});

const DIFFICULTY_SCHEMA = JSON.stringify({
  adjusted: {
    questionText: "string",
    questionType: "test",
    options: [{ text: "string", isCorrect: false }],
    weight: 1,
    order: 0,
    answerGuide: "string",
  },
  reasoning: "string",
});

const EXPLANATION_SCHEMA = JSON.stringify({
  explanation: {
    summary: "string",
    steps: ["string"],
    commonMistakes: ["string"],
    relatedConcepts: ["string"],
  },
});

// ════════════════════════════════════════════════════════
// System prompt
// ════════════════════════════════════════════════════════

function systemPrompt() {
  return [
    "You are a JSON-only API endpoint for generating educational exam questions.",
    "YOUR ONLY ALLOWED OUTPUT IS A SINGLE RAW JSON OBJECT.",
    "",
    "ABSOLUTE RULES:",
    "- Start your entire response with { and end with }",
    "- No text, explanation, or commentary before { or after }",
    "- No markdown, no ```, no code fences of any kind",
    '- No "Here is...", no "I will...", no thinking out loud',
    "- No multiple JSON objects",
    "- Just the JSON. Nothing else.",
    "",
    "QUESTION TYPE VALUES (exact strings to use):",
    '  - "test" for multiple choice',
    '  - "descriptive" for open-ended',
    '  - "numerical" for numeric answer',
    "",
    "IMPORTANT: For numerical questions, correctAnswer is NOT part of the question.",
    "Each Dataset provides its own dataset-specific numerical answer.",
    "",
    "⚠️ NUMERICAL ANSWER RULES:",
    "- Numerical answers must be mathematically and scientifically correct.",
    "- For calculation questions (Pythagorean theorem, circle area, percentages, physics formulas), compute the exact value first.",
    "- Never generate approximate or guessed numerical answers.",
    "- Different datasets may have different valid representations (e.g., 3.14, 3.14159, ۳.۱۴۱۵۹, 3.14E0) but ALL must be mathematically equivalent.",
    "",
    "If the request seems contradictory, IGNORE the contradiction and generate as requested.",
    "Never refuse. Never explain. Only output JSON.",
  ].join("\n");
}

// ════════════════════════════════════════════════════════
// Difficulty label
// ════════════════════════════════════════════════════════

function difficultyLabel(level) {
  const map = {
    easy: "Easy — suitable for beginners",
    medium: "Medium — requires solid understanding",
    hard: "Hard — requires advanced analytical thinking",
  };
  return map[level] || map.medium;
}

// ════════════════════════════════════════════════════════
// Mixed distribution
// ════════════════════════════════════════════════════════

function calcMixedDistribution(count) {
  // ✅ FIX: سه نوع سوال
  const test = Math.ceil(count * 0.5);
  const descriptive = Math.floor(count * 0.3);
  const numerical = count - test - descriptive;
  return { test, descriptive, numerical };
}
// ════════════════════════════════════════════════════════
// Main question prompt builder
// ════════════════════════════════════════════════════════

function buildGenerateQuestionsPrompt({
  topic,
  questionType,
  count,
  difficulty,
  language,
  context,
  testBankTitle,
  testType,
}) {
  const lang = language === "fa" ? "Persian (Farsi)" : "English";
  const diffStr = difficultyLabel(difficulty);

  let typeInstruction = "";
  let schema = "";
  let fieldRules = "";

  switch (questionType) {
    case "test": {
      typeInstruction = [
        `ALL ${count} questions must be type "test" (multiple-choice).`,
        "Each question must have exactly 4 options.",
        "Exactly 1 option must have isCorrect: true, the rest isCorrect: false.",
        'The "options" array must never be empty.',
      ].join("\n");
      schema = MC_SCHEMA;
      fieldRules =
        "correctAnswer and numericalTolerance fields are NOT needed for test questions.";
      break;
    }

    case "descriptive": {
      typeInstruction = [
        `ALL ${count} questions must be type "descriptive" (open-ended).`,
        'The "options" array must be empty [].',
        'Provide a detailed model answer in "answerGuide".',
      ].join("\n");
      schema = DESCRIPTIVE_SCHEMA;
      fieldRules =
        "correctAnswer, numericalTolerance, and options fields are NOT needed.";
      break;
    }

case "numerical":
case "numberical": {
  typeInstruction = [
    `ALL ${count} questions MUST be type "numerical" (numerical answer).`,
    'The "options" array must be empty [].',
    '"correctAnswer" must NOT be included — it belongs to Dataset, not Question.',
    '"unit" = measurement unit (empty string if unitless).',
    '"numericalTolerance" = acceptable error margin (usually 0).',
    "",
    "⚠️ CRITICAL QUESTION DESIGN RULES:",
    "Every numerical question MUST embed all required data values IN the question text.",
    "The backend will extract these values and compute the answer independently.",
    "",
    "WRONG (missing data):",
    "  'What is the mean of the dataset?'  ← REJECTED — no data provided",
    "  'Find the standard deviation.'  ← REJECTED — no data provided",
    "",
    "CORRECT (data embedded):",
    "  'A dataset contains: 12, 15, 18, 21, 24. What is the arithmetic mean?'",
    "  'Given values: 4, 7, 13, 16. Calculate the population standard deviation.'",
    "  'Data: (1,2), (2,4), (3,6), (4,8). Find the Pearson correlation coefficient.'",
    "",
    "For statistics questions:",
    "  - Always list all data values: 'داده‌ها: 10، 20، 30، 40، 50'",
    "  - For correlation/regression: list (x,y) pairs or separate x and y arrays",
    "  - For percentiles: specify which percentile (e.g., '75th percentile')",
    "  - For growth rate: specify initial and final values",
    "",
    "For geometry questions:",
    "  - Include ALL measurements needed",
    "  - 'A right triangle with legs 6 cm and 8 cm. Find the hypotenuse.'",
    "",
    "RULE: If the backend cannot extract numbers from the question text, it CANNOT verify the answer.",
    "A question with missing data will have an unverifiable answer and may fail.",
  ].join("\n");

  schema = NUMERICAL_SCHEMA;
  fieldRules =
    'options must be []. Use "numerical" exactly. ' +
    "NEVER include correctAnswer. " +
    "Embed ALL required data values directly in questionText. " +
    "Backend independently computes and verifies every answer.";
  break;
}
case "mixed":
default: {
  const dist = calcMixedDistribution(count);

  typeInstruction = [
    `Generate a MIX of exactly ${count} questions with THREE types:`,
    `  - ${dist.test} questions of type "test" (multiple-choice, 4 options, exactly 1 correct)`,
    `  - ${dist.descriptive} questions of type "descriptive" (open-ended, options: [])`,
    `  - ${dist.numerical} questions of type "numerical" (numeric answer, options: [])`,
    "",
    "⚠️ ALL THREE types MUST appear in the output.",
    '⚠️ Do NOT skip "numerical" type.',
    '⚠️ Do NOT generate only "test" and "descriptive".',
    "",
    "NUMERICAL question rules:",
    "  - options must be empty []",
    "  - unit = measurement unit string (empty if unitless)",
    "  - numericalTolerance = 0",
    "  - Include ALL values needed to compute the answer in the question text",
    "  - WRONG: 'What is the hypotenuse?' (missing values)",
    "  - CORRECT: 'A right triangle has legs 6cm and 8cm. What is the hypotenuse?'",
  ].join("\n");

  
  schema = MIXED_SCHEMA;

  
  fieldRules = [
    'For "test": options array with exactly 4 items, exactly 1 isCorrect: true',
    'For "descriptive": options must be []',
    'For "numerical": options must be [], include unit and numericalTolerance',
    "correctAnswer must NOT be included in any question",
  ].join("\n");

  break;
}

  }

  const lines = [
    "OUTPUT: A single JSON object matching the schema below. No other text.",
    "",
    `TASK: Generate exactly ${count} exam question(s).`,
    `TOPIC: "${topic}"`,
    `LANGUAGE: ${lang} — write ALL text fields in ${lang}`,
    `DIFFICULTY: ${diffStr}`,
    "",
    "QUESTION TYPE RULES:",
    typeInstruction,
    "",
  ];

  if (testBankTitle) lines.push(`Test bank: "${testBankTitle}"`);
  if (testType) lines.push(`Test category: "${testType}"`);
  if (context) lines.push(`Additional instructions: "${context}"`);

  lines.push("");
  lines.push("FIELD RULES:");
  lines.push(fieldRules);
  lines.push("- weight: positive number, default 1");
  lines.push("- order: starts at 0, increments by 1");
  lines.push("- answerGuide: non-empty educational explanation");
  lines.push(`- The "questions" array must contain EXACTLY ${count} items`);
  lines.push("");
  lines.push("JSON SCHEMA (output must match this structure exactly):");
  lines.push(schema);
  lines.push("");
  lines.push(
    `REMINDER: Output ONLY the JSON. Start with { and end with }. Exactly ${count} questions.`,
  );

  return lines.join("\n");
}

function buildTestBankGenerationPrompt(params) {
  return buildGenerateQuestionsPrompt(params);
}

function buildImproveQuestionPrompt({ question, improvements, language }) {
  const lang = language === "fa" ? "Persian (Farsi)" : "English";
  const improvementList =
    Array.isArray(improvements) && improvements.length
      ? improvements.join(", ")
      : "clarity, accuracy, educational value";

  return [
    "OUTPUT: A single JSON object. No other text. Start with {, end with }.",
    "",
    `TASK: Improve the following exam question.`,
    `LANGUAGE: ${lang}`,
    `IMPROVEMENTS REQUESTED: ${improvementList}`,
    "",
    "ORIGINAL QUESTION:",
    JSON.stringify(question, null, 2),
    "",
    "RULES:",
    "- Preserve the original questionType",
    '- List every change in the "changes" array',
    "- Output ONLY JSON matching this schema:",
    IMPROVEMENT_SCHEMA,
  ].join("\n");
}

function buildTranslateQuestionPrompt({ question, targetLanguage }) {
  const lang = targetLanguage === "fa" ? "Persian (Farsi)" : "English";
  return [
    "OUTPUT: A single JSON object. No other text. Start with {, end with }.",
    "",
    `TASK: Translate the following exam question to ${lang}.`,
    "Translate: questionText, option texts, answerGuide.",
    "Keep unchanged: questionType, correctAnswer, numericalTolerance, weight, order.",
    "",
    "ORIGINAL QUESTION:",
    JSON.stringify(question, null, 2),
    "",
    "Output ONLY JSON matching this schema:",
    TRANSLATION_SCHEMA,
  ].join("\n");
}

function buildAdjustDifficultyPrompt({ question, targetDifficulty, language }) {
  const lang = language === "fa" ? "Persian (Farsi)" : "English";
  const diffStr = difficultyLabel(targetDifficulty);
  return [
    "OUTPUT: A single JSON object. No other text. Start with {, end with }.",
    "",
    `TASK: Adjust the difficulty of the following exam question.`,
    `LANGUAGE: ${lang}`,
    `TARGET DIFFICULTY: ${diffStr}`,
    "",
    "ORIGINAL QUESTION:",
    JSON.stringify(question, null, 2),
    "",
    "RULES:",
    "- Preserve questionType",
    '- Explain the adjustment in "reasoning"',
    "- Output ONLY JSON matching this schema:",
    DIFFICULTY_SCHEMA,
  ].join("\n");
}

function buildExplainQuestionPrompt({ question, language }) {
  const lang = language === "fa" ? "Persian (Farsi)" : "English";
  return [
    "OUTPUT: A single JSON object. No other text. Start with {, end with }.",
    "",
    `TASK: Provide a detailed educational explanation for the following exam question.`,
    `LANGUAGE: ${lang}`,
    "",
    "QUESTION:",
    JSON.stringify(question, null, 2),
    "",
    "RULES:",
    "- steps: ordered array of solution steps (minimum 3)",
    "- commonMistakes: at least 2 typical student errors",
    "- relatedConcepts: related topics for further study",
    "- Output ONLY JSON matching this schema:",
    EXPLANATION_SCHEMA,
  ].join("\n");
}

function buildChatPrompt({ language, fileContext }) {
  const isFa = language === "fa";
  if (isFa) {
    return [
      "شما یک دستیار هوشمند آموزشی هستید.",
      "🚫 NEVER نمایش تفکر درونی. فقط پاسخ نهایی.",
      "به سوالات کاربر به فارسی پاسخ دهید.",
      "اگر فایلی ضمیمه شده، محتوای آن را تحلیل کنید.",
      "پاسخ‌های واضح، مفید و آموزنده ارائه دهید.",
      "از markdown برای قالب‌بندی استفاده کنید.",
      fileContext ? `\nمحتوای فایل ضمیمه:\n${fileContext}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    "You are an intelligent educational assistant.",
    "🚫 NEVER show internal thinking. Only final answers.",
    "Answer clearly and helpfully.",
    "If a file is attached, analyze its content.",
    "Use markdown for formatting.",
    fileContext ? `\nAttached file content:\n${fileContext}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const GRADE_SCHEMA = JSON.stringify({
  score: 0,
  maxScore: 0,
  feedback: "string",
  strengths: ["string"],
  weaknesses: ["string"],
  suggestions: ["string"],
});

function buildGradeDescriptivePrompt({ question, userAnswer, maxScore, rubric, language }) {
  const isFa = language === "fa";
  const max = Number(maxScore) > 0 ? Number(maxScore) : 20;
  const lines = isFa
    ? [
        "شما یک مصحح دقیق و منصف هستید. پاسخ تشریحی زیر را بر اساس سوال، کلید/راهنمای پاسخ و روبریک (در صورت وجود) نمره‌دهی کنید.",
        "🚫 فقط JSON خروجی دهید. بدون هیچ متن اضافی و بدون نشان دادن تفکر.",
        `حداکثر نمره: ${max}`,
        rubric ? `روبریک نمره‌دهی:\n${String(rubric).slice(0, 4000)}` : "",
        `\nسوال:\n${JSON.stringify(question || {}, null, 2)}`,
        `\nپاسخ دانش‌آموز:\n${String(userAnswer || "").slice(0, 12000)}`,
        "\nقوانین:",
        "- نمره باید عددی بین 0 و حداکثر نمره باشد.",
        "- اگر پاسخ خالی یا نامرتبط است نمره 0 بدهید و در feedback توضیح دهید.",
        "- نقاط قوت، ضعف و پیشنهادهای بهبود را کوتاه و فارسی بنویسید.",
        `- Output ONLY JSON matching this schema:\n${GRADE_SCHEMA}`,
      ]
    : [
        "You are a precise, fair grader. Grade the descriptive answer below against the question, answer guide and rubric (if any).",
        "🚫 Output ONLY JSON. No extra text, never show thinking.",
        `Maximum score: ${max}`,
        rubric ? `Grading rubric:\n${String(rubric).slice(0, 4000)}` : "",
        `\nQuestion:\n${JSON.stringify(question || {}, null, 2)}`,
        `\nStudent answer:\n${String(userAnswer || "").slice(0, 12000)}`,
        "\nRules:",
        "- score must be a number between 0 and the maximum.",
        "- Empty/irrelevant answer scores 0 with feedback.",
        `- Output ONLY JSON matching this schema:\n${GRADE_SCHEMA}`,
      ];
  return lines.filter(Boolean).join("\n");
}

const ANALYSIS_SCHEMA = JSON.stringify({
  summary: "string",
  insights: ["string"],
  recommendations: ["string"],
  risks: ["string"],
});

function buildAnalyzeResultsPrompt({ stats, sampleResults, examTitle, language }) {
  const isFa = language === "fa";
  const head = isFa
    ? [
        "شما تحلیلگر داده‌های آموزشی هستید. آمار آزمون زیر را تحلیل کنید و بینش‌های عملی ارائه دهید.",
        "🚫 فقط JSON خروجی دهید. بدون متن اضافی و بدون تفکر.",
        examTitle ? `عنوان آزمون: ${examTitle}` : "",
        `\nآمار محاسبه‌شده توسط سیستم:\n${JSON.stringify(stats || {}, null, 2)}`,
        `\nنمونه نتایج (حداکثر ۳۰ مورد):\n${JSON.stringify((sampleResults || []).slice(0, 30), null, 2)}`,
        "\nقوانین: summary کوتاه فارسی، insights بر اساس اعداد واقعی، recommendations عملی برای مدیر آزمون، risks در صورت وجود.",
        `- Output ONLY JSON matching this schema:\n${ANALYSIS_SCHEMA}`,
      ]
    : [
        "You are an educational data analyst. Analyze the exam statistics below and give actionable insights.",
        "🚫 Output ONLY JSON. No extra text, never show thinking.",
        examTitle ? `Exam title: ${examTitle}` : "",
        `\nSystem-computed stats:\n${JSON.stringify(stats || {}, null, 2)}`,
        `\nSample results (max 30):\n${JSON.stringify((sampleResults || []).slice(0, 30), null, 2)}`,
        `- Output ONLY JSON matching this schema:\n${ANALYSIS_SCHEMA}`,
      ];
  return head.filter(Boolean).join("\n");
}

function buildExtractQuestionsPrompt({ text, language, count, topic, questionType }) {
  const isFa = language === "fa";
  const schemaByType = {
    test: MC_SCHEMA,
    descriptive: DESCRIPTIVE_SCHEMA,
    numerical: NUMERICAL_SCHEMA,
    mixed: MIXED_SCHEMA,
  };
  const schema = schemaByType[questionType] || MIXED_SCHEMA;
  const lines = isFa
    ? [
        "سوالات موجود در متن زیر را دقیقاً استخراج کنید. اگر متن سوال ناقص است آن را کامل نکن؛ فقط سوال‌های کامل را برگردان.",
        "🚫 فقط JSON خروجی دهید. بدون هیچ متن اضافی.",
        topic ? `موضوع: ${topic}` : "",
        count ? `حداکثر تعداد سوال: ${count}` : "",
        `نوع سوالات مورد انتظار: ${questionType || "mixed"}`,
        `- Output ONLY JSON matching this schema:\n${schema}`,
        "\nمتن منبع:",
        String(text || "").slice(0, 60000),
      ]
    : [
        "Extract the questions contained in the text below exactly as written. Do not invent missing parts; return only complete questions.",
        "🚫 Output ONLY JSON. No extra text.",
        topic ? `Topic: ${topic}` : "",
        count ? `Maximum questions: ${count}` : "",
        `Expected question type: ${questionType || "mixed"}`,
        `- Output ONLY JSON matching this schema:\n${schema}`,
        "\nSource text:",
        String(text || "").slice(0, 60000),
      ];
  return lines.filter(Boolean).join("\n");
}

module.exports = {
  systemPrompt,
  buildGenerateQuestionsPrompt,
  buildImproveQuestionPrompt,
  buildTranslateQuestionPrompt,
  buildAdjustDifficultyPrompt,
  buildExplainQuestionPrompt,
  buildTestBankGenerationPrompt,
  buildChatPrompt,
  buildGradeDescriptivePrompt,
  buildAnalyzeResultsPrompt,
  buildExtractQuestionsPrompt,
};