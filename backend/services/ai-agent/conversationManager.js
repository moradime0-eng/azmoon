"use strict";

const AISession = require("../../models/AISession");
const AIConversation = require("../../models/AIConversation");
const AIResourceMemory = require("../../models/AIResourceMemory");

// ─── In-memory LRU cache (max 100 sessions) ──────────────
const _cache = new Map();
const MAX_CACHE = 100;
const SESSION_TTL = 30 * 60 * 1000; // 30 minutes

// ─── LRU helpers ─────────────────────────────────────────
function _touch(sessionId) {
  if (!_cache.has(sessionId)) return;
  const val = _cache.get(sessionId);
  _cache.delete(sessionId);
  _cache.set(sessionId, val);
}

function _evictLRU() {
  const lruKey = _cache.keys().next().value;
  if (lruKey) _cache.delete(lruKey);
}

// ─── TTL cleanup every 5 minutes ─────────────────────────
setInterval(
  () => {
    const now = Date.now();
    for (const [id, session] of _cache.entries()) {
      if (now - session.lastActivity > SESSION_TTL) {
        _cache.delete(id);
      }
    }
  },
  5 * 60 * 1000,
).unref?.();

// ════════════════════════════════════════════════════════
// Session create / get
// ════════════════════════════════════════════════════════

async function getOrCreateSession(sessionId) {
  if (!sessionId || typeof sessionId !== "string") sessionId = "default";

  if (_cache.has(sessionId)) {
    const session = _cache.get(sessionId);
    session.lastActivity = Date.now();
    _touch(sessionId);
    return session;
  }

  try {
    let dbSession = await AISession.findOne({ sessionId }).lean();

    if (!dbSession) {
      const created = await AISession.create({ sessionId });
      dbSession = created.toObject ? created.toObject() : created;
    }

    const session = _buildSessionFromDB(sessionId, dbSession);

    try {
      const resources = await AIResourceMemory.find({
        sessionId,
        isActive: true,
      })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();

      for (const r of resources) {
        session.memory.resources.push({
          type: r.resourceType,
          id: r.resourceId,
          title: r.title,
          metadata: r.metadata || {},
          createdAt: r.createdAt,
        });
        _updateMemoryShortcuts(session, r.resourceType, r.resourceId, r.title);
      }
    } catch (memErr) {
      console.warn("[ConvMgr] Could not load resource memory:", memErr.message);
    }

    _setCache(sessionId, session);
    return session;
  } catch (err) {
    console.error("[ConvMgr] DB error, fallback to in-memory:", err.message);
    return _createInMemory(sessionId);
  }
}

function _buildSessionFromDB(sessionId, db) {
  return {
    id: sessionId,
    createdAt: db.createdAt || Date.now(),
    lastActivity: Date.now(),
    history: [],
    currentIntent: db.currentIntent || null,
    currentStep: db.currentStep || null,
    missingFields: db.missingFields || [],
    pendingConfirmation: db.pendingConfirmation || null,
    _collectedData: db.collectedData || {},
    wizardState: db.wizardState || null,
    memory: {
      lastTestBankId: db.lastTestBankId || null,
      lastTestBankTitle: db.lastTestBankTitle || null,
      lastDatasetId: db.lastDatasetId || null,
      lastDatasetTitle: db.lastDatasetTitle || null,
      lastExamId: db.lastExamId || null,
      lastExamTitle: db.lastExamTitle || null,
      lastSurveyId: db.lastSurveyId || null,
      lastSurveyTitle: db.lastSurveyTitle || null,
      lastSurveySlug: db.lastSurveySlug || null,
      lastTestGroupId: db.lastTestGroupId || null,
      lastTestGroupTitle: db.lastTestGroupTitle || null,
      lastParticipantCount: db.lastParticipantCount || 0,
      resources: [],
    },
    uploadedFiles: [],
    currentFileContext: null,
  };
}

