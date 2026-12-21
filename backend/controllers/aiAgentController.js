"use strict";

const aiAgent = require("../services/ai-agent");
const { sendSuccess, sendError } = require("../utils/response");

// ─── کمکی‌ها ──────────────────────────────────────────────

function optionalString(value, fallback = "") {
  return value && typeof value === "string" ? value.trim() : fallback;
}

function safeSessionId(req) {
  return (
    optionalString(req.body?.sessionId) ||
    optionalString(req.query?.sessionId) ||
    req.user?._id?.toString() ||
    "default"
  );
}

function safeLanguage(value) {
  return value === "en" ? "en" : "fa";
}

function safeContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const ctx = {};

  if (typeof raw.version === "number") ctx.version = raw.version;

  if (raw.slots && typeof raw.slots === "object") {
    ctx.slots = {};
    const allowedSlots = [
      "testBankId", "testBankTitle", "datasetId", "datasetTitle",
      "examId", "examTitle", "surveyId", "surveyTitle",
      "testGroupId", "testGroupTitle", "description", "topics", "count",
      "difficulty", "questionMode",
    ];
    for (const key of allowedSlots) {
      if (raw.slots[key] !== undefined) ctx.slots[key] = raw.slots[key];
    }
  }

  if (Array.isArray(raw.createdResources)) {
    ctx.createdResources = raw.createdResources
      .filter((r) => r && typeof r === "object" && r.id && r.type)
      .slice(0, 50)
      .map((r) => ({
        type: String(r.type),
        id: String(r.id),
        title: String(r.title || ""),
        createdAt: r.createdAt ? String(r.createdAt) : new Date().toISOString(),
        parentId: r.parentId ? String(r.parentId) : undefined,
      }));
  }

  const refFields = ["lastTestBank", "lastDataset", "lastExam", "lastSurvey", "lastTestGroup"];
  for (const field of refFields) {
    const val = raw[field];
    if (!val) continue;

    if (typeof val === "object" && val.id) {
      ctx[field] = {
        type: String(val.type || ""),
        id: String(val.id),
        title: String(val.title || ""),
        createdAt: val.createdAt ? String(val.createdAt) : new Date().toISOString(),
      };
    } else if (typeof val === "string" && val.trim()) {
      const fallbackId = raw.slots?.testBankId || raw.slots?.datasetId || null;
      if (fallbackId) {
        ctx[field] = {
          type: field === "lastTestBank" ? "testbank" : field === "lastDataset" ? "dataset" : "exam",
          id: String(fallbackId),
          title: val.trim(),
          createdAt: new Date().toISOString(),
        };
      }
    }
  }

  if (raw.pendingIntent !== undefined) ctx.pendingIntent = raw.pendingIntent;
  if (raw.updatedAt) ctx.updatedAt = String(raw.updatedAt);

  return Object.keys(ctx).length > 0 ? ctx : null;
}

// ════════════════════════════════════════════════════════
// Idempotency
// ════════════════════════════════════════════════════════

const _pendingRequests = new Map();
const PENDING_TTL_MS = 180_000;

function _makePendingKey(sessionId, message) {
  return `${sessionId}:${message.slice(0, 80)}`;
}

function _registerPending(key) {
  _pendingRequests.set(key, Date.now());
  setTimeout(() => { _pendingRequests.delete(key); }, PENDING_TTL_MS).unref?.();
}

function _clearPending(key) {
  _pendingRequests.delete(key);
}

function _isPending(key) {
  const ts = _pendingRequests.get(key);
  if (!ts) return false;
  if (Date.now() - ts > PENDING_TTL_MS) {
    _pendingRequests.delete(key);
    return false;
  }
  return true;
}

// ════════════════════════════════════════════════════════
// Upload Job Manager
// ════════════════════════════════════════════════════════

const _uploadJobs = new Map();
const JOB_TTL_MS = 60 * 60 * 1000; // 60 دقیقه

function _getJob(key) {
  const job = _uploadJobs.get(key);
  if (!job) return null;
  if (Date.now() - job.startedAt > JOB_TTL_MS) {
    _uploadJobs.delete(key);
    return null;
  }
  return job;
}

