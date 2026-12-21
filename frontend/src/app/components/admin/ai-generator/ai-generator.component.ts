"use strict";
import {
  Component,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  AfterViewChecked,
  ChangeDetectorRef,
  ChangeDetectionStrategy,
  HostBinding,
  signal,
  HostListener,
} from "@angular/core";
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
  FormsModule,
} from "@angular/forms";
import { Router } from "@angular/router";
import {
  trigger,
  transition,
  style,
  animate,
  query,
  stagger,
} from "@angular/animations";
import { Subject, Subscription } from "rxjs";
import { takeUntil, finalize } from "rxjs/operators";
import { CommonModule } from "@angular/common";

import { AiService } from "../../../services/ai.service";
import { AiAgentService } from "../../../services/ai-agent.service";
import { TestService } from "../../../services/test.service";
import {
  ConversationContext,
  createEmptyContext,
  updateContextWithResult,
  reconstructContextFromMessages,
  AgentExportInfo,
} from "../../../models/ai-agent.model";
import {
  AIGeneratedQuestion,
  AIQuestionPreviewItem,
  AIQuestionType,
  AIDifficulty,
  AILanguage,
  NotificationType,
  GenerateQuestionsRequest,
  GenerateQuestionsFromDatasetRequest,
  AIModel,
  ChatMessage,
  ChatMessageType,
  ConversationSession,
  QuickAction,
  UploadedFile,
  InlineOperation,
  AppTheme,
} from "../../../models/ai.model";
import {
  AgentResource,
  AgentMessageResponse,
  AgentUploadResponse,
  KnowledgeDocument,
  AgentActionType,
} from "../../../models/ai-agent.model";
import {
  TestBank,
  TestBankQuestion,
  Dataset,
} from "../../../models/test.model";

// ── Types ─────────────────────────────────────────────────
export interface QuickSuggestion {
  readonly text: string;
  readonly icon?: string;
  readonly category:
    | "exam"
    | "bank"
    | "list"
    | "general"
    | "confirm"
    | "cancel";
}

export interface ConversationGroup {
  readonly key: "today" | "yesterday" | "last7" | "last30" | "older";
  readonly label: string;
  readonly items: ConversationSession[];
}

interface QuestionTypeOption {
  readonly value: AIQuestionType;
  readonly label: string;
  readonly emoji: string;
  readonly description: string;
  readonly color: string;
}

interface DifficultyOption {
  readonly value: AIDifficulty;
  readonly label: string;
  readonly emoji: string;
  readonly color: string;
}

interface LanguageOption {
  readonly value: AILanguage;
  readonly label: string;
  readonly flag: string;
}

interface ImprovementOption {
  readonly value: string;
  readonly label: string;
}

// ── Message data interfaces ───────────────────────────────
interface ConfigSummaryData {
  topic: string;
  questionType: AIQuestionType;
  count: number;
  difficulty: AIDifficulty;
  language: AILanguage;
}

interface OperationResultData {
  type: string;
  result?: AIGeneratedQuestion;
  changes?: string[];
  reasoning?: string;
}

interface ExplanationData {
  explanation?: {
    summary?: string;
    steps?: string[];
    commonMistakes?: string[];
    relatedConcepts?: string[];
  };
}

interface TaskProgressData {
  task?: {
    _id: string;
    progress?: number;
    currentStepLabel?: string;
    status?: string;
    steps?: Array<{
      name: string;
      status: "completed" | "running" | "failed" | "skipped" | "pending";
    }>;
  };
}

interface SaveConfirmData {
  bankId?: string;
}

interface ExecutedData {
  intent?: string;
  result?: {
    resourceType?: string;
    resourceId?: string;
    title?: string;
  };
  tool?: string;
}

interface ConfirmationData {
  planSummary?: string;
  wizardField?: string;
  wizardError?: string;
}

type MessageData =
  | ConfigSummaryData
  | OperationResultData
  | ExplanationData
  | TaskProgressData
  | SaveConfirmData
  | ExecutedData
  | ConfirmationData
  | { questions?: AIGeneratedQuestion[]; meta?: unknown; warnings?: string[] }
  | { metadata?: unknown }
  | Record<string, unknown>;

// ── Constants ─────────────────────────────────────────────
const STORAGE_KEYS = {
  THEME: "ai_theme",
  CONVERSATIONS: "ai_conversations",
  GENERATION: "ai_last_generation",
} as const;

const MAX_CONVERSATIONS = 50;
const MAX_HISTORY_LIMIT = 10;
const TOAST_DURATION_MS = 3500;
const COPY_FEEDBACK_MS = 2000;
const MODEL_REFRESH_MS = 5 * 60 * 1000;
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const MAX_CONTENT_CHARS = 50_000;
const MAX_HISTORY_CONTENT = 500;

