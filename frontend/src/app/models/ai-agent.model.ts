import { AILanguage } from "./ai.model";

// ─── Agent Action Types ───────────────────────────────────
export type AgentActionType =
  | "asking_info"
  | "awaiting_confirmation"
  | "executed"
  | "tool_executed"
  | "cancelled"
  | "file_processed"
  | "file_request"
  | "chat"
  | "help"
  | "list"
  | "workflow_completed"
  | "export_ready"
  | "error"
  | "none";

// ─── Wizard ───────────────────────────────────────────────
export interface WizardProgress {
  done: number;
  total: number;
  percent: number;
}

export interface WizardInfo {
  field?: string | null;
  error?: string;
  progress?: WizardProgress;
}


export interface ConversationResourceRef {
  type:
    | "testbank"
    | "dataset"
    | "exam"
    | "survey"
    | "testgroup"
    | "participant_group"
    | "knowledge_document";
  id: string;
  title: string;
  createdAt: string;
  parentId?: string;
}

export interface ConversationSlots {
  testBankId?: string;
  testBankTitle?: string;
  datasetId?: string;
  datasetTitle?: string;
  examId?: string;
  examTitle?: string;
  description?: string;
  topics?: string;
  count?: number;
  difficulty?: string;
  questionMode?: string;
}

export interface ConversationContext {
  version: number;
  createdResources: ConversationResourceRef[];
  lastTestBank?: ConversationResourceRef;
  lastDataset?: ConversationResourceRef;
  lastExam?: ConversationResourceRef;
  slots: ConversationSlots;
  pendingIntent?: string | null;
  pendingWizardField?: string | null; // ✅ اضافه شد
  updatedAt: string;
}

export function createEmptyContext(): ConversationContext {
  return {
    version: 1,
    createdResources: [],
    slots: {},
    pendingIntent: null,
    pendingWizardField: null,
    updatedAt: new Date().toISOString(),
  };
}

export function updateContextWithResult(
  ctx: ConversationContext,
  result: AgentResult,
): ConversationContext {
  if (!result?.resourceType || !result?.resourceId) return ctx;

  const ref: ConversationResourceRef = {
    type: result.resourceType as ConversationResourceRef["type"],
    id: result.resourceId,
    title: result.title ?? "",
    createdAt: new Date().toISOString(),
  };

  const updated: ConversationContext = {
    ...ctx,
    createdResources: [...ctx.createdResources, ref],
    updatedAt: new Date().toISOString(),
  };

  if (result.resourceType === "testbank") {
    updated.lastTestBank = ref;
    updated.slots = {
      ...updated.slots,
      testBankId: result.resourceId,
      testBankTitle: result.title,
    };
  }

  if (result.resourceType === "dataset") {
    updated.lastDataset = ref;
    updated.slots = {
      ...updated.slots,
      datasetId: result.resourceId,
      datasetTitle: result.title,
    };
  }

  if (result.resourceType === "exam") {
    updated.lastExam = ref;
    updated.slots = {
      ...updated.slots,
      examId: result.resourceId,
      examTitle: result.title,
    };
  }

  return updated;
}

export function reconstructContextFromMessages(
  messages: import("./ai.model").ChatMessage[],
): ConversationContext {
  const ctx = createEmptyContext();

  for (const msg of messages) {
    if (msg.role !== "assistant") continue;
    const data = msg.data as any;
    if (!data?.result?.resourceId) continue;

    const result = data.result as AgentResult;
    const reconstructed = updateContextWithResult(ctx, result);
    Object.assign(ctx, reconstructed);
  }

  return ctx;
}

// ─── Request / Response ───────────────────────────────────
export interface AgentMessageRequest {
  message: string;
  sessionId?: string;
  language?: AILanguage;
  model?: string;
  history?: { role: string; content: string }[];
  context?: ConversationContext;
}

export interface AgentMessageResponse {
  success: boolean;
  reply: string;
  action: AgentActionType;
  intent?: string | null;
  sessionId: string;
  wizard?: WizardInfo;
  tool?: string;
  result?: AgentResult;
  error?: string;
  export?: AgentExportInfo; // ✅ NEW
  metadata?: any;
}
export interface AgentResult {
  resourceType?: string;
  resourceId?: string;
  title?: string;
  questionCount?: number;
  participantCount?: number;
  startTimeJalali?: string;
  startTimeISO?: string;
  testCode?: string;
  slug?: string;
  stageCount?: number;
  answerCount?: number;
  updatedFields?: string[];
  deletedResults?: number;
  deletedResponses?: number;
  deletedDatasets?: number;
  items?: any[];
  count?: number;
  overview?: SystemOverview;
  imported?: number;
  skipped?: number;
  errors?: number;
}

export interface SystemOverview {
  testBanks: number;
  datasets: number;
  exams: number;
  activeExams: number;
  testGroups: number;
  participants: number;
  results: number;
  surveys?: number;
  surveyResponses?: number;
}

// ─── Capabilities catalogue (GET /api/ai/agent/capabilities) ──
export interface AgentCapability {
  id: string;
  icon: string;
  color: string;
  category: string;
  titleFa: string;
  titleEn: string;
  exampleFa: string;
  exampleEn: string;
  sendable: boolean;
}

export interface CapabilitiesResponse {
  success: boolean;
  capabilities: AgentCapability[];
  count: number;
}

export interface OverviewResponse {
  success: boolean;
  overview: SystemOverview;
}

export interface AgentUploadResponse {
  error: any;
  success: boolean;
  reply: string;
  action: AgentActionType;
  sessionId: string;
  // Background-processing flow (202 + polling)
  processing?: boolean;
  jobKey?: string;
  cached?: boolean;
  status?: string;
  intent?: string | null;
  wizard?: WizardInfo;
  result?: AgentResult;
  elapsed?: number;
  metadata?: {
    filename: string;
    category: string;
    size: number;
    chunks?: number;
    structure?: any;
  };
  [key: string]: any;
}

// ─── Session State ────────────────────────────────────────
export interface AgentResource {
  type:
    | "testbank"
    | "dataset"
    | "exam"
    | "participant_group"
    | "knowledge_document";
  id: string;
  title: string;
  metadata?: any;
  createdAt?: string;
}

export interface AgentSessionState {
  success: boolean;
  sessionId: string;
  intent: string | null;
  step: string | null;
  historyCount: number;
  wizardActive: boolean;
  wizardField?: string | null;
  memory: {
    resources: AgentResource[];
  };
  uploadedFiles: {
    originalName: string;
    category: string;
    size: number;
    uploadedAt: string;
  }[];
}

// ─── Knowledge ────────────────────────────────────────────
export interface KnowledgeDocument {
  _id: string;
  originalName: string;
  documentType: string;
  topics: string[];
  textLength: number;
  chunkCount: number;
  createdAt: string;
}

export interface KnowledgeSearchResult {
  documentId: string;
  chunkId: string;
  chunkIndex: number;
  title: string;
  documentType: string;
  topics: string[];
  text: string;
  score: number;
}
export interface AgentExportInfo {
  resourceType: "testbank" | "dataset" | "exam";
  resourceId: string;
  resourceTitle: string;
}
