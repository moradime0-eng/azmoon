"use strict";

const SchemaReader = require("./schemaReader");
const { getToolsDescription } = require("./toolRegistry");
const ConversationManager = require("./conversationManager");
const knowledgeAction = require("./actions/knowledgeAction");
const Jalali = require("../../utils/jalali");

const MAX_CONTEXT_CHARS = 12000;

function _relevantModels(intent) {
  switch (intent) {
    case "create_testbank":
      return ["TestBank"];
    case "create_dataset":
      return ["Dataset", "TestBank"];
    case "create_exam":
      return ["Test"];
    case "create_testgroup":
      return ["TestGroup"];
    case "import_participants":
      return ["Participant"];
    default:
      return [];
  }
}

/**
 * ساخت Context بهینه.
 *
 * @param {object} options
 * @param {string} options.sessionId
 * @param {string} options.userMessage
 * @param {string} options.intent
 * @param {string} [options.language='fa']
 * @param {boolean} [options.includeSchema=false]
 * @param {boolean} [options.includeTools=true]
 * @param {boolean} [options.includeKnowledge=true]
 * @param {boolean} [options.includeMemory=true]
 * @param {boolean} [options.includeOverview=false]
 * @returns {Promise<string>}
 */
async function buildContext(options = {}) {
  const {
    sessionId,
    userMessage,
    intent,
    language = "fa",
    includeSchema = false,
    includeTools = true,
    includeKnowledge = true,
    includeMemory = true,
    includeOverview = false,
  } = options;

  const isFa = language === "fa";
  const parts = [];
  let budget = MAX_CONTEXT_CHARS;

  const push = (text) => {
    if (!text) return false;
    if (text.length > budget) return false;
    budget -= text.length;
    parts.push(text);
    return true;
  };

  const now = new Date();
  push(
    [
      isFa ? "═══ اطلاعات زمانی ═══" : "═══ Time ═══",
      isFa
        ? `امروز: ${Jalali.formatJalali(now, false)} (${Jalali.todayJalaliShort(now)} شمسی / ${now.toISOString().split("T")[0]} میلادی)`
        : `Today: ${now.toISOString().split("T")[0]}`,
      "",
    ].join("\n"),
  );

  // ── ۱. آمار واقعی سیستم (مشکل ۸) ────────────────────────
  if (includeOverview) {
    try {
      const crud = require("./actions/crudAction");
      const { overview } = await crud.getSystemOverview();
      push(
        [
          isFa ? "═══ وضعیت فعلی سیستم ═══" : "═══ System State ═══",
          isFa
            ? `بانک سوال: ${overview.testBanks} | دیتاست: ${overview.datasets} | ` +
              `آزمون: ${overview.exams} (${overview.activeExams} فعال) | ` +
              `گروه: ${overview.testGroups} | شرکت‌کننده: ${overview.participants} | نتیجه: ${overview.results}`
            : `Banks: ${overview.testBanks} | Datasets: ${overview.datasets} | Exams: ${overview.exams}`,
          "",
        ].join("\n"),
      );
    } catch (err) {
      console.warn("[ContextBuilder] آمار سیستم در دسترس نیست:", err.message);
    }
  }

  // ── ۲. حافظه منابع سشن ──────────────────────────────────
  if (includeMemory && sessionId) {
    try {
      const session = ConversationManager.getSession(sessionId);
      const resources = session?.memory?.resources || [];
      if (resources.length > 0) {
        const lines = [
          isFa
            ? "═══ منابع ساخته‌شده در این گفتگو ═══"
            : "═══ Session resources ═══",
        ];
        for (const r of resources.slice(-8)) {
          lines.push(`  - ${r.type}: «${r.title}» (id: ${r.id})`);
        }
        lines.push("");
        push(lines.join("\n"));
      }

      // میانبرهای «آخرین ...» — برای حل ارجاعاتی مثل «همان بانک قبلی»
      const m = session?.memory;
      if (m?.lastTestBankId || m?.lastDatasetId || m?.lastExamId) {
        const lines = [isFa ? "═══ آخرین منابع ═══" : "═══ Last resources ═══"];
        if (m.lastTestBankId)
          lines.push(
            `  آخرین بانک سوال: «${m.lastTestBankTitle}» (${m.lastTestBankId})`,
          );
        if (m.lastDatasetId)
          lines.push(
            `  آخرین دیتاست: «${m.lastDatasetTitle}» (${m.lastDatasetId})`,
          );
        if (m.lastExamId)
          lines.push(`  آخرین آزمون: «${m.lastExamTitle}» (${m.lastExamId})`);
        lines.push("");
        push(lines.join("\n"));
      }
    } catch (err) {
      console.warn("[ContextBuilder] خطای حافظه:", err.message);
    }
  }

  // ── ۳. Schema (فقط مدل‌های مرتبط) ───────────────────────
  if (includeSchema) {
    try {
      const models = _relevantModels(intent);
      if (models.length > 0) {
        const schemas = SchemaReader.readAllSchemas();
        const lines = [isFa ? "═══ ساختار داده ═══" : "═══ Schemas ═══"];
        for (const name of models) {
          const model = schemas.models?.[name];
          if (!model) continue;
          lines.push(`  ${name}:`);
          for (const [field, d] of Object.entries(model.fields || {})) {
            const req = d.required ? "*" : "";
            const en = d.enum ? ` [${d.enum.join("|")}]` : "";
            lines.push(`    ${field}${req}: ${d.type}${en}`);
          }
        }
        lines.push("");
        push(lines.join("\n"));
      }
    } catch (err) {
      console.warn("[ContextBuilder] خطای schema:", err.message);
    }
  }

  // ── ۴. ابزارها ──────────────────────────────────────────
  if (includeTools) {
    try {
      push(getToolsDescription() + "\n");
    } catch (err) {
      console.warn("[ContextBuilder] خطای ابزارها:", err.message);
    }
  }

  // ── ۵. دانش (مشکل ۷) ────────────────────────────────────
  if (includeKnowledge && userMessage) {
    try {
      const knowledge = await knowledgeAction.buildKnowledgeContext(
        userMessage,
        sessionId,
        { limit: 3, maxChars: Math.min(budget, 5000) },
      );
      if (knowledge) push(knowledge + "\n");
    } catch (err) {
      console.warn("[ContextBuilder] خطای دانش:", err.message);
    }
  }

  return parts.join("\n");
}

module.exports = { buildContext };