@Component({
  selector: "app-ai-generator",
  templateUrl: "./ai-generator.component.html",
  styleUrls: ["./ai-generator.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
  animations: [
    trigger("fadeInUp", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(20px)" }),
        animate(
          "400ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, transform: "translateY(0)" })
        ),
      ]),
    ]),
    trigger("fadeIn", [
      transition(":enter", [
        style({ opacity: 0 }),
        animate("300ms ease-out", style({ opacity: 1 })),
      ]),
    ]),
    trigger("slideDown", [
      transition(":enter", [
        style({ opacity: 0, height: "0px", overflow: "hidden" }),
        animate(
          "300ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, height: "*" })
        ),
      ]),
      transition(":leave", [
        style({ overflow: "hidden" }),
        animate("200ms ease-in", style({ opacity: 0, height: "0px" })),
      ]),
    ]),
    trigger("slidePanel", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateX(100%)" }),
        animate(
          "300ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, transform: "translateX(0)" })
        ),
      ]),
      transition(":leave", [
        animate(
          "250ms ease-in",
          style({ opacity: 0, transform: "translateX(100%)" })
        ),
      ]),
    ]),
    trigger("messageAnim", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(16px) scale(0.96)" }),
        animate(
          "350ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, transform: "translateY(0) scale(1)" })
        ),
      ]),
    ]),
    trigger("listAnim", [
      transition("* => *", [
        query(
          ":enter",
          [
            style({ opacity: 0, transform: "translateY(12px)" }),
            stagger(60, [
              animate(
                "300ms cubic-bezier(0.4,0,0.2,1)",
                style({ opacity: 1, transform: "translateY(0)" })
              ),
            ]),
          ],
          { optional: true }
        ),
      ]),
    ]),
    trigger("inlineFormAnim", [
      transition(":enter", [
        style({ opacity: 0, height: "0px", overflow: "hidden" }),
        animate(
          "300ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, height: "*" })
        ),
      ]),
      transition(":leave", [
        style({ overflow: "hidden" }),
        animate("200ms ease-in", style({ opacity: 0, height: "0px" })),
      ]),
    ]),
  ],
})
export class AiGeneratorComponent
  implements OnInit, OnDestroy, AfterViewChecked
{
  @ViewChild("chatContainer")
  private readonly chatContainer!: ElementRef<HTMLDivElement>;
  @ViewChild("messageInput")
  private readonly messageInput!: ElementRef<HTMLTextAreaElement>;
  @ViewChild("fileInput")
  private readonly fileInput!: ElementRef<HTMLInputElement>;

  // ── Theme ────────────────────────────────────────────────
  theme: AppTheme = "dark";

  @HostBinding("attr.data-theme")
  get themeAttr(): string {
    return this.theme;
  }

  // ── Layout ───────────────────────────────────────────────
  sidebarOpen = true;
  isMobile = false;
  showConfigPanel = false;

  // ── Mode ─────────────────────────────────────────────────
  isTestBankMode = false;
  autoSave = false;
  outputMode: "preview" | "testbank" = "preview";

  // ── Signals ──────────────────────────────────────────────
  readonly isProcessingSig = signal(false);
  readonly isGeneratingSig = signal(false);
  readonly isRegeneratingSig = signal(false);

  // ── Upload polling ────────────────────────────────────────
  private uploadJobKey: string | null = null;
  private uploadPollTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Chat ─────────────────────────────────────────────────
  messages: ChatMessage[] = [];
  conversations: ConversationSession[] = [];
  activeConversationId = "";
  inputMessage = "";
  isProcessing = false;
  private shouldScrollToBottom = false;

  // ── Active request ────────────────────────────────────────
  private activeSubscription: Subscription | null = null;
  private cancelSubject$ = new Subject<void>();
  private readonly destroy$ = new Subject<void>();

  // ── Agent state ───────────────────────────────────────────
  agentSessionId = this.generateSessionId();
  isAwaitingConfirmation = false;
  confirmationMessage = "";

  private _pendingIntent: string | null = null;

  // ── Suggestions ───────────────────────────────────────────
  currentSuggestions: QuickSuggestion[] = [];

  // ── Resources & knowledge ─────────────────────────────────
  resources: AgentResource[] = [];
  knowledgeDocuments: KnowledgeDocument[] = [];
  isLoadingKnowledge = false;
  showKnowledgePanel = false;

  // ── Export ────────────────────────────────────────────────
  isExportingAgent = false;

  // ── File ─────────────────────────────────────────────────
  uploadedFile: UploadedFile | null = null;
  isReadingFile = false;
  isDraggingOver = false;

  private pendingFile: File | null = null;

  // ── Inline ops ────────────────────────────────────────────
  activeInlineOp: InlineOperation | null = null;
  inlineImproveOptions: string[] = [];
  inlineTargetLang: AILanguage = "en";
  inlineTargetDiff: AIDifficulty = "hard";

  // ── Copy feedback ─────────────────────────────────────────
  copiedMessageId: string | null = null;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Form ─────────────────────────────────────────────────
  generateForm!: FormGroup;

  // ── Models ───────────────────────────────────────────────
  availableModels: AIModel[] = [];
  filteredModels: AIModel[] = [];
  isLoadingModels = false;
  modelsError = "";
  selectedModel = "";
  modelSearchQuery = "";
  showOnlyFree = false;
  showModelSelector = false;

  // ── State ─────────────────────────────────────────────────
  isGenerating = false;
  isSavingToBank = false;
  isExporting = false;
  isExportingDataset = false;
  isRegenerating = false;

  previewItems: AIQuestionPreviewItem[] = [];
  generatedCount = 0;
  warnings: string[] = [];
  lastGeneratedMeta: unknown = null;
  lastGenerationRequest: GenerateQuestionsRequest | null = null;
  hasGeneratedQuestions = false;

  // ── Test banks ────────────────────────────────────────────
  testBanks: TestBank[] = [];
  isLoadingTestBanks = false;
  selectedTestBankId = "";

  // ── Datasets ──────────────────────────────────────────────
  datasets: Dataset[] = [];
  isLoadingDatasets = false;
  selectedDatasetId = "";
  datasetSearch = "";
  datasetPage = 1;
  datasetLimit = 10;
  datasetTotalItems = 0;
  datasetTotalPages = 0;
  datasetHasNextPage = false;
  datasetHasPrevPage = false;
  datasetSelectedFileIds: string[] = [];

  // ── Toast ─────────────────────────────────────────────────
  toastMsg = "";
  toastKind: NotificationType = "success";
  showToast = false;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  private modelRefreshTimer: ReturnType<typeof setInterval> | null = null;

  // ── Private context ───────────────────────────────────────
  private activeContext: ConversationContext = createEmptyContext();

  // ✅ FIX: generation lock
  private _generationLock = false;

  // ── Static data ───────────────────────────────────────────
  readonly quickActions: readonly QuickAction[] = [
    {
      icon: "🧙",
      label: "ساخت آزمون",
      description: "ویزارد گام‌به‌گام ساخت آزمون",
      action: "exam",
      color: "#6366f1",
    },
    {
      icon: "✨",
      label: "تولید سوال",
      description: "موضوع سوال را بنویسید تا تولید شود",
      action: "generate",
      color: "#8b5cf6",
    },
    {
      icon: "📚",
      label: "بانک سوال",
      description: "ساخت بانک سوال با هوش مصنوعی",
      action: "testbank",
      color: "#3b82f6",
    },
    {
      icon: "📋",
      label: "لیست منابع",
      description: "نمایش آزمون‌ها و بانک‌های سوال",
      action: "list",
      color: "#10b981",
    },
    {
      icon: "📊",
      label: "وضعیت سیستم",
      description: "آمار کلی سیستم",
      action: "overview",
      color: "#f59e0b",
    },
    {
      icon: "📎",
      label: "آپلود فایل",
      description: "افزودن فایل برای پردازش توسط عامل",
      action: "upload",
      color: "#059669",
    },
  ] as const;

  readonly questionTypeOptions: readonly QuestionTypeOption[] = [
    {
      value: "test",
      label: "تستی",
      emoji: "🔘",
      description: "چند گزینه‌ای",
      color: "#6366f1",
    },
    {
      value: "descriptive",
      label: "تشریحی",
      emoji: "📝",
      description: "پاسخ نوشتاری",
      color: "#8b5cf6",
    },
    {
      value: "numerical",
      label: "عددی",
      emoji: "🔢",
      description: "پاسخ عددی",
      color: "#f97316",
    },
    {
      value: "mixed",
      label: "ترکیبی",
      emoji: "🎯",
      description: "ترکیب سه نوع",
      color: "#10b981",
    },
  ] as const;

  readonly difficultyOptions: readonly DifficultyOption[] = [
    { value: "easy", label: "آسان", emoji: "🟢", color: "#10b981" },
    { value: "medium", label: "متوسط", emoji: "🟡", color: "#f59e0b" },
    { value: "hard", label: "سخت", emoji: "🔴", color: "#ef4444" },
  ] as const;

  readonly languageOptions: readonly LanguageOption[] = [
    { value: "fa", label: "فارسی", flag: "🇮🇷" },
    { value: "en", label: "انگلیسی", flag: "🇬🇧" },
  ] as const;

  readonly improvementOptions: readonly ImprovementOption[] = [
    { value: "clarity", label: "بهبود وضوح سوال" },
    { value: "accuracy", label: "بهبود دقت" },
    { value: "educational", label: "ارزش آموزشی بیشتر" },
    { value: "distractor", label: "بهبود گزینه‌های غلط" },
    { value: "language", label: "بهبود زبان و نگارش" },
    { value: "answerGuide", label: "بهبود راهنمای تصحیح" },
  ] as const;

  readonly PERSIAN = ["الف", "ب", "ج", "د", "ه", "و"] as const;

  private readonly DEFAULT_SUGGESTIONS: readonly QuickSuggestion[] = [
    { text: "راهنما", icon: "❓", category: "general" },
    { text: "یک آزمون بساز", icon: "🧙", category: "exam" },
    { text: "یک بانک سوال بساز", icon: "📚", category: "bank" },
    { text: "لیست آزمون‌ها", icon: "📋", category: "list" },
    { text: "لیست بانک‌های سوال", icon: "📚", category: "list" },
    { text: "وضعیت سیستم", icon: "📊", category: "general" },
  ] as const;

  private readonly CONFIRM_SUGGESTIONS: readonly QuickSuggestion[] = [
    { text: "بله", icon: "✅", category: "confirm" },
    { text: "نه", icon: "❌", category: "cancel" },
    { text: "لغو", icon: "🚫", category: "cancel" },
  ] as const;

  private readonly EXAM_FIELD_SUGGESTIONS: readonly QuickSuggestion[] = [
    { text: "امروز", icon: "📅", category: "exam" },
    { text: "فردا", icon: "📅", category: "exam" },
    { text: "09:00", icon: "🕙", category: "exam" },
    { text: "14:00", icon: "🕒", category: "exam" },
    { text: "60", icon: "⏱️", category: "exam" },
    { text: "90", icon: "⏱️", category: "exam" },
    { text: "رد", icon: "⏭️", category: "cancel" },
  ] as const;

  private readonly AFTER_GENERATION_SUGGESTIONS: readonly QuickSuggestion[] =
    [
      { text: "تولید مجدد", icon: "🔄", category: "general" },
      { text: "خروجی اکسل", icon: "📊", category: "general" },
      { text: "ذخیره در بانک سوال", icon: "💾", category: "bank" },
      { text: "یک آزمون بساز", icon: "🧙", category: "exam" },
      { text: "بانک سوال جدید", icon: "📚", category: "bank" },
    ] as const;

  private readonly AFTER_EXEC_SUGGESTIONS: readonly QuickSuggestion[] = [
    { text: "یک آزمون دیگر بساز", icon: "🧙", category: "exam" },
    { text: "بانک سوال جدید بساز", icon: "📚", category: "bank" },
    { text: "خروجی اکسل", icon: "📥", category: "general" },
    { text: "لیست آزمون‌ها", icon: "📋", category: "list" },
    { text: "وضعیت سیستم", icon: "📊", category: "general" },
  ] as const;

  private readonly AFTER_FILE_SUGGESTIONS: readonly QuickSuggestion[] = [
    {
      text: "شرکت‌کنندگان را در آزمون ثبت کن",
      icon: "👥",
      category: "exam",
    },
    { text: "از این فایل بانک سوال بساز", icon: "📚", category: "bank" },
    { text: "محتوای فایل را خلاصه کن", icon: "📝", category: "general" },
    { text: "سوال از محتوای فایل بساز", icon: "✨", category: "general" },
  ] as const;

  // ── Computed helpers ──────────────────────────────────────
  get selectedQuestionType(): AIQuestionType {
    return this.generateForm.get("questionType")?.value ?? "test";
  }
  get selectedDifficulty(): AIDifficulty {
    return this.generateForm.get("difficulty")?.value ?? "medium";
  }
  get selectedLanguage(): AILanguage {
    return this.generateForm.get("language")?.value ?? "fa";
  }
  get selectedCount(): number {
    return this.generateForm.get("count")?.value ?? 5;
  }
  get selectedItems(): AIQuestionPreviewItem[] {
    return this.previewItems.filter((i) => i.selected);
  }
  get freeModelsCount(): number {
    return this.filteredModels.filter((m) => m.isFree).length;
  }
  get isDark(): boolean {
    return this.theme === "dark";
  }

  get conversationGroups(): ConversationGroup[] {
    const sorted = [...this.conversations].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    const groups: Record<ConversationGroup["key"], ConversationSession[]> = {
      today: [],
      yesterday: [],
      last7: [],
      last30: [],
      older: [],
    };

    for (const conv of sorted) {
      const age = this.getConversationAgeInDays(conv.updatedAt);
      if (age <= 0) groups.today.push(conv);
      else if (age === 1) groups.yesterday.push(conv);
      else if (age <= 7) groups.last7.push(conv);
      else if (age <= 30) groups.last30.push(conv);
      else groups.older.push(conv);
    }

    const result: ConversationGroup[] = [
      { key: "today", label: "امروز", items: groups.today },
      { key: "yesterday", label: "دیروز", items: groups.yesterday },
      { key: "last7", label: "۷ روز گذشته", items: groups.last7 },
      { key: "last30", label: "۳۰ روز گذشته", items: groups.last30 },
      { key: "older", label: "قدیمی‌تر", items: groups.older },
    ];

    return result.filter((g) => g.items.length > 0);
  }

  private getConversationAgeInDays(dateInput: Date | string): number {
    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();

    const d = new Date(dateInput);
    const targetStart = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate()
    ).getTime();

    const diff = Math.floor(
      (todayStart - targetStart) / (24 * 60 * 60 * 1000)
    );
    return Math.max(0, diff);
  }

  trackByConversationId(_: number, conv: ConversationSession): string {
    return conv.id;
  }

  trackByConversationGroup(_: number, group: ConversationGroup): string {
    return group.key;
  }

  constructor(
    private readonly fb: FormBuilder,
    private readonly router: Router,
    private readonly aiService: AiService,
    private readonly aiAgentService: AiAgentService,
    private readonly testService: TestService,
    public readonly cdr: ChangeDetectorRef
  ) {}

  // ════════════════════════════════════════════════════════
  // Lifecycle
  // ════════════════════════════════════════════════════════

  ngOnInit(): void {
    this.loadTheme();
    this.buildForm();
    this.loadTestBanks();
    this.loadModels();
    this.loadConversations();
    this.initSession();
    this.updateSuggestions("default");
    this.updateMobileStatus();
    this.modelRefreshTimer = setInterval(
      () => this.loadModels(),
      MODEL_REFRESH_MS
    );
    this.restoreGeneratedState();
    this.checkPendingUploadJob();
  }

  private checkPendingUploadJob(): void {
    const pendingJob = localStorage.getItem("pending_upload_job");
    if (!pendingJob) return;

    localStorage.removeItem("pending_upload_job");

    setTimeout(() => {
      this.addMsg("assistant", "text", "🔄 در حال بررسی وضعیت عملیات قبلی...");

      this.aiAgentService
        .getUploadStatus(pendingJob)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res: any) => {
            if (res.status === "done" && res.success) {
              this.handleAgentResponse(res as any);
            } else if (res.status === "processing") {
              this.addMsg(
                "assistant",
                "text",
                "⏳ عملیات هنوز در حال اجراست. چند لحظه صبر کنید..."
              );
              this.pollUploadStatus(pendingJob);
            } else if (res.status === "not_found") {
              this.addMsg(
                "assistant",
                "text",
                "ℹ️ عملیات قبلی تمام شده است. از «لیست بانک‌های سوال» می‌توانید نتیجه را ببینید."
              );
            }
            this.cdr.markForCheck();
          },
          error: () => {},
        });
    }, 1000);
  }

  ngAfterViewChecked(): void {
    if (this.shouldScrollToBottom) {
      this.scrollToBottom();
      this.shouldScrollToBottom = false;
    }
    this.autoResizeTextarea();
  }

  @HostListener("window:resize", [])
  onWindowResize(): void {
    this.updateMobileStatus();
  }

  private updateMobileStatus(): void {
    this.isMobile = window.innerWidth < 768;
    if (!this.isMobile) {
      this.sidebarOpen = true;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.cancelSubject$.next();
    this.cancelSubject$.complete();

    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.copyTimer) clearTimeout(this.copyTimer);
    if (this.modelRefreshTimer) clearInterval(this.modelRefreshTimer);
    if (this.uploadPollTimer) clearTimeout(this.uploadPollTimer);

    this.activeSubscription?.unsubscribe();
  }

  // ════════════════════════════════════════════════════════
  // Session init
  // ════════════════════════════════════════════════════════

  private initSession(): void {
    if (this.conversations.length > 0) {
      this.loadConversation(this.conversations[0]);
    } else {
      this.startNewSession();
    }
  }

  private startNewSession(): void {
    const s: ConversationSession = {
      id: this.uid(),
      title: "گفتگوی جدید",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      context: createEmptyContext(),
    };
    this.conversations.unshift(s);
    this.activeConversationId = s.id;
    this.messages = [];
    this.activeContext = createEmptyContext();
    this.agentSessionId = this.generateSessionId();
    this._pendingIntent = null;
    this.isAwaitingConfirmation = false;
    this.confirmationMessage = "";
    this.addWelcomeMessage();
    this.saveConversations();
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════════════════
  // Private helpers
  // ════════════════════════════════════════════════════════

  private autoResizeTextarea(): void {
    const ta = this.messageInput?.nativeElement;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }

  private generateSessionId(): string {
    return `session_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 9)}`;
  }

  private uid(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }

  private stripThinking(text: string): string {
    if (!text) return text;
    let cleaned = text;
    const tags = [
      "think",
      "thinking",
      "reasoning",
      "analysis",
      "reflection",
      "scratchpad",
      "cot",
    ];
    for (const tag of tags) {
      cleaned = cleaned.replace(
        new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, "gi"),
        ""
      );
      cleaned = cleaned.replace(new RegExp(`<${tag}>[\\s\\S]*$`, "gi"), "");
    }
    cleaned = cleaned.replace(/```(?:thinking|reasoning)[\s\S]*?```/gi, "");
    cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();
    return cleaned.length > 0 ? cleaned : text;
  }

  private getErrorMessage(err: unknown): string {
    const e = err as {
      status?: number;
      error?: { message?: string };
      message?: string;
    };
    const s = e?.status;
    const m = e?.error?.message ?? e?.message ?? "";
    if (s === 401) return "احراز هویت لازم است";
    if (s === 403) return "دسترسی غیرمجاز";
    if (s === 429) return "محدودیت نرخ درخواست — چند لحظه صبر کنید";
    if (s === 504 || m.includes("timed out")) return "زمان اتصال تمام شد";
    if (s === 502) return "سرویس AI در دسترس نیست";
    if (s === 503) return "سرویس AI پیکربندی نشده";
    return m || "خطای سرور";
  }

  private safeJsonParse<T>(raw: string | null): T | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  // ════════════════════════════════════════════════════════
  // Type-safe data accessors
  // ════════════════════════════════════════════════════════

  getConfigSummaryData(data: unknown): ConfigSummaryData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<ConfigSummaryData>;
    if (d.topic !== undefined) return d as ConfigSummaryData;
    return null;
  }

  getOperationResultData(data: unknown): OperationResultData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<OperationResultData>;
    if (d.type !== undefined) return d as OperationResultData;
    return null;
  }

  getExplanationData(data: unknown): ExplanationData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<ExplanationData>;
    if (d.explanation !== undefined) return d as ExplanationData;
    return null;
  }

  getTaskProgressData(data: unknown): TaskProgressData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<TaskProgressData>;
    if (d.task !== undefined) return d as TaskProgressData;
    return null;
  }

  getSaveConfirmData(data: unknown): SaveConfirmData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<SaveConfirmData>;
    if ("bankId" in d) return d as SaveConfirmData;
    return null;
  }

  getConfirmationData(data: unknown): ConfirmationData | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Partial<ConfirmationData>;
    if (
      d.planSummary !== undefined ||
      d.wizardField !== undefined ||
      d.wizardError !== undefined
    )
      return d as ConfirmationData;
    return null;
  }

  getQuestionsFromData(data: unknown): AIGeneratedQuestion[] {
    if (!data || typeof data !== "object") return [];
    const d = data as { questions?: AIGeneratedQuestion[] };
    return d.questions ?? [];
  }

  // ════════════════════════════════════════════════════════
  // Persisted state
  // ════════════════════════════════════════════════════════

  private restoreGeneratedState(): void {
    const data = this.safeJsonParse<{
      previewItems: AIQuestionPreviewItem[];
      generatedCount: number;
      warnings: string[];
      lastGeneratedMeta: unknown;
      lastGenerationRequest: GenerateQuestionsRequest;
    }>(localStorage.getItem(STORAGE_KEYS.GENERATION));

    if (!data?.previewItems?.length) return;

    this.previewItems = data.previewItems;
    this.generatedCount = data.generatedCount ?? 0;
    this.warnings = data.warnings ?? [];
    this.lastGeneratedMeta = data.lastGeneratedMeta;
    this.lastGenerationRequest = data.lastGenerationRequest;
    this.hasGeneratedQuestions = true;

    if (data.lastGenerationRequest) {
      const req = data.lastGenerationRequest;
      this.generateForm.patchValue({
        topic: req.topic ?? "",
        questionType: req.questionType ?? "test",
        count: req.count ?? 5,
        difficulty: req.difficulty ?? "medium",
        language: req.language ?? "fa",
      });
    }
  }

  private saveGeneratedState(): void {
    if (this.previewItems.length === 0) {
      localStorage.removeItem(STORAGE_KEYS.GENERATION);
      return;
    }
    try {
      localStorage.setItem(
        STORAGE_KEYS.GENERATION,
        JSON.stringify({
          previewItems: this.previewItems,
          generatedCount: this.generatedCount,
          warnings: this.warnings,
          lastGeneratedMeta: this.lastGeneratedMeta,
          lastGenerationRequest: this.lastGenerationRequest,
        })
      );
    } catch {
      /* quota exceeded */
    }
  }

  // ════════════════════════════════════════════════════════
  // Suggestions
  // ════════════════════════════════════════════════════════

  private updateSuggestions(
    context:
      | "default"
      | "confirmation"
      | "exam_form"
      | "after_generation"
      | "after_exec"
      | "after_file"
  ): void {
    switch (context) {
      case "confirmation":
        this.currentSuggestions = [...this.CONFIRM_SUGGESTIONS];
        break;
      case "exam_form":
        this.currentSuggestions = [...this.EXAM_FIELD_SUGGESTIONS];
        break;
      case "after_generation":
        this.currentSuggestions = [...this.AFTER_GENERATION_SUGGESTIONS];
        break;
      case "after_exec":
        this.currentSuggestions = [...this.AFTER_EXEC_SUGGESTIONS];
        break;
      case "after_file":
        this.currentSuggestions = [...this.AFTER_FILE_SUGGESTIONS];
        break;
      default:
        this.currentSuggestions = [...this.DEFAULT_SUGGESTIONS];
        break;
    }
    this.cdr.markForCheck();
  }

  sendSuggestion(s: QuickSuggestion): void {
    if (this.isProcessing) return;

    if (s.text === "تولید مجدد") {
      this.addMsg("user", "text", s.text);
      this.regenerateQuestions();
      return;
    }
    if (s.text === "خروجی اکسل") {
      this.addMsg("user", "text", s.text);
      this.onExportExcel();
      return;
    }

    if (this.isAwaitingConfirmation) {
      if (s.category === "confirm" || s.text === "بله") {
        this.confirmPlan();
        return;
      }
      if (s.category === "cancel" || s.text === "نه" || s.text === "لغو") {
        if (s.text === "لغو") {
          this.cancelWizard();
        } else {
          this.rejectPlan();
        }
        return;
      }
    }

    this.addMsg("user", "text", s.text);
    this.inputMessage = "";
    this.sendToAgent(s.text);
  }

  // ════════════════════════════════════════════════════════
  // Theme
  // ════════════════════════════════════════════════════════

  private loadTheme(): void {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as AppTheme | null;
    this.theme = saved === "light" ? "light" : "dark";
    this.applyTheme();
  }

  toggleTheme(): void {
    this.theme = this.theme === "dark" ? "light" : "dark";
    this.applyTheme();
    localStorage.setItem(STORAGE_KEYS.THEME, this.theme);
    this.cdr.markForCheck();
  }

  private applyTheme(): void {
    document.documentElement.setAttribute("data-theme", this.theme);
  }

  // ════════════════════════════════════════════════════════
  // Form
  // ════════════════════════════════════════════════════════

  private buildForm(): void {
    this.generateForm = this.fb.group({
      topic: ["", [Validators.required, Validators.minLength(3)]],
      questionType: ["test"],
      count: [5, [Validators.min(1), Validators.max(500)]],
      difficulty: ["medium"],
      language: ["fa"],
      context: [""],
      testBankTitle: [""],
      testType: [""],
    });
  }

  // ════════════════════════════════════════════════════════
  // Stop / Cancel
  // ════════════════════════════════════════════════════════

  stopProcessing(): void {
    this.cancelSubject$.next();
    this.cancelSubject$.complete();
    this.cancelSubject$ = new Subject<void>();

    this.activeSubscription?.unsubscribe();
    this.activeSubscription = null;

    this.removeLoading();
    this.isProcessing = false;
    this.isGenerating = false;
    this.isExporting = false;
    this.isExportingDataset = false;
    this.isExportingAgent = false;
    this.isRegenerating = false;
    this.isAwaitingConfirmation = false;
    this._pendingIntent = null;
    this._generationLock = false;

    this.isProcessingSig.set(false);
    this.isGeneratingSig.set(false);
    this.isRegeneratingSig.set(false);

    this.addMsg("assistant", "text", "⏹️ عملیات توسط شما متوقف شد.");
    this.toast("عملیات متوقف شد", "info");
    this.updateSuggestions("default");
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════════════════
  // Copy
  // ════════════════════════════════════════════════════════

  copyMessageContent(msg: ChatMessage): void {
    let text = msg.content ?? "";

    if (msg.type === "questions" && msg.questions?.length) {
      const lines: string[] = [];
      msg.questions.forEach((q, i) => {
        lines.push(`${i + 1}. ${q.questionText}`);
        if (q.questionType === "test" && q.options?.length) {
          q.options.forEach((opt, j) => {
            lines.push(
              `   ${this.PERSIAN[j] ?? j + 1}) ${opt.text}${
                opt.isCorrect ? " ✅" : ""
              }`
            );
          });
        }
        if (q.questionType === "numerical") {
          if (q.unit || q.numericalTolerance !== undefined) {
            const parts: string[] = [];
            if (q.unit) parts.push(`واحد: ${q.unit}`);
            if (q.numericalTolerance !== undefined)
              parts.push(`تلرانس: ${q.numericalTolerance}`);
            lines.push(`   ${parts.join(" | ")}`);
          }
        }
        if (q.answerGuide) lines.push(`   💡 ${q.answerGuide}`);
        lines.push("");
      });
      text = lines.join("\n");
    }

    navigator.clipboard.writeText(text).then(() => {
      this.copiedMessageId = msg.id;
      if (this.copyTimer) clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => {
        this.copiedMessageId = null;
        this.cdr.markForCheck();
      }, COPY_FEEDBACK_MS);
      this.cdr.markForCheck();
    });
  }

  isCopied(msgId: string): boolean {
    return this.copiedMessageId === msgId;
  }

  // ════════════════════════════════════════════════════════
  // Conversations
  // ════════════════════════════════════════════════════════

  private loadConversations(): void {
    const raw = this.safeJsonParse<ConversationSession[]>(
      localStorage.getItem(STORAGE_KEYS.CONVERSATIONS)
    );
    if (!raw) {
      this.conversations = [];
      return;
    }

    this.conversations = raw.map((c) => ({
      ...c,
      createdAt: new Date(c.createdAt),
      updatedAt: new Date(c.updatedAt),
      messages: (c.messages ?? []).map((m) => ({
        ...m,
        timestamp: new Date(m.timestamp),
        data: m.data ?? undefined,
      })),
      context: c.context ? this.migrateContext(c.context) : undefined,
    }));
  }

  private migrateContext(raw: unknown): ConversationContext {
    if (!raw || typeof raw !== "object") return createEmptyContext();
    const r = raw as Partial<ConversationContext>;
    return {
      version: r.version ?? 1,
      createdResources: r.createdResources ?? [],
      lastTestBank: r.lastTestBank ?? undefined,
      lastDataset: r.lastDataset ?? undefined,
      lastExam: r.lastExam ?? undefined,
      slots: r.slots ?? {},
      pendingIntent: r.pendingIntent ?? null,
      pendingWizardField: r.pendingWizardField ?? null,
      updatedAt: r.updatedAt ?? new Date().toISOString(),
    };
  }

  private saveConversations(): void {
    const active = this.conversations.find(
      (c) => c.id === this.activeConversationId
    );
    if (active) active.context = { ...this.activeContext };
    try {
      localStorage.setItem(
        STORAGE_KEYS.CONVERSATIONS,
        JSON.stringify(this.conversations.slice(0, MAX_CONVERSATIONS))
      );
    } catch {
      /* quota exceeded */
    }
  }

  newConversation(): void {
    const s: ConversationSession = {
      id: this.uid(),
      title: "گفتگوی جدید",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      context: createEmptyContext(),
    };
    this.conversations.unshift(s);
    this.activeConversationId = s.id;
    this.messages = [];
    this.previewItems = [];
    this.uploadedFile = null;
    this.pendingFile = null;
    this.activeInlineOp = null;
    this.isAwaitingConfirmation = false;
    this.confirmationMessage = "";
    this._pendingIntent = null;
    this.activeContext = createEmptyContext();
    this.agentSessionId = this.generateSessionId();

    this.addWelcomeMessage();
    this.updateSuggestions("default");
    this.saveConversations();
    if (window.innerWidth < 768) this.sidebarOpen = false;
    this.cdr.markForCheck();
  }

  loadConversation(s: ConversationSession): void {
    this.activeConversationId = s.id;
    this.messages = [...s.messages];
    this.shouldScrollToBottom = true;
    this.isAwaitingConfirmation = false;
    this.confirmationMessage = "";
    this._pendingIntent = null;

    if (s.context) {
      this.activeContext = this.migrateContext(s.context);
    } else {
      this.activeContext = reconstructContextFromMessages(s.messages);
      if (this.activeContext.createdResources.length > 0) {
        s.context = this.activeContext;
        this.saveConversations();
      } else {
        this.activeContext = createEmptyContext();
      }
    }

    this.updateSuggestions("default");
    if (window.innerWidth < 768) this.sidebarOpen = false;
    this.cdr.markForCheck();
  }

  deleteConversation(id: string, e: Event): void {
    e.stopPropagation();
    this.conversations = this.conversations.filter((c) => c.id !== id);
    if (this.activeConversationId === id) {
      this.messages = [];
      this.activeConversationId = "";
      this.isAwaitingConfirmation = false;
      this.confirmationMessage = "";
      this._pendingIntent = null;
      this.activeContext = createEmptyContext();
      this.startNewSession();
    }
    this.saveConversations();
    this.cdr.markForCheck();
  }

  private updateActiveConversation(): void {
    const c = this.conversations.find(
      (x) => x.id === this.activeConversationId
    );
    if (c) {
      c.messages = [...this.messages];
      c.updatedAt = new Date();
      c.context = { ...this.activeContext };
      const first = this.messages.find((m) => m.role === "user");
      if (first)
        c.title =
          first.content.slice(0, 40) +
          (first.content.length > 40 ? "..." : "");
    }
    this.saveConversations();
  }

  // ════════════════════════════════════════════════════════
  // Messages
  // ════════════════════════════════════════════════════════

  private addWelcomeMessage(): void {
    this.messages = [
      {
        id: this.uid(),
        role: "assistant",
        type: "welcome",
        content:
          "سلام! 👋 من دستیار هوشمند شما هستم.\n\n" +
          "🧙 برای ساخت آزمون بگویید: «یک آزمون بساز»\n" +
          "📚 برای بانک سوال: «بانک سوال فیزیک با ۲۰ سوال بساز»\n" +
          "✨ برای پیش‌نمایش سوال (حداکثر ۱۵): از پنل تولید سوال استفاده کنید\n" +
          "📋 برای مشاهده: «لیست آزمون‌ها»\n" +
          "📎 فایل آپلود کنید تا پردازش شود\n\n" +
          "📅 تاریخ شمسی پشتیبانی می‌شود: ۷ مرداد ۱۴۰۵",
        timestamp: new Date(),
      },
    ];
    this.cdr.markForCheck();
  }

  private addMsg(
    role: "user" | "assistant",
    type: ChatMessageType,
    content: string,
    data?: unknown,
    file?: UploadedFile
  ): ChatMessage {
    const cleanContent =
      role === "assistant" ? this.stripThinking(content) : content;
    const dataTyped = data as
      | {
          questions?: AIGeneratedQuestion[];
          meta?: unknown;
          warnings?: string[];
        }
      | undefined;
    const msg: ChatMessage = {
      id: this.uid(),
      role,
      type,
      content: cleanContent,
      timestamp: new Date(),
      data,
      questions: dataTyped?.questions,
      meta: dataTyped?.meta,
      warnings: dataTyped?.warnings,
      isTyping: false,
      file,
    };
    this.messages = [...this.messages, msg];
    this.shouldScrollToBottom = true;
    this.updateActiveConversation();
    this.cdr.markForCheck();
    return msg;
  }

  private addLoading(): void {
    const m: ChatMessage = {
      id: this.uid(),
      role: "assistant",
      type: "loading",
      content: "",
      timestamp: new Date(),
      isTyping: true,
    };
    this.messages = [...this.messages, m];
    this.shouldScrollToBottom = true;
    this.cdr.markForCheck();
  }

  private removeLoading(): void {
    this.messages = this.messages.filter((m) => m.type !== "loading");
    this.cdr.markForCheck();
  }

  private scrollToBottom(): void {
    try {
      const el = this.chatContainer?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    } catch {
      /* ignore */
    }
  }

  // ════════════════════════════════════════════════════════
  // File Upload
  // ════════════════════════════════════════════════════════

  triggerFileInput(): void {
    this.fileInput?.nativeElement?.click();
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const allowedExt = /\.(txt|pdf|docx?|xlsx?|csv|json|md|zip)$/i;
    if (!allowedExt.test(file.name)) {
      this.toast("فرمت فایل پشتیبانی نمی‌شود", "error");
      input.value = "";
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      this.toast("حجم فایل نباید بیشتر از ۵۰ مگابایت باشد", "error");
      input.value = "";
      return;
    }

    this.pendingFile = file;
    this.isReadingFile = true;
    this.cdr.markForCheck();

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      this.uploadedFile = {
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        content: content?.slice(0, MAX_CONTENT_CHARS) ?? "",
      };
      this.isReadingFile = false;
      this.toast(`فایل «${file.name}» بارگذاری شد`, "success");
      this.cdr.markForCheck();
    };

    reader.onerror = () => {
      this.isReadingFile = false;
      this.pendingFile = null;
      this.toast("خطا در خواندن فایل", "error");
      this.cdr.markForCheck();
    };

    const isBinary = /\.(pdf|docx?|xlsx?|zip)$/i.test(file.name);
    if (isBinary) reader.readAsDataURL(file);
    else reader.readAsText(file, "UTF-8");

    input.value = "";
  }

  removeFile(): void {
    this.uploadedFile = null;
    this.pendingFile = null;
    this.cdr.markForCheck();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.isDraggingOver) {
      this.isDraggingOver = true;
      this.cdr.markForCheck();
    }
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingOver = false;
    this.cdr.markForCheck();
  }

  onDropFile(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingOver = false;
    this.cdr.markForCheck();

    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    const allowedExt = /\.(txt|pdf|docx?|xlsx?|csv|json|md|zip)$/i;
    if (!allowedExt.test(file.name)) {
      this.toast("فرمت فایل پشتیبانی نمی‌شود", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      this.toast("حجم فایل نباید بیشتر از ۵۰ مگابایت باشد", "error");
      return;
    }

    this.pendingFile = file;
    this.isReadingFile = true;
    this.cdr.markForCheck();

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      this.uploadedFile = {
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        content: content?.slice(0, MAX_CONTENT_CHARS) ?? "",
      };
      this.isReadingFile = false;
      this.toast(`فایل «${file.name}» بارگذاری شد`, "success");
      this.cdr.markForCheck();
    };

    reader.onerror = () => {
      this.isReadingFile = false;
      this.pendingFile = null;
      this.toast("خطا در خواندن فایل", "error");
      this.cdr.markForCheck();
    };

    const isBinary = /\.(pdf|docx?|xlsx?|zip)$/i.test(file.name);
    if (isBinary) reader.readAsDataURL(file);
    else reader.readAsText(file, "UTF-8");
  }

  formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  // ════════════════════════════════════════════════════════
  // Send
  // ════════════════════════════════════════════════════════

  onInputKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      this.onSend();
    }
  }

  onSend(): void {
    const text = this.inputMessage.trim();
    if ((!text && !this.uploadedFile) || this.isProcessing) return;

    if (!this.activeConversationId) {
      this.startNewSession();
      this.messages = this.messages.filter((m) => m.type !== "welcome");
    }

    const fileCopy = this.uploadedFile ? { ...this.uploadedFile } : undefined;
    const pendingFile = this.pendingFile;

    if (fileCopy && pendingFile) {
      this.addMsg(
        "user",
        "file-upload",
        text || `📎 ${fileCopy.name}`,
        undefined,
        fileCopy
      );
      this.uploadedFile = null;
      this.pendingFile = null;
      this.inputMessage = "";
      this.uploadToAgent(pendingFile, text);
      return;
    }

    // ✅ FIX: اگر در حالت تأیید هستیم، مستقیم handle کن
    if (this.isAwaitingConfirmation) {
      const lowerText = text.toLowerCase().trim();
      const positiveWords = [
        "بله","آره","اره","باشه","حله","تایید","تأیید","قبول",
        "بساز","اجرا","yes","ok","okay","confirm","sure","proceed",
      ];
      const negativeWords = [
        "نه","خیر","لغو","نکن","cancel","no","nope","reject","stop",
      ];

      if (positiveWords.some((w) => lowerText === w || lowerText.startsWith(w + " "))) {
        this.addMsg("user", "text", text);
        this.inputMessage = "";
        this.confirmPlan();
        return;
      }

      if (negativeWords.some((w) => lowerText === w || lowerText.startsWith(w + " "))) {
        this.addMsg("user", "text", text);
        this.inputMessage = "";
        if (lowerText === "لغو" || lowerText === "cancel") {
          this.cancelWizard();
        } else {
          this.rejectPlan();
        }
        return;
      }
    }

    this.addMsg("user", "text", text);
    this.inputMessage = "";

    const lower = text.toLowerCase();

    if (this.isGenerateIntent(lower)) {
      const topic = this.extractTopic(text);
      if (topic.length >= 3) {
        this.generateForm.get("topic")?.setValue(topic);
        this.startGeneration(topic);
        return;
      }
    }

    if (this.isExcelIntent(lower)) {
      this.onExportExcel();
      return;
    }

    this.sendToAgent(text);
  }

  sendQuickReply(value: string): void {
    if (this.isProcessing) return;
    this.addMsg("user", "text", value);
    this.sendToAgent(value);
  }

  private buildHistory(limit: number): { role: string; content: string }[] {
    return this.messages
      .filter(
        (m) =>
          m.type !== "loading" &&
          m.type !== "welcome" &&
          (m.role === "user" || m.role === "assistant") &&
          (m.content?.trim().length ?? 0) > 0
      )
      .slice(-limit)
      .map((m) => ({
        role: m.role as string,
        content: m.content.slice(0, MAX_HISTORY_CONTENT),
      }));
  }

  // ════════════════════════════════════════════════════════
  // Intent helpers
  // ════════════════════════════════════════════════════════

  private isGenerateIntent(t: string): boolean {
    if (/بانک\s*سوال/.test(t)) return false;
    return [
      "سوال بساز",
      "سوال تولید کن",
      "تولید سوال کن",
      "برام سوال بساز",
      "برایم سوال بساز",
      "چند سوال بساز",
      "generate question",
      "make question",
      "create question",
    ].some((k) => t.includes(k));
  }

  private isExcelIntent(t: string): boolean {
    return [
      "خروجی اکسل بگیر",
      "دانلود اکسل",
      "فایل اکسل بده",
      "export to excel",
      "download excel",
      "export excel",
    ].some((k) => t.includes(k));
  }

  private extractTopic(text: string): string {
    let t = text;
    const prefixes = [
      "سوال بساز درباره",
      "سوال بساز از",
      "سوال بساز",
      "تولید سوال درباره",
      "تولید سوال از",
      "تولید سوال کن درباره",
      "برام سوال بساز درباره",
      "برایم سوال بساز درباره",
      "چند سوال بساز درباره",
      "generate question about",
      "make question about",
      "create question about",
    ];
    for (const p of prefixes) {
      const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      t = t.replace(new RegExp(`^${escaped}\\s*`, "i"), "");
    }
    return t.trim();
  }

  // ════════════════════════════════════════════════════════
  // Generation
  // ════════════════════════════════════════════════════════

  generateFromConfig(): void {
    if (this.generateForm.invalid) {
      this.toast("لطفاً موضوع را وارد کنید (حداقل ۳ کاراکتر)", "warning");
      return;
    }

    const fv = this.generateForm.value as Record<string, string | number>;
    const topic = String(fv["topic"] ?? "").trim();

    if (!topic || topic.length < 3) {
      this.toast("موضوع سوال را وارد کنید (حداقل ۳ کاراکتر)", "warning");
      return;
    }

    const count = Number(fv["count"] ?? 5);
    const questionMode = String(fv["questionType"] ?? "test");
    const bankTitle = String(fv["testBankTitle"] ?? "").trim();

    if (this.outputMode === "testbank" || bankTitle) {
      const title =
        bankTitle || `بانک سوال ${questionMode} ${count} سواله`;
      const msg = bankTitle
        ? `یک بانک سوال با عنوان "${title}" بساز با ${count} سوال ${questionMode} درباره ${topic}`
        : `یک بانک سوال ${questionMode} با ${count} سوال درباره ${topic} بساز`;

      if (!this.activeConversationId) this.startNewSession();
      this.messages = this.messages.filter((m) => m.type !== "welcome");
      this.addMsg("user", "text", msg);
      this.sendToAgent(msg);
      this.showConfigPanel = false;
      return;
    }

    if (!this.activeConversationId) this.startNewSession();
    this.messages = this.messages.filter((m) => m.type !== "welcome");
    this.addMsg(
      "user",
      "text",
      `✨ تولید پیش‌نمایش ${count} سوال درباره: ${topic}`
    );
    this.showConfigPanel = false;
    this.startGeneration(topic);
  }

  private startGeneration(topic: string): void {
    const fv = this.generateForm.value as Record<string, string | number>;
    const request: GenerateQuestionsRequest = {
      topic,
      questionType: String(fv["questionType"] ?? "test") as AIQuestionType,
      count: Number(fv["count"] ?? 5),
      difficulty: String(fv["difficulty"] ?? "medium") as AIDifficulty,
      language: String(fv["language"] ?? "fa") as AILanguage,
      context: String(fv["context"] ?? "").trim(),
      testBankTitle: String(fv["testBankTitle"] ?? "").trim(),
      testType: String(fv["testType"] ?? "").trim(),
      model: this.selectedModel || undefined,
    };
    this.lastGenerationRequest = request;
    this.doGenerate(request);
  }

  regenerateQuestions(): void {
    if (!this.lastGenerationRequest) {
      this.toast("ابتدا سوالاتی تولید کنید", "warning");
      return;
    }
    this.addMsg("user", "text", "🔄 تولید مجدد سوالات...");
    this.isRegenerating = true;
    this.doGenerate(this.lastGenerationRequest);
  }

  private doGenerate(request: GenerateQuestionsRequest): void {
    if (this.isProcessing || this._generationLock) {
      this.toast(
        "لطفاً صبر کنید تا عملیات قبلی پایان یابد",
        "warning"
      );
      return;
    }

    this._generationLock = true;

    const typeOpt = this.getQuestionTypeOption(request.questionType);
    const diffOpt = this.getDifficultyOption(request.difficulty as AIDifficulty);

    this.addMsg(
      "assistant",
      "config-summary",
      `🔄 ${this.isRegenerating ? "تولید مجدد" : "تولید"} پیش‌نمایش ${
        request.count
      } سوال ${typeOpt?.label ?? ""} (${diffOpt?.label ?? ""}) درباره «${
        request.topic
      }»...`,
      {
        topic: request.topic,
        questionType: request.questionType,
        count: request.count,
        difficulty: request.difficulty,
        language: request.language,
      } as ConfigSummaryData
    );

    this.isGenerating = true;
    this.isProcessing = true;
    this.isProcessingSig.set(true);
    this.isGeneratingSig.set(true);
    this.addLoading();
    this.cdr.markForCheck();

    const call$ = this.aiService.generateQuestions(request);

    this.activeSubscription = call$
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this._generationLock = false;
          this.isGenerating = false;
          this.isRegenerating = false;
          this.isProcessing = false;
          this.isProcessingSig.set(false);
          this.isGeneratingSig.set(false);
          this.isRegeneratingSig.set(false);
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.removeLoading();
          if (res.success && res.questions?.length) {
            this.previewItems = res.questions.map((q, i) => ({
              question: q,
              selected: true,
              expanded: i === 0,
              edited: false,
            }));
            this.generatedCount = res.count;
            this.warnings = res.warnings ?? [];
            this.lastGeneratedMeta = res.meta;
            this.hasGeneratedQuestions = true;
            this.saveGeneratedState();

            this.addMsg(
              "assistant",
              "questions",
              `✅ ${res.count} سوال با موفقیت تولید شد!`,
              {
                questions: res.questions,
                meta: res.meta,
                warnings: res.warnings,
              }
            );

            if (res.warnings?.length) {
              this.addMsg(
                "assistant",
                "text",
                `⚠️ هشدارها:\n${res.warnings
                  .map((w: string) => `  • ${w}`)
                  .join("\n")}`
              );
            }
            this.updateSuggestions("after_generation");
          } else {
            this.addMsg(
              "assistant",
              "error",
              res.success
                ? "❌ هیچ سوالی تولید نشد. موضوع را دقیق‌تر وارد کنید."
                : "❌ خطا در تولید سوالات."
            );
            this.updateSuggestions("default");
          }
        },
        error: (err: unknown) => {
          this.removeLoading();
          const e = err as { name?: string; status?: number };

          if (e?.name !== "EmptyError") {
            const errMsg = this.getErrorMessage(err);
            const isTimeout =
              (e as any)?.status === 0 ||
              errMsg.includes("timeout") ||
              errMsg.includes("Unknown Error");

            if (isTimeout) {
              this.addMsg(
                "assistant",
                "error",
                [
                  "❌ **تولید سوال به دلیل طولانی شدن زمان قطع شد.**",
                  "",
                  "💡 **راه‌حل‌ها:**",
                  "  • تعداد سوال را کمتر کنید",
                  "  • یا حالت خروجی را به «ساخت بانک سوال» تغییر دهید",
                ].join("\n")
              );
            } else {
              this.addMsg(
                "assistant",
                "error",
                `❌ خطا در تولید سوال: ${errMsg}`
              );
            }
          }
          this.updateSuggestions("default");
        },
      });
  }

  setOutputMode(mode: "preview" | "testbank"): void {
    this.outputMode = mode;
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════════════════
  // Quick actions
  // ════════════════════════════════════════════════════════

  onQuickAction(action: QuickAction): void {
    if (!this.activeConversationId) {
      this.startNewSession();
    }
    this.messages = this.messages.filter((m) => m.type !== "welcome");

    switch (action.action) {
      case "exam":
        this.addMsg("user", "text", "یک آزمون بساز");
        this.sendToAgent("یک آزمون بساز");
        break;
      case "testbank":
        this.addMsg("user", "text", "یک بانک سوال بساز");
        this.sendToAgent("یک بانک سوال بساز");
        break;
      case "generate":
        this.showConfigPanel = true;
        this.addMsg(
          "assistant",
          "text",
          "⚙️ تنظیمات تولید سوال باز شد. موضوع را وارد کنید و حالت خروجی را انتخاب کنید."
        );
        this.cdr.markForCheck();
        break;
      case "list":
        this.addMsg(
          "user",
          "text",
          "لیست آزمون‌ها و منابع را نشان بده"
        );
        this.sendToAgent("لیست آزمون‌ها و منابع را نشان بده");
        break;
      case "overview":
        this.addMsg("user", "text", "وضعیت سیستم");
        this.sendToAgent("وضعیت سیستم");
        break;
      case "upload":
        this.triggerFileInput();
        break;
      default:
        this.addMsg("assistant", "text", "درخواست خود را بنویسید.");
    }
  }

  // ════════════════════════════════════════════════════════
  // Inline operations
  // ════════════════════════════════════════════════════════

  openInlineOp(
    type: "improve" | "translate" | "adjust" | "explain",
    q: AIGeneratedQuestion,
    msgId: string,
    qIdx: number
  ): void {
    const same =
      this.activeInlineOp?.messageId === msgId &&
      this.activeInlineOp?.type === type &&
      this.activeInlineOp?.questionIndex === qIdx;

    this.activeInlineOp = same
      ? null
      : { type, question: q, messageId: msgId, questionIndex: qIdx };
    if (!same) {
      this.inlineImproveOptions = [];
      this.inlineTargetLang = "en";
      this.inlineTargetDiff = "hard";
    }
    this.cdr.markForCheck();
  }

  isInlineOpActive(type: string, msgId: string, qIdx: number): boolean {
    return (
      this.activeInlineOp?.messageId === msgId &&
      this.activeInlineOp?.type === type &&
      this.activeInlineOp?.questionIndex === qIdx
    );
  }

  isInlineFormVisible(msgId: string, qIdx: number): boolean {
    return (
      this.activeInlineOp?.messageId === msgId &&
      this.activeInlineOp?.questionIndex === qIdx
    );
  }

  closeInlineOp(): void {
    this.activeInlineOp = null;
    this.cdr.markForCheck();
  }

  toggleInlineImprovement(v: string): void {
    const idx = this.inlineImproveOptions.indexOf(v);
    if (idx >= 0) this.inlineImproveOptions.splice(idx, 1);
    else this.inlineImproveOptions.push(v);
    this.cdr.markForCheck();
  }

  isInlineImprovementSelected(v: string): boolean {
    return this.inlineImproveOptions.includes(v);
  }

  runInlineOp(): void {
    if (!this.activeInlineOp) return;
    const { type, question } = this.activeInlineOp;
    const lang: AILanguage =
      (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

    const labels: Record<string, string> = {
      improve: "بهبود",
      translate: "ترجمه",
      adjust: "تنظیم سختی",
      explain: "توضیح",
    };

    this.addMsg(
      "user",
      "text",
      `🔧 ${labels[type]} سوال: «${question.questionText.slice(0, 40)}...»`
    );
    this.isProcessing = true;
    this.isProcessingSig.set(true);
    this.activeInlineOp = null;
    this.addLoading();
    this.cdr.markForCheck();

    const done = () => {
      this.isProcessing = false;
      this.isProcessingSig.set(false);
      this.activeSubscription = null;
      this.cdr.markForCheck();
    };

    const onError = (e: unknown) => {
      this.removeLoading();
      const err = e as { name?: string };
      if (err?.name !== "EmptyError") {
        this.addMsg("assistant", "error", `❌ ${this.getErrorMessage(e)}`);
      }
    };

    switch (type) {
      case "improve":
        this.activeSubscription = this.aiService
          .improveQuestion({
            question,
            improvements: this.inlineImproveOptions,
            language: lang,
          })
          .pipe(
            takeUntil(this.cancelSubject$),
            takeUntil(this.destroy$),
            finalize(done)
          )
          .subscribe({
            next: (r) => {
              this.removeLoading();
              if (r.success) {
                this.addMsg(
                  "assistant",
                  "operation-result",
                  "✅ سوال بهبود یافت!",
                  {
                    type: "improve",
                    result: r.improved,
                    changes: r.changes,
                    reasoning: r.reasoning,
                  } as OperationResultData
                );
              }
            },
            error: onError,
          });
        break;

      case "translate":
        this.activeSubscription = this.aiService
          .translateQuestion({
            question,
            targetLanguage: this.inlineTargetLang,
          })
          .pipe(
            takeUntil(this.cancelSubject$),
            takeUntil(this.destroy$),
            finalize(done)
          )
          .subscribe({
            next: (r) => {
              this.removeLoading();
              if (r.success) {
                this.addMsg(
                  "assistant",
                  "operation-result",
                  "✅ سوال ترجمه شد!",
                  {
                    type: "translate",
                    result: r.translated,
                  } as OperationResultData
                );
              }
            },
            error: onError,
          });
        break;

      case "adjust":
        this.activeSubscription = this.aiService
          .adjustDifficulty({
            question,
            targetDifficulty: this.inlineTargetDiff,
            language: lang,
          })
          .pipe(
            takeUntil(this.cancelSubject$),
            takeUntil(this.destroy$),
            finalize(done)
          )
          .subscribe({
            next: (r) => {
              this.removeLoading();
              if (r.success) {
                this.addMsg(
                  "assistant",
                  "operation-result",
                  "✅ سطح سختی تنظیم شد!",
                  {
                    type: "adjust",
                    result: r.adjusted,
                    reasoning: r.reasoning,
                  } as OperationResultData
                );
              }
            },
            error: onError,
          });
        break;

      case "explain":
        this.activeSubscription = this.aiService
          .explainQuestion({ question, language: lang })
          .pipe(
            takeUntil(this.cancelSubject$),
            takeUntil(this.destroy$),
            finalize(done)
          )
          .subscribe({
            next: (r) => {
              this.removeLoading();
              if (r.success) {
                this.addMsg(
                  "assistant",
                  "explanation",
                  "✅ توضیح آماده شد!",
                  {
                    explanation: r.explanation,
                  } as ExplanationData
                );
              }
            },
            error: onError,
          });
        break;
    }
  }

  addOperationResultToPreview(q: AIGeneratedQuestion): void {
    this.previewItems = [
      ...this.previewItems,
      { question: q, selected: true, expanded: true, edited: false },
    ];
    this.hasGeneratedQuestions = true;
    this.saveGeneratedState();
    this.toast("سوال به لیست اضافه شد", "success");
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════════════════
  // Task confirm / cancel
  // ════════════════════════════════════════════════════════

  confirmTask(taskId: string): void {
    if (!taskId || this.isProcessing) return;
    this.addMsg("user", "text", `✅ تأیید وظیفه`);
    this.sendToAgent(`confirm_task:${taskId}`);
  }

  cancelTask(taskId: string): void {
    if (!taskId || this.isProcessing) return;
    this.addMsg("user", "text", `❌ لغو وظیفه`);
    this.sendToAgent(`cancel_task:${taskId}`);
  }

  // ════════════════════════════════════════════════════════
  // Test banks
  // ════════════════════════════════════════════════════════

  private loadTestBanks(): void {
    this.isLoadingTestBanks = true;
    this.testService
      .getTestBanks({ limit: 100, sortBy: "createdAt", sortOrder: "desc" })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingTestBanks = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (r: { testBanks?: TestBank[] }) => {
          this.testBanks = r.testBanks ?? [];
        },
        error: () => {
          this.testBanks = [];
        },
      });
  }

  toggleSidebar(): void {
    this.sidebarOpen = !this.sidebarOpen;
    this.cdr.markForCheck();
  }

  toggleConfigPanel(): void {
    this.showConfigPanel = !this.showConfigPanel;
    this.cdr.markForCheck();
  }

  toggleTestBankMode(): void {
    this.isTestBankMode = !this.isTestBankMode;
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════════════════
  // Config selectors
  // ════════════════════════════════════════════════════════

  selectQuestionType(v: AIQuestionType): void {
    this.generateForm.get("questionType")?.setValue(v);
    this.cdr.markForCheck();
  }
  selectDifficulty(v: AIDifficulty): void {
    this.generateForm.get("difficulty")?.setValue(v);
    this.cdr.markForCheck();
  }
  selectLanguage(v: AILanguage): void {
    this.generateForm.get("language")?.setValue(v);
    this.cdr.markForCheck();
  }
  selectCount(n: number): void {
    this.generateForm.get("count")?.setValue(n);
    this.cdr.markForCheck();
  }

  getQuestionTypeOption(v: AIQuestionType): QuestionTypeOption | undefined {
    return this.questionTypeOptions.find((o) => o.value === v);
  }

  getDifficultyOption(v: AIDifficulty): DifficultyOption | undefined {
    return this.difficultyOptions.find((o) => o.value === v);
  }

  // ════════════════════════════════════════════════════════
  // Preview controls
  // ════════════════════════════════════════════════════════

  toggleItem(i: number): void {
    this.previewItems[i] = {
      ...this.previewItems[i],
      expanded: !this.previewItems[i].expanded,
    };
    this.cdr.markForCheck();
  }

  toggleSelect(i: number): void {
    this.previewItems[i] = {
      ...this.previewItems[i],
      selected: !this.previewItems[i].selected,
    };
    this.cdr.markForCheck();
  }

  selectAll(): void {
    this.previewItems = this.previewItems.map((i) => ({
      ...i,
      selected: true,
    }));
    this.cdr.markForCheck();
  }

  deselectAll(): void {
    this.previewItems = this.previewItems.map((i) => ({
      ...i,
      selected: false,
    }));
    this.cdr.markForCheck();
  }

  removeItem(i: number): void {
    this.previewItems = this.previewItems.filter((_, idx) => idx !== i);
    this.saveGeneratedState();
    if (this.previewItems.length === 0) {
      this.hasGeneratedQuestions = false;
      localStorage.removeItem(STORAGE_KEYS.GENERATION);
    }
    this.toast("سوال حذف شد", "info");
    this.cdr.markForCheck();
  }

  clearPreview(): void {
    this.previewItems = [];
    this.warnings = [];
    this.generatedCount = 0;
    this.hasGeneratedQuestions = false;
    localStorage.removeItem(STORAGE_KEYS.GENERATION);
    this.cdr.markForCheck();
  }

  updateQuestionText(i: number, e: Event): void {
    const val = (e.target as HTMLTextAreaElement).value;
    this.previewItems[i] = {
      ...this.previewItems[i],
      question: { ...this.previewItems[i].question, questionText: val },
      edited: true,
    };
    this.saveGeneratedState();
  }

  updateWeight(i: number, e: Event): void {
    const v = parseFloat((e.target as HTMLInputElement).value);
    if (!isNaN(v) && v > 0) {
      this.previewItems[i] = {
        ...this.previewItems[i],
        question: { ...this.previewItems[i].question, weight: v },
        edited: true,
      };
      this.saveGeneratedState();
    }
  }

  // ════════════════════════════════════════════════════════
  // Save to bank
  // ════════════════════════════════════════════════════════

  onSaveToTestBank(): void {
    if (!this.selectedTestBankId) {
      this.toast("بانک سوال انتخاب کنید", "warning");
      return;
    }
    const sel = this.selectedItems;
    if (!sel.length) {
      this.toast("حداقل یک سوال انتخاب کنید", "warning");
      return;
    }

    this.isSavingToBank = true;
    this.addMsg("user", "text", `💾 ذخیره ${sel.length} سوال در بانک سوال`);
    this.addLoading();

    this.testService
      .getTestBankById(this.selectedTestBankId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: {
          success: boolean;
          testBank: TestBank & { questions?: unknown[] };
        }) => {
          if (!res.success) {
            this.removeLoading();
            this.isSavingToBank = false;
            this.addMsg("assistant", "error", "❌ خطا در بارگذاری بانک");
            return;
          }
          const bank = res.testBank;
          const existing: TestBankQuestion[] =
            (bank.questions as TestBankQuestion[]) ?? [];

          const newQs = sel.map((item, i) => {
            const question = item.question as any;
            const baseQuestion = {
              questionText: question.questionText,
              questionType: question.questionType,
              options: (question.options ?? []).map(
                (o: { text: string; isCorrect: boolean }) => ({
                  text: o.text,
                  isCorrect: o.isCorrect,
                })
              ),
              weight: question.weight,
              order: existing.length + i,
              answerGuide: question.answerGuide || "",
              unit: question.unit ?? "",
              numericalTolerance: question.numericalTolerance ?? 0,
            };

            if (question.questionType !== "numerical") {
              return {
                ...baseQuestion,
                correctAnswer: question.correctAnswer ?? null,
              };
            }
            return baseQuestion;
          });

          this.testService
            .updateTestBank(this.selectedTestBankId, {
              ...bank,
              questions: [...existing, ...newQs],
            })
            .pipe(
              takeUntil(this.destroy$),
              finalize(() => {
                this.isSavingToBank = false;
                this.cdr.markForCheck();
              })
            )
            .subscribe({
              next: (r: { success: boolean }) => {
                this.removeLoading();
                if (r.success) {
                  this.addMsg(
                    "assistant",
                    "save-confirm",
                    `✅ ${sel.length} سوال به «${bank.title}» اضافه شد.`,
                    { bankId: this.selectedTestBankId } as SaveConfirmData
                  );
                  this.toast(`${sel.length} سوال ذخیره شد`, "success");
                } else {
                  this.addMsg(
                    "assistant",
                    "error",
                    "❌ خطا در ذخیره‌سازی"
                  );
                }
              },
              error: (e: unknown) => {
                this.removeLoading();
                this.addMsg(
                  "assistant",
                  "error",
                  `❌ ${this.getErrorMessage(e)}`
                );
              },
            });
        },
        error: (e: unknown) => {
          this.removeLoading();
          this.isSavingToBank = false;
          this.addMsg(
            "assistant",
            "error",
            `❌ ${this.getErrorMessage(e)}`
          );
        },
      });
  }

  // ════════════════════════════════════════════════════════
  // Export Excel
  // ════════════════════════════════════════════════════════

  onExportExcel(): void {
    const topic = String(
      this.generateForm.get("topic")?.value ?? ""
    ).trim();
    const reqTopic = topic || this.lastGenerationRequest?.topic || "";

    if (!reqTopic) {
      this.toast(
        "ابتدا سوالاتی تولید کنید یا موضوعی وارد کنید",
        "warning"
      );
      return;
    }

    const fv = this.generateForm.value as Record<string, string | number>;
    const req: GenerateQuestionsRequest = {
      topic: reqTopic,
      questionType: (String(fv["questionType"]) ||
        this.lastGenerationRequest?.questionType ||
        "test") as AIQuestionType,
      count:
        this.previewItems.length || Number(fv["count"]) || 5,
      difficulty: (String(fv["difficulty"]) ||
        this.lastGenerationRequest?.difficulty ||
        "medium") as AIDifficulty,
      language: (String(fv["language"]) ||
        this.lastGenerationRequest?.language ||
        "fa") as AILanguage,
      context: "",
      testBankTitle: "",
      testType: "",
    };

    this.isExporting = true;
    this.addMsg("user", "text", "📊 دریافت فایل Excel...");
    this.addLoading();
    this.cdr.markForCheck();

    this.activeSubscription = this.aiService
      .generateQuestionsExcel(req)
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this.isExporting = false;
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (b: Blob) => {
          this.removeLoading();
          const filename = `ai-questions-${reqTopic
            .slice(0, 20)
            .replace(/\s+/g, "_")}.xlsx`;
          this.downloadBlob(b, filename);
          this.addMsg(
            "assistant",
            "excel-download",
            `✅ فایل Excel دانلود شد!\n📁 ${filename}`
          );
          this.toast("فایل Excel دانلود شد", "success");
        },
        error: (e: unknown) => {
          this.removeLoading();
          const err = e as { name?: string };
          if (err?.name !== "EmptyError") {
            this.addMsg(
              "assistant",
              "error",
              `❌ ${this.getErrorMessage(e)}`
            );
          }
        },
      });
  }

  onExportDatasetExcel(): void {
    const topic = String(
      this.generateForm.get("topic")?.value ?? ""
    ).trim();
    const reqTopic = topic || this.lastGenerationRequest?.topic || "";

    if (!reqTopic) {
      this.toast("ابتدا سوالاتی تولید کنید", "warning");
      return;
    }

    const fv = this.generateForm.value as Record<string, string | number>;
    const req = {
      topic: reqTopic,
      questionType: (String(fv["questionType"]) ||
        this.lastGenerationRequest?.questionType ||
        "test") as AIQuestionType,
      count:
        this.previewItems.length || Number(fv["count"]) || 5,
      difficulty: (String(fv["difficulty"]) ||
        this.lastGenerationRequest?.difficulty ||
        "medium") as AIDifficulty,
      language: (String(fv["language"]) ||
        this.lastGenerationRequest?.language ||
        "fa") as AILanguage,
      context: "",
      testBankTitle: "",
      testType: "",
      model: this.selectedModel || undefined,
      datasetTitle: `پاسخ‌نامه AI — ${reqTopic}`,
    };

    this.isExportingDataset = true;
    this.addMsg("user", "text", "📋 دریافت Dataset Excel...");
    this.addLoading();
    this.cdr.markForCheck();

    this.activeSubscription = this.aiService
      .generateQuestionsDatasetExcel(req)
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this.isExportingDataset = false;
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (b: Blob) => {
          this.removeLoading();
          const filename = `dataset-${reqTopic
            .slice(0, 20)
            .replace(/\s+/g, "_")}.xlsx`;
          this.downloadBlob(b, filename);
          this.addMsg(
            "assistant",
            "dataset-download",
            `✅ Dataset دانلود شد!\n📁 ${filename}`
          );
          this.toast("Dataset دانلود شد", "success");
        },
        error: (e: unknown) => {
          this.removeLoading();
          const err = e as { name?: string };
          if (err?.name !== "EmptyError") {
            this.addMsg(
              "assistant",
              "error",
              `❌ ${this.getErrorMessage(e)}`
            );
          }
        },
      });
  }

  private downloadBlob(blob: Blob, filename: string): void {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 500);
    } catch (err) {
      console.error("Download failed:", err);
      this.toast("خطا در دانلود فایل", "error");
    }
  }

  // ════════════════════════════════════════════════════════
  // Models
  // ════════════════════════════════════════════════════════

  loadModels(): void {
    this.isLoadingModels = true;
    this.modelsError = "";
    this.aiService
      .getAvailableModels()
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingModels = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (r) => {
          if (r.success) {
            this.availableModels = r.models;
            if (!this.selectedModel) this.selectedModel = r.defaultModel;
            this.filterModels();
          }
        },
        error: (err: unknown) => {
          const e = err as { status?: number };
          this.modelsError =
            e?.status === 504
              ? "⏱️ اتصال کند"
              : e?.status === 0
              ? "🔌 خطای اتصال"
              : `خطا (${e?.status ?? "network"})`;
        },
      });
  }

  filterModels(): void {
    let list = [...this.availableModels];
    if (this.showOnlyFree) list = list.filter((m) => m.isFree);
    if (this.modelSearchQuery.trim()) {
      const q = this.modelSearchQuery.toLowerCase();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q)
      );
    }
    this.filteredModels = list;
    this.cdr.markForCheck();
  }

  selectModel(m: AIModel): void {
    this.selectedModel = m.id;
    this.showModelSelector = false;
    this.toast(`مدل «${m.name}» انتخاب شد`, "success");
    this.cdr.markForCheck();
  }

  clearModelSelection(): void {
    this.selectedModel = "";
    this.showModelSelector = false;
    this.cdr.markForCheck();
  }

  toggleModelSelector(): void {
    this.showModelSelector = !this.showModelSelector;
    this.cdr.markForCheck();
  }

  getSelectedModelInfo(): AIModel | undefined {
    return this.availableModels.find((m) => m.id === this.selectedModel);
  }

  formatPrice(p: string): string {
    const n = parseFloat(p);
    return n === 0 ? "رایگان" : `$${(n * 1_000_000).toFixed(2)}/M`;
  }

  // ════════════════════════════════════════════════════════
  // Helpers
  // ════════════════════════════════════════════════════════

  getTypeLabel(t: string): string {
    const map: Record<string, string> = {
      test: "🔘 تستی",
      descriptive: "📝 تشریحی",
      numerical: "🔢 عددی",
    };
    return map[t] ?? t;
  }

  getOptionLabel(i: number): string {
    return this.PERSIAN[i] ?? String(i + 1);
  }

  getResourceIcon(type: string): string {
    const map: Record<string, string> = {
      testbank: "📚",
      dataset: "📊",
      exam: "📝",
      participant_group: "👥",
      knowledge_document: "📄",
    };
    return map[type] ?? "📄";
  }

  getResourceLabel(type: string): string {
    const map: Record<string, string> = {
      testbank: "بانک سوال",
      dataset: "پاسخ‌نامه",
      exam: "آزمون",
      participant_group: "شرکت‌کنندگان",
      knowledge_document: "سند",
    };
    return map[type] ?? type;
  }

  goBack(): void {
    this.router.navigate(["/admin"]);
  }

  navigateToTestBank(id: string): void {
    this.router.navigate(["/admin/testbanks/edit", id]);
  }

  navigateToResource(data: {
    result?: { resourceType?: string; resourceId?: string };
  }): void {
    if (!data?.result) return;
    const { resourceType, resourceId } = data.result;
    if (!resourceType || !resourceId) return;

    switch (resourceType) {
      case "testbank":
        this.router.navigate(["/admin/testbanks/edit", resourceId]);
        return;
      case "exam":
        this.router.navigate(["/admin/tests", resourceId]);
        return;
      case "participant_group":
        this.router.navigate(["/admin/tests", resourceId], {
          queryParams: { tab: "participants" },
        });
        return;
      case "dataset":
        this.router.navigate(["/admin/testbanks"]);
        return;
      default:
        return;
    }
  }

  canNavigateToResource(data: {
    result?: { resourceType?: string; resourceId?: string };
  }): boolean {
    const resourceType = data?.result?.resourceType;
    const resourceId = data?.result?.resourceId;
    if (!resourceType || !resourceId) return false;
    return ["testbank", "exam", "participant_group", "dataset"].includes(
      resourceType
    );
  }

  getResourceButtonLabel(data: { result?: { resourceType?: string } }): string {
    const type = data?.result?.resourceType;
    switch (type) {
      case "testbank":
        return "مشاهده بانک سوال";
      case "exam":
        return "مشاهده آزمون";
      case "participant_group":
        return "مشاهده شرکت‌کنندگان";
      case "dataset":
        return "مشاهده منبع";
      default:
        return "مشاهده منبع";
    }
  }

  trackByMessageId(_: number, m: ChatMessage): string {
    return m.id;
  }
  trackByModelId(_: number, m: AIModel): string {
    return m.id;
  }
  trackByResource(_: number, r: AgentResource): string {
    return r.id || r.title;
  }
  trackByDocument(_: number, d: KnowledgeDocument): string {
    return d._id;
  }
  trackBySuggestion(_: number, s: QuickSuggestion): string {
    return s.text;
  }
  trackByIndex(i: number): number {
    return i;
  }

  getTimeString(d: Date | string): string {
    return new Date(d).toLocaleTimeString("fa-IR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  copyToClipboard(t: string): void {
    navigator.clipboard
      .writeText(t)
      .then(() => this.toast("کپی شد!", "success"));
  }

  // ════════════════════════════════════════════════════════
  // ✅ AI Agent — Send (FIXED)
  // ════════════════════════════════════════════════════════

  sendToAgent(text: string): void {
    
    this.isProcessing = true;
    this.isProcessingSig.set(true);
    this.addLoading();
    this.cdr.markForCheck();

    const history = this.buildHistory(MAX_HISTORY_LIMIT);
    const language =
      (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

    // ✅ FIX: context کامل با pendingIntent
    const contextToSend: ConversationContext = {
      ...this.activeContext,
      pendingIntent: this.isAwaitingConfirmation
        ? this.activeContext.pendingIntent ?? this._pendingIntent ?? "pending"
        : this.activeContext.pendingIntent,
      updatedAt: new Date().toISOString(),
    };

    this.activeSubscription = this.aiAgentService
      .sendMessage({
        message: text,
        sessionId: this.agentSessionId || undefined,
        history,
        language,
        model: this.selectedModel || undefined,
        context: contextToSend,
      })
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this.isProcessing = false;
          this.isProcessingSig.set(false);
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.removeLoading();
          if (res.success) {
            this.agentSessionId = res.sessionId || this.agentSessionId;
            this.handleAgentResponse(res);
          } else {
            this.addMsg("assistant", "error", "❌ خطا در پاسخ دستیار");
            this.updateSuggestions("default");
          }
        },
        error: (err: unknown) => {
          this.removeLoading();
          const e = err as { name?: string };
          if (e?.name !== "EmptyError") {
            this.addMsg(
              "assistant",
              "error",
              `❌ ${this.getErrorMessage(err)}`
            );
          }
          this.updateSuggestions("default");
        },
      });
  }

  // ════════════════════════════════════════════════════════
  // ✅ AI Agent — Response Handler (FIXED)
  // ════════════════════════════════════════════════════════

  private handleAgentResponse(
    res: AgentMessageResponse | AgentUploadResponse
  ): void {
    const action = res.action as AgentActionType;
    const cleanReply = this.stripThinking(res.reply || "");
    const full = res as AgentMessageResponse;

    switch (action) {
      case "asking_info": {
        this.isAwaitingConfirmation = false;
        this._pendingIntent = null;
        const wizardField = full.wizard?.field ?? null;
        const wizardError = full.wizard?.error;

        this.addMsg("assistant", "text", cleanReply, {
          wizardField,
          wizardError,
        } as ConfirmationData);

        this.activeContext = {
          ...this.activeContext,
          pendingWizardField: wizardField,
          updatedAt: new Date().toISOString(),
        };

        this.updateSuggestions("exam_form");
        break;
      }

      case "awaiting_confirmation": {
        // ✅ FIX: وضعیت تأیید را درست ست کن
        this.isAwaitingConfirmation = true;
        this.confirmationMessage = cleanReply;
        this._pendingIntent = full.intent ?? null;

        this.addMsg("assistant", "confirmation", cleanReply, {
          planSummary: cleanReply,
        } as ConfirmationData);

        this.activeContext = {
          ...this.activeContext,
          pendingIntent: full.intent ?? this._pendingIntent,
          updatedAt: new Date().toISOString(),
        };

        this.updateSuggestions("confirmation");
        break;
      }

      case "executed": {
        // ✅ FIX: بعد از اجرا، state را پاک کن
        this.isAwaitingConfirmation = false;
        this.confirmationMessage = "";
        this._pendingIntent = null;

        if (full.result) {
          this.activeContext = updateContextWithResult(
            this.activeContext,
            full.result
          );

          if (full.result.resourceType === "dataset") {
            this.activeContext.slots = {
              ...this.activeContext.slots,
              datasetId: full.result.resourceId,
              datasetTitle: full.result.title,
            };
          }
        }

        this.activeContext = {
          ...this.activeContext,
          pendingIntent: null,
          pendingWizardField: null,
          updatedAt: new Date().toISOString(),
        };

        this.addMsg("assistant", "executed", cleanReply, {
          intent: full.intent,
          result: full.result,
        } as ExecutedData);

        if (full.result?.resourceType && full.result?.resourceId) {
          this.resources = [
            ...this.resources,
            {
              type: full.result.resourceType as AgentResource["type"],
              id: full.result.resourceId,
              title: full.result.title || cleanReply,
            },
          ];
        }

        this.refreshSessionResources();
        this.toast("عملیات با موفقیت انجام شد", "success");
        this.updateSuggestions("after_exec");
        break;
      }

      case "tool_executed":
      case "list": {
        this.isAwaitingConfirmation = false;
        this._pendingIntent = null;
        this.addMsg("assistant", "executed", cleanReply, {
          tool: full.tool,
          result: full.result,
        } as ExecutedData);
        this.updateSuggestions("default");
        break;
      }

      case "workflow_completed" as AgentActionType: {
        this.isAwaitingConfirmation = false;
        this.confirmationMessage = "";
        this._pendingIntent = null;
        if (full.result) {
          this.activeContext = updateContextWithResult(
            this.activeContext,
            full.result
          );
        }
        this.activeContext = {
          ...this.activeContext,
          pendingIntent: null,
          updatedAt: new Date().toISOString(),
        };
        this.addMsg("assistant", "executed", cleanReply);
        this.refreshSessionResources();
        this.toast("گردش کار کامل شد", "success");
        this.updateSuggestions("after_exec");
        break;
      }

      case "cancelled": {
        this.isAwaitingConfirmation = false;
        this.confirmationMessage = "";
        this._pendingIntent = null;
        this.activeContext = {
          ...this.activeContext,
          pendingIntent: null,
          pendingWizardField: null,
          updatedAt: new Date().toISOString(),
        };
        this.addMsg("assistant", "text", cleanReply);
        this.toast("عملیات لغو شد", "info");
        this.updateSuggestions("default");
        break;
      }

      case "file_processed": {
        this.addMsg("assistant", "file-processed", cleanReply, {
          metadata: (res as AgentUploadResponse).metadata,
        });
        this.refreshSessionResources();
        this.loadKnowledgeDocuments();
        this.updateSuggestions("after_file");
        break;
      }

      case "file_request": {
        this.addMsg("assistant", "text", cleanReply);
        this.updateSuggestions("default");
        break;
      }

      case "export_ready": {
        this.addMsg("assistant", "chat-reply", cleanReply);
        if (full.export?.resourceId && full.export?.resourceType) {
          this.handleExportReady(full.export);
        }
        this.updateSuggestions("after_exec");
        break;
      }

      case "error": {
        this.isAwaitingConfirmation = false;
        this._pendingIntent = null;
        this.addMsg("assistant", "error", cleanReply || "❌ خطایی رخ داد");
        this.updateSuggestions("default");
        break;
      }

      case "chat":
      case "help":
      case "none":
      default: {
        this.addMsg("assistant", "chat-reply", cleanReply);
        this.updateSuggestions("default");
        break;
      }
    }

    this.updateActiveConversation();
  }

  // ════════════════════════════════════════════════════════
  // ✅ Confirmation (FIXED)
  // ════════════════════════════════════════════════════════

