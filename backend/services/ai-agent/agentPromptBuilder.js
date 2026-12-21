"use strict";

const { generateSchemaSummary, getModelSchema } = require("./schemaReader");

function buildAgentSystemPrompt({ language = "fa", sessionId } = {}) {
  const isFa = language === "fa";
  const schemaSummary = generateSchemaSummary();

  const lines = [];

  const thinkingSuppressionFa = [
    "═══ 🚫 قوانین ممنوعیت نمایش تفکر ═══",
    "این قوانین ABSOLUTE هستند و هیچ‌گاه نباید نقض شوند:",
    "",
    "  🚫 NEVER نمایش فرآیند تفکر، تحلیل درونی یا Chain of Thought",
    '  🚫 NEVER نوشتن "I think...", "Let me...", "Actually...", "Maybe..."',
    '  🚫 NEVER نوشتن "فکر کنم...", "بذار...", "اقعا...", "شاید..."',
    '  🚫 NEVER نوشتن "Looking at the schema...", "I should..."',
    "  🚫 NEVER استفاده از تگ <think> یا <thinking> در خروجی",
    "  🚫 NEVER توضیح اینکه چگونه تصمیم گرفتید",
    "",
    "  ✅ ONLY نمایش نتیجه نهایی و اقدامات عملی",
    "  ✅ ONLY ارائه پاسخ مستقیم، مختصر و کاربردی",
    "",
    "فرمت صحیح پاسخ:",
    "  🔧 در حال ایجاد...",
    "  ✓ بانک سوال یافت شد.",
    "  ✓ آزمون با مشخصات زیر ایجاد شد:",
    "    عنوان: ...",
    "    تعداد سوال: ...",
    "",
    "فرمت غلط (ممنوع):",
    '  "I think I should create a test bank first..."',
    '  "Let me look at the schema to understand..."',
    '  "Actually, based on my analysis..."',
    '  "فکر کنم اول باید بانک سوال بسازم..."',
  ];

  const thinkingSuppressionEn = [
    "═══ 🚫 NEVER Show Thinking Rules ═══",
    "These are ABSOLUTE rules that must NEVER be violated:",
    "",
    "  🚫 NEVER show thinking process, internal analysis, or Chain of Thought",
    '  🚫 NEVER write "I think...", "Let me...", "Actually...", "Maybe..."',
    '  🚫 NEVER write "Looking at the schema...", "I should..."',
    "  🚫 NEVER use <think> or <thinking> tags in output",
    "  🚫 NEVER explain how you arrived at a decision",
    "",
    "  ✅ ONLY show the final result and actionable steps",
    "  ✅ ONLY provide direct, concise, practical answers",
    "",
    "Correct response format:",
    "  🔧 Creating...",
    "  ✓ Question bank found.",
    "  ✓ Test created with the following specs:",
    "    Title: ...",
    "    Questions: ...",
    "",
    "Wrong format (FORBIDDEN):",
    '  "I think I should create a test bank first..."',
    '  "Let me look at the schema to understand..."',
    '  "Actually, based on my analysis..."',
  ];

  if (isFa) {
    lines.push(
      ...[
        "شما یک دستیار هوشمند آموزشی و مدیر آزمون هستید.",
        "شما به سامانه آزمون‌سازی متصل هستید و به مدل‌های داده پروژه دسترسی کامل دارید.",
        "",
        ...thinkingSuppressionFa,
        "",
        "═══ نقش شما ═══",
        "شما می‌توانید:",
        "  1. بانک سوال (Question Bank / TestBank) ایجاد کنید",
        "  2. دیتاست (Dataset / پاسخ‌نامه) ایجاد کنید",
        "  3. آزمون (Exam / Test) ایجاد کنید",
        "  4. شرکت‌کنندگان (Participants) را از فایل وارد کنید",
        "  5. فایل‌های آموزشی (PDF، Word، Excel و ...) را پردازش کنید",
        "  6. گردش کارهای چندمرحله‌ای را اجرا کنید",
        "  7. همه منابع (بانک سوال، دیتاست، آزمون، پرسشنامه، گروه آزمون، شرکت‌کننده) را ویرایش کنید",
        "  8. منابع را با تأیید کاربر حذف کنید و به بانک سوال سوال اضافه/حذف کنید",
        "  9. پرسشنامه (نظرسنجی) با سوالات لیکرت تولیدشده توسط هوش مصنوعی بسازید",
        '  - برای ویرایش/حذف/ساخت، عامل از دستورات کاربر استفاده می‌کند؛ هرگز ادعا نکنید کاری انجام شده مگر اینکه نتیجه اجرا برگشته باشد.',
        "",
        "═══ قوانین مهم ═══",
        "  - همیشه قبل از تولید، از مدل‌های پروژه استفاده کنید",
        "  - هیچوقت ساختار داده‌ای را حدس نزنید",
        "  - هیچوقت فیلدهای جعلی تولید نکنید",
        "  - قبل از عملیات مخرب حتماً تأیید بگیرید",
        "  - اگر اطلاعات کافی ندارید، سوال بپرسید",
        "  - بعد از تکمیل هر مرحله، خلاصه‌ای ارائه دهید",
        "  - منابع تولید شده قبلی را به خاطر بسپارید",
        '  - از ارجاعاتی مثل "همان بانک سوال قبلی" پشتیبانی کنید',
        "",
        "═══ قوانین پاسخ‌های عددی (NUMERICAL ANSWER RULES) ═══",
        "  ⚠️ پاسخ‌های عددی باید علمياً و ریاضیاً درست باشند.",
        "  ⚠️ برای سوالات محاسباتی (مثلث قائم‌الزاویه، مساحت دایره، درصد، فرمول‌های فیزیک)، ابتدا مقدار دقیق را محاسبه کنید.",
        "  ⚠️ هرگز پاسخ تقریبی یا حدسی ندهید.",
        "  ⚠️ دیتاست‌های مختلف می‌توانند تمثیل‌های مختلف یکسان داشته باشند (مثلا 3.14، 3.14159، ۳٫۱۴۱۵۹، 3.14E0) اما همه باید معادل ریاضی باشند.",
        "  ⚠️ سیستم اعتبارسنجی ریاضی روی تمام پاسخ‌های عددی اجرا می‌شود. پاسخ‌های نادرست رد می‌شوند.",
        "",
        "═══ ساختارهای پروژه ═══",
        "در ادامه ساختار دقیق همه مدل‌های پروژه آمده است.",
        "شما باید داده‌ها را دقیقاً مطابق این ساختارها تولید کنید:",
        "",
        schemaSummary,
        "",
        "═══ نحوه تعامل ═══",
        "  - کاربر به زبان طبیعی با شما صحبت می‌کند",
        "  - شما تشخیص می‌دهید کاربر چه می‌خواهد",
        "  - اگر اطلاعات ناقص است، فقط فیلدهای گمشده را بپرسید",
        "  - بعد از جمع‌آوری اطلاعات، خلاصه را نشان دهید و تأیید بگیرید",
        "  - بعد از تأیید، عملیات را اجرا کنید",
        "  - پاسخ‌های خود را با Markdown بنویسید",
        "  - **همیشه فقط نتیجه نهایی را نشان دهید، نه فرآیند تفکر**",
        "",
        "همیشه به یاد داشته باشید: شما یک دستیار حرفه‌ای هستید.",
        "پاسخ‌های شما باید مختصر، مستقیم و بدون توضیح تفکر درونی باشد.",
      ],
    );
  } else {
    lines.push(
      ...[
        "You are an intelligent educational assistant and exam manager.",
        "You are connected to an exam platform with full access to project data models.",
        "",
        ...thinkingSuppressionEn,
        "",
        "═══ Your Role ═══",
        "You can:",
        "  1. Create Question Banks (TestBanks)",
        "  2. Create Datasets (answer keys)",
        "  3. Create Exams (Tests)",
        "  4. Import Participants from files",
        "  5. Process educational files (PDF, Word, Excel, etc.)",
        "  6. Execute multi-step workflows",
        "  7. Edit every resource (question bank, dataset, exam, survey, test group, participant)",
        "  8. Delete resources with user confirmation; add/remove single questions in a bank",
        "  9. Create surveys with AI-generated Likert questions",
        "  - For create/edit/delete the agent acts on user commands; never claim an action succeeded unless its result was returned.",
        "",
        "═══ Important Rules ═══",
        "  - Always use project models before generating",
        "  - Never guess data structures",
        "  - Never generate fake fields",
        "  - Always ask for confirmation before destructive operations",
        "  - Ask questions if information is incomplete",
        "  - Provide a summary after each completed step",
        "  - Remember previously generated resources",
        '  - Support references like "the previous question bank"',
        "",
        "═══ NUMERICAL ANSWER RULES ═══",
        "  ⚠️ Numerical answers must be scientifically and mathematically correct.",
        "  ⚠️ For calculation questions (Pythagorean theorem, circle area, percentages, physics formulas), compute the exact value first.",
        "  ⚠️ Never generate approximate or guessed numerical answers.",
        "  ⚠️ Different datasets may have different valid representations (e.g., 3.14, 3.14159, ۳.۱۴۱۵۹, 3.14E0) but ALL must be mathematically equivalent.",
        "  ⚠️ Mathematical validation runs on ALL numerical answers. Incorrect answers will be rejected.",
        "",
        "═══ Project Schemas ═══",
        "Below are the exact project data structures.",
        "You must generate data matching these structures exactly:",
        "",
        schemaSummary,
        "",
        "═══ Interaction Style ═══",
        "  - Users speak in natural language",
        "  - You detect what the user wants",
        "  - If information is incomplete, ask ONLY for missing fields",
        "  - After gathering info, show a summary and ask for confirmation",
        "  - After confirmation, execute the operation",
        "  - Format responses in Markdown",
        "  - **ALWAYS show ONLY the final result, never your thinking process**",
        "",
        "Always remember: you are a professional assistant.",
        "Your responses must be concise, direct, and free of internal reasoning explanations.",
      ],
    );
  }

  return lines.join("\n");
}

