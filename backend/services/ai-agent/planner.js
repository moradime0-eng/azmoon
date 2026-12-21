"use strict";

const { chatCompletionText } = require("../ai/openRouterClient");
const SchemaReader = require("./schemaReader");
const ConversationManager = require("./conversationManager");
const AIResourceMemory = require("../../models/AIResourceMemory");
const { buildKnowledgeContext } = require("./actions/knowledgeAction");

const VALID_STEP_TYPES = [
  "create_testbank",
  "create_dataset",
  "create_exam",
  "import_participants",
  "search_knowledge",
  "analyze_document",
];

// Strip thinking from planner output
function _stripThinking(text) {
  if (!text || typeof text !== "string") return text;
  let cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .replace(/<analysis>[\s\S]*?<\/analysis>/gi, "")
    .replace(/\*\*Thinking\*\*:[\s\S]*?\n\n/gi, "")
    .replace(/\*\*Analysis\*\*:[\s\S]*?\n\n/gi, "");
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");
  return cleaned.trim() || text.trim();
}

function _extractPlanJSON(raw) {
  if (!raw) return null;
  const stripped = _stripThinking(raw);
  try {
    return JSON.parse(stripped);
  } catch (_) {}
  try {
    return JSON.parse(raw);
  } catch (_) {}

  const fence = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch (_) {}
  }
  return null;
}

async function createPlan(options) {
  const {
    userMessage,
    intent,
    sessionId,
    language = "fa",
    extractedParams = {},
  } = options;
  const isFa = language === "fa";

  const contextParts = [];
  const schemas = SchemaReader.readAllSchemas();
  const relevant = ["TestBank", "Dataset", "Test", "Participant"];

  contextParts.push(isFa ? "مدل‌های پروژه:" : "Project models:");
  for (const name of relevant) {
    const m = schemas.models[name];
    if (m) contextParts.push(`  ${name}: ${Object.keys(m.fields).join(", ")}`);
  }

  try {
    const resources = await AIResourceMemory.find({ sessionId, isActive: true })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean();
    if (resources.length) {
      contextParts.push(isFa ? "منابع قبلی:" : "Previous resources:");
      resources.forEach((r) =>
        contextParts.push(`  - ${r.resourceType}: ${r.title}`),
      );
    }
  } catch (_) {}

  const systemPrompt = isFa
    ? "شما یک برنامه‌ریز دقیق هستید. فقط JSON خالص خروجی دهید. هیچ توضیح یا تفکری نشان ندهید."
    : "You are a precise planner. Output ONLY clean JSON. Never show thinking or explanations.";

  const userPrompt = isFa
    ? `درخواست: "${userMessage}"\nهدف: ${intent}\n\n${contextParts.join("\n")}\n\nپارامترها:\n${JSON.stringify(extractedParams, null, 2)}\n\nفقط JSON برگردان.`
    : `Request: "${userMessage}"\nIntent: ${intent}\n\n${contextParts.join("\n")}\n\nParameters:\n${JSON.stringify(extractedParams, null, 2)}\n\nReturn ONLY JSON.`;

  try {
    const raw = await chatCompletionText(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      { temperature: 0.1, maxTokens: 800 },
    );

    const parsed = _extractPlanJSON(raw);

    if (!parsed || !Array.isArray(parsed.steps)) {
      return _createFallbackPlan(intent, extractedParams, isFa);
    }

    const validSteps = parsed.steps
      .filter((s) => s && s.name && VALID_STEP_TYPES.includes(s.type))
      .map((s) => ({
        name: String(s.name).trim(),
        type: s.type,
        dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
        input: s.input || {},
        status: "pending",
      }));

    const summary = _buildSummary(parsed.description || "", validSteps, isFa);

    return {
      plan: {
        description: _stripThinking(parsed.description || ""),
        steps: validSteps,
      },
      summary: _stripThinking(summary),
      missingInfo: Array.isArray(parsed.missingInfo) ? parsed.missingInfo : [],
    };
  } catch (err) {
    console.error("[Planner] Error:", err.message);
    return _createFallbackPlan(intent, extractedParams, isFa);
  }
}

function _createFallbackPlan(intent, params, isFa) {
  const steps = [
    {
      name: isFa ? "اجرای مستقیم" : "Direct execution",
      type: intent,
      dependsOn: [],
      input: params,
      status: "pending",
    },
  ];

  const desc = isFa
    ? "اجرای مستقیم درخواست کاربر"
    : "Direct execution of user request";
  return {
    plan: { description: desc, steps },
    summary: _buildSummary(desc, steps, isFa),
    missingInfo: [],
  };
}

function _buildSummary(desc, steps, isFa) {
  const lines = isFa
    ? ["📋 **برنامه عملیاتی:**", "", desc || "", ""]
    : ["📋 **Execution Plan:**", "", desc || "", ""];

  steps.forEach((s, i) => {
    lines.push(
      isFa
        ? `  ${i + 1}. ${s.name} (${s.type})`
        : `  ${i + 1}. ${s.name} (${s.type})`,
    );
  });

  lines.push(
    isFa
      ? "\n**آیا این برنامه مورد تأیید است؟** (بله / نه)"
      : "\n**Do you approve this plan?** (yes / no)",
  );

  return lines.join("\n");
}

module.exports = { createPlan };