function _updateMemoryShortcuts(session, type, id, title) {
  if (type === "testbank") {
    session.memory.lastTestBankId = id;
    session.memory.lastTestBankTitle = title;
  } else if (type === "dataset") {
    session.memory.lastDatasetId = id;
    session.memory.lastDatasetTitle = title;
  } else if (type === "exam") {
    session.memory.lastExamId = id;
    session.memory.lastExamTitle = title;
  } else if (type === "survey") {
    session.memory.lastSurveyId = id;
    session.memory.lastSurveyTitle = title;
  } else if (type === "testgroup") {
    session.memory.lastTestGroupId = id;
    session.memory.lastTestGroupTitle = title;
  }
}

function _createInMemory(sessionId) {
  if (_cache.has(sessionId)) return _cache.get(sessionId);

  const s = {
    id: sessionId,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    history: [],
    currentIntent: null,
    currentStep: null,
    missingFields: [],
    pendingConfirmation: null,
    _collectedData: {},
    wizardState: null,
    memory: {
      lastTestBankId: null,
      lastTestBankTitle: null,
      lastDatasetId: null,
      lastDatasetTitle: null,
      lastExamId: null,
      lastExamTitle: null,
      lastSurveyId: null,
      lastSurveyTitle: null,
      lastSurveySlug: null,
      lastTestGroupId: null,
      lastTestGroupTitle: null,
      lastParticipantCount: 0,
      resources: [],
    },
    uploadedFiles: [],
    currentFileContext: null,
  };

  _setCache(sessionId, s);
  return s;
}

function _setCache(sessionId, session) {
  if (_cache.size >= MAX_CACHE) _evictLRU();
  _cache.set(sessionId, session);
}

function getSession(sessionId) {
  if (!_cache.has(sessionId)) return null;
  const s = _cache.get(sessionId);
  s.lastActivity = Date.now();
  _touch(sessionId);
  return s;
}

async function deleteSession(sessionId) {
  _cache.delete(sessionId);
  try {
    await Promise.all([
      AISession.deleteOne({ sessionId }),
      AIConversation.deleteMany({ sessionId }),
      AIResourceMemory.deleteMany({ sessionId }),
    ]);
  } catch (err) {
    console.warn("[ConvMgr] deleteSession error:", err.message);
  }
}

// ════════════════════════════════════════════════════════
// DB Sync
// ════════════════════════════════════════════════════════

async function _sync(sessionId) {
  const s = _cache.get(sessionId);
  if (!s) return;

  try {
    await AISession.updateOne(
      { sessionId },
      {
        $set: {
          currentIntent: s.currentIntent,
          currentStep: s.currentStep,
          missingFields: s.missingFields,
          collectedData: s._collectedData || {},
          wizardState: s.wizardState || null,
          pendingConfirmation: s.pendingConfirmation,
          // BUG FIX: "last created …" shortcuts were in-memory only and
          // were lost on restart/eviction. Now persisted on every sync.
          lastTestBankId: s.memory?.lastTestBankId || null,
          lastTestBankTitle: s.memory?.lastTestBankTitle || null,
          lastDatasetId: s.memory?.lastDatasetId || null,
          lastDatasetTitle: s.memory?.lastDatasetTitle || null,
          lastExamId: s.memory?.lastExamId || null,
          lastExamTitle: s.memory?.lastExamTitle || null,
          lastSurveyId: s.memory?.lastSurveyId || null,
          lastSurveyTitle: s.memory?.lastSurveyTitle || null,
          lastSurveySlug: s.memory?.lastSurveySlug || null,
          lastTestGroupId: s.memory?.lastTestGroupId || null,
          lastTestGroupTitle: s.memory?.lastTestGroupTitle || null,
          lastParticipantCount: s.memory?.lastParticipantCount || 0,
          lastActivity: new Date(),
        },
      },
      { upsert: true },
    );
  } catch (err) {
    console.warn("[ConvMgr] _sync error:", err.message);
  }
}

// ════════════════════════════════════════════════════════
// Messages
// ════════════════════════════════════════════════════════

