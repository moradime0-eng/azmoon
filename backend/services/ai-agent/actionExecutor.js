"use strict";

const path = require("path");

function safeLoad(modulePath) {
  try {
    return require(modulePath);
  } catch (e) {
    console.error(
      `[ActionExecutor] ❌ Cannot load "${modulePath}": ${e.message}`,
    );
    return null;
  }
}

const questionBankAction = safeLoad("./actions/questionBankAction");
const examAction = safeLoad("./actions/examAction");
const datasetAction = safeLoad("./actions/datasetAction");
const participantAction = safeLoad("./actions/participantAction");
const crudAction = safeLoad("./actions/crudAction");

// Startup check
const loaded = {
  questionBankAction,
  examAction,
  datasetAction,
  participantAction,
  crudAction,
};
for (const [name, mod] of Object.entries(loaded)) {
  if (mod) {
    console.log(`[ActionExecutor] ✅ Loaded: ${name}`);
  } else {
    console.warn(`[ActionExecutor] ⚠️  Missing: ${name}`);
  }
}

class ActionExecutor {
  static async createTestBank(params) {
    if (!questionBankAction) {
      throw new Error(
        "questionBankAction is not available. Check: services/ai-agent/actions/questionBankAction.js",
      );
    }
    console.log(
      `[ActionExecutor] createTestBank: title="${params.title}" mode=${params.questionMode} count=${params.count}`,
    );
    const result = await questionBankAction.execute(params);
    console.log(
      `[ActionExecutor] createTestBank result: id=${result.resourceId} questions=${result.questionCount}`,
    );
    return result;
  }

  static async createExam(params) {
    if (!examAction) {
      throw new Error(
        "examAction is not available. Check: services/ai-agent/actions/examAction.js",
      );
    }
    return examAction.execute(params);
  }

  static async createDataset(params) {
    if (!datasetAction) {
      throw new Error(
        "datasetAction is not available. Check: services/ai-agent/actions/datasetAction.js",
      );
    }
    console.log(
      `[ActionExecutor] createDataset: title="${params.title}" testBankId=${params.testBankId}`,
    );
    const result = await datasetAction.execute(params);
    console.log(
      `[ActionExecutor] createDataset result: id=${result.resourceId} answers=${result.answers?.length || 0}`,
    );
    return result;
  }

  static async importParticipants(params) {
    if (!participantAction) {
      throw new Error(
        "participantAction is not available. Check: services/ai-agent/actions/participantAction.js",
      );
    }
    return participantAction.execute(params);
  }

  static async listTestBanks(params) {
    if (!crudAction) return [];
    try {
      const result = await crudAction.listTestBanks(params || {});
      return result.items || [];
    } catch (err) {
      console.error("[ActionExecutor] listTestBanks error:", err.message);
      return [];
    }
  }

  static async listDatasets(params) {
    if (!crudAction) return [];
    try {
      const result = await crudAction.listDatasets(params || {});
      return result.items || [];
    } catch (err) {
      console.error("[ActionExecutor] listDatasets error:", err.message);
      return [];
    }
  }

  static async listExams(params) {
    if (!crudAction) return [];
    try {
      const result = await crudAction.listExams(params || {});
      return result.items || [];
    } catch (err) {
      console.error("[ActionExecutor] listExams error:", err.message);
      return [];
    }
  }

  static async listParticipants(params) {
    if (!crudAction) return [];
    try {
      const result = await crudAction.listParticipants(params || {});
      return result.items || [];
    } catch (err) {
      console.error("[ActionExecutor] listParticipants error:", err.message);
      return [];
    }
  }

  static async listResults(params) {
    if (!crudAction) return { items: [], count: 0 };
    try {
      const result = await crudAction.listResults(params || {});
      return result;
    } catch (err) {
      console.error("[ActionExecutor] listResults error:", err.message);
      return { items: [], count: 0 };
    }
  }
}

module.exports = ActionExecutor;