function _setJob(key, data) {
  _uploadJobs.set(key, { ...data, startedAt: Date.now() });
  setTimeout(() => _uploadJobs.delete(key), JOB_TTL_MS).unref?.();
}

function _makeUploadKey(sessionId, fileName, fileSize) {
  return `upload:${sessionId}:${fileName}:${fileSize}`;
}

// ════════════════════════════════════════════════════════
// POST /api/ai/agent/message
// ════════════════════════════════════════════════════════

async function processMessage(req, res) {
  const sessionId = safeSessionId(req);
  const message = optionalString(req.body.message);
  let pendingKey = null;

  try {
    if (!message) return sendError(res, "پیام الزامی است", 400);
    if (message.length > 5000) return sendError(res, "پیام بیش از حد طولانی است", 400);

    pendingKey = _makePendingKey(sessionId, message);

    if (_isPending(pendingKey)) {
      console.warn(`[Controller] ⚠️ Duplicate request — session="${sessionId}" msg="${message.slice(0, 40)}..."`);
      return res.status(429).json({
        success: false,
        message: "درخواست قبلی هنوز در حال پردازش است. لطفاً چند لحظه صبر کنید.",
        retryAfter: 5,
      });
    }

    _registerPending(pendingKey);

    const language = safeLanguage(req.body.language);
    const model = optionalString(req.body.model) || undefined;
    const history = Array.isArray(req.body.history) ? req.body.history : [];
    const context = safeContext(req.body.context);

    if (context) {
      console.debug("[Controller] Received frontend context:", {
        lastTestBank: context.lastTestBank,
        lastDataset: context.lastDataset,
        resourceCount: context.createdResources?.length ?? 0,
        slots: context.slots,
      });
    }

    const result = await aiAgent.processMessage(message, {
      sessionId,
      history,
      language,
      model,
      context,
    });

    const response = {
      success: true,
      reply: result.reply,
      action: result.action,
      intent: result.intent || null,
      sessionId,
    };

    if (result.wizard) {
      response.wizard = {
        progress: result.wizard.progress || null,
        field: result.wizard.field || null,
        error: result.wizard.error || null,
      };
    }

    if (result.tool) response.tool = result.tool;
    if (result.result) response.result = _slimResult(result.result);
    if (result.error) response.error = result.error;

    if (result.export) {
      response.export = {
        resourceType: String(result.export.resourceType || ""),
        resourceId: String(result.export.resourceId || ""),
        resourceTitle: String(result.export.resourceTitle || ""),
      };

      if (
        result.export.resourceType === "excel" &&
        result.export.resourceId === "generated" &&
        result.export._buffer
      ) {
        response.export._hasBuffer = true;
        response.export._bufferBase64 = result.export._buffer.toString("base64");
        response.export._filename = result.export._filename || "export.xlsx";
      }
    }

    _clearPending(pendingKey);
    return res.json(response);
  } catch (err) {
    if (pendingKey) _clearPending(pendingKey);
    console.error("[AIAgent Controller] خطا:", err);
    return sendError(res, err.message || "خطای داخلی ایجنت", 500);
  }
}

function _slimResult(result) {
  if (!result || typeof result !== "object") return result;
  const slim = {
    resourceType: result.resourceType,
    resourceId: result.resourceId,
    title: result.title,
  };
  if (result.questionCount !== undefined) slim.questionCount = result.questionCount;
  if (result.participantCount !== undefined) slim.participantCount = result.participantCount;
  if (result.startTimeJalali) slim.startTimeJalali = result.startTimeJalali;
  if (result.startTimeISO) slim.startTimeISO = result.startTimeISO;
  if (result.items) slim.items = result.items;
  if (result.count !== undefined) slim.count = result.count;
  if (result.overview) slim.overview = result.overview;
  // Fields needed by the AI chat UI (navigate / copy / resume) that were
  // previously stripped before reaching the frontend.
  if (result.testCode) slim.testCode = result.testCode;
  if (result.slug) slim.slug = result.slug;
  if (result.stageCount !== undefined) slim.stageCount = result.stageCount;
  if (result.answerCount !== undefined) slim.answerCount = result.answerCount;
  if (result.updatedFields) slim.updatedFields = result.updatedFields;
  if (result.deletedResults !== undefined) slim.deletedResults = result.deletedResults;
  if (result.deletedResponses !== undefined) slim.deletedResponses = result.deletedResponses;
  if (result.deletedDatasets !== undefined) slim.deletedDatasets = result.deletedDatasets;
  if (result.imported !== undefined) {
    slim.imported = result.imported;
    slim.skipped = result.skipped;
    slim.errors = result.errors;
  }
  return slim;
}