async function addMessage(sessionId, role, content, metadata = {}) {
  const s = await getOrCreateSession(sessionId);

  s.history.push({
    role,
    content,
    timestamp: new Date().toISOString(),
    ...metadata,
  });

  if (s.history.length > 50) {
    s.history = s.history.slice(-50);
  }

  AIConversation.create({
    sessionId,
    role,
    content,
    metadata,
    intent: metadata.intent || null,
  }).catch((err) => {
    console.warn("[ConvMgr] addMessage persist error:", err.message);
  });

  AISession.updateOne({ sessionId }, { $inc: { messageCount: 1 } }).catch(
    () => {},
  );
}

function getHistory(sessionId, limit = 20) {
  const s = _cache.get(sessionId);
  return s ? s.history.slice(-limit) : [];
}

function getFormattedHistory(sessionId, limit = 20) {
  const s = _cache.get(sessionId);
  if (!s) return [];
  return s.history
    .slice(-limit)
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role, content: m.content }));
}

// ════════════════════════════════════════════════════════
// Intent / Step / Fields
// ════════════════════════════════════════════════════════

async function setIntent(sessionId, intent, context = {}) {
  const s = await getOrCreateSession(sessionId);

  s.currentIntent = intent;

  if (context.step) {
    s.currentStep = context.step;
  } else if (!s.currentStep) {
    s.currentStep = "gathering_info";
  } else if (s.currentStep !== "wizard") {
    s.currentStep = "gathering_info";
  }

  s.missingFields = context.missingFields || [];
  s.pendingConfirmation = null;

  await _sync(sessionId);
}

function getIntent(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.currentIntent : null;
}

async function setStep(sessionId, step) {
  const s = await getOrCreateSession(sessionId);
  s.currentStep = step;
  await _sync(sessionId);
}

function getStep(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.currentStep : null;
}

async function setMissingFields(sessionId, fields) {
  const s = await getOrCreateSession(sessionId);
  s.missingFields = fields;
  await _sync(sessionId);
}

function getMissingFields(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.missingFields || [] : [];
}

async function resolveMissingField(sessionId, fieldName) {
  const s = await getOrCreateSession(sessionId);
  s.missingFields = (s.missingFields || []).filter((f) => f !== fieldName);
  await _sync(sessionId);
}

function isReadyToExecute(sessionId) {
  const s = _cache.get(sessionId);
  return !s || !s.missingFields || s.missingFields.length === 0;
}

// ════════════════════════════════════════════════════════
// Confirmation
// ════════════════════════════════════════════════════════

async function setPendingConfirmation(sessionId, confirmation) {
  const s = await getOrCreateSession(sessionId);
  s.pendingConfirmation = confirmation;
  s.currentStep = "awaiting_confirmation";
  await _sync(sessionId);
}

function getPendingConfirmation(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.pendingConfirmation : null;
}

async function clearPendingConfirmation(sessionId) {
  const s = await getOrCreateSession(sessionId);
  s.pendingConfirmation = null;
  await _sync(sessionId);
}

// ════════════════════════════════════════════════════════
// Resource Memory
// ════════════════════════════════════════════════════════

async function rememberResource(sessionId, type, id, title, metadata = {}) {
  const s = await getOrCreateSession(sessionId);

  s.memory.resources.push({
    type,
    id,
    title,
    metadata,
    createdAt: new Date().toISOString(),
  });

  _updateMemoryShortcuts(s, type, id, title);

  if (type === "participants" || type === "participant_group") {
    s.memory.lastParticipantCount = metadata.count || 0;
  }

  try {
    await AIResourceMemory.create({
      sessionId,
      userId: "admin",
      resourceType: type,
      resourceId: id || "",
      title: title || "",
      metadata,
    });
  } catch (err) {
    if (err.code !== 11000) {
      console.warn("[ConvMgr] rememberResource persist error:", err.message);
    }
  }

  await _sync(sessionId);
}

function getLastResource(sessionId, type) {
  const s = _cache.get(sessionId);
  if (!s) return null;
  const filtered = s.memory.resources.filter((x) => x.type === type);
  return filtered.length > 0 ? filtered[filtered.length - 1] : null;
}

function getAllResources(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.memory.resources : [];
}

function findResource(sessionId, type, title) {
  const s = _cache.get(sessionId);
  if (!s) return null;

  const lower = String(title || "").toLowerCase();
  return (
    s.memory.resources.find(
      (r) =>
        r.type === type &&
        String(r.title || "")
          .toLowerCase()
          .includes(lower),
    ) || null
  );
}