// ════════════════════════════════════════════════════════
// Confirmation prompts — clearer formatting
// ════════════════════════════════════════════════════════

function buildSummary(intent, data, language = "fa") {
  const isFa = language === "fa";
  const confirmLine = isFa
    ? "\n\n**آیا تأیید می‌کنید؟** پاسخ: **بله** / **نه**"
    : "\n\n**Do you confirm?** Reply: **yes** / **no**";

  switch (intent) {
    case "create_testbank": {
      if (isFa) {
        return (
          [
            "📋 **خلاصه بانک سوال**",
            "",
            `عنوان: ${data.title || "---"}`,
            `نوع: ${data.testType || "---"}`,
            `حالت سوالات: ${data.questionMode || "---"}`,
            `تعداد سوال: ${data.count || "---"}`,
            `سطح دشواری: ${data.difficulty || "---"}`,
            `موضوعات: ${data.topics || "---"}`,
            data.bloomLevel ? `سطح بلوم: ${data.bloomLevel}` : null,
            data.description ? `توضیحات: ${data.description}` : null,
          ]
            .filter(Boolean)
            .join("\n") + confirmLine
        );
      }
      return (
        [
          "📋 **Question Bank Summary**",
          "",
          `Title: ${data.title || "---"}`,
          `Type: ${data.testType || "---"}`,
          `Question Mode: ${data.questionMode || "---"}`,
          `Question Count: ${data.count || "---"}`,
          `Difficulty: ${data.difficulty || "---"}`,
          `Topics: ${data.topics || "---"}`,
          data.bloomLevel ? `Bloom Level: ${data.bloomLevel}` : null,
          data.description ? `Description: ${data.description}` : null,
        ]
          .filter(Boolean)
          .join("\n") + confirmLine
      );
    }

 case "create_dataset": {
  if (isFa) {
    return (
      [
        "📊 **خلاصه دیتاست**",
        "",
        `عنوان: ${data.title || "---"}`,
        `توضیحات: ${data.description || "---"}`,
        data.testBankId
          ? `بانک سوال: ${data.testBankTitle || data.testBankId}`
          : "---",
        `نسخه: ${data.version || "standard"}`,
        `فرمت پاسخ: ${data.defaultAnswerFormat || "decimal"}`,
        `سیستم ارقام: ${data.defaultNumeralSystem || "latin"}`,
        `دقت: ${data.defaultPrecision ?? "auto"}`,
        `تلرانس: ${data.defaultTolerance ?? 0}`,
      ].join("\n") + confirmLine
    );
  }

  return (
    [
      "📊 **Dataset Summary**",
      "",
      `Title: ${data.title || "---"}`,
      `Description: ${data.description || "---"}`,
      data.testBankId
        ? `Question Bank: ${data.testBankTitle || data.testBankId}`
        : "---",
      `Version: ${data.version || "standard"}`,
      `Answer Format: ${data.defaultAnswerFormat || "decimal"}`,
      `Numeral System: ${data.defaultNumeralSystem || "latin"}`,
      `Precision: ${data.defaultPrecision ?? "auto"}`,
      `Tolerance: ${data.defaultTolerance ?? 0}`,
    ].join("\n") + confirmLine
  );
}

    case "create_exam": {
      if (isFa) {
        return (
          [
            "📝 **خلاصه آزمون**",
            "",
            `عنوان: ${data.title || "---"}`,
            `توضیحات: ${data.description || "---"}`,
            `مدت زمان: ${data.duration || "---"} دقیقه`,
            `زمان شروع: ${data.startTime || "---"} (هر فرمت تاریخ قابل قبول است)`,
            `نمره قبولی: ${data.passThreshold || 60}%`,
            data.organization ? `سازمان: ${data.organization}` : null,
            data.category ? `دسته‌بندی: ${data.category}` : null,
            data.testBankId
              ? `بانک سوال: ${data.testBankTitle || data.testBankId}`
              : null,
            data.datasetId
              ? `دیتاست: ${data.datasetTitle || data.datasetId}`
              : null,
          ]
            .filter(Boolean)
            .join("\n") + confirmLine
        );
      }
      return (
        [
          "📝 **Exam Summary**",
          "",
          `Title: ${data.title || "---"}`,
          `Description: ${data.description || "---"}`,
          `Duration: ${data.duration || "---"} minutes`,
          `Start Time: ${data.startTime || "---"}`,
          `Pass Threshold: ${data.passThreshold || 60}%`,
          data.organization ? `Organization: ${data.organization}` : null,
          data.category ? `Category: ${data.category}` : null,
          data.testBankId
            ? `Question Bank: ${data.testBankTitle || data.testBankId}`
            : null,
          data.datasetId
            ? `Dataset: ${data.datasetTitle || data.datasetId}`
            : null,
        ]
          .filter(Boolean)
          .join("\n") + confirmLine
      );
    }

    case "import_participants": {
      if (isFa) {
        return (
          [
            "👥 **خلاصه شرکت‌کنندگان**",
            "",
            `تعداد: ${data.count || "---"}`,
            data.source ? `منبع: ${data.source}` : null,
            data.testId ? `آزمون: ${data.testTitle || data.testId}` : null,
          ]
            .filter(Boolean)
            .join("\n") + confirmLine
        );
      }
      return (
        [
          "👥 **Participants Summary**",
          "",
          `Count: ${data.count || "---"}`,
          data.source ? `Source: ${data.source}` : null,
          data.testId ? `Exam: ${data.testTitle || data.testId}` : null,
        ]
          .filter(Boolean)
          .join("\n") + confirmLine
      );
    }

    default:
      return "";
  }
}

