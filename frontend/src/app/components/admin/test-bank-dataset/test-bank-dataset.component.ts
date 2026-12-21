import { Component, OnInit, OnDestroy } from "@angular/core";
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  Validators,
} from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import {
  animate,
  query,
  stagger,
  style,
  transition,
  trigger,
} from "@angular/animations";
import { Subject } from "rxjs";
import { debounceTime, distinctUntilChanged, takeUntil } from "rxjs/operators";
import { DomSanitizer, SafeHtml } from "@angular/platform-browser";

import { TestService, DatasetFilter } from "../../../services/test.service";
import { PaginationMeta } from "../../../services/api.service";
import {
  Dataset,
  DatasetFile,
  TestBankQuestion,
  DatasetQuestion,
  DatasetQuestionsResponse,
  DatasetStatsResponse,
  DatasetVersion,
  AnswerFormat,
  NumeralSystem,
  GenerationSource,
  DatasetConfig,
  DatasetStats,
  GenerationMetadata,
  LegacyDataset,
  LegacyDatasetAnswer,
  UpdateDatasetQuestionInput,
  CreateDatasetInput,
  UpdateDatasetInput,
  isNewDataset,
  isLegacyDataset,
  getDatasetCompletionPercent,
  getDatasetVerificationPercent,
  getSourceBadgeClass,
  DATASET_VERSION_LABELS,
  DATASET_VERSION_DESCRIPTIONS,
  ANSWER_FORMAT_LABELS,
  GENERATION_SOURCE_LABELS,
  GENERATION_SOURCE_ICONS,
} from "../../../models/test.model";
import { provideDateFnsAdapter } from "ngx-material-date-fns-adapter";
import { MAT_DATE_LOCALE } from "@angular/material/core";
import { faIR } from "date-fns/locale";
import { ExcelTemplateService } from "../../../services/excel-template.service";

// ── Types ──────────────────────────────────────────────────────────────────────

export type NotificationType = "success" | "error" | "warning" | "info";

interface QuestionData extends TestBankQuestion {
  questionType: "test" | "descriptive" | "numerical";
  unit?: string;
}

type DatasetViewMode = "list" | "detail" | "form";

interface EditingQuestion {
  datasetQuestionId: string;
  questionId: string;
  questionType: "test" | "numerical";
  numericalAnswer: number | null;
  numericalAnswerText: string | null;
  selectedOption: number | null;
  tolerance: number;
  precision: number | null;
  answerFormat: AnswerFormat;
}

// ── Bulk Answer interfaces ─────────────────────────────────────────────────────
interface BulkAnswer {
  datasetQuestionId: string;
  questionId: string;
  questionType: "test" | "numerical";
  numericalAnswer: number | null;
  selectedOption: number | null;
  tolerance: number;
  precision: number | null;
  answerFormat: AnswerFormat;
  isDirty: boolean;
}

// ── Component ──────────────────────────────────────────────────────────────────

@Component({
  selector: "app-test-bank-dataset",
  templateUrl: "./test-bank-dataset.component.html",
  styleUrls: ["./test-bank-dataset.component.scss"],
  providers: [
    provideDateFnsAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: faIR },
  ],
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
        style({ opacity: 0, transform: "translateY(-10px)" }),
        animate(
          "300ms ease-out",
          style({ opacity: 1, transform: "translateY(0)" })
        ),
      ]),
      transition(":leave", [
        animate(
          "200ms ease-in",
          style({ opacity: 0, transform: "translateY(-10px)" })
        ),
      ]),
    ]),
    trigger("slideUp", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(30px)" }),
        animate(
          "350ms cubic-bezier(0.4,0,0.2,1)",
          style({ opacity: 1, transform: "translateY(0)" })
        ),
      ]),
      transition(":leave", [
        animate(
          "250ms ease-in",
          style({ opacity: 0, transform: "translateY(30px)" })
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
  ],
})
export class TestBankDatasetComponent implements OnInit, OnDestroy {

  // ── View mode ────────────────────────────────────────────────────────────────
  viewMode: DatasetViewMode = "list";

  // ── Import / Export ──────────────────────────────────────────────────────────
  isExporting = false;
  isImporting = false;
  importPreview: Array<{
    title: string;
    description: string;
    answers: any[];
    selected: boolean;
  }> = [];
  importErrors: string[] = [];
  importWarnings: string[] = [];
  showImportModal = false;
  isSavingImport = false;

  // ── Bank meta ────────────────────────────────────────────────────────────────
  testBankId = "";
  testBankTitle = "";
  testBankType = "";

  // ── Questions ────────────────────────────────────────────────────────────────
  questions: QuestionData[] = [];
  answerableQuestions: QuestionData[] = [];
  questionsFullyLoaded = false;
  private questionsPagination: PaginationMeta | null = null;

  // ── Datasets list ────────────────────────────────────────────────────────────
  datasets: Dataset[] = [];
  currentPage = 1;
  currentLimit = 10;
  totalItems = 0;
  totalPages = 0;
  hasNextPage = false;
  hasPrevPage = false;

  get datasetPagination(): PaginationMeta {
    return {
      total: this.totalItems,
      page: this.currentPage,
      limit: this.currentLimit,
      totalPages: this.totalPages,
      hasNextPage: this.hasNextPage,
      hasPrevPage: this.hasPrevPage,
    };
  }

  readonly datasetLimitOptions = [5, 10, 20, 50];

  datasetSearch = "";
  datasetSortBy: DatasetFilter["sortBy"] = "createdAt";
  datasetSortOrder: "asc" | "desc" = "desc";

  private searchSubject = new Subject<string>();

  // ── Dataset Detail ───────────────────────────────────────────────────────────
  selectedDataset: Dataset | null = null;
  datasetQuestions: DatasetQuestion[] = [];
  datasetStats: DatasetStatsResponse["data"] | null = null;
  isLoadingDatasetDetail = false;
  isLoadingDatasetQuestions = false;
  isLoadingDatasetStats = false;

  // ── Dataset Question Editing ─────────────────────────────────────────────────
  editingQuestion: EditingQuestion | null = null;
  isSavingQuestion = false;

  // ── Bulk Answer Mode ─────────────────────────────────────────────────────────
  isBulkAnswerMode = false;
  bulkAnswers: Map<string, BulkAnswer> = new Map();
  isSavingBulkAnswers = false;
  bulkSaveProgress = 0;
  bulkSaveTotal = 0;
  currentBulkQuestionIndex = 0;
  private skipAutoEnterBulk = false; // Flag to prevent auto-bulk mode right after saving answers

  // ── Inline Detail Editing ────────────────────────────────────────────────────
  isEditingDetail = false;
  detailEditForm!: FormGroup;
  isSavingDetail = false;
  detailPendingFiles: File[] = [];
  detailExistingFiles: DatasetFile[] = [];
  detailRemovedFileIds: string[] = [];

  // ── Dataset Form (Create only) ───────────────────────────────────────────────
  datasetForm!: FormGroup;
  isSaving = false;

  // ── Legacy form ──────────────────────────────────────────────────────────────
  legacyForm!: FormGroup;
  showLegacyForm = false;
  expandedQIdx: number | null = null;
  editAnswerPage = 1;
  editAnswerLimit = 50;
  editAnswerPagination: PaginationMeta | null = null;

