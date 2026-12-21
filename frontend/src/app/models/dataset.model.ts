export type DatasetVersion =
  | 'standard'
  | 'educational'
  | 'precise'
  | 'approximate'
  | 'simplified'
  | 'advanced';

export type AnswerFormat =
  | 'integer'
  | 'decimal'
  | 'fraction'
  | 'scientific';

export type GenerationSource =
  | 'backend_statistical'
  | 'backend_math'
  | 'ai_verified'
  | 'ai_domain_checked'
  | 'manual';

export interface DatasetConfig {
  version: DatasetVersion;
  defaultPrecision: number | null;
  defaultTolerance: number;
  defaultAnswerFormat: AnswerFormat;
  generationInstructions: string;
}

export interface DatasetStats {
  totalQuestions: number;
  answeredQuestions: number;
  verifiedQuestions: number;
  numericalQuestions: number;
  testQuestions: number;
  descriptiveQuestions: number;
  lastUpdated: string | null;
}

export interface Dataset {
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
}

export interface GenerationMetadata {
  version: DatasetVersion;
  source: GenerationSource;
  backendVerified: boolean;
  formula: string | null;
  attempts: number;
  rejectionReasons: string[];
}

export interface DatasetQuestion {
  _id: string;
  datasetId: string;
  questionId: string;
  testBankId: string;
  questionType: 'test' | 'numerical' | 'descriptive';
  questionText: string;
  order: number;
  weight: number;
  selectedOption: number | null;
  numericalAnswer: number | null;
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

export interface DatasetQuestionsResponse {
  success: boolean;
  data: {
    datasetId: string;
    datasetTitle: string;
    questions: DatasetQuestion[];
    total: number;
  };
}

export interface DatasetStatsResponse {
  success: boolean;
  data: {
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
}

export interface CreateDatasetInput {
  testBankId: string;
  title: string;
  description?: string;
  version?: DatasetVersion;
  defaultPrecision?: number | null;
  defaultTolerance?: number;
  defaultAnswerFormat?: AnswerFormat;
  generationInstructions?: string;
}

export interface UpdateDatasetQuestionInput {
  numericalAnswer?: number;
  selectedOption?: number | null;
  tolerance?: number;
  precision?: number | null;
  answerFormat?: AnswerFormat;
}

export const DATASET_VERSIONS = {
  STANDARD: 'standard',
  EDUCATIONAL: 'educational',
  PRECISE: 'precise',
  APPROXIMATE: 'approximate',
  SIMPLIFIED: 'simplified',
  ADVANCED: 'advanced',
} as const;

export const DATASET_VERSION_LABELS: Record<DatasetVersion, string> = {
  standard: 'استاندارد',
  educational: 'آموزشی',
  precise: 'دقیق',
  approximate: 'تقریبی',
  simplified: 'ساده‌شده',
  advanced: 'پیشرفته',
};

export const ANSWER_FORMATS = {
  INTEGER: 'integer',
  DECIMAL: 'decimal',
  FRACTION: 'fraction',
  SCIENTIFIC: 'scientific',
} as const;

export const ANSWER_FORMAT_LABELS: Record<AnswerFormat, string> = {
  integer: 'عدد صحیح',
  decimal: 'اعشاری',
  fraction: 'کسری',
  scientific: 'نماد علمی',
};

export const GENERATION_SOURCE_LABELS: Record<GenerationSource, string> = {
  backend_statistical: 'محاسبه آماری',
  backend_math: 'محاسبه ریاضی',
  ai_verified: 'هوش مصنوعی (تأیید شده)',
  ai_domain_checked: 'هوش مصنوعی (بررسی دامنه)',
  manual: 'دستی',
};