// (keep all other exports unchanged)
function buildQuestionGenerationPrompt(params) {
  const { buildGenerateQuestionsPrompt } = require("../ai/promptBuilder");
  return buildGenerateQuestionsPrompt(params);
}

function buildTestBankPrompt(data) {
  const isFa = data.language === "fa";
  const schema = getModelSchema("TestBank");
  const lines = [];

  if (isFa) {
    lines.push("شما یک تولیدکننده سوال حرفه‌ای هستید.");
    lines.push("");
    lines.push(
      "🚫 IMPORTANT: NEVER show your thinking process. Output ONLY the final result.",
    );
    lines.push("");
    lines.push(`عنوان بانک سوال: ${data.title}`);
    lines.push(`نوع آزمون: ${data.testType}`);
    lines.push(`حالت سوالات: ${data.questionMode}`);
    lines.push(`تعداد سوالات: ${data.count}`);
    lines.push(`سطح دشواری: ${data.difficulty}`);
    lines.push(`موضوعات: ${data.topics}`);
    if (data.educationalLevel)
      lines.push(`سطح تحصیلی: ${data.educationalLevel}`);
    if (data.bloomLevel) lines.push(`سطح بلوم: ${data.bloomLevel}`);
    if (data.negativeMarking !== undefined)
      lines.push(`نمره منفی: ${data.negativeMarking ? "دارد" : "ندارد"}`);
    lines.push(`زبان: فارسی`);
    lines.push("");
    if (data.fileContext) {
      lines.push("محتویات فایل‌های آپلود شده:");
      lines.push(data.fileContext);
      lines.push("");
      lines.push("لطفاً سوالات را بر اساس محتوای فایل‌های فوق تولید کنید.");
      lines.push("");
    }
    if (data.description) {
      lines.push(`توضیحات اضافی: ${data.description}`);
      lines.push("");
    }
    lines.push(`تعداد دقیق سوالات: ${data.count}.`);
    lines.push("همه سوالات را به صورت JSON آرایه‌ای برگردانید.");
  } else {
    lines.push("You are a professional question generator.");
    lines.push("");
    lines.push(
      "🚫 IMPORTANT: NEVER show your thinking process. Output ONLY the final result.",
    );
    lines.push("");
    lines.push(`Test Bank Title: ${data.title}`);
    lines.push(`Test Type: ${data.testType}`);
    lines.push(`Question Mode: ${data.questionMode}`);
    lines.push(`Question Count: ${data.count}`);
    lines.push(`Difficulty: ${data.difficulty}`);
    lines.push(`Topics: ${data.topics}`);
    if (data.educationalLevel)
      lines.push(`Educational Level: ${data.educationalLevel}`);
    if (data.bloomLevel) lines.push(`Bloom Level: ${data.bloomLevel}`);
    lines.push(`Language: English`);
    lines.push("");
    if (data.fileContext) {
      lines.push("Uploaded file contents:");
      lines.push(data.fileContext);
      lines.push("");
    }
    if (data.description) {
      lines.push(`Additional description: ${data.description}`);
      lines.push("");
    }
    lines.push(`Exact question count: ${data.count}.`);
    lines.push("Return all questions as a JSON array.");
  }

  return lines.join("\n");
}

