"use strict";

export type AIQuestionType = "test" | "descriptive" | "numerical" | "mixed";
export type AIDifficulty = "easy" | "medium" | "hard";
export type AILanguage = "fa" | "en";
export type AppTheme = "dark" | "light";

export interface GenerateQuestionsRequest {
  topic: string;
  questionType: AIQuestionType;
  count: number;
  difficulty: AIDifficulty;
  language: AILanguage;
  context?: string;
  testBankTitle?: string;
  testType?: string;
  model?: string;
}

export interface ImproveQuestionRequest {
  question: AIGeneratedQuestion;
  improvements: string[];
  language: AILanguage;
}

export interface TranslateQuestionRequest {
  question: AIGeneratedQuestion;
  targetLanguage: AILanguage;
}

export interface AdjustDifficultyRequest {
  question: AIGeneratedQuestion;
  targetDifficulty: AIDifficulty;
  language: AILanguage;
}

export interface ExplainQuestionRequest {
  question: AIGeneratedQuestion;
  language: AILanguage;
}

export interface ChatRequest {
  message: string;
  history: { role: string; content: string }[];
  fileContext?: string;
  language: AILanguage;
  model?: string;
}

export interface ChatResponse {
  success: boolean;
  reply: string;
  model?: string;
}

export interface AIQuestionOption {
  text: string;
  isCorrect: boolean;
}

export interface AIGeneratedQuestion {
  questionText: string;
  questionType: "test" | "descriptive" | "numerical";
  options: AIQuestionOption[];
  weight: number;
  order: number;
  answerGuide: string;
  correctAnswer?: number | null;
  numericalTolerance?: number;
  unit?: string;
}

export interface GenerateQuestionsResponse {
  success: boolean;
  questions: AIGeneratedQuestion[];
  count: number;
  warnings: string[];
  meta: {
    topic: string;
    questionType: AIQuestionType;
    difficulty: AIDifficulty;
    language: AILanguage;
    requestedCount: number;
  };
}

export interface AIModel {
  id: string;
  name: string;
  description: string;
  context_length: number;
  pricing: {
    prompt: string;
    completion: string;
  };
  isFree: boolean;
}

export interface AIModelsResponse {
  success: boolean;
  models: AIModel[];
  total: number;
  freeCount: number;
  defaultModel: string;
}

export interface ImproveQuestionResponse {
  success: boolean;
  improved: AIGeneratedQuestion;
  changes: string[];
  reasoning: string;
}

export interface TranslateQuestionResponse {
  success: boolean;
  translated: AIGeneratedQuestion;
}

export interface AdjustDifficultyResponse {
  success: boolean;
  adjusted: AIGeneratedQuestion;
  reasoning: string;
}

export interface ExplainQuestionResponse {
  success: boolean;
  explanation: {
    summary: string;
    steps: string[];
    commonMistakes: string[];
    relatedConcepts: string[];
  };
}

export interface AIHealthResponse {
  success: boolean;
  status: string;
  model: string;
  baseUrl: string;
  timeout: number;
}

export interface AIGenerationConfig {
  topic: string;
  questionType: AIQuestionType;
  count: number;
  difficulty: AIDifficulty;
  language: AILanguage;
  context: string;
  testBankTitle: string;
  testType: string;
}

export interface GenerateQuestionsFromDatasetRequest {
  datasetId: string;
  topic?: string;
  questionType: AIQuestionType;
  count: number;
  difficulty: AIDifficulty;
  language: AILanguage;
  model?: string;
}

export interface GenerateQuestionsFromDatasetResponse {
  success: boolean;
  questions: AIGeneratedQuestion[];
  count: number;
  warnings: string[];
  fileContexts: Array<{
    fileName: string;
    sheetCount: number;
    totalRows: number;
    totalColumns: number;
  }>;
  meta: {
    datasetId: string;
    topic: string;
    questionType: AIQuestionType;
    difficulty: AIDifficulty;
    language: AILanguage;
    requestedCount: number;
    generatedBy: string;
  };
}

export interface GenerateTestBankQuestionsFromDatasetRequest {
  datasetId: string;
  testBankId: string;
  topic?: string;
  questionType: AIQuestionType;
  count: number;
  difficulty: AIDifficulty;
  language: AILanguage;
  model?: string;
}

export interface GenerateTestBankQuestionsFromDatasetResponse {
  success: boolean;
  questions: AIGeneratedQuestion[];
  count: number;
  warnings: string[];
  testBankId: string;
  testBankTitle: string;
  fileContexts: Array<{
    fileName: string;
    sheetCount: number;
    totalRows: number;
    totalColumns: number;
  }>;
  meta: {
    datasetId: string;
    testBankId: string;
    topic: string;
    questionType: AIQuestionType;
    difficulty: AIDifficulty;
    language: AILanguage;
    requestedCount: number;
    generatedBy: string;
  };
}

export type NotificationType = "success" | "error" | "warning" | "info";

export interface AIQuestionPreviewItem {
  question: AIGeneratedQuestion;
  selected: boolean;
  expanded: boolean;
  edited: boolean;
}

export type ChatMessageRole = "user" | "assistant" | "system";
export type ChatMessageType =
  | "text"
  | "questions"
  | "operation-result"
  | "explanation"
  | "error"
  | "loading"
  | "config-summary"
  | "excel-download"
  | "dataset-download"
  | "save-confirm"
  | "welcome"
  | "file-upload"
  | "chat-reply"
  | "plan"
  | "executed"
  | "file-processed"
  | "task-progress"
  | "confirmation"; 
export interface UploadedFile {
  name: string;
  size: number;
  type: string;
  content: string;
}

export interface ChatMessage {
  id: string;
  role: ChatMessageRole;
  type: ChatMessageType;
  content: string;
  timestamp: Date;
  data?: unknown;
  questions?: AIGeneratedQuestion[];
  meta?: unknown;
  warnings?: string[];
  isTyping?: boolean;
  file?: UploadedFile;
}

export interface ConversationSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: Date;
  updatedAt: Date;
  config?: AIGenerationConfig;
  context?: import("./ai-agent.model").ConversationContext;
}

export interface QuickAction {
  icon: string;
  label: string;
  description: string;
  action: string;
  color: string;
}

export interface InlineOperation {
  type: "improve" | "translate" | "adjust" | "explain";
  question: AIGeneratedQuestion;
  messageId: string;
  questionIndex: number;
}