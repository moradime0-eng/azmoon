"use strict";

// ── Base Question Types ──────────────────────────────────

export interface TestBankQuestionOption {
  text: string;
  isCorrect?: boolean;
}

export interface TestBankQuestion {
  _id?: string;
  questionText: string;
  questionType: "test" | "descriptive" | "numerical";
  options: TestBankQuestionOption[];
  weight: number;
  order: number;
  answerGuide?: string;
  unit?: string;
  numericalTolerance?: number;
  correctAnswer?: number | null;
}

export type Question = TestBankQuestion;

// ── Test Bank ────────────────────────────────────────────

export interface TestBank {
  _id?: string;
  title: string;
  description?: string;
  testType: string;
  questionMode: "test" | "descriptive" | "numerical" | "mixed";
  questions: TestBankQuestion[];
  tags?: string[];
  difficulty?: "easy" | "medium" | "hard" | string;
  questionCount?: number;
  datasetCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

// ── Dataset Version & Answer Format Types ────────────────

export type DatasetVersion =
  | "standard"
  | "educational"
  | "precise"
  | "approximate"
  | "simplified"
  | "advanced";

export type AnswerFormat = "integer" | "decimal" | "fraction" | "scientific";

export type GenerationSource =
  | "backend_statistical"
  | "backend_math"
  | "ai_verified"
  | "ai_domain_checked"
  | "manual";

// ── Dataset Config ──────────────────────────────────────

export type NumeralSystem = "latin" | "persian";

export interface DatasetConfig {
  version: DatasetVersion;
  defaultPrecision: number | null;
  defaultTolerance: number;
  defaultAnswerFormat: AnswerFormat;
  defaultNumeralSystem: NumeralSystem;
  generationInstructions: string;
}

// ── Dataset Stats ───────────────────────────────────────

export interface DatasetStats {
  totalQuestions: number;
  answeredQuestions: number;
  verifiedQuestions: number;
  numericalQuestions: number;
  testQuestions: number;
  descriptiveQuestions: number;
  lastUpdated: string | null;
}

// ── Generation Metadata ─────────────────────────────────

export interface GenerationMetadata {
  version: DatasetVersion;
  source: GenerationSource;
  backendVerified: boolean;
  formula: string | null;
  attempts: number;
  rejectionReasons: string[];
}

// ── DatasetQuestion ─────────────────────────────────────

export interface DatasetQuestion {
  _id: string;
  datasetId: string;
  questionId: string;
  testBankId: string;
  questionType: "test" | "numerical" | "descriptive";
  questionText: string;
  order: number;
  weight: number;
  selectedOption: number | null;
  numericalAnswer: number | null;
  numericalAnswerText?: string | null;
  answerDisplay?: string | null;
  rawAnswer: number | null;
  tolerance: number;
  precision: number | null;
  answerFormat: AnswerFormat;
  unit: string;
  isAnswered: boolean;
  isVerified: boolean;
  generationMetadata: GenerationMetadata;
  answerGuide: string;
  createdAt: string;
  updatedAt: string;
}
// ── Legacy Dataset Types ─────────────────────────────────

export interface LegacyDatasetAnswer {
  questionId: string;
  questionText?: string;
  questionType: "test" | "numerical";
  selectedOption?: number | null;
  numericalAnswer?: number | null;
  tolerance?: number;
}

export interface LegacyDataset {
  _id?: string;
  testBankId?: string;
  title: string;
  description?: string;
  answers: LegacyDatasetAnswer[];
  files?: DatasetFile[];
  createdAt?: string;
  updatedAt?: string;
}

export type DatasetAnswer = LegacyDatasetAnswer;

// ── Dataset File ────────────────────────────────────────

export interface DatasetFile {
  _id?: string;
  originalName: string;
  filename: string;
  mimeType: string;
  size: number;
  gridFSId?: string;
  uploadedAt?: string;
}

// ── Dataset (New Architecture) ───────────────────────────
// config و stats همیشه وجود دارند

export interface NewDataset {
  _id: string;
  testBankId: string;
  title: string;
  description: string;
  config: DatasetConfig;
  stats: DatasetStats;
  isComplete: boolean;
  isPublic: boolean;
  generatedBy: string;
  createdAt: string;
  updatedAt: string;
  files?: DatasetFile[];
  // برای سازگاری با کدهای قدیمی که ممکن است answers هم داشته باشند
  answers?: LegacyDatasetAnswer[];
}

// ── Dataset (Legacy Architecture) ───────────────────────
// فقط answers دارد

export interface LegacyDatasetRecord {
  _id: string;
  testBankId: string;
  title: string;
  description: string;
  answers: LegacyDatasetAnswer[];
  files?: DatasetFile[];
  createdAt?: string;
  updatedAt?: string;
  config?: never;
  stats?: never;
  isComplete?: never;
  isPublic?: never;
  generatedBy?: never;
}

export type Dataset = NewDataset | LegacyDatasetRecord;

// ── Type Guards ──────────────────────────────────────────

export function isNewDataset(dataset: Dataset | any): dataset is NewDataset {
  return !!(dataset?.config || dataset?.stats);
}

export function isLegacyDataset(
  dataset: Dataset | any
): dataset is LegacyDatasetRecord {
  return (
    Array.isArray((dataset as any)?.answers) &&
    !(dataset as any)?.config &&
    !(dataset as any)?.stats
  );
}

// ── API Response Types ──────────────────────────────────

export interface DatasetQuestionsResponse {
  success: boolean;
  data?: {
    datasetId: string;
    datasetTitle: string;
    questions: DatasetQuestion[];
    total: number;
  };
  questions?: DatasetQuestion[];
}

export interface DatasetStatsResponse {
  success: boolean;
  data?: {
    datasetId: string;
    stats: DatasetStats;
    bySource: Array<{
      _id: GenerationSource;
      count: number;
      answered: number;
      verified: number;
    }>;
    config: DatasetConfig;
  };
  stats?: DatasetStats;
  bySource?: Array<{
    _id: GenerationSource;
    count: number;
    answered: number;
    verified: number;
  }>;
}

// ── Input Types ─────────────────────────────────────────

export interface CreateDatasetInput {
  testBankId: string;
  title: string;
  description?: string;
  version?: DatasetVersion;
  defaultPrecision?: number | null;
  defaultTolerance?: number;
  defaultAnswerFormat?: AnswerFormat;
  defaultNumeralSystem?: NumeralSystem;
  generationInstructions?: string;
}

export interface UpdateDatasetInput {
  title?: string;
  description?: string;
  version?: DatasetVersion;
  defaultPrecision?: number | null;
  defaultTolerance?: number;
  defaultAnswerFormat?: AnswerFormat;
  defaultNumeralSystem?: NumeralSystem;
  generationInstructions?: string;
}
export interface UpdateDatasetQuestionInput {
  numericalAnswer?: number;
  selectedOption?: number | null;
  tolerance?: number;
  precision?: number | null;
  answerFormat?: AnswerFormat;
}

// ── Constants ───────────────────────────────────────────

export const DATASET_VERSIONS = {
  STANDARD:    "standard"    as DatasetVersion,
  EDUCATIONAL: "educational" as DatasetVersion,
  PRECISE:     "precise"     as DatasetVersion,
  APPROXIMATE: "approximate" as DatasetVersion,
  SIMPLIFIED:  "simplified"  as DatasetVersion,
  ADVANCED:    "advanced"    as DatasetVersion,
} as const;

export const DATASET_VERSION_LABELS: Record<DatasetVersion, string> = {
  standard:    "استاندارد",
  educational: "آموزشی",
  precise:     "دقیق",
  approximate: "تقریبی",
  simplified:  "ساده‌شده",
  advanced:    "پیشرفته",
};

export const DATASET_VERSION_DESCRIPTIONS: Record<DatasetVersion, string> = {
  standard:    "پاسخ معمولی، ۲ رقم اعشار",
  educational: "پاسخ با جزئیات بیشتر",
  precise:     "دقت بالا، ۸ رقم اعشار",
  approximate: "تقریبی، عدد صحیح",
  simplified:  "ساده‌شده، ۱ رقم اعشار",
  advanced:    "نماد علمی",
};

export const ANSWER_FORMATS = {
  INTEGER:    "integer"    as AnswerFormat,
  DECIMAL:    "decimal"    as AnswerFormat,
  FRACTION:   "fraction"   as AnswerFormat,
  SCIENTIFIC: "scientific" as AnswerFormat,
} as const;

export const ANSWER_FORMAT_LABELS: Record<AnswerFormat, string> = {
  integer:    "عدد صحیح",
  decimal:    "اعشاری",
  fraction:   "کسری",
  scientific: "نماد علمی",
};

export const GENERATION_SOURCE_LABELS: Record<GenerationSource, string> = {
  backend_statistical: "محاسبه آماری",
  backend_math:        "محاسبه ریاضی",
  ai_verified:         "هوش مصنوعی (تأیید شده)",
  ai_domain_checked:   "هوش مصنوعی (بررسی دامنه)",
  manual:              "دستی",
};

export const GENERATION_SOURCE_ICONS: Record<GenerationSource, string> = {
  backend_statistical: "📊",
  backend_math:        "🧮",
  ai_verified:         "🤖✅",
  ai_domain_checked:   "🤖⚠️",
  manual:              "✍️",
};

// ── Helper Functions ─────────────────────────────────────

export function getDatasetCompletionPercent(
  stats?: DatasetStats | null
): number {
  if (!stats || stats.totalQuestions === 0) return 0;
  return Math.round((stats.answeredQuestions / stats.totalQuestions) * 100);
}

export function getDatasetVerificationPercent(
  stats?: DatasetStats | null
): number {
  if (!stats || stats.answeredQuestions === 0) return 0;
  return Math.round((stats.verifiedQuestions / stats.answeredQuestions) * 100);
}

export function getSourceBadgeClass(source: GenerationSource): string {
  switch (source) {
    case "backend_statistical":
    case "backend_math":
      return "source-badge--verified";
    case "ai_verified":
      return "source-badge--ai-verified";
    case "ai_domain_checked":
      return "source-badge--ai-warning";
    case "manual":
      return "source-badge--manual";
    default:
      return "";
  }
}

// ── Test & Exam Models ───────────────────────────────────

export interface TestParticipant {
  fullName:     string;
  phoneNumber:  string;
  nationalCode: string;
  datasetId?:   string | null;
}

export interface Test {
  _id?:                  string;
  title:                 string;
  description?:          string;
  testBankId?:           string;
  testCode?:             string;
  startTime?:            string;
  endTime?:              string;
  duration?:             number;
  isActive?:             boolean;
  randomizeQuestions?:   boolean;
  randomizeOptions?:     boolean;
  allowResume?:          boolean;
  showResults?:          boolean;
  maxAttempts?:          number;
  delayMinutes?:         number;
  questions?:            TestBankQuestion[];
  participants?:         TestParticipant[];
  organization?:         string;
  testGroupId?:          string;
  testDate?:             string;
  passThreshold?:        number;
  questionCount?:        number;
  participantCount?:     number;
  publicDescription?:    string;
  allowSelfRegistration?: boolean;
  maxCapacity?:          number | null;
  registrationStartDate?: string | null;
  registrationEndDate?:  string | null;
  category?:             string;
  createdAt?:            string;
  updatedAt?:            string;
}

export interface TestResultAnswer {
  questionId:           string;
  questionType?:        "test" | "descriptive" | "numerical";
  isGraded?:            boolean;
  selectedOptionIndex?: number | null;
  descriptiveAnswer?:   string;
  numericalAnswer?:     number | null;
  isCorrect?:           boolean;
  score?:               number;
  descriptiveScore?:    number;
}

export interface TestResult {
  _id?:             string;
  testId:           string | Test;
  participantId?:   string;
  participantInfo?: TestParticipant;
  datasetId?:       string | { _id: string; title: string };
  answers:          TestResultAnswer[];
  score?:           number;
  totalScore?:      number;
  percentage?:      number;
  correctAnswers?:  number;
  wrongAnswers?:    number;
  unanswered?:      number;
  totalQuestions?:  number;
  isCompleted?:     boolean;
  isFullyGraded?:   boolean;
  startedAt?:       string;
  completedAt?:     string;
  duration?:        number;
  createdAt?:       string;
  updatedAt?:       string;
}

export interface ConfirmDialogData {
  title:        string;
  message:      string;
  confirmText?: string;
  cancelText?:  string;
  type?:        "danger" | "warning" | "info" | "success";
}

export interface TestGroup {
  _id?:          string;
  name:          string;
  description?:  string;
  organization?: string;
  tests?:        string[] | Test[];
  testIds?:      string[];
  isActive?:     boolean;
  createdAt?:    string;
  updatedAt?:    string;
}

export interface ExamSessionInfo {
  _id?:                string;
  testId:              string;
  participantId:       string;
  sessionToken:        string;
  startTime:           string;
  endTime:             string;
  duration:            number;
  isActive:            boolean;
  isSubmitted:         boolean;
  datasetId?:          string;
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:   Record<string, string | null>;
  flaggedQuestions?:   string[];
  createdAt?:          string;
}

export interface AnswersSnapshot {
  answers:            Record<string, number | null>;
  descriptiveAnswers: Record<string, string>;
  numericalAnswers:   Record<string, string | null>;
  flaggedQuestions:   string[];
}

export interface ExamEntryLogItem {
  participantId:   string;
  participantName: string;
  sessionToken:    string;
  startTime:       string;
  endTime?:        string;
  ip?:             string;
  userAgent?:      string;
  reconnectCount?: number;
  isActive?:       boolean;
  isSubmitted?:    boolean;
}