  // ── Files (for create form) ──────────────────────────────────────────────────
  pendingFiles: File[] = [];
  existingFiles: DatasetFile[] = [];
  removedFileIds: string[] = [];

  // ── UI ───────────────────────────────────────────────────────────────────────
  isLoading = true;
  isDatasetsLoading = false;

  // ── Delete confirm ───────────────────────────────────────────────────────────
  showDeleteConfirm = false;
  deleteTargetId: string | null = null;
  deleteTargetTitle = "";

  // ── Toast ────────────────────────────────────────────────────────────────────
  toastMsg = "";
  toastKind: NotificationType = "success";
  showToast = false;
  private toastTimer: any;

  private destroy$ = new Subject<void>();

  // ── Constants ────────────────────────────────────────────────────────────────
  readonly PERSIAN = ["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"];

  readonly versionLabels = DATASET_VERSION_LABELS;
  readonly versionDescriptions = DATASET_VERSION_DESCRIPTIONS;
  readonly formatLabels = ANSWER_FORMAT_LABELS;
  readonly sourceLabels = GENERATION_SOURCE_LABELS;
  readonly sourceIcons = GENERATION_SOURCE_ICONS;

  readonly versionOptions: { value: DatasetVersion; label: string; desc: string }[] = [
    { value: "standard",    label: "استاندارد",  desc: "پاسخ معمولی، ۲ رقم اعشار" },
    { value: "educational", label: "آموزشی",     desc: "پاسخ با جزئیات بیشتر، ۵ رقم" },
    { value: "precise",     label: "دقیق",       desc: "دقت بالا، ۸ رقم اعشار" },
    { value: "approximate", label: "تقریبی",     desc: "تقریبی، عدد صحیح" },
    { value: "simplified",  label: "ساده‌شده",   desc: "ساده‌شده، ۱ رقم اعشار" },
    { value: "advanced",    label: "پیشرفته",    desc: "نماد علمی، ۶ رقم معنادار" },
  ];

  readonly formatOptions: { value: AnswerFormat; label: string }[] = [
    { value: "integer",    label: "عدد صحیح" },
    { value: "decimal",    label: "اعشاری" },
    { value: "fraction",   label: "کسری" },
    { value: "scientific", label: "نماد علمی" },
  ];

  readonly numeralSystemOptions: { value: NumeralSystem; label: string }[] = [
    { value: "latin",   label: "لاتین (1234)" },
    { value: "persian", label: "فارسی (۱۲۳۴)" },
  ];

