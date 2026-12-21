"use strict";

const TOOLS = {
  createQuestionBank: {
    name: "createQuestionBank",
    description: "Create a question bank with AI-generated questions",
    category: "generation",
    parameters: {
      title: { type: "string", required: true, description: "Test bank title" },
      testType: {
        type: "string",
        required: true,
        description: "Subject/type (e.g., Math, Physics)",
      },
      questionMode: {
        type: "string",
        required: false,
        default: "mixed",
        enum: ["test", "descriptive", "numerical", "mixed"],
      },
      count: { type: "number", required: false, default: 10, min: 1, max: 50 },
      difficulty: {
        type: "string",
        required: false,
        default: "medium",
        enum: ["easy", "medium", "hard"],
      },
      topics: {
        type: "string",
        required: true,
        description: "Topics to cover",
      },
      language: {
        type: "string",
        required: false,
        default: "fa",
        enum: ["fa", "en"],
      },
      fileContext: {
        type: "string",
        required: false,
        description: "Source material text",
      },
    },
    action: "questionBankAction",
    sampleRequest: "Create a math question bank with 20 questions",
  },

  createDataset: {
    name: "createDataset",
    description: "Create an answer key dataset for a question bank",
    category: "generation",
    parameters: {
      title: { type: "string", required: true, description: "Dataset title" },
      testBankId: {
        type: "string",
        required: true,
        description: "Question bank ID or title",
      },
      description: { type: "string", required: false, default: "" },
      language: { type: "string", required: false, default: "fa" },
    },
    action: "datasetAction",
    sampleRequest: "Create a dataset for the math question bank",
  },

  createExam: {
    name: "createExam",
    description: "Create an exam using a question bank and dataset",
    category: "generation",
    parameters: {
      title: { type: "string", required: true, description: "Exam title" },
      description: { type: "string", required: false, default: "" },
      duration: {
        type: "number",
        required: true,
        description: "Duration in minutes",
      },
      startTime: {
        type: "string",
        required: true,
        description: "Start time (ISO format)",
      },
      testDate: {
        type: "string",
        required: true,
        description: "Test date (YYYY-MM-DD)",
      },
      testBankId: {
        type: "string",
        required: false,
        description: "Question bank ID",
      },
      datasetId: { type: "string", required: false, description: "Dataset ID" },
      passThreshold: {
        type: "number",
        required: false,
        default: 60,
        min: 0,
        max: 100,
      },
    },
    action: "examAction",
    sampleRequest: "Create a physics exam for 60 minutes",
  },

  importParticipants: {
    name: "importParticipants",
    description: "Import participants from data or file",
    category: "import",
    parameters: {
      participants: {
        type: "array",
        required: true,
        description: "Array of {fullName, phoneNumber, nationalCode}",
      },
      testId: {
        type: "string",
        required: false,
        description: "Assign to exam ID",
      },
    },
    action: "participantAction",
    sampleRequest: "Import participants from this Excel file",
  },

  processDocument: {
    name: "processDocument",
    description: "Upload and process a document into the knowledge base",
    category: "knowledge",
    parameters: {
      fileName: {
        type: "string",
        required: true,
        description: "Original filename",
      },
      buffer: { type: "any", required: true, description: "File buffer" },
      sessionId: { type: "string", required: false },
    },
    action: "documentAction",
    sampleRequest: "Upload this PDF file for processing",
  },

  createSurvey: {
    name: "createSurvey",
    description:
      "Create a survey template (پرسشنامه/نظرسنجی), optionally with AI-generated Likert questions",
    category: "generation",
    parameters: {
      title: { type: "string", required: true, description: "Survey title" },
      organization: { type: "string", required: false, default: "" },
      description: { type: "string", required: false, default: "" },
      topics: { type: "string", required: false, description: "Topic used for AI question generation" },
      questionCount: { type: "number", required: false, default: 10, min: 1, max: 30 },
      generateQuestions: { type: "boolean", required: false, default: false },
      accessMode: {
        type: "string",
        required: false,
        default: "public",
        enum: ["public", "restricted"],
      },
    },
    action: "surveyAction",
    sampleRequest: "عنوان: پرسشنامه رضایت مشتری — با ۱۵ سوال بساز",
  },

  searchKnowledge: {
    name: "searchKnowledge",
    description: "Search uploaded documents for relevant information",
    category: "knowledge",
    parameters: {
      query: { type: "string", required: true, description: "Search query" },
      limit: { type: "number", required: false, default: 5 },
      topics: {
        type: "array",
        required: false,
        description: "Filter by topics",
      },
      sessionId: { type: "string", required: false },
    },
    action: "knowledgeAction",
    sampleRequest: "Search for networking concepts in uploaded documents",
  },
};

/**
 * Get all available tools.
 * @returns {object} tools map
 */
function getTools() {
  return TOOLS;
}

/**
 * Get a tool by name.
 * @param {string} name
 * @returns {object|null}
 */
function getTool(name) {
  return TOOLS[name] || null;
}

/**
 * Get tool descriptions formatted for AI prompts.
 * @returns {string}
 */
function getToolsDescription() {
  const lines = ["═══ Available Tools ═══", ""];
  for (const [name, tool] of Object.entries(TOOLS)) {
    lines.push(`**${name}**: ${tool.description}`);
    lines.push(
      `  Parameters: ${Object.entries(tool.parameters)
        .map(([k, v]) => `${k} (${v.type}${v.required ? ", required" : ""})`)
        .join(", ")}`,
    );
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Validate a tool call against its parameter schema.
 * @param {string} toolName
 * @param {object} params
 * @returns {object} { valid: boolean, errors: string[] }
 */
function validateToolCall(toolName, params) {
  const tool = TOOLS[toolName];
  if (!tool) return { valid: false, errors: [`Unknown tool: ${toolName}`] };

  const errors = [];
  for (const [key, spec] of Object.entries(tool.parameters)) {
    if (
      spec.required &&
      (params[key] === undefined || params[key] === null || params[key] === "")
    ) {
      errors.push(`Missing required parameter: ${key} (${spec.description})`);
    }
    if (
      params[key] !== undefined &&
      spec.enum &&
      !spec.enum.includes(params[key])
    ) {
      errors.push(
        `Invalid value for ${key}: must be one of ${spec.enum.join(", ")}`,
      );
    }
    if (
      params[key] !== undefined &&
      spec.min !== undefined &&
      typeof params[key] === "number" &&
      params[key] < spec.min
    ) {
      errors.push(`${key} must be >= ${spec.min}`);
    }
    if (
      params[key] !== undefined &&
      spec.max !== undefined &&
      typeof params[key] === "number" &&
      params[key] > spec.max
    ) {
      errors.push(`${key} must be <= ${spec.max}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Execute a tool call.
 * @param {string} toolName
 * @param {object} params
 * @returns {Promise<object>} result
 */
async function executeTool(toolName, params) {
  const tool = TOOLS[toolName];
  if (!tool) throw new Error(`Unknown tool: ${toolName}`);

  const validation = validateToolCall(toolName, params);
  if (!validation.valid) {
    throw new Error(`Tool validation failed: ${validation.errors.join("; ")}`);
  }

  const action = require(`./actions/${tool.action}`);
  return action.execute(params);
}

module.exports = {
  getTools,
  getTool,
  getToolsDescription,
  validateToolCall,
  executeTool,
};
