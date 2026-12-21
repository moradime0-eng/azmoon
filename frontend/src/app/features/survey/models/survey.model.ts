// src/app/features/survey/models/survey.model.ts

// ── Enums ──────────────────────────────

export type SurveyStatus =
  | "not_started"
  | "in_progress"
  | "paused"
  | "completed";

export type SurveyStep =
  | "landing"
  | "login"
  | "demographics"
  | "main_questions"
  | "mtm_intro"
  | "mtm_questions"
  | "completion"
  | "submitted";

export type ResponseType =
  | "likert"
  | "single_select"
  | "multi_select"
  | "text"
  | "number"
  | "rating";

export type AccessMode = "public" | "restricted";

export type PlayerPosition =
  | "bottom-left"
  | "bottom-right"
  | "top-left"
  | "top-right";

// ── Options / Scales ───────────────────

export interface OptionItem {
  value: string;
  label: string;
  color?: string;
  order?: number;
}

export interface ScaleItem {
  value: number;
  label: string;
}

// ── Template pieces ────────────────────

export interface StageConfig {
  _id?: string;
  key: string;
  label: string;
  icon: string;
  color: string;
  order: number;
  description?: string;
}

export interface DemographicField {
  _id?: string;
  key: string;
  label: string;
  section: string;
  required: boolean;
  order: number;
  options: OptionItem[];
  isActive: boolean;
}

export interface MainQuestion {
  _id?: string;
  code: string;
  text: string;
  stageKey: string;
  substage: string;
  order: number;
  isActive: boolean;
  responseType: ResponseType;
  options: OptionItem[];
  customScale: ScaleItem[];
  minValue: number;
  maxValue: number;
  minLabel: string;
  maxLabel: string;
  required: boolean;
  helpText: string;
}

export interface MTMQuestion {
  _id?: string;
  code: string;
  order: number;
  stage: string;
  substage: string;
  topic: string;
  questionText: string;
  options: OptionItem[];
  impactQuestion: string;
  impactScale: ScaleItem[];
  notExperiencedValue: string;
  notExperiencedLabel: string;
  isActive: boolean;
}

// ── Landing / Completion configs ───────

export interface LandingConfig {
  title: string;
  subtitle: string;
  introText: string;
  heroIcon: string;
  heroColor: string;
  heroGradient?: string;
  startButtonText: string;
  badges?: { icon: string; text: string }[];
  privacyNote: string;
}

export interface DemographicsConfig {
  title: string;
  introText: string;
  buttonText: string;
}

export interface MTMConfig {
  introTitle: string;
  introText: string;
  introIcon: string;
  introColor: string;
  startButtonText: string;
  transitionTitle: string;
  transitionText: string;
}

export interface CompletionConfig {
  title: string;
  message: string;
  submitButtonText: string;
  saveForLaterText: string;
  successMessage: string;
  redirectUrl: string;
  redirectSeconds: number;
}

export interface LoginConfig {
  title: string;
  subtitle: string;
  phoneLabel: string;
  nationalCodeLabel: string;
  buttonText: string;
  errorMessage: string;
}

// ★ NEW: Music Config
// ★ بروزرسانی MusicConfig
export interface MusicConfig {
  enabled: boolean;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  gridfsFileId?: string;
  volume: number;
  loop: boolean;
  autoPlay: boolean;
  showPlayer: boolean;
  fadeInDuration: number;
  playerPosition: PlayerPosition;
}

// Survey Participant
export interface SurveyParticipant {
  _id?: string;
  participantId?: string;
  fullName: string;
  phoneNumber: string;
  nationalCode: string;
  isActive: boolean;
  addedAt?: string;
  hasResponded?: boolean;
  responseStatus?: string | null;
  respondedAt?: string | null;
}

// ── Main Template ──────────────────────

export interface SurveyTemplate {
  _id: string;
  title: string;
  slug: string;
  organization: string;
  description: string;
  isActive: boolean;
  isPublic: boolean;
  startDate?: string;
  endDate?: string;
  estimatedMinutes: number;

  accessMode: AccessMode;
  participants?: SurveyParticipant[];
  loginConfig: LoginConfig;

  // ★ NEW
  musicConfig: MusicConfig;

  defaultScale: ScaleItem[];
  hasNotExperienced: boolean;
  notExperiencedValue: number;
  notExperiencedLabel: string;
  notExperiencedColor: string;
  scaleColors: string[];

  landingConfig: LandingConfig;
  demographicsConfig: DemographicsConfig;
  hasMTM: boolean;
  mtmConfig: MTMConfig;
  completionConfig: CompletionConfig;

  demographics: DemographicField[];
  stages: StageConfig[];
  questions: MainQuestion[];
  mtmQuestions: MTMQuestion[];
}

// ── Response ───────────────────────────

export interface MTMResponse {
  questionCode: string;
  selectedMoment: string;
  impactLevel: number | null;
}

export interface ParticipantInfo {
  fullName: string;
  phoneNumber: string;
  nationalCode: string;
}

export interface SurveyResponse {
  _id?: string;
  templateId: string;
  sessionToken: string;
  status: SurveyStatus;
  currentStep: SurveyStep;
  currentQuestionIndex: number;
  currentMTMIndex: number;

  participantId?: string;
  participantInfo?: ParticipantInfo;

  demographics: Record<string, any>;
  mainResponses: Record<string, any>;
  mtmResponses: MTMResponse[];
  startedAt: string;
  lastUpdatedAt: string;
  completedAt?: string;
  metadata: {
    userAgent: string;
    screenSize: string;
    totalTimeSeconds?: number;
    resumeCount: number;
  };
}