  // ── Constructor ──────────────────────────────────────────────────────────────

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private testService: TestService,
    private sanitizer: DomSanitizer,
    public excelService: ExcelTemplateService
  ) {}

  // ════════════════════════════════════════════════════════════════════════════
  // Lifecycle
  // ════════════════════════════════════════════════════════════════════════════

  ngOnInit(): void {
    this.testBankId = this.route.snapshot.paramMap.get("id") || "";
    if (!this.testBankId) {
      this.router.navigate(["/admin/testbanks"]);
      return;
    }

    this.searchSubject
      .pipe(debounceTime(350), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => {
        this.currentPage = 1;
        this.loadDatasets();
      });

    this.loadTestBank();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Rich Text Helpers
  // ════════════════════════════════════════════════════════════════════════════

  stripHtml(html: string): string {
    if (!html) return "";
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || "").trim();
  }

  renderQuestionHtml(html: string | null | undefined): SafeHtml {
    const normalized = this.normalizeRichText(html ?? "");
    return this.sanitizer.bypassSecurityTrustHtml(normalized);
  }

  private normalizeRichText(html: string): string {
    if (!html || !html.trim()) return "";
    const container = document.createElement("div");
    container.innerHTML = html;

    const sizeMap: Record<string, string> = {
      "1": "12px", "2": "13px", "3": "15px",
      "4": "18px", "5": "24px", "6": "30px", "7": "36px",
    };

    container.querySelectorAll("font").forEach((node) => {
      const font = node as HTMLElement;
      const span = document.createElement("span");
      const color = font.getAttribute("color");
      const size = font.getAttribute("size");
      if (color) span.style.color = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];
      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    container.querySelectorAll("b").forEach((node) => {
      const strong = document.createElement("strong");
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    container.querySelectorAll("i").forEach((node) => {
      const em = document.createElement("em");
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Load TestBank + Questions
  // ════════════════════════════════════════════════════════════════════════════

  private loadTestBank(): void {
    this.isLoading = true;

    this.testService
      .getTestBankById(this.testBankId, { page: 1, limit: 50 })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, testBank }) => {
          if (!success) {
            this.toast("خطا در بارگذاری بانک سوال", "error");
            this.isLoading = false;
            return;
          }

          this.testBankTitle = testBank.title;
          this.testBankType  = testBank.testType;

          const bankAny = testBank as any;
          this.questionsPagination = bankAny.questionsPagination ?? null;

          const firstPage = (testBank.questions ?? []) as QuestionData[];
          this.questions = [...firstPage];

          if (
            this.questionsPagination &&
            this.questionsPagination.totalPages > 1
          ) {
            this.loadRemainingQuestionPages(this.questionsPagination.totalPages);
          } else {
            this.finalizeQuestions();
          }
        },
        error: (err) => {
          console.error("loadTestBank error:", err);
          this.toast("خطا در بارگذاری بانک سوال", "error");
          this.isLoading = false;
        },
      });
  }

  private loadRemainingQuestionPages(totalPages: number): void {
    const requests = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
    let completed = 0;
    const loaded: QuestionData[][] = [];

    requests.forEach((page) => {
      this.testService
        .getTestBankById(this.testBankId, { page, limit: 50 })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: ({ success, testBank }) => {
            if (success) {
              loaded[page - 2] = (testBank.questions ?? []) as QuestionData[];
            }
            completed++;
            if (completed === requests.length) {
              loaded.forEach((qs) => this.questions.push(...(qs ?? [])));
              this.finalizeQuestions();
            }
          },
          error: () => {
            completed++;
            if (completed === requests.length) this.finalizeQuestions();
          },
        });
    });
  }

  private finalizeQuestions(): void {
    this.questions = this.questions.sort(
      (a: any, b: any) => (a.order || 0) - (b.order || 0)
    );
    this.answerableQuestions = this.questions.filter(
      (q) => q.questionType === "test" || q.questionType === "numerical"
    );
    this.questionsFullyLoaded = true;
    this.loadDatasets();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Datasets — paginated list
  // ════════════════════════════════════════════════════════════════════════════

  private buildDatasetFilter(): DatasetFilter {
    const filter: DatasetFilter = {
      page: this.currentPage,
      limit: this.currentLimit,
      sortBy: this.datasetSortBy,
      sortOrder: this.datasetSortOrder,
    };
    if (this.datasetSearch.trim()) filter.search = this.datasetSearch.trim();
    return filter;
  }

  loadDatasets(): void {
    this.isDatasetsLoading = true;

    this.testService
      .getDatasets(this.testBankId, this.buildDatasetFilter())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (response.success) {
            this.datasets = response.datasets;
            const p = response.pagination;
            this.totalItems  = p.total;
            this.totalPages  = p.totalPages;
            this.hasNextPage = p.hasNextPage;
            this.hasPrevPage = p.hasPrevPage;
            this.currentPage = p.page;
            this.currentLimit = p.limit;
          }
          this.isDatasetsLoading = false;
          this.isLoading = false;
        },
        error: (err) => {
          console.error("loadDatasets error:", err);
          this.isDatasetsLoading = false;
          this.isLoading = false;
          this.toast("خطا در دریافت دیتاست‌ها", "error");
        },
      });
  }

  goToDatasetPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) return;
    this.currentPage = page;
    this.loadDatasets();
  }

  onDatasetLimitChange(limit: number): void {
    this.currentLimit = limit;
    this.currentPage  = 1;
    this.loadDatasets();
  }

  get datasetPageNumbers(): number[] {
    const total   = this.totalPages;
    const current = this.currentPage;

    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

    const pages: number[] = [1];
    if (current > 4) pages.push(-1);
    const start = Math.max(2, current - 2);
    const end   = Math.min(total - 1, current + 2);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current < total - 3) pages.push(-1);
    pages.push(total);
    return pages;
  }

  onDatasetSearch(value: string): void {
    this.datasetSearch = value;
    this.searchSubject.next(value);
  }

  onDatasetSortChange(
    field: DatasetFilter["sortBy"],
    order?: "asc" | "desc"
  ): void {
    this.datasetSortBy    = field;
    this.datasetSortOrder = order ?? "desc";
    this.currentPage = 1;
    this.loadDatasets();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Dataset Detail View
  // ════════════════════════════════════════════════════════════════════════════

  openDatasetDetail(ds: Dataset): void {
    this.selectedDataset     = ds;
    this.viewMode            = "detail";
    this.datasetQuestions    = [];
    this.datasetStats        = null;
    this.editingQuestion     = null;
    this.isEditingDetail     = false;
    this.isBulkAnswerMode    = false;
    this.bulkAnswers.clear();

    this.loadDatasetQuestions(ds._id);
    this.loadDatasetStats(ds._id);
  }

  closeDatasetDetail(): void {
    if (this.isBulkAnswerMode && this.bulkDirtyCount > 0) {
      if (!confirm("تغییرات ذخیره‌نشده دارید. آیا می‌خواهید خارج شوید؟")) {
        return;
      }
    }
    this.viewMode         = "list";
    this.selectedDataset  = null;
    this.datasetQuestions = [];
    this.datasetStats     = null;
    this.editingQuestion  = null;
    this.isEditingDetail  = false;
    this.isBulkAnswerMode = false;
    this.bulkAnswers.clear();
    this.skipAutoEnterBulk = false;

    // ✅ FIX: Reload datasets list dynamically when returning
    this.loadDatasets();
  }

  private loadDatasetQuestions(datasetId: string): void {
    this.isLoadingDatasetQuestions = true;

    this.testService
      .getDatasetQuestions(datasetId, { page: 1, limit: 500 })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          if (response?.success) {
            if (response.data?.questions) {
              this.datasetQuestions = response.data.questions;
            } else if (Array.isArray(response.questions)) {
              this.datasetQuestions = response.questions;
            } else {
              this.datasetQuestions = [];
            }
          } else {
            this.datasetQuestions = [];
          }
          this.isLoadingDatasetQuestions = false;

          // Auto-enter bulk mode if no questions answered
          this.checkAutoEnterBulkMode();
        },
        error: (err) => {
          console.error("loadDatasetQuestions error:", err);
          this.isLoadingDatasetQuestions = false;
          this.toast("خطا در بارگذاری سوالات دیتاست", "error");
        },
      });
  }

  private loadDatasetStats(datasetId: string): void {
    this.isLoadingDatasetStats = true;

    this.testService
      .getDatasetStats(datasetId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          if (response?.success) {
            if (response.data) {
              this.datasetStats = response.data;
            } else {
              this.datasetStats = {
                datasetId,
                stats:    response.stats    || (this.selectedDataset as any)?.stats    || null,
                bySource: response.bySource || [],
                config:   response.config   || (this.selectedDataset as any)?.config   || null,
              };
            }
          }
          this.isLoadingDatasetStats = false;
        },
        error: (err) => {
          console.error("loadDatasetStats error:", err);
          this.isLoadingDatasetStats = false;
        },
      });
  }

  /** Auto-enter bulk answer mode if dataset has unanswered questions */
  private checkAutoEnterBulkMode(): void {
    // Skip auto-enter if explicitly disabled (e.g. immediately after saving bulk answers)
    if (this.skipAutoEnterBulk) {
      this.skipAutoEnterBulk = false;
      return;
    }

    if (this.datasetQuestions.length === 0) return;
    if (this.isBulkAnswerMode) return;

    const unansweredCount = this.datasetQuestions.filter(
      (dq) => !dq.isAnswered && dq.questionType !== "descriptive"
    ).length;

    const totalAnswerable = this.datasetQuestions.filter(
      (dq) => dq.questionType !== "descriptive"
    ).length;

    // Auto-enter if ALL answerable questions are currently unanswered (new dataset sequence)
    if (unansweredCount === totalAnswerable && totalAnswerable > 0) {
      this.startBulkAnswerMode();
    }
  }

  // ── Completion / label helpers ────────────────────────────────────────────

  getCompletionPercent(ds: Dataset): number {
    return getDatasetCompletionPercent((ds as any).stats);
  }

  getVerificationPercent(ds: Dataset): number {
    return getDatasetVerificationPercent((ds as any).stats);
  }

  getVersionLabel(version: DatasetVersion | undefined): string {
    if (!version) return "—";
    return DATASET_VERSION_LABELS[version] || version;
  }

  getFormatLabel(format: AnswerFormat | undefined): string {
    if (!format) return "—";
    return ANSWER_FORMAT_LABELS[format] || format;
  }

  getSourceLabel(source: GenerationSource | undefined): string {
    if (!source) return "—";
    return GENERATION_SOURCE_LABELS[source] || source;
  }

  getSourceIcon(source: GenerationSource | undefined): string {
    if (!source) return "📄";
    return GENERATION_SOURCE_ICONS[source] || "📄";
  }

  getSourceBadgeClass(source: GenerationSource | undefined): string {
    if (!source) return "";
    return getSourceBadgeClass(source);
  }

  getDatasetQuestionDisplayAnswer(dq: DatasetQuestion): string {
    if (dq.questionType !== "numerical") return "—";

    const text = (dq as any).numericalAnswerText;
    if (text !== null && text !== undefined && String(text).trim() !== "") {
      return String(text);
    }

    if (dq.numericalAnswer !== null && dq.numericalAnswer !== undefined) {
      return String(dq.numericalAnswer);
    }

    return "—";
  }

  getToleranceRange(dq: DatasetQuestion): string {
    if (dq.questionType !== "numerical" || !dq.isAnswered) return "";
    if (!dq.tolerance || dq.tolerance === 0) return "";

    const raw = (dq as any).rawAnswer ?? dq.numericalAnswer;
    if (raw === null || raw === undefined) return `±${dq.tolerance}`;

    const min = this.preciseSub(raw, dq.tolerance);
    const max = this.preciseAdd(raw, dq.tolerance);
    return `[${min} , ${max}]`;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // DatasetQuestion Inline Editing (single question)
  // ════════════════════════════════════════════════════════════════════════════

  startEditQuestion(dq: DatasetQuestion): void {
    if (this.isBulkAnswerMode) return; // Disallow manual individual editing when in bulk mode

    this.editingQuestion = {
      datasetQuestionId:  dq._id,
      questionId:         dq.questionId,
      questionType:       dq.questionType as "test" | "numerical",
      numericalAnswer:    (dq as any).rawAnswer ?? dq.numericalAnswer,
      numericalAnswerText: (dq as any).numericalAnswerText ?? null,
      selectedOption:     dq.selectedOption,
      tolerance:          dq.tolerance,
      precision:          dq.precision,
      answerFormat:       dq.answerFormat,
    };
  }

  cancelEditQuestion(): void {
    this.editingQuestion = null;
  }

  isEditingQuestion(dq: DatasetQuestion): boolean {
    return this.editingQuestion?.datasetQuestionId === dq._id;
  }

  saveEditQuestion(): void {
    if (!this.editingQuestion || !this.selectedDataset) return;

    this.isSavingQuestion = true;

    const data: UpdateDatasetQuestionInput = {};

    if (this.editingQuestion.questionType === "numerical") {
      if (
        this.editingQuestion.numericalAnswer !== null &&
        this.editingQuestion.numericalAnswer !== undefined
      ) {
        data.numericalAnswer = Number(this.editingQuestion.numericalAnswer);
      }
      data.tolerance    = this.editingQuestion.tolerance;
      data.precision    = this.editingQuestion.precision;
      data.answerFormat = this.editingQuestion.answerFormat;
    } else if (this.editingQuestion.questionType === "test") {
      data.selectedOption = this.editingQuestion.selectedOption;
    }

    this.testService
      .updateDatasetQuestion(
        this.selectedDataset._id,
        this.editingQuestion.datasetQuestionId,
        data
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          this.isSavingQuestion = false;
          if (response.success) {
            const updated: DatasetQuestion = response.data;
            const idx = this.datasetQuestions.findIndex(
              (q) => q._id === this.editingQuestion?.datasetQuestionId
            );
            if (idx !== -1) {
              this.datasetQuestions[idx] = updated;
            }
            this.editingQuestion = null;
            this.toast("پاسخ با موفقیت ذخیره شد", "success");

            if (this.selectedDataset) {
              this.loadDatasetStats(this.selectedDataset._id);
            }

            // ✅ FIX: Keep datasets list fully synchronized
            this.loadDatasets();
          } else {
            this.toast("خطا در ذخیره پاسخ", "error");
          }
        },
        error: (err) => {
          console.error("saveEditQuestion error:", err);
          this.isSavingQuestion = false;
          this.toast(err?.error?.message || "خطا در ذخیره پاسخ", "error");
        },
      });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // BULK ANSWER MODE (NEW — main UX fix)
  // ════════════════════════════════════════════════════════════════════════════

  startBulkAnswerMode(): void {
    if (this.isEditingDetail) return;

    this.isBulkAnswerMode = true;
    this.editingQuestion  = null;
    this.bulkAnswers.clear();
    this.currentBulkQuestionIndex = 0;

    // Initialize bulk answers state mapping
    this.datasetQuestions.forEach((dq) => {
      if (dq.questionType === "descriptive") return;

      this.bulkAnswers.set(dq._id, {
        datasetQuestionId: dq._id,
        questionId:        dq.questionId,
        questionType:      dq.questionType as "test" | "numerical",
        numericalAnswer:   (dq as any).rawAnswer ?? dq.numericalAnswer,
        selectedOption:    dq.selectedOption,
        tolerance:         dq.tolerance ?? 0,
        precision:         dq.precision,
        answerFormat:      dq.answerFormat ?? "decimal",
        isDirty:           false,
      });
    });

    // Jump immediately to the first unanswered item
    const firstUnansweredIdx = this.datasetQuestions.findIndex(
      (dq) => !dq.isAnswered && dq.questionType !== "descriptive"
    );
    if (firstUnansweredIdx !== -1) {
      this.currentBulkQuestionIndex = firstUnansweredIdx;
      setTimeout(() => this.scrollToQuestion(firstUnansweredIdx), 300);
    }
  }

  cancelBulkAnswerMode(): void {
    if (this.bulkDirtyCount > 0) {
      if (!confirm("تغییرات ذخیره‌نشده دارید. آیا مطمئنید؟")) return;
    }
    this.isBulkAnswerMode  = false;
    this.skipAutoEnterBulk = true;
    this.bulkAnswers.clear();
  }

  getBulkAnswer(dqId: string): BulkAnswer | undefined {
    return this.bulkAnswers.get(dqId);
  }

  setBulkSelectedOption(dqId: string, optionIndex: number): void {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return;
    ba.selectedOption = optionIndex;
    ba.isDirty = true;

    // Advance to next question automatically
    const currentIdx = this.datasetQuestions.findIndex((q) => q._id === dqId);
    if (currentIdx !== -1) {
      this.autoAdvanceToNext(currentIdx);
    }
  }

  setBulkNumericalAnswer(dqId: string, value: any): void {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return;
    ba.numericalAnswer = value !== "" && value !== null ? Number(value) : null;
    ba.isDirty = true;
  }

  setBulkTolerance(dqId: string, value: any): void {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return;
    ba.tolerance = Number(value) || 0;
    ba.isDirty = true;
  }

  setBulkPrecision(dqId: string, value: any): void {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return;
    ba.precision = value !== "" && value !== null ? Number(value) : null;
    ba.isDirty = true;
  }

  setBulkFormat(dqId: string, value: AnswerFormat): void {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return;
    ba.answerFormat = value;
    ba.isDirty = true;
  }

  isBulkQuestionAnswered(dqId: string): boolean {
    const ba = this.bulkAnswers.get(dqId);
    if (!ba) return false;
    if (ba.questionType === "test") {
      return ba.selectedOption !== null && ba.selectedOption !== undefined;
    }
    if (ba.questionType === "numerical") {
      return ba.numericalAnswer !== null && ba.numericalAnswer !== undefined;
    }
    return false;
  }

  get bulkAnsweredCount(): number {
    let count = 0;
    this.bulkAnswers.forEach((ba) => {
      if (this.isBulkQuestionAnswered(ba.datasetQuestionId)) count++;
    });
    return count;
  }

  get bulkTotalAnswerable(): number {
    return this.datasetQuestions.filter(
      (dq) => dq.questionType !== "descriptive"
    ).length;
  }

  get bulkDirtyCount(): number {
    let count = 0;
    this.bulkAnswers.forEach((ba) => {
      if (ba.isDirty) count++;
    });
    return count;
  }

  get bulkCompletionPercent(): number {
    const total = this.bulkTotalAnswerable;
    if (total === 0) return 0;
    return Math.round((this.bulkAnsweredCount / total) * 100);
  }

  private autoAdvanceToNext(currentIdx: number): void {
    for (let i = currentIdx + 1; i < this.datasetQuestions.length; i++) {
      const dq = this.datasetQuestions[i];
      if (dq.questionType === "descriptive") continue;
      if (!this.isBulkQuestionAnswered(dq._id)) {
        this.currentBulkQuestionIndex = i;
        setTimeout(() => this.scrollToQuestion(i), 200);
        return;
      }
    }
  }

  navigateBulkQuestion(direction: "prev" | "next"): void {
    const answerableIndices = this.datasetQuestions
      .map((dq, i) => (dq.questionType !== "descriptive" ? i : -1))
      .filter((i) => i !== -1);

    const currentPos = answerableIndices.indexOf(this.currentBulkQuestionIndex);
    let newPos: number;

    if (direction === "next") {
      newPos = Math.min(currentPos + 1, answerableIndices.length - 1);
    } else {
      newPos = Math.max(currentPos - 1, 0);
    }

    this.currentBulkQuestionIndex = answerableIndices[newPos];
    this.scrollToQuestion(this.currentBulkQuestionIndex);
  }

  private scrollToQuestion(index: number): void {
    setTimeout(() => {
      const element = document.querySelector(`[data-question-index="${index}"]`);
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  }

  /** Save all dirty bulk answers */
  saveBulkAnswers(): void {
    if (!this.selectedDataset) return;

    const dirtyAnswers: BulkAnswer[] = [];
    this.bulkAnswers.forEach((ba) => {
      if (ba.isDirty && this.isBulkQuestionAnswered(ba.datasetQuestionId)) {
        dirtyAnswers.push(ba);
      }
    });

    if (dirtyAnswers.length === 0) {
      this.toast("هیچ تغییری برای ذخیره وجود ندارد", "info");
      return;
    }

    this.isSavingBulkAnswers = true;
    this.bulkSaveProgress    = 0;
    this.bulkSaveTotal       = dirtyAnswers.length;

    let successCount = 0;
    let failCount    = 0;
    const datasetId  = this.selectedDataset._id;

    const saveNext = (index: number): void => {
      if (index >= dirtyAnswers.length) {
        this.isSavingBulkAnswers = false;
        this.bulkSaveProgress    = 0;

        if (failCount === 0) {
          this.toast(`✅ ${successCount} پاسخ با موفقیت ذخیره شد`, "success");
        } else {
          this.toast(
            `${successCount} پاسخ ذخیره شد — ${failCount} مورد خطا داشت`,
            failCount > successCount ? "error" : "warning"
          );
        }

        dirtyAnswers.forEach((ba) => {
          ba.isDirty = false;
        });

        // ✅ FIX #1: Clean bulk-mode flags to restore structural view actions
        this.isBulkAnswerMode = false;
        this.bulkAnswers.clear();

        // ✅ FIX #4: Force sequence loading bypass to block instant re-auto entry
        this.skipAutoEnterBulk = true;

        // Reload views and sync database modifications
        this.loadDatasetQuestions(datasetId);
        this.loadDatasetStats(datasetId);

        // ✅ FIX #3: Keep the datasets parent array fully updated in the background
        this.loadDatasets();
        return;
      }

      const ba = dirtyAnswers[index];
      this.bulkSaveProgress = index + 1;

      const data: UpdateDatasetQuestionInput = {};

      if (ba.questionType === "numerical") {
        if (ba.numericalAnswer !== null && ba.numericalAnswer !== undefined) {
          data.numericalAnswer = Number(ba.numericalAnswer);
        }
        data.tolerance    = ba.tolerance;
        data.precision    = ba.precision;
        data.answerFormat = ba.answerFormat;
      } else if (ba.questionType === "test") {
        data.selectedOption = ba.selectedOption;
      }

      this.testService
        .updateDatasetQuestion(datasetId, ba.datasetQuestionId, data)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (response: any) => {
            if (response.success) {
              successCount++;
              const idx = this.datasetQuestions.findIndex(
                (q) => q._id === ba.datasetQuestionId
              );
              if (idx !== -1 && response.data) {
                this.datasetQuestions[idx] = response.data;
              }
            } else {
              failCount++;
            }
            saveNext(index + 1);
          },
          error: () => {
            failCount++;
            saveNext(index + 1);
          },
        });
    };

    saveNext(0);
  }

  /** Get question options for test-type questions */
  getQuestionOptions(dq: DatasetQuestion): any[] {
    const bankQuestion = this.questions.find(
      (q) => String(q._id) === String(dq.questionId)
    );
    return bankQuestion?.options ?? [];
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Inline Detail Editing
  // ════════════════════════════════════════════════════════════════════════════

  startEditDetail(): void {
    if (!this.selectedDataset) return;
    if (this.isBulkAnswerMode) {
      this.toast("لطفاً ابتدا حالت پاسخ‌دهی را ببندید", "warning");
      return;
    }

    const ds = this.selectedDataset;
    const config = (ds as any).config ?? {
      version:                "standard" as DatasetVersion,
      defaultPrecision:       2,
      defaultTolerance:       0,
      defaultAnswerFormat:    "decimal" as AnswerFormat,
      defaultNumeralSystem:   "latin"   as NumeralSystem,
      generationInstructions: "",
    };

    this.detailEditForm = this.fb.group({
      title:                  [ds.title        || "", [Validators.required, Validators.minLength(2)]],
      description:            [ds.description  || ""],
      version:                [config.version              || "standard"],
      defaultPrecision:       [config.defaultPrecision     ?? 2, [Validators.min(0), Validators.max(15)]],
      defaultTolerance:       [config.defaultTolerance     ?? 0, [Validators.min(0)]],
      defaultAnswerFormat:    [config.defaultAnswerFormat  || "decimal"],
      defaultNumeralSystem:   [config.defaultNumeralSystem || "latin"],
      generationInstructions: [config.generationInstructions || ""],
    });

    this.detailPendingFiles  = [];
    this.detailRemovedFileIds = [];
    this.detailExistingFiles = ds.files ? [...ds.files] : [];
    this.isEditingDetail = true;
  }

  cancelEditDetail(): void {
    this.isEditingDetail     = false;
    this.detailPendingFiles  = [];
    this.detailExistingFiles = [];
    this.detailRemovedFileIds = [];
  }

  saveEditDetail(): void {
    if (!this.detailEditForm || this.detailEditForm.invalid || !this.selectedDataset) {
      this.detailEditForm?.markAllAsTouched();
      this.toast("لطفاً تمام فیلدهای الزامی را پر کنید", "warning");
      return;
    }

    this.isSavingDetail = true;
    const fv = this.detailEditForm.value;
    const existingFileIds = this.detailExistingFiles.map((f) => f._id!);
    const datasetId = this.selectedDataset._id;

    const updateInput: UpdateDatasetInput = {
      title:                  fv.title,
      description:            fv.description,
      version:                fv.version,
      defaultPrecision:       fv.defaultPrecision,
      defaultTolerance:       fv.defaultTolerance,
      defaultAnswerFormat:    fv.defaultAnswerFormat,
      defaultNumeralSystem:   fv.defaultNumeralSystem,
      generationInstructions: fv.generationInstructions,
    };

    this.testService
      .updateDatasetV2(
        this.testBankId,
        datasetId,
        updateInput,
        this.detailPendingFiles.length > 0 ? this.detailPendingFiles : undefined,
        existingFileIds
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, dataset }) => {
          this.isSavingDetail = false;
          if (!success) {
            this.toast("خطا در ویرایش دیتاست", "error");
            return;
          }

          this.toast("دیتاست با موفقیت ویرایش شد", "success");

          if (dataset) {
            const idx = this.datasets.findIndex((d) => d._id === datasetId);
            if (idx !== -1) this.datasets[idx] = dataset;
            this.selectedDataset = dataset;
          }

          this.isEditingDetail     = false;
          this.detailPendingFiles  = [];
          this.detailExistingFiles = [];
          this.detailRemovedFileIds = [];
          this.loadDatasets();
        },
        error: (err) => {
          this.isSavingDetail = false;
          this.toast(err?.error?.message || "خطا در ویرایش دیتاست", "error");
        },
      });
  }

  // Detail file management
  onDetailFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    for (let i = 0; i < input.files.length; i++) {
      const file = input.files[i];
      if (file.size > 50 * 1024 * 1024) {
        this.toast(`فایل "${file.name}" بزرگتر از 50 مگابایت است`, "warning");
        continue;
      }
      const isDuplicate = this.detailPendingFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!isDuplicate) this.detailPendingFiles.push(file);
    }
    input.value = "";
  }

  removeDetailPendingFile(index: number): void {
    this.detailPendingFiles.splice(index, 1);
  }

  removeDetailExistingFile(fileId: string): void {
    this.detailExistingFiles = this.detailExistingFiles.filter((f) => f._id !== fileId);
    this.detailRemovedFileIds.push(fileId);
  }

  get detailTotalFilesCount(): number {
    return this.detailExistingFiles.length + this.detailPendingFiles.length;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Dataset Form (Create ONLY)
  // ════════════════════════════════════════════════════════════════════════════

  openNewDatasetForm(): void {
    if (!this.questionsFullyLoaded) {
      this.toast("لطفاً منتظر بارگذاری سوالات باشید", "warning");
      return;
    }

    this.pendingFiles     = [];
    this.existingFiles    = [];
    this.removedFileIds   = [];

    this.datasetForm = this.fb.group({
      title:                  ["", [Validators.required, Validators.minLength(2)]],
      description:            [""],
      version:                ["standard"],
      defaultPrecision:       [2, [Validators.min(0), Validators.max(15)]],
      defaultTolerance:       [0, [Validators.min(0)]],
      defaultAnswerFormat:    ["decimal"],
      defaultNumeralSystem:   ["latin"],
      generationInstructions: [""],
    });

    this.viewMode = "form";
    this.scrollToForm();
  }

  cancelForm(): void {
    this.viewMode         = this.selectedDataset ? "detail" : "list";
    this.pendingFiles     = [];
    this.existingFiles    = [];
    this.removedFileIds   = [];
  }

  saveDatasetForm(): void {
    if (this.datasetForm.invalid) {
      this.datasetForm.markAllAsTouched();
      this.toast("لطفاً تمام فیلدهای الزامی را پر کنید", "warning");
      return;
    }

    this.isSaving = true;
    const fv = this.datasetForm.value;

    const createInput: CreateDatasetInput = {
      testBankId:             this.testBankId,
      title:                  fv.title,
      description:            fv.description,
      version:                fv.version,
      defaultPrecision:       fv.defaultPrecision,
      defaultTolerance:       fv.defaultTolerance,
      defaultAnswerFormat:    fv.defaultAnswerFormat,
      defaultNumeralSystem:   fv.defaultNumeralSystem,
      generationInstructions: fv.generationInstructions,
    };

    this.testService
      .createDatasetV2(
        this.testBankId,
        createInput,
        this.pendingFiles.length > 0 ? this.pendingFiles : undefined
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, dataset }) => {
          this.isSaving = false;
          if (!success) {
            this.toast("خطا در ایجاد دیتاست", "error");
            return;
          }
          this.toast("دیتاست با موفقیت ایجاد شد! اکنون پاسخ‌ها را وارد کنید.", "success");
          this.pendingFiles   = [];
          this.existingFiles  = [];
          this.removedFileIds = [];

          // ✅ FIX #3: Reload datasets list first to update info header counters correctly
          this.loadDatasets();

          // After creating, redirect directly to structural view mode
          if (dataset) {
            this.openDatasetDetail(dataset);
          } else {
            this.viewMode = "list";
          }
        },
        error: (err) => {
          this.isSaving = false;
          this.toast(err?.error?.message || "خطا در ایجاد دیتاست", "error");
        },
      });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Legacy Dataset Form
  // ════════════════════════════════════════════════════════════════════════════

  openLegacyForm(ds?: Dataset): void {
    if (!this.questionsFullyLoaded) {
      this.toast("لطفاً منتظر بارگذاری سوالات باشید", "warning");
      return;
    }

    this.expandedQIdx     = null;
    this.pendingFiles     = [];
    this.removedFileIds   = [];
    this.existingFiles    = ds?.files ? [...ds.files] : [];

    this.legacyForm  = this.buildLegacyForm(ds);
    this.showLegacyForm = true;
    this.viewMode    = "form";
    this.scrollToForm();
  }

  private buildLegacyForm(dataset?: Dataset): FormGroup {
    const form = this.fb.group({
      title:       [dataset?.title ?? "",       [Validators.required, Validators.minLength(2)]],
      description: [dataset?.description ?? ""],
      answers:     this.fb.array([]),
    });

    const answersArray = form.get("answers") as FormArray;

    this.answerableQuestions.forEach((question) => {
      const existingAnswer = dataset?.answers?.find(
        (a) => String(a.questionId) === String(question._id)
      );
      answersArray.push(this.buildAnswerGroup(question, existingAnswer));
    });

    return form;
  }

  private buildAnswerGroup(
    question: QuestionData,
    existing?: LegacyDatasetAnswer
  ): FormGroup {
    const questionId = String(question._id);

    if (question.questionType === "test") {
      return this.fb.group({
        questionId:     [questionId],
        questionText:   [question.questionText || ""],
        questionType:   ["test"],
        selectedOption: [
          existing?.selectedOption !== undefined && existing?.selectedOption !== null
            ? existing.selectedOption
            : null,
          Validators.required,
        ],
      });
    }

    const numericalAnswerValue =
      existing?.numericalAnswer !== undefined && existing?.numericalAnswer !== null
        ? String(existing.numericalAnswer)
        : "";

    return this.fb.group({
      questionId:      [questionId],
      questionText:    [question.questionText || ""],
      questionType:    ["numerical"],
      numericalAnswer: [numericalAnswerValue, Validators.required],
      tolerance:       [existing?.tolerance ?? 0, [Validators.min(0)]],
    });
  }

  get legacyAnswersArray(): FormArray {
    return this.legacyForm?.get("answers") as FormArray;
  }

  getLegacyAnswerCtrl(index: number, controlName: string): FormControl {
    return this.legacyAnswersArray.at(index).get(controlName) as FormControl;
  }

  getQuestionForAnswer(index: number): QuestionData {
    return this.answerableQuestions[index];
  }

  get legacyAnsweredCount(): number {
    if (!this.legacyForm) return 0;
    return this.legacyAnswersArray.controls.filter((ctrl) => {
      const type = ctrl.get("questionType")?.value;
      if (type === "test") {
        const val = ctrl.get("selectedOption")?.value;
        return val !== null && val !== undefined;
      }
      if (type === "numerical") {
        const value = ctrl.get("numericalAnswer")?.value;
        return value !== null && value !== undefined && value !== "" && !isNaN(Number(value));
      }
      return false;
    }).length;
  }

  isLegacyAnswerComplete(index: number): boolean {
    const ctrl = this.legacyAnswersArray.at(index);
    const type = ctrl.get("questionType")?.value;
    if (type === "test") {
      const val = ctrl.get("selectedOption")?.value;
      return val !== null && val !== undefined;
    }
    if (type === "numerical") {
      const value = ctrl.get("numericalAnswer")?.value;
      return value !== null && value !== undefined && value !== "" && !isNaN(Number(value));
    }
    return false;
  }

  selectOption(answerIndex: number, optionIndex: number): void {
    this.getLegacyAnswerCtrl(answerIndex, "selectedOption").setValue(optionIndex);
  }

  saveLegacyDataset(): void {
    if (this.legacyForm.invalid) {
      this.legacyForm.markAllAsTouched();
      this.toast("لطفاً تمام فیلدهای الزامی را پر کنید", "warning");
      return;
    }

    if (this.legacyAnsweredCount < this.answerableQuestions.length) {
      this.toast(
        `لطفاً به همه سوالات پاسخ دهید (${this.legacyAnsweredCount} از ${this.answerableQuestions.length})`,
        "warning"
      );
      return;
    }

    this.isSaving = true;
    const payload = this.legacyForm.value;
    const existingFileIds = this.existingFiles.map((f) => f._id!);

    const request$ = this.testService.createDataset(
      this.testBankId,
      payload,
      this.pendingFiles.length > 0 ? this.pendingFiles : undefined
    );

    request$.pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ success }) => {
        this.isSaving = false;
        if (!success) {
          this.toast("خطا در ذخیره دیتاست", "error");
          return;
        }
        this.toast("دیتاست با موفقیت ایجاد شد", "success");
        this.showLegacyForm   = false;
        this.viewMode         = "list";
        this.pendingFiles     = [];
        this.existingFiles    = [];
        this.removedFileIds   = [];
        this.loadDatasets();
      },
      error: (err) => {
        console.error("saveLegacyDataset error:", err);
        this.isSaving = false;
        this.toast(err?.error?.message || "خطا در ذخیره دیتاست", "error");
      },
    });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Dataset CRUD
  // ════════════════════════════════════════════════════════════════════════════

  confirmDelete(ds: Dataset): void {
    this.deleteTargetId    = ds._id ?? null;
    this.deleteTargetTitle = ds.title;
    this.showDeleteConfirm = true;
  }

  cancelDelete(): void {
    this.showDeleteConfirm = false;
    this.deleteTargetId    = null;
    this.deleteTargetTitle = "";
  }

  doDelete(): void {
    if (!this.deleteTargetId) return;

    const targetId = this.deleteTargetId;

    this.testService
      .deleteDataset(this.testBankId, targetId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success }) => {
          this.showDeleteConfirm = false;
          this.deleteTargetId   = null;
          if (!success) {
            this.toast("خطا در حذف دیتاست", "error");
            return;
          }
          this.toast("دیتاست حذف شد", "info");

          if (this.selectedDataset && this.selectedDataset._id === targetId) {
            this.closeDatasetDetail();
          }

          if (this.datasets.length === 1 && this.currentPage > 1) {
            this.currentPage--;
          }
          this.loadDatasets();
        },
        error: () => {
          this.showDeleteConfirm = false;
          this.toast("خطا در حذف دیتاست", "error");
        },
      });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // File management (for create form)
  // ════════════════════════════════════════════════════════════════════════════

  onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    for (let i = 0; i < input.files.length; i++) {
      const file = input.files[i];
      if (file.size > 50 * 1024 * 1024) {
        this.toast(`فایل "${file.name}" بزرگتر از 50 مگابایت است`, "warning");
        continue;
      }
      const isDuplicate = this.pendingFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!isDuplicate) this.pendingFiles.push(file);
    }
    input.value = "";
  }

  removePendingFile(index: number): void {
    this.pendingFiles.splice(index, 1);
  }

  removeExistingFile(fileId: string): void {
    this.existingFiles = this.existingFiles.filter((f) => f._id !== fileId);
    this.removedFileIds.push(fileId);
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  getFileIcon(mimeType: string): string {
    if (mimeType?.startsWith("image/"))   return "🖼️";
    if (mimeType === "application/pdf")   return "📄";
    if (mimeType?.includes("spreadsheet") || mimeType?.includes("excel")) return "📊";
    if (mimeType?.includes("document")   || mimeType?.includes("word"))   return "📝";
    if (mimeType?.startsWith("video/"))   return "🎥";
    if (mimeType?.startsWith("audio/"))   return "🎵";
    if (mimeType?.includes("zip") || mimeType?.includes("rar") || mimeType?.includes("archive")) return "📦";
    return "📎";
  }

  get totalFilesCount(): number {
    return this.existingFiles.length + this.pendingFiles.length;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Architecture detection
  // ════════════════════════════════════════════════════════════════════════════

  isNewArchitecture(ds: Dataset): boolean {
    return isNewDataset(ds);
  }

  isLegacyArchitecture(ds: Dataset): boolean {
    return isLegacyDataset(ds);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Navigation
  // ════════════════════════════════════════════════════════════════════════════

  goBack(): void {
    if (this.viewMode === "detail") { this.closeDatasetDetail(); return; }
    if (this.viewMode === "form")   { this.cancelForm();         return; }
    this.router.navigate(["/admin/testbanks"]);
  }

  toggleQuestion(index: number): void {
    this.expandedQIdx = this.expandedQIdx === index ? null : index;
  }

  private scrollToForm(): void {
    setTimeout(() => {
      document.querySelector(".dataset-form-panel")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 100);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Legacy answer display helpers
  // ════════════════════════════════════════════════════════════════════════════

  getDatasetAnswerDisplay(dataset: Dataset, question: QuestionData): string {
    if (isNewDataset(dataset)) return "—";

    const answer = dataset.answers?.find(
      (a) => String(a.questionId) === String(question._id)
    );
    if (!answer) return "—";

    if (question.questionType === "test") {
      const optionIndex = answer.selectedOption;
      if (
        optionIndex !== undefined &&
        optionIndex !== null &&
        question.options?.[optionIndex]
      ) {
        return this.getOptionLabel(optionIndex) + ") " + question.options[optionIndex].text;
      }
      return "—";
    }

    if (question.questionType === "numerical") {
      let result = String(answer.numericalAnswer ?? "—");
      if (question.unit) result += ` ${question.unit}`;
      if (answer.tolerance !== undefined && answer.tolerance > 0) {
        result += ` (±${answer.tolerance})`;
      }
      return result;
    }

    return "—";
  }

  getOptionLabel(index: number): string {
    return this.PERSIAN[index] ?? String(index + 1);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Export
  // ════════════════════════════════════════════════════════════════════════════

  exportDatasets(): void {
    if (this.datasets.length === 0 && this.totalItems === 0) {
      this.toast("هیچ دیتاستی برای خروجی وجود ندارد", "warning");
      return;
    }
    if (!this.questionsFullyLoaded) {
      this.toast("لطفاً منتظر بارگذاری سوالات باشید", "warning");
      return;
    }

    this.isExporting = true;

    if (this.totalItems > this.datasets.length) {
      this.fetchAllDatasetsForExport();
    } else {
      this.doExport(this.datasets);
    }
  }

  private fetchAllDatasetsForExport(): void {
    this.testService
      .getDatasets(this.testBankId, {
        page:       1,
        limit:      this.totalItems || 1000,
        sortBy:     this.datasetSortBy,
        sortOrder:  this.datasetSortOrder,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (response.success) {
            this.doExport(response.datasets);
          } else {
            this.isExporting = false;
            this.toast("خطا در دریافت دیتاست‌ها برای خروجی", "error");
          }
        },
        error: () => {
          this.isExporting = false;
          this.toast("خطا در دریافت دیتاست‌ها برای خروجی", "error");
        },
      });
  }

  private doExport(datasets: Dataset[]): void {
    try {
      this.excelService.exportDatasetsToExcel(
        this.testBankTitle,
        this.answerableQuestions,
        datasets
      );
      this.toast("فایل اکسل با موفقیت دانلود شد", "success");
    } catch (err) {
      console.error("export error:", err);
      this.toast("خطا در تولید فایل اکسل", "error");
    } finally {
      this.isExporting = false;
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Import
  // ════════════════════════════════════════════════════════════════════════════

  onImportFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    input.value = "";

    if (!this.questionsFullyLoaded) {
      this.toast("لطفاً منتظر بارگذاری سوالات باشید", "warning");
      return;
    }

    this.isImporting    = true;
    this.importErrors   = [];
    this.importWarnings = [];
    this.importPreview  = [];

    this.excelService
      .importDatasetsFromExcel(file, this.answerableQuestions)
      .then((result) => {
        this.isImporting    = false;
        this.importWarnings = result.warnings;
        this.importErrors   = result.errors;
        this.importPreview  = result.datasets.map((ds) => ({ ...ds, selected: true }));
        this.showImportModal = true;
      })
      .catch((err: Error) => {
        this.isImporting = false;
        this.toast(err.message || "خطا در پردازش فایل", "error");
      });
  }

  toggleImportSelect(index: number): void {
    this.importPreview[index].selected = !this.importPreview[index].selected;
  }

  selectAllImport(value: boolean): void {
    this.importPreview.forEach((ds) => (ds.selected = value));
  }

  get selectedImportCount(): number {
    return this.importPreview.filter((ds) => ds.selected).length;
  }

  cancelImport(): void {
    this.showImportModal = false;
    this.importPreview   = [];
    this.importErrors    = [];
    this.importWarnings  = [];
  }

  confirmImport(): void {
    const selected = this.importPreview.filter((ds) => ds.selected);
    if (selected.length === 0) {
      this.toast("حداقل یک دیتاست را انتخاب کنید", "warning");
      return;
    }

    this.isSavingImport = true;
    let successCount = 0;
    let failCount    = 0;

    const saveNext = (index: number): void => {
      if (index >= selected.length) {
        this.isSavingImport  = false;
        this.showImportModal = false;
        this.importPreview   = [];
        this.importWarnings  = [];
        this.importErrors    = [];
        this.toast(
          `${successCount} دیتاست با موفقیت وارد شد` +
            (failCount > 0 ? ` — ${failCount} مورد ناموفق` : "") +
            `\nاگر دیتاستی با 0/0 نمایش داده شد، صفحه را یک‌بار رفرش کنید.`,
          failCount > 0 ? "warning" : "success"
        );
        this.loadDatasets();
        return;
      }

      const ds = selected[index];
      this.testService
        .createDataset(this.testBankId, {
          title:       ds.title,
          description: ds.description,
          answers:     ds.answers,
        })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next:  ({ success }) => { if (success) successCount++; else failCount++; saveNext(index + 1); },
          error: ()            => { failCount++;                                    saveNext(index + 1); },
        });
    };

    saveNext(0);
  }

  getAnswerPreviewText(answer: any): string {
    const question = this.answerableQuestions.find(
      (q) => String(q._id) === String(answer.questionId)
    );
    if (!question) return "—";

    if (answer.questionType === "test") {
      const idx = answer.selectedOption;
      const opt = question.options?.[idx];
      return opt ? `${this.getOptionLabel(idx)}) ${opt.text}` : `گزینه ${idx + 1}`;
    }
    if (answer.questionType === "numerical") {
      return String(answer.numericalAnswer ?? "—") + (question.unit ? ` ${question.unit}` : "");
    }
    return "—";
  }

  getQuestionShortText(questionId: string): string {
    const q = this.answerableQuestions.find(
      (q) => String(q._id) === String(questionId)
    );
    if (!q) return questionId;
    const plain = this.stripHtml(q.questionText || "");
    return plain.length > 40 ? plain.substring(0, 40) + "…" : plain;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Toast
  // ════════════════════════════════════════════════════════════════════════════

  toast(message: string, type: NotificationType): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastMsg  = message;
    this.toastKind = type;
    this.showToast = true;
    this.toastTimer = setTimeout(() => (this.showToast = false), 3200);
  }

  dismissToast(): void {
    this.showToast = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  getToastEmoji(type: NotificationType): string {
    const map: Record<NotificationType, string> = {
      success: "✅", error: "❌", warning: "⚠️", info: "ℹ️",
    };
    return map[type];
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Date formatting
  // ════════════════════════════════════════════════════════════════════════════

  formatShamsiDate(dateInput: string | Date | undefined): string {
    if (!dateInput) return "—";
    try {
      const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleDateString("fa-IR");
    } catch { return "—"; }
  }

  formatShamsiDateTime(dateInput: string | Date | undefined): string {
    if (!dateInput) return "—";
    try {
      const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
      if (isNaN(d.getTime())) return "—";
      const date = d.toLocaleDateString("fa-IR");
      const pad  = (n: number) => n.toString().padStart(2, "0");
      const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      return `${date} - ${time}`;
    } catch { return "—"; }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Precise number helpers
  // ════════════════════════════════════════════════════════════════════════════

  private getDecimalPlaces(value: string | number | null | undefined): number {
    if (value === null || value === undefined || value === "") return 0;
    const str = String(value).trim();
    if (/e-/i.test(str)) {
      const [base, exp] = str.split(/e-/i);
      return (base.split(".")[1] || "").length + Number(exp);
    }
    return (str.split(".")[1] || "").length;
  }

  private formatPreciseNumber(value: number, decimals: number): string {
    return value
      .toFixed(decimals)
      .replace(/(\.\d*?[1-9])0+$/, "$1")
      .replace(/\.0+$/, "");
  }

  preciseAdd(
    a: string | number | null | undefined,
    b: string | number | null | undefined
  ): string {
    const x = Number(a);
    const y = Number(b);
    if (isNaN(x) || isNaN(y)) return "—";
    const decimals = Math.max(this.getDecimalPlaces(a), this.getDecimalPlaces(b));
    const factor   = Math.pow(10, decimals);
    const result   = (Math.round(x * factor) + Math.round(y * factor)) / factor;
    return this.formatPreciseNumber(result, decimals);
  }

  preciseSub(
    a: string | number | null | undefined,
    b: string | number | null | undefined
  ): string {
    const x = Number(a);
    const y = Number(b);
    if (isNaN(x) || isNaN(y)) return "—";
    const decimals = Math.max(this.getDecimalPlaces(a), this.getDecimalPlaces(b));
    const factor   = Math.pow(10, decimals);
    const result   = (Math.round(x * factor) - Math.round(y * factor)) / factor;
    return this.formatPreciseNumber(result, decimals);
  }

  getToleranceMin(answer: string | number, tolerance: string | number): string {
    return this.preciseSub(answer, tolerance);
  }

  getToleranceMax(answer: string | number, tolerance: string | number): string {
    return this.preciseAdd(answer, tolerance);
  }
}