// ════════════════════════════════════════════════════════
// POST /api/ai/agent/upload
// ✅ FIX: برای فایل‌های شرکت‌کننده sync است، برای بقیه background
// ════════════════════════════════════════════════════════

async function uploadFile(req, res) {
  try {
    if (!req.file) return sendError(res, "فایل الزامی است", 400);

    const sessionId = safeSessionId(req);
    const language = safeLanguage(req.body.language);
    const model = optionalString(req.body.model) || undefined;
    const message = optionalString(req.body.message) || "";

    const decodedFileName = (() => {
      try {
        return Buffer.from(req.file.originalname, "latin1").toString("utf8");
      } catch {
        return req.file.originalname;
      }
    })();

    const fileSize = req.file.size;
    const uploadKey = _makeUploadKey(sessionId, decodedFileName, fileSize);

    console.log(
      `[Controller] uploadFile: session="${sessionId}" ` +
      `file="${decodedFileName}" size=${fileSize} ` +
      `msg="${message.slice(0, 50)}"`,
    );

    // ── بررسی job موجود ──────────────────────────────────
    const existingJob = _getJob(uploadKey);

    if (existingJob) {
      if (existingJob.status === "processing") {
        console.log(`[Controller] Upload already processing: "${decodedFileName}"`);
        return res.status(202).json({
          success: true,
          processing: true,
          jobKey: uploadKey,
          message: "فایل در حال پردازش است. لطفاً چند لحظه صبر کنید.",
          reply: `📄 فایل **"${decodedFileName}"** در حال پردازش است...\n\n⏳ لطفاً چند لحظه صبر کنید.`,
          action: "file_processing",
          sessionId,
        });
      }

      if (existingJob.status === "done") {
        console.log(`[Controller] Upload already done: "${decodedFileName}" — returning cached result`);
        _uploadJobs.delete(uploadKey);
        return sendSuccess(res, { ...existingJob.result, sessionId, cached: true });
      }

      if (existingJob.status === "error") {
        console.log(`[Controller] Previous upload failed, retrying: "${decodedFileName}"`);
        _uploadJobs.delete(uploadKey);
      }
    }

    
    const isExcelFile = /\.(xlsx|xls|csv)$/i.test(decodedFileName);

    const ConversationManager = require("../services/ai-agent/conversationManager");
    const sessionObj = ConversationManager.getSession(sessionId);
    const currentIntent = sessionObj?.currentIntent || null;
    const collected = sessionObj?._collectedData || {};

    const hasParticipantContext =
      currentIntent === "import_participants" &&
      (collected.testId || collected.testCode || collected.testTitle);

    const shouldProcessSync = isExcelFile && (hasParticipantContext || message.trim() === "");

    if (shouldProcessSync) {
      // ── پردازش sync ──────────────────────────────────
      console.log(`[Controller] Processing upload SYNC: "${decodedFileName}" (isExcel=${isExcelFile}, hasParticipantCtx=${hasParticipantContext})`);

      _setJob(uploadKey, { status: "processing" });

      try {
        const result = await aiAgent.processMessage(message, {
          sessionId,
          language,
          model,
          fileBuffer: req.file.buffer,
          fileName: decodedFileName,
        });

        _uploadJobs.delete(uploadKey);

        console.log(`[Controller] Sync upload done: "${decodedFileName}" action=${result.action}`);

        return sendSuccess(res, {
          reply: result.reply,
          action: result.action,
          intent: result.intent || null,
          metadata: result.metadata || null,
          wizard: result.wizard || null,
          result: result.result ? _slimResult(result.result) : null,
          sessionId,
        });
      } catch (err) {
        _uploadJobs.delete(uploadKey);
        console.error(`[Controller] Sync upload error: "${decodedFileName}"`, err.message);
        return sendError(res, err.message || "خطا در پردازش فایل", 500);
      }
    }

    // ── پردازش background (PDF، فایل‌های بزرگ، ...) ──────
    _setJob(uploadKey, { status: "processing" });

    const wantsTestBank =
      /(?:بانک|سوال|بساز|ایجاد|create|question|bank|generate|تولید)/i.test(message);

const immediateReply = wantsTestBank
  ? [
      `📄 **فایل "${decodedFileName}" دریافت شد.**`,
      `🔧 **در حال پردازش فایل و ساخت بانک سوال...**`,
      ``,
      `⏳ مدت زمان این عملیات به حجم فایل بستگی دارد.`,
      `✅ **پس از اتمام، نتیجه به‌صورت خودکار در همین گفتگو نمایش داده می‌شود.**`,
    ].join("\n")
  : [
      `📄 **فایل "${decodedFileName}" دریافت شد.**`,
      `⏳ **در حال پردازش...**`,
      `✅ **پس از اتمام، نتیجه در همین گفتگو نمایش داده می‌شود.**`,
    ].join("\n");

    res.status(202).json({
      success: true,
      processing: true,
      jobKey: uploadKey,
      reply: immediateReply,
      action: "file_processing",
      sessionId,
    });

    _processUploadInBackground({
      uploadKey,
      message,
      buffer: req.file.buffer,
      fileName: decodedFileName,
      sessionId,
      language,
      model,
    });

  } catch (err) {
    console.error("[AIAgent Controller] خطای آپلود:", err);
    if (!res.headersSent) {
      return sendError(res, err.message || "خطا در پردازش فایل", 500);
    }
  }
}