confirmPlan(): void {
  if (this.isProcessing) return;
  
  // ✅ FIX: بلافاصله قفل کن
  this.isProcessing = true;
  this.isProcessingSig.set(true);
  this.isAwaitingConfirmation = false;
  this.confirmationMessage = "";
  
  this.addMsg("user", "text", "بله");
  this.addLoading();
  this.cdr.markForCheck();

  const history = this.buildHistory(MAX_HISTORY_LIMIT);
  const language = (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

  const contextToSend: ConversationContext = {
    ...this.activeContext,
    pendingIntent: this._pendingIntent ?? this.activeContext.pendingIntent,
    updatedAt: new Date().toISOString(),
  };

  this.activeSubscription = this.aiAgentService
    .sendMessage({
      message: "بله",
      sessionId: this.agentSessionId || undefined,
      history,
      language,
      model: this.selectedModel || undefined,
      context: contextToSend,
    })
    .pipe(
      takeUntil(this.cancelSubject$),
      takeUntil(this.destroy$),
      finalize(() => {
        this.isProcessing = false;
        this.isProcessingSig.set(false);
        this.activeSubscription = null;
        this.cdr.markForCheck();
      })
    )
    .subscribe({
      next: (res) => {
        this.removeLoading();
        if (res.success) {
          this.agentSessionId = res.sessionId || this.agentSessionId;
          this.handleAgentResponse(res);
        } else {
          this.addMsg("assistant", "error", "❌ خطا در پاسخ دستیار");
          this.updateSuggestions("default");
        }
      },
      error: (err: unknown) => {
        this.removeLoading();
        const e = err as { name?: string };
        if (e?.name !== "EmptyError") {
          this.addMsg("assistant", "error", `❌ ${this.getErrorMessage(err)}`);
        }
        this.updateSuggestions("default");
      },
    });
}

rejectPlan(): void {
  if (this.isProcessing) return;
  
  // ✅ FIX: همین pattern
  this.isProcessing = true;
  this.isProcessingSig.set(true);
  this.isAwaitingConfirmation = false;
  this.confirmationMessage = "";
  this._pendingIntent = null;
  
  this.addMsg("user", "text", "نه");
  this.addLoading();
  this.cdr.markForCheck();

  const history = this.buildHistory(MAX_HISTORY_LIMIT);
  const language = (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

  this.activeSubscription = this.aiAgentService
    .sendMessage({
      message: "نه",
      sessionId: this.agentSessionId || undefined,
      history,
      language,
      model: this.selectedModel || undefined,
      context: this.activeContext,
    })
    .pipe(
      takeUntil(this.cancelSubject$),
      takeUntil(this.destroy$),
      finalize(() => {
        this.isProcessing = false;
        this.isProcessingSig.set(false);
        this.activeSubscription = null;
        this.cdr.markForCheck();
      })
    )
    .subscribe({
      next: (res) => {
        this.removeLoading();
        if (res.success) {
          this.agentSessionId = res.sessionId || this.agentSessionId;
          this.handleAgentResponse(res);
        } else {
          this.addMsg("assistant", "error", "❌ خطا در پاسخ دستیار");
          this.updateSuggestions("default");
        }
      },
      error: (err: unknown) => {
        this.removeLoading();
        const e = err as { name?: string };
        if (e?.name !== "EmptyError") {
          this.addMsg("assistant", "error", `❌ ${this.getErrorMessage(err)}`);
        }
        this.updateSuggestions("default");
      },
    });
}

cancelWizard(): void {
  if (this.isProcessing) return;
  
  this.isProcessing = true;
  this.isProcessingSig.set(true);
  this.isAwaitingConfirmation = false;
  this.confirmationMessage = "";
  this._pendingIntent = null;
  
  this.addMsg("user", "text", "لغو");
  this.addLoading();
  this.cdr.markForCheck();

  const history = this.buildHistory(MAX_HISTORY_LIMIT);
  const language = (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

  this.activeSubscription = this.aiAgentService
    .sendMessage({
      message: "لغو",
      sessionId: this.agentSessionId || undefined,
      history,
      language,
      model: this.selectedModel || undefined,
      context: this.activeContext,
    })
    .pipe(
      takeUntil(this.cancelSubject$),
      takeUntil(this.destroy$),
      finalize(() => {
        this.isProcessing = false;
        this.isProcessingSig.set(false);
        this.activeSubscription = null;
        this.cdr.markForCheck();
      })
    )
    .subscribe({
      next: (res) => {
        this.removeLoading();
        if (res.success) {
          this.agentSessionId = res.sessionId || this.agentSessionId;
          this.handleAgentResponse(res);
        } else {
          this.addMsg("assistant", "error", "❌ خطا در پاسخ دستیار");
          this.updateSuggestions("default");
        }
      },
      error: (err: unknown) => {
        this.removeLoading();
        const e = err as { name?: string };
        if (e?.name !== "EmptyError") {
          this.addMsg("assistant", "error", `❌ ${this.getErrorMessage(err)}`);
        }
        this.updateSuggestions("default");
      },
    });
}
 


  // ════════════════════════════════════════════════════════
  // File upload to agent
  // ════════════════════════════════════════════════════════

  uploadToAgent(file: File, userText: string): void {
    this.isProcessing = true;
    this.isProcessingSig.set(true);
    this.addLoading();

    const language =
      (this.generateForm.get("language")?.value as AILanguage) ?? "fa";

    this.activeSubscription = this.aiAgentService
      .uploadFile(file, {
        message:
          userText ||
          `فایل «${file.name}» آپلود شد. لطفاً محتوای آن را تحلیل کنید.`,
        sessionId: this.agentSessionId,
        language,
        model: this.selectedModel || undefined,
      })
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this.isProcessing = false;
          this.isProcessingSig.set(false);
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.removeLoading();

          if (!res.success && !(res as any).processing) {
            this.addMsg("assistant", "error", "❌ خطا در پردازش فایل");
            return;
          }

          this.agentSessionId = res.sessionId || this.agentSessionId;
          this.handleAgentResponse(res);

          const jobKey = (res as any).jobKey as string | undefined;
          if ((res as any).processing && jobKey) {
            this.stopUploadPolling();
            this.uploadJobKey = jobKey;
            this.pollUploadStatus(jobKey);
          }
        },
        error: (e: unknown) => {
          this.removeLoading();
          this.addMsg(
            "assistant",
            "error",
            `❌ ${this.getErrorMessage(e)}`
          );
        },
      });
  }

  // ════════════════════════════════════════════════════════
  // Knowledge panel
  // ════════════════════════════════════════════════════════

  toggleKnowledgePanel(): void {
    this.showKnowledgePanel = !this.showKnowledgePanel;
    if (this.showKnowledgePanel) {
      this.refreshSessionResources();
      this.loadKnowledgeDocuments();
    }
    this.cdr.markForCheck();
  }

  loadKnowledgeDocuments(): void {
    this.isLoadingKnowledge = true;
    this.aiAgentService
      .listDocuments(this.agentSessionId)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingKnowledge = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.knowledgeDocuments = res?.documents ?? [];
        },
        error: () => {
          this.knowledgeDocuments = [];
        },
      });
  }

  private refreshSessionResources(): void {
    if (!this.agentSessionId) return;
    this.aiAgentService
      .getSession(this.agentSessionId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (res?.success) {
            this.resources = res.memory?.resources ?? [];
            this.cdr.markForCheck();
          }
        },
        error: () => {
          /* silent */
        },
      });
  }

  // ════════════════════════════════════════════════════════
  // Toast
  // ════════════════════════════════════════════════════════

  toast(msg: string, kind: NotificationType): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastMsg = msg;
    this.toastKind = kind;
    this.showToast = true;
    this.cdr.markForCheck();
    this.toastTimer = setTimeout(() => {
      this.showToast = false;
      this.cdr.markForCheck();
    }, TOAST_DURATION_MS);
  }

  dismissToast(): void {
    this.showToast = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.cdr.markForCheck();
  }

  getToastEmoji(k: NotificationType): string {
    const map: Record<NotificationType, string> = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️",
    };
    return map[k];
  }

  // ════════════════════════════════════════════════════════
  // Dataset-aware AI generation
  // ════════════════════════════════════════════════════════

  loadDatasetsForAI(): void {
    this.isLoadingDatasets = true;
    this.testService
      .getDatasets(this.selectedTestBankId || "", {
        page: this.datasetPage,
        limit: this.datasetLimit,
        sortBy: "createdAt",
        sortOrder: "desc",
        search: this.datasetSearch || undefined,
      })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingDatasets = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (r) => {
          if (r.success) {
            this.datasets = r.datasets;
            this.datasetTotalItems = r.pagination.total;
            this.datasetTotalPages = r.pagination.totalPages;
            this.datasetHasNextPage = r.pagination.hasNextPage;
            this.datasetHasPrevPage = r.pagination.hasPrevPage;
          }
        },
        error: () => {
          this.datasets = [];
        },
      });
  }

  onDatasetSearch(value: string): void {
    this.datasetSearch = value;
    this.datasetPage = 1;
    this.loadDatasetsForAI();
  }

  onDatasetPageChange(page: number): void {
    if (page < 1 || page > this.datasetTotalPages) return;
    this.datasetPage = page;
    this.loadDatasetsForAI();
  }

  selectDatasetForAI(datasetId: string): void {
    this.selectedDatasetId = datasetId;
    this.datasetSelectedFileIds = [];
  }

  generateFromDataset(): void {
    if (!this.selectedDatasetId) {
      this.toast("ابتدا یک دیتاست انتخاب کنید", "warning");
      return;
    }

    const fv = this.generateForm.value as Record<string, string | number>;
    const topic = String(fv["topic"] ?? "").trim();

    if (!topic || topic.length < 3) {
      this.toast(
        "موضوع سوال را وارد کنید (حداقل ۳ کاراکتر)",
        "warning"
      );
      return;
    }

    const request: GenerateQuestionsFromDatasetRequest = {
      datasetId: this.selectedDatasetId,
      topic,
      questionType: String(
        fv["questionType"] ?? "test"
      ) as AIQuestionType,
      count: Number(fv["count"] ?? 5),
      difficulty: String(fv["difficulty"] ?? "medium") as AIDifficulty,
      language: String(fv["language"] ?? "fa") as AILanguage,
      model: this.selectedModel || undefined,
    };

    this.isGenerating = true;
    this.isProcessing = true;
    this.isProcessingSig.set(true);
    this.isGeneratingSig.set(true);
    this.addLoading();
    this.cdr.markForCheck();

    this.addMsg("user", "text", `📊 تولید سوال از دیتاست...`);

    this.activeSubscription = this.aiService
      .generateQuestionsFromDataset(request)
      .pipe(
        takeUntil(this.cancelSubject$),
        takeUntil(this.destroy$),
        finalize(() => {
          this.isGenerating = false;
          this.isProcessing = false;
          this.isProcessingSig.set(false);
          this.isGeneratingSig.set(false);
          this.activeSubscription = null;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.removeLoading();
          if (res.success && res.questions?.length) {
            this.previewItems = res.questions.map((q, i) => ({
              question: q,
              selected: true,
              expanded: i === 0,
              edited: false,
            }));
            this.generatedCount = res.count;
            this.warnings = res.warnings ?? [];
            this.lastGeneratedMeta = res.meta;
            this.hasGeneratedQuestions = true;
            this.saveGeneratedState();

            this.addMsg(
              "assistant",
              "questions",
              `✅ ${res.count} سوال از دیتاست تولید شد!`,
              {
                questions: res.questions,
                meta: res.meta,
                warnings: res.warnings,
              }
            );
            this.updateSuggestions("after_generation");
          } else {
            this.addMsg(
              "assistant",
              "error",
              "❌ هیچ سوالی از دیتاست تولید نشد."
            );
            this.updateSuggestions("default");
          }
        },
        error: (err: unknown) => {
          this.removeLoading();
          const e = err as { name?: string };
          if (e?.name !== "EmptyError") {
            this.addMsg(
              "assistant",
              "error",
              `❌ ${this.getErrorMessage(err)}`
            );
          }
          this.updateSuggestions("default");
        },
      });
  }

  // ════════════════════════════════════════════════════════
  // Export handler
  // ════════════════════════════════════════════════════════

  private handleExportReady(exportInfo: AgentExportInfo): void {
    this.isExportingAgent = true;
    this.cdr.markForCheck();

    const typeLabel: Record<string, string> = {
      testbank: "بانک سوال",
      dataset: "دیتاست",
      exam: "آزمون",
    };

    this.aiAgentService
      .exportResource(exportInfo.resourceType, exportInfo.resourceId)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isExportingAgent = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (blob: Blob) => {
          const label =
            typeLabel[exportInfo.resourceType] || exportInfo.resourceType;
          const safeName = (exportInfo.resourceTitle || label)
            .slice(0, 30)
            .replace(/[\s/\\:*?"<>|]/g, "_");
          const filename = `${exportInfo.resourceType}_${safeName}.xlsx`;
          this.downloadBlob(blob, filename);
          this.addMsg(
            "assistant",
            "excel-download",
            `✅ فایل Excel ${
              typeLabel[exportInfo.resourceType] || ""
            } «${exportInfo.resourceTitle || ""}» دانلود شد!`
          );
          this.toast("فایل Excel دانلود شد", "success");
        },
        error: (err: unknown) => {
          const e = err as {
            error?: { message?: string };
            message?: string;
          };
          const msg =
            e?.error?.message || e?.message || "خطا در دانلود فایل";
          this.addMsg("assistant", "error", `❌ ${msg}`);
          this.toast(msg, "error");
        },
      });
  }

  private stopUploadPolling(): void {
    if (this.uploadPollTimer) {
      clearTimeout(this.uploadPollTimer);
      this.uploadPollTimer = null;
    }
    this.uploadJobKey = null;
  }

  private pollUploadStatus(jobKey: string, attempt = 0): void {
    const MAX = 360;
    const DELAY = 5000;

    if (attempt > MAX) {
      this.stopUploadPolling();
      this.addMsg(
        "assistant",
        "error",
        "❌ زمان انتظار برای پردازش فایل بیش از حد طولانی شد."
      );
      this.cdr.markForCheck();
      return;
    }

    this.uploadPollTimer = setTimeout(() => {
      this.aiAgentService
        .getUploadStatus(jobKey)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res: any) => {
            if (res.status === "processing" || res.processing === true) {
              this.pollUploadStatus(jobKey, attempt + 1);
              return;
            }

            this.stopUploadPolling();

            if (res.status === "not_found") return;

            if (res.status === "error" || !res.success) {
              const msg =
                res.error || res.message || "❌ خطا در پردازش فایل";
              this.addMsg("assistant", "error", msg);
              this.cdr.markForCheck();
              return;
            }

            if (res.sessionId) {
              this.agentSessionId = res.sessionId;
            }

            if (res.action && res.reply) {
              this.handleAgentResponse(res as any);
            }

            this.cdr.markForCheck();
          },
          error: (err: any) => {
            if (err?.status === 401) {
              this.stopUploadPolling();
              this.addMsg(
                "assistant",
                "error",
                "❌ نشست شما منقضی شده است. لطفاً دوباره وارد شوید.\n\n" +
                  "💡 بانک سوال شما در حال ساخته شدن است و بعد از ورود مجدد می‌توانید آن را از «لیست بانک‌های سوال» مشاهده کنید."
              );
              this.cdr.markForCheck();
              if (this.uploadJobKey) {
                localStorage.setItem(
                  "pending_upload_job",
                  this.uploadJobKey
                );
              }
              return;
            }
            this.pollUploadStatus(jobKey, attempt + 1);
          },
        });
    }, DELAY);
  }
}