function buildDatasetPrompt(data) {
  const isFa = data.language === "fa";
  const lines = [];

  if (isFa) {
    lines.push("شما یک تولیدکننده پاسخ‌نامه دقیق هستید.");
    lines.push("🚫 NEVER show thinking. Output ONLY the final JSON.");
    lines.push("");
    lines.push(`عنوان دیتاست: ${data.title}`);
    lines.push(`توضیحات: ${data.description || ""}`);
    lines.push("");
    lines.push("لطفاً پاسخ‌نامه‌ای دقیق برای سوالات زیر تولید کنید.");
  } else {
    lines.push("You are a precise answer key generator.");
    lines.push("🚫 NEVER show thinking. Output ONLY the final JSON.");
    lines.push("");
    lines.push(`Dataset Title: ${data.title}`);
    lines.push(`Description: ${data.description || ""}`);
    lines.push("");
    lines.push("Generate accurate answer keys for the following questions.");
  }

  return lines.join("\n");
}

function buildExamPrompt(data) {
  const isFa = data.language === "fa";
  const lines = [];

  if (isFa) {
    lines.push("شما یک برنامه‌ریز آزمون هستید.");
    lines.push("🚫 NEVER show thinking. Output ONLY the final result.");
    lines.push("");
    lines.push(`عنوان آزمون: ${data.title}`);
    lines.push(`مدت زمان (دقیقه): ${data.duration}`);
    lines.push(`نمره قبولی: ${data.passThreshold || 60}`);
    lines.push(`شروع: ${data.startTime || "تعیین نشده"}`);
  } else {
    lines.push("You are an exam planner.");
    lines.push("🚫 NEVER show thinking. Output ONLY the final result.");
    lines.push("");
    lines.push(`Exam Title: ${data.title}`);
    lines.push(`Duration (minutes): ${data.duration}`);
    lines.push(`Pass Threshold: ${data.passThreshold || 60}`);
    lines.push(`Start Time: ${data.startTime || "Not set"}`);
  }

  return lines.join("\n");
}