async function _processUploadInBackground({
  uploadKey,
  message,
  buffer,
  fileName,
  sessionId,
  language,
  model,
}) {
  console.log(`[Controller] Background processing started: "${fileName}"`);

  try {
    const result = await aiAgent.processMessage(message, {
      sessionId,
      language,
      model,
      fileBuffer: buffer,
      fileName,
    });

    // ✅ FIX: اگر file_processed برگشت ولی بانک سوال نساخت، دوباره تلاش کن
    if (
      result.action === "file_processed" &&
      /(?:بانک|سوال|بساز|ایجاد|create|generate|تولید)/i.test(message || "")
    ) {
      console.log(
        `[Controller] file_processed but testbank requested — retrying bank creation for "${fileName}"`,
      );

      try {
        const retryResult = await aiAgent.processMessage(message, {
          sessionId,
          language,
          model,
        });

        if (retryResult.action === "executed" && retryResult.result?.resourceId) {
          const jobResult = {
            sessionId,
            reply: retryResult.reply,
            action: retryResult.action,
            intent: retryResult.intent || null,
            metadata: result.metadata || null,
            result: retryResult.result ? _slimResult(retryResult.result) : null,
          };

          _setJob(uploadKey, { status: "done", result: jobResult });

          console.log(
            `[Controller] Retry succeeded: "${fileName}" action=${retryResult.action}`,
          );
          return;
        }
      } catch (retryErr) {
        console.warn(
          `[Controller] Retry failed for "${fileName}":`,
          retryErr.message,
        );
      }
    }

    const jobResult = {
      sessionId,
      reply: result.reply,
      action: result.action,
      intent: result.intent || null,
      metadata: result.metadata || null,
      wizard: result.wizard || null,
      result: result.result ? _slimResult(result.result) : null,
    };

    _setJob(uploadKey, { status: "done", result: jobResult });

    console.log(
      `[Controller] Background processing done: "${fileName}" action=${result.action}`,
    );
  } catch (err) {
    console.error(
      `[Controller] Background processing error: "${fileName}"`,
      err.message,
    );
    _setJob(uploadKey, {
      status: "error",
      error: err.message,
      result: {
        reply: `❌ خطا در پردازش فایل: ${err.message}`,
        action: "error",
      },
    });
  }
}
// ════════════════════════════════════════════════════════
// GET /api/ai/agent/upload/status/:jobKey
// ════════════════════════════════════════════════════════