// ════════════════════════════════════════════════════════
// ✅ FIX: File uploads — با dedup و limit
// ════════════════════════════════════════════════════════

async function addUploadedFile(sessionId, fileInfo) {
  const s = await getOrCreateSession(sessionId);

  const now = Date.now();

  const isDuplicate = s.uploadedFiles.some((f) => {
    const uploadTime = f.uploadedAt
      ? new Date(f.uploadedAt).getTime()
      : 0;
    return (
      f.originalName === fileInfo.originalName &&
      f.size === fileInfo.size &&
      now - uploadTime < 60000 // ۶۰ ثانیه
    );
  });

  if (isDuplicate) {
    console.log(
      `[ConvMgr] Duplicate file skipped: "${fileInfo.originalName}" (uploaded within 60s)`,
    );
    return;
  }

  // ✅ FIX 2: حداکثر ۵ فایل — قدیمی‌ترین را حذف کن
  if (s.uploadedFiles.length >= 5) {
    const removed = s.uploadedFiles.shift();
    console.log(
      `[ConvMgr] uploadedFiles limit (5) reached, removed oldest: "${removed?.originalName}"`,
    );
  }

  console.log(
    `[ConvMgr] addUploadedFile: session="${sessionId}" ` +
      `file="${fileInfo?.originalName}" ` +
      `textLen=${fileInfo?.textContent?.length || 0} ` +
      `(total: ${s.uploadedFiles.length + 1})`,
  );

  s.uploadedFiles.push({
    ...fileInfo,
    uploadedAt: new Date().toISOString(),
  });
  s.currentFileContext = fileInfo;

  await _sync(sessionId);
}

function getUploadedFiles(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.uploadedFiles : [];
}

function clearFileContext(sessionId) {
  const s = _cache.get(sessionId);
  if (s) s.currentFileContext = null;
}

// ════════════════════════════════════════════════════════
// Wizard State
// ════════════════════════════════════════════════════════

async function setWizard(sessionId, state) {
  const s = await getOrCreateSession(sessionId);
  s.wizardState = state;
  await _sync(sessionId);
}

function getWizard(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s.wizardState || null : null;
}

async function clearWizard(sessionId) {
  const s = await getOrCreateSession(sessionId);
  s.wizardState = null;
  await _sync(sessionId);
}

async function setCollectedData(sessionId, data) {
  const s = await getOrCreateSession(sessionId);
  s._collectedData = { ...(s._collectedData || {}), ...data };
  await _sync(sessionId);
}

function getCollectedData(sessionId) {
  const s = _cache.get(sessionId);
  return s ? s._collectedData || {} : {};
}

// ════════════════════════════════════════════════════════
// Reset
// ════════════════════════════════════════════════════════

async function resetSession(sessionId) {
  const s = await getOrCreateSession(sessionId);

  s.currentIntent = null;
  s.currentStep = null;
  s.missingFields = [];
  s.pendingConfirmation = null;
  s.currentFileContext = null;
  s._collectedData = {};
  s.wizardState = null;

  await _sync(sessionId);
}

function getActiveSessionIds() {
  return Array.from(_cache.keys());
}

// ════════════════════════════════════════════════════════
// Exports
// ════════════════════════════════════════════════════════

module.exports = {
  getOrCreateSession,
  getSession,
  deleteSession,
  addMessage,
  getHistory,
  getFormattedHistory,
  setIntent,
  getIntent,
  setStep,
  getStep,
  setMissingFields,
  getMissingFields,
  resolveMissingField,
  isReadyToExecute,
  setPendingConfirmation,
  getPendingConfirmation,
  clearPendingConfirmation,
  rememberResource,
  getLastResource,
  getAllResources,
  findResource,
  addUploadedFile,
  getUploadedFiles,
  clearFileContext,
  resetSession,
  getActiveSessionIds,
  setWizard,
  getWizard,
  clearWizard,
  setCollectedData,
  getCollectedData,
  _sync,
};