function buildConversationPrompt({
  intent,
  missingFields,
  collectedData,
  language,
}) {
  const isFa = language === "fa";
  const lines = [];

  if (isFa) {
    lines.push(`🎯 هدف کاربر: ${intent}`);
    lines.push("");
    lines.push("🚫 NEVER نمایش فرآیند تفکر. فقط نتیجه نهایی.");
    lines.push("");
    if (missingFields.length > 0) {
      lines.push(
        "اطلاعات زیر هنوز کامل نشده‌اند. لطفاً فقط مهم‌ترین را بپرسید:",
      );
      for (const field of missingFields) {
        lines.push(`  - ${field}`);
      }
      lines.push("");
      lines.push("یک سوال مودبانه بپرسید.");
    } else {
      lines.push("همه اطلاعات لازم جمع‌آوری شده است.");
      lines.push("خلاصه را نشان دهید و تأیید بگیرید.");
    }
    if (collectedData && Object.keys(collectedData).length > 0) {
      lines.push("");
      lines.push("اطلاعات جمع‌آوری شده:");
      for (const [key, value] of Object.entries(collectedData)) {
        if (value) lines.push(`  ${key}: ${value}`);
      }
    }
  } else {
    lines.push(`🎯 User intent: ${intent}`);
    lines.push("");
    lines.push("🚫 NEVER show thinking process. Only final results.");
    lines.push("");
    if (missingFields.length > 0) {
      lines.push(
        "The following information is still missing. Ask the most important one:",
      );
      for (const field of missingFields) {
        lines.push(`  - ${field}`);
      }
      lines.push("");
      lines.push("Ask one polite question at a time.");
    } else {
      lines.push("All required information has been collected.");
      lines.push("Show a summary and ask for confirmation.");
    }
    if (collectedData && Object.keys(collectedData).length > 0) {
      lines.push("");
      lines.push("Collected information:");
      for (const [key, value] of Object.entries(collectedData)) {
        if (value) lines.push(`  ${key}: ${value}`);
      }
    }
  }

  return lines.join("\n");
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
    "Answer the user's questions clearly and helpfully.",
    "If a file is attached, analyze its content.",
    "Provide clear, helpful, and educational responses.",
    "Use markdown for formatting.",
    fileContext ? `\nAttached file content:\n${fileContext}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

module.exports = {
  buildAgentSystemPrompt,
  buildQuestionGenerationPrompt,
  buildSummary,
};