async function getUploadStatus(req, res) {
  try {
    const { jobKey } = req.params;
    if (!jobKey) return sendError(res, "jobKey الزامی است", 400);

    const job = _getJob(jobKey);

    if (!job) {
      return res.json({
        success: true,
        status: "not_found",
        message: "job یافت نشد یا منقضی شده است",
      });
    }

    if (job.status === "processing") {
      return res.json({
        success: true,
        status: "processing",
        message: "در حال پردازش...",
        elapsed: Math.round((Date.now() - job.startedAt) / 1000),
      });
    }

    if (job.status === "done") {
      _uploadJobs.delete(jobKey);
      return res.json({
        success: true,
        status: "done",
        ...job.result,
      });
    }

    if (job.status === "error") {
      _uploadJobs.delete(jobKey);
      return res.json({
        success: false,
        status: "error",
        error: job.error,
        reply: job.result?.reply || "خطا در پردازش فایل",
        action: "error",
      });
    }

    return res.json({ success: true, status: job.status });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

// ════════════════════════════════════════════════════════
// GET /api/ai/agent/session/:sessionId
// ════════════════════════════════════════════════════════

async function getSession(req, res) {
  try {
    const { sessionId } = req.params;
    if (!sessionId) return sendError(res, "شناسه سشن الزامی است", 400);

    const CM = require("../services/ai-agent/conversationManager");
    const session = CM.getSession(sessionId);

    if (!session) {
      return sendSuccess(res, {
        sessionId,
        intent: null,
        step: null,
        historyCount: 0,
        wizardActive: false,
        wizardField: null,
        memory: { resources: [] },
        uploadedFiles: [],
      });
    }

    return sendSuccess(res, {
      sessionId,
      intent: session.currentIntent,
      step: session.currentStep,
      historyCount: session.history?.length || 0,
      wizardActive: !!session.wizardState,
      wizardField: session.wizardState?.pending || null,
      memory: { resources: session.memory?.resources || [] },
      uploadedFiles: (session.uploadedFiles || []).map((f) => ({
        originalName: f.originalName,
        category: f.mimeType,
        size: f.size,
        uploadedAt: f.uploadedAt,
      })),
    });
  } catch (err) {
    console.error("[AIAgent Controller] خطای سشن:", err);
    return sendError(res, err.message, 500);
  }
}

// ════════════════════════════════════════════════════════
// POST /api/ai/agent/reset
// ════════════════════════════════════════════════════════

async function resetSession(req, res) {
  try {
    const sessionId = safeSessionId(req);
    const CM = require("../services/ai-agent/conversationManager");
    await CM.resetSession(sessionId);
    return sendSuccess(res, { message: "سشن ریست شد", sessionId });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

// ════════════════════════════════════════════════════════
// GET /api/ai/agent/schema
// ════════════════════════════════════════════════════════

async function getSchema(req, res) {
  try {
    const { generateSchemaSummary } = require("../services/ai-agent/schemaReader");
    return sendSuccess(res, { schema: generateSchemaSummary() });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

// ════════════════════════════════════════════════════════
// POST /api/ai/agent/export
// ════════════════════════════════════════════════════════

async function exportResource(req, res) {
  try {
    const { resourceType, resourceId, format } = req.body;

    if (!resourceType || !resourceId) {
      return sendError(res, "resourceType و resourceId الزامی هستند", 400);
    }

    if (resourceType === "excel" && resourceId === "generated") {
      return sendError(res, "فایل منقضی شده است. لطفاً دوباره درخواست دهید.", 410);
    }

    const validTypes = ["testbank", "dataset", "exam"];
    if (!validTypes.includes(resourceType)) {
      return sendError(res, `نوع منبع نامعتبر: ${resourceType}`, 400);
    }

    console.log(`[AIAgent] Export: ${resourceType} / ${resourceId}`);

    const exportAction = require("../services/ai-agent/actions/exportAction");
    const result = await exportAction.execute({ resourceType, resourceId, format });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`);
    res.setHeader("Content-Length", result.buffer.length);
    res.setHeader("X-Resource-Title", encodeURIComponent(result.title || ""));
    res.setHeader("X-Question-Count", String(result.questionCount || 0));
    res.setHeader("Cache-Control", "no-cache");

    return res.end(result.buffer);
  } catch (err) {
    console.error("[AIAgent Controller] خطای export:", err);
    if (err.message.includes("یافت نشد")) return sendError(res, err.message, 404);
    if (err.message.includes("هیچ سوالی ندارد") || err.message.includes("هیچ سوال")) return sendError(res, err.message, 422);
    return sendError(res, err.message || "خطا در export", 500);
  }
}

// ════════════════════════════════════════════════════════
// POST /api/ai/agent/export-generated
// ════════════════════════════════════════════════════════

async function exportGenerated(req, res) {
  try {
    const { bufferBase64, filename, title } = req.body;

    if (!bufferBase64) return sendError(res, "داده‌ای برای دانلود وجود ندارد", 400);

    let buffer;
    try {
      buffer = Buffer.from(bufferBase64, "base64");
    } catch (e) {
      return sendError(res, "داده نامعتبر است", 400);
    }

    const safeFilename = filename || `export_${Date.now()}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("X-Resource-Title", encodeURIComponent(title || ""));
    res.setHeader("Cache-Control", "no-cache");

    return res.end(buffer);
  } catch (err) {
    console.error("[AIAgent Controller] خطای export-generated:", err);
    return sendError(res, err.message || "خطا در دانلود فایل", 500);
  }
}

// ════════════════════════════════════════════════════════
// Knowledge endpoints
// ════════════════════════════════════════════════════════

async function listKnowledgeDocuments(req, res) {
  try {
    const knowledgeAction = require("../services/ai-agent/actions/knowledgeAction");
    const sessionId = optionalString(req.query.sessionId);

    const documents = sessionId
      ? await knowledgeAction.getSessionDocuments(sessionId)
      : await knowledgeAction.listAllDocuments({ limit: 50 });

    return sendSuccess(res, { documents });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

async function searchKnowledge(req, res) {
  try {
    const query = optionalString(req.body.query);
    if (!query) return sendError(res, "متن جستجو الزامی است", 400);

    const knowledgeAction = require("../services/ai-agent/actions/knowledgeAction");
    const results = await knowledgeAction.search({
      query,
      sessionId: optionalString(req.body.sessionId) || undefined,
      limit: Math.min(parseInt(req.body.limit, 10) || 10, 50),
    });

    return sendSuccess(res, { results, count: results.length });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

async function deleteKnowledgeDocument(req, res) {
  try {
    const { documentId } = req.params;
    if (!documentId) return sendError(res, "شناسه سند الزامی است", 400);

    const knowledgeAction = require("../services/ai-agent/actions/knowledgeAction");
    const result = await knowledgeAction.deleteDocument(documentId);

    return sendSuccess(res, { message: `سند «${result.title}» حذف شد` });
  } catch (err) {
    return sendError(res, err.message, err.message.includes("یافت نشد") ? 404 : 500);
  }
}

// ════════════════════════════════════════════════════════
// GET /api/ai/agent/overview — system counters for the chat sidebar
// GET /api/ai/agent/capabilities — capability catalogue for the UI
// (Both are new: the frontend previously had to fake these by sending
// a chat message and parsing the markdown reply.)
// ════════════════════════════════════════════════════════

async function getOverview(req, res) {
  try {
    const crudAction = require("../services/ai-agent/actions/crudAction");
    const { overview } = await crudAction.getSystemOverview();
    return sendSuccess(res, { overview });
  } catch (err) {
    return sendError(res, err.message || "خطا در دریافت آمار سیستم", 500);
  }
}

async function getCapabilities(req, res) {
  try {
    const capabilities =
      typeof aiAgent.getCapabilities === "function"
        ? aiAgent.getCapabilities()
        : [];
    return sendSuccess(res, { capabilities, count: capabilities.length });
  } catch (err) {
    return sendError(res, err.message || "خطا در دریافت قابلیت‌ها", 500);
  }
}

module.exports = {
  processMessage,
  uploadFile,
  getUploadStatus,
  getSession,
  resetSession,
  getSchema,
  exportResource,
  exportGenerated,
  listKnowledgeDocuments,
  searchKnowledge,
  deleteKnowledgeDocument,
  getOverview,
  getCapabilities,
};