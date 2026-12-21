// src/app/features/survey-admin/components/survey-builder/survey-builder.component.ts

import { Component, OnInit, ChangeDetectorRef, OnDestroy } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { FormBuilder, FormGroup, Validators } from "@angular/forms";
import { MatSnackBar } from "@angular/material/snack-bar";
import {
  SurveyAdminService,
  PaginationParams,
} from "../../../../services/survey-admin.service";
import { combineLatest, forkJoin, of, Subject } from "rxjs";
import { debounceTime, distinctUntilChanged, takeUntil } from "rxjs/operators";
import { faIR } from "date-fns/locale";
import { provideDateFnsAdapter } from "ngx-material-date-fns-adapter";
import { MAT_DATE_LOCALE } from "@angular/material/core";
import * as XLSX from "xlsx";

type NotificationType = "success" | "error" | "warning" | "info";

interface StepLabel {
  label: string;
  sub: () => string;
  disabled: boolean;
  icon: string;
}

interface HelpItem {
  icon: string;
  title: string;
  description: string;
  tips?: string[];
}

export interface PaginationState {
  page: number;
  limit: number;
  search: string;
  sortBy: string;
  sortDir: "asc" | "desc";
  total: number;
  pages: number;
  items: any[];
  isLoading: boolean;
  filters: Record<string, string>;
  filterOptions: Record<string, any>;
}

function createPaginationState(
  defaults: Partial<PaginationState> = {},
): PaginationState {
  return {
    page: 1,
    limit: 15,
    search: "",
    sortBy: "order",
    sortDir: "asc",
    total: 0,
    pages: 0,
    items: [],
    isLoading: false,
    filters: {},
    filterOptions: {},
    ...defaults,
  };
}

@Component({
  selector: "app-survey-builder",
  templateUrl: "./survey-builder.component.html",
  styleUrls: ["./survey-builder.component.scss"],
  providers: [
    provideDateFnsAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: faIR },
  ],
})
export class SurveyBuilderComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();

  private stageSearch$ = new Subject<string>();
  private demoSearch$ = new Subject<string>();
  private questionSearch$ = new Subject<string>();
  private mtmSearch$ = new Subject<string>();
  private participantSearchDebounce$ = new Subject<string>();

  isNew = true;
  isCreationFlow = true;

  templateId = "";
  isLoading = false;
  isSaving = false;
  activeTab = 0;

  template: any = null;
  form!: FormGroup;

  activeSubSection = 0;

  showQuestionDialog = false;
  editingQuestion: any = null;
  questionForm!: FormGroup;

  showMTMDialog = false;
  editingMTM: any = null;
  mtmForm!: FormGroup;

  showDemoDialog = false;
  editingDemo: any = null;
  demoForm!: FormGroup;

  showStageDialog = false;
  editingStage: any = null;
  stageForm!: FormGroup;

  showBulkImport = false;
  bulkJson = "";
  bulkType: "questions" | "mtm" = "questions";

  showOptionsDialog = false;
  editingOptionsFor: "demographic" | "mtm" | null = null;
  editingOptionsItem: any = null;
  editingOptionsList: { value: string; label: string }[] = [];

  showBulkPaste = false;
  bulkPasteText = "";

  showExcelImport = false;
  excelImportType:
    | "stages"
    | "demographics"
    | "questions"
    | "mtm"
    | "participants" = "questions";
  excelFile: File | null = null;
  isImporting = false;

  excelImportLabels: Record<
    string,
    { title: string; icon: string; color: string }
  > = {
    stages: { title: "مراحل", icon: "account_tree", color: "#6366f1" },
    demographics: { title: "اطلاعات فردی", icon: "badge", color: "#14b8a6" },
    questions: { title: "سؤالات", icon: "quiz", color: "#8b5cf6" },
    mtm: { title: "MTM", icon: "lightbulb", color: "#f59e0b" },
    participants: { title: "شرکت‌کنندگان", icon: "group", color: "#3b82f6" },
  };

  showBulkDemoImport = false;
  bulkDemoJson = "";

  showParticipantDialog = false;
  editingParticipant: any = null;
  participantForm!: FormGroup;

  showBulkParticipantImport = false;
  bulkParticipantJson = "";

  helpDismissed: Record<number, boolean> = {};

  musicFile: File | null = null;
  isUploadingMusic = false;

  // ══════════════════════════════════════════════════════════
  // ★ PAGINATION STATES
  // ══════════════════════════════════════════════════════════
  stagePg = createPaginationState({ sortBy: "order", limit: 15 });
  demoPg = createPaginationState({ sortBy: "order", limit: 15 });
  questionPg = createPaginationState({ sortBy: "order", limit: 15 });
  mtmPg = createPaginationState({ sortBy: "order", limit: 15 });
  participantPg = createPaginationState({
    sortBy: "addedAt",
    sortDir: "desc",
    limit: 15,
  });

  pageSizeOptions = [10, 15, 20, 30, 50, 100];

  responseTypes = [
    { value: "likert", label: "مقیاس لیکرت" },
    { value: "single_select", label: "تک انتخابی" },
    { value: "multi_select", label: "چند انتخابی" },
    { value: "text", label: "متنی" },
    { value: "number", label: "عددی" },
    { value: "rating", label: "امتیازدهی" },
  ];

  playerPositionOptions = [
    { value: "bottom-left", label: "پایین چپ", icon: "south_west" },
    { value: "bottom-right", label: "پایین راست", icon: "south_east" },
    { value: "top-left", label: "بالا چپ", icon: "north_west" },
    { value: "top-right", label: "بالا راست", icon: "north_east" },
  ];

  tab0Sections = [
    {
      key: "basic",
      label: "اطلاعات پایه",
      icon: "edit_note",
      color: "#6366f1",
      required: true,
    },
    {
      key: "status",
      label: "وضعیت و زمان‌بندی",
      icon: "toggle_on",
      color: "#10b981",
      required: false,
    },
    {
      key: "access",
      label: "نوع دسترسی",
      icon: "lock",
      color: "#3b82f6",
      required: false,
    },
    {
      key: "landing",
      label: "صفحه شروع",
      icon: "web",
      color: "#8b5cf6",
      required: false,
    },
    {
      key: "demo",
      label: "صفحه اطلاعات فردی",
      icon: "badge",
      color: "#14b8a6",
      required: false,
    },
    {
      key: "mtm",
      label: "تنظیمات MTM",
      icon: "psychology",
      color: "#f59e0b",
      required: false,
      condition: "hasMTM",
    },
    {
      key: "completion",
      label: "صفحه پایان",
      icon: "celebration",
      color: "#059669",
      required: false,
    },
    {
      key: "scale",
      label: "مقیاس پیش‌فرض",
      icon: "linear_scale",
      color: "#64748b",
      required: false,
    },
    {
      key: "music",
      label: "موسیقی پس‌زمینه",
      icon: "music_note",
      color: "#ec4899",
      required: false,
    },
  ];

  tabHelp: Record<number, HelpItem> = {
    0: {
      icon: "tune",
      title: "تنظیمات اصلی پرسشنامه",
      description:
        "در این بخش مشخصات پایه پرسشنامه را تنظیم کنید. فقط عنوان و شناسه الزامی هستند.",
      tips: [
        "عنوان و شناسه (slug) را وارد کنید",
        "از منوی کناری برای دسترسی سریع استفاده کنید",
        "بقیه تنظیمات اختیاری هستند",
      ],
    },
    1: {
      icon: "account_tree",
      title: "مراحل سفر مشتری / کارمند",
      description: "مراحل، بخش‌های مختلف تجربه را مشخص می‌کنند.",
      tips: [
        "هر مرحله یک کلید یکتا و عنوان فارسی دارد",
        "ترتیب مراحل مهم است",
        "می‌توانید از ایمپورت فایل اکسل استفاده کنید",
      ],
    },
    2: {
      icon: "badge",
      title: "فیلدهای اطلاعات فردی (دموگرافیک)",
      description: "این فیلدها قبل از شروع سؤالات پرسیده می‌شوند.",
      tips: [
        "فیلدهای رایج: جنسیت، سن، واحد سازمانی",
        "پس از ایجاد، گزینه‌ها را تعریف کنید",
        "فیلدها را الزامی یا اختیاری تنظیم کنید",
      ],
    },
    3: {
      icon: "quiz",
      title: "سؤالات اصلی پرسشنامه",
      description: "سؤالات قلب پرسشنامه شما هستند.",
      tips: [
        "هر سؤال یک کد یکتا دارد",
        "نوع پاسخ را انتخاب کنید",
        "از ایمپورت اکسل یا JSON استفاده کنید",
      ],
    },
    4: {
      icon: "lightbulb",
      title: "سؤالات لحظات مهم (MTM)",
      description: "سؤالات MTM درباره لحظات کلیدی می‌پرسند.",
      tips: [
        "هر سؤال MTM شامل گزینه‌ها و سنجش تأثیر است",
        "گزینه‌ها را پس از ایجاد مدیریت کنید",
        "گزینه «تجربه نکرده‌ام» فعال کنید",
      ],
    },
    5: {
      icon: "group",
      title: "مدیریت شرکت‌کنندگان",
      description: "اگر پرسشنامه محدود است، فقط افراد ثبت‌شده پاسخ می‌دهند.",
      tips: [
        "شناسایی با شماره تلفن و کد ملی/پرسنلی",
        "از ایمپورت اکسل استفاده کنید",
        "وضعیت پاسخ‌دهی قابل مشاهده است",
      ],
    },
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private fb: FormBuilder,
    private adminService: SurveyAdminService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.initForm();
    this.initSubForms();
    this.setupSearchDebounce();

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([params, queryParams]) => {
        const id = params.get("id");
        const tabParam = queryParams.get("tab");
        const modeParam = queryParams.get("mode");

        const tab = tabParam !== null ? Number(tabParam) : 0;
        this.activeTab = !isNaN(tab) ? Math.max(0, Math.min(5, tab)) : 0;
        this.isCreationFlow = modeParam === "create";

        if (id) {
          this.isNew = false;
          this.templateId = id;
          this.loadTemplate();
        } else {
          this.isNew = true;
          this.templateId = "";
          this.template = null;
          this.isCreationFlow = true;
          this.activeTab = 0;
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    document.body.style.overflow = "";
  }

  // ══════════════════════════════════════════════════════════
  // ★ UI GETTERS & TRACKERS
  // ══════════════════════════════════════════════════════════
  get pageTitle(): string {
    if (this.isNew || this.isCreationFlow) {
      return this.template?.title
        ? `ساخت پرسشنامه: ${this.template.title}`
        : "ساخت پرسشنامه جدید";
    }
    return `ویرایش: ${this.template?.title || ""}`;
  }

  get pageModeLabel(): string {
    return this.isNew || this.isCreationFlow ? "جدید" : "ویرایش";
  }

  get saveButtonLabel(): string {
    if (this.isSaving) return "در حال ذخیره...";
    if (this.isNew) return "ایجاد و ادامه";
    if (this.isCreationFlow) return "ذخیره و ادامه";
    return "ذخیره تغییرات";
  }

  get saveButtonIcon(): string {
    return this.isNew || this.isCreationFlow ? "rocket_launch" : "save";
  }

  get stepLabels(): StepLabel[] {
    return [
      {
        label: "تنظیمات اصلی",
        icon: "tune",
        sub: () => "مشخصات پایه",
        disabled: false,
      },
      {
        label: "مراحل سفر",
        icon: "account_tree",
        sub: () => `${this.template?.stages?.length || 0} مرحله`,
        disabled: this.isNew,
      },
      {
        label: "اطلاعات فردی",
        icon: "badge",
        sub: () => `${this.template?.demographics?.length || 0} فیلد`,
        disabled: this.isNew,
      },
      {
        label: "سؤالات",
        icon: "quiz",
        sub: () => `${this.template?.questions?.length || 0} سؤال`,
        disabled: this.isNew,
      },
      {
        label: "MTM",
        icon: "lightbulb",
        sub: () => `${this.template?.mtmQuestions?.length || 0} سؤال`,
        disabled: this.isNew || !this.form?.get("hasMTM")?.value,
      },
      {
        label: "شرکت‌کنندگان",
        icon: "group",
        sub: () =>
          this.form?.get("accessMode")?.value === "restricted"
            ? `${this.participantCount} نفر`
            : "عمومی",
        disabled: this.isNew,
      },
    ];
  }

  isStepDone(step: number): boolean {
    switch (step) {
      case 0:
        return !!(
          this.form?.get("title")?.valid && this.form?.get("slug")?.valid
        );
      case 1:
        return (this.template?.stages?.length || 0) > 0;
      case 2:
        return (this.template?.demographics?.length || 0) > 0;
      case 3:
        return (this.template?.questions?.length || 0) > 0;
      case 4:
        return (this.template?.mtmQuestions?.length || 0) > 0;
      case 5:
        return (
          this.form?.get("accessMode")?.value === "restricted" &&
          this.participantCount > 0
        );
      default:
        return false;
    }
  }

  trackByIndex(i: number): number {
    return i;
  }

  trackById(_: number, item: any): string {
    return item?._id || item?.key || item?.code || _;
  }

  get isRestricted(): boolean {
    return this.form?.get("accessMode")?.value === "restricted";
  }

  get participantCount(): number {
    return (this.template?.participants || []).filter(
      (p: any) => p.isActive !== false,
    ).length;
  }

  get respondedCount(): number {
    return this.participantStats.responded || 0;
  }

  get participantStats(): {
    total: number;
    responded: number;
    completed: number;
    notResponded: number;
    participationRate: number;
  } {
    return (
      (this.participantPg.filterOptions["stats"] as any) || {
        total: 0,
        responded: 0,
        completed: 0,
        notResponded: 0,
        participationRate: 0,
      }
    );
  }

  get visibleTab0Sections(): any[] {
    return this.tab0Sections.filter((s) => {
      if (s.condition === "hasMTM") return this.form?.get("hasMTM")?.value;
      return true;
    });
  }

  scrollToSection(key: string): void {
    this.activeSubSection = this.visibleTab0Sections.findIndex(
      (s) => s.key === key,
    );
    setTimeout(() => {
      const el = document.getElementById("section-" + key);
      if (el) {
        const topBar = document.querySelector(".top-bar") as HTMLElement;
        const topBarHeight = topBar ? topBar.offsetHeight : 0;
        const offset = topBarHeight + 24;
        const elementPosition =
          el.getBoundingClientRect().top + window.pageYOffset;
        window.scrollTo({
          top: elementPosition - offset,
          behavior: "smooth",
        });
      }
    }, 50);
  }

  dismissHelp(tabIndex: number): void {
    this.helpDismissed[tabIndex] = true;
  }

  isHelpVisible(tabIndex: number): boolean {
    return !this.helpDismissed[tabIndex] && !!this.tabHelp[tabIndex];
  }

  // ══════════════════════════════════════════════════════════
  // ★ SEARCH DEBOUNCE
  // ══════════════════════════════════════════════════════════
  private setupSearchDebounce(): void {
    this.stageSearch$
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((search) => {
        this.stagePg.search = search;
        this.stagePg.page = 1;
        this.loadStagesPaginated();
      });

    this.demoSearch$
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((search) => {
        this.demoPg.search = search;
        this.demoPg.page = 1;
        this.loadDemographicsPaginated();
      });

    this.questionSearch$
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((search) => {
        this.questionPg.search = search;
        this.questionPg.page = 1;
        this.loadQuestionsPaginated();
      });

    this.mtmSearch$
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((search) => {
        this.mtmPg.search = search;
        this.mtmPg.page = 1;
        this.loadMTMPaginated();
      });

    this.participantSearchDebounce$
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((search) => {
        this.participantPg.search = search;
        this.participantPg.page = 1;
        this.loadParticipantsPaginated();
      });
  }

  // ══════════════════════════════════════════════════════════
  // ★ PAGINATED LOADERS
  // ══════════════════════════════════════════════════════════
  loadStagesPaginated(): void {
    if (!this.templateId) return;
    this.stagePg.isLoading = true;
    const params: PaginationParams = {
      page: this.stagePg.page,
      limit: this.stagePg.limit,
      search: this.stagePg.search,
      sortBy: this.stagePg.sortBy,
      sortDir: this.stagePg.sortDir,
    };

    this.adminService
      .listStagesPaginated(this.templateId, params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.stagePg.items = res.items || [];
          this.stagePg.total = res.total || 0;
          this.stagePg.pages = res.pages || 0;
          this.stagePg.page = res.page || 1;
          this.stagePg.isLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.stagePg.isLoading = false;
          this.notify("خطا در بارگذاری مراحل", "error");
        },
      });
  }

  loadDemographicsPaginated(): void {
    if (!this.templateId) return;
    this.demoPg.isLoading = true;
    const params: PaginationParams = {
      page: this.demoPg.page,
      limit: this.demoPg.limit,
      search: this.demoPg.search,
      sortBy: this.demoPg.sortBy,
      sortDir: this.demoPg.sortDir,
      section: this.demoPg.filters["section"] || "",
    };

    this.adminService
      .listDemographicsPaginated(this.templateId, params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.demoPg.items = res.items || [];
          this.demoPg.total = res.total || 0;
          this.demoPg.pages = res.pages || 0;
          this.demoPg.page = res.page || 1;
          this.demoPg.filterOptions["sections"] = res.sections || [];
          this.demoPg.isLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.demoPg.isLoading = false;
          this.notify("خطا در بارگذاری فیلدها", "error");
        },
      });
  }

  loadQuestionsPaginated(): void {
    if (!this.templateId) return;
    this.questionPg.isLoading = true;
    const params: PaginationParams = {
      page: this.questionPg.page,
      limit: this.questionPg.limit,
      search: this.questionPg.search,
      sortBy: this.questionPg.sortBy,
      sortDir: this.questionPg.sortDir,
      stageKey: this.questionPg.filters["stageKey"] || "",
      responseType: this.questionPg.filters["responseType"] || "",
    };

    this.adminService
      .listQuestionsPaginated(this.templateId, params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.questionPg.items = res.items || [];
          this.questionPg.total = res.total || 0;
          this.questionPg.pages = res.pages || 0;
          this.questionPg.page = res.page || 1;
          this.questionPg.filterOptions["stages"] = res.stages || [];
          this.questionPg.filterOptions["responseTypes"] =
            res.responseTypes || [];
          this.questionPg.isLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.questionPg.isLoading = false;
          this.notify("خطا در بارگذاری سؤالات", "error");
        },
      });
  }

  loadMTMPaginated(): void {
    if (!this.templateId) return;
    this.mtmPg.isLoading = true;
    const params: PaginationParams = {
      page: this.mtmPg.page,
      limit: this.mtmPg.limit,
      search: this.mtmPg.search,
      sortBy: this.mtmPg.sortBy,
      sortDir: this.mtmPg.sortDir,
      stage: this.mtmPg.filters["stage"] || "",
    };

    this.adminService
      .listMTMPaginated(this.templateId, params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.mtmPg.items = res.items || [];
          this.mtmPg.total = res.total || 0;
          this.mtmPg.pages = res.pages || 0;
          this.mtmPg.page = res.page || 1;
          this.mtmPg.filterOptions["stages"] = res.stages || [];
          this.mtmPg.isLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.mtmPg.isLoading = false;
          this.notify("خطا در بارگذاری MTM", "error");
        },
      });
  }

  loadParticipantsPaginated(): void {
    if (!this.templateId) return;
    this.participantPg.isLoading = true;

    const params: PaginationParams = {
      page: this.participantPg.page,
      limit: this.participantPg.limit,
      search: this.participantPg.search,
      sortBy: this.participantPg.sortBy,
      sortDir: this.participantPg.sortDir,
      status: this.participantPg.filters["responseStatus"] || "",
    };

    this.adminService
      .listParticipantsPaginated(this.templateId, params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.participantPg.items = res.items || [];
          this.participantPg.total = res.total || 0;
          this.participantPg.pages = res.pages || 0;
          this.participantPg.page = res.page || 1;

          // ★ نگاشت صحیح و بدون خطای آمار شرکت‌کنندگان
          const s = res.stats || {};
          this.participantPg.filterOptions["stats"] = {
            total: s.totalAll ?? s.total ?? 0,
            responded: s.respondedCount ?? s.responded ?? 0,
            completed: s.completedCount ?? s.completed ?? 0,
            notResponded: s.notRespondedCount ?? s.notResponded ?? 0,
            participationRate: s.participationRate ?? 0,
          };

          this.participantPg.isLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.participantPg.isLoading = false;
          this.notify("خطا در بارگذاری شرکت‌کنندگان", "error");
        },
      });
  }
  // ══════════════════════════════════════════════════════════
  // ★ PAGINATION CONTROLS & HELPERS
  // ══════════════════════════════════════════════════════════
  onSearchChange(type: string, value: string): void {
    switch (type) {
      case "stages":
        this.stageSearch$.next(value);
        break;
      case "demographics":
        this.demoSearch$.next(value);
        break;
      case "questions":
        this.questionSearch$.next(value);
        break;
      case "mtm":
        this.mtmSearch$.next(value);
        break;
      case "participants":
        this.participantSearchDebounce$.next(value);
        break;
    }
  }

  clearSearch(type: string): void {
    switch (type) {
      case "stages":
        this.stagePg.search = "";
        this.stageSearch$.next("");
        break;
      case "demographics":
        this.demoPg.search = "";
        this.demoSearch$.next("");
        break;
      case "questions":
        this.questionPg.search = "";
        this.questionSearch$.next("");
        break;
      case "mtm":
        this.mtmPg.search = "";
        this.mtmSearch$.next("");
        break;
      case "participants":
        this.participantPg.search = "";
        this.participantSearchDebounce$.next("");
        break;
    }
  }

  goToPage(pg: PaginationState, page: number, loaderFn: () => void): void {
    if (page < 1 || page > pg.pages || page === pg.page) return;
    pg.page = page;
    loaderFn();
  }

  changePageSize(
    pg: PaginationState,
    size: number,
    loaderFn: () => void,
  ): void {
    pg.limit = size;
    pg.page = 1;
    loaderFn();
  }

  toggleSort(pg: PaginationState, field: string, loaderFn: () => void): void {
    if (pg.sortBy === field) {
      pg.sortDir = pg.sortDir === "asc" ? "desc" : "asc";
    } else {
      pg.sortBy = field;
      pg.sortDir = "asc";
    }
    pg.page = 1;
    loaderFn();
  }

  setFilter(
    pg: PaginationState,
    key: string,
    value: string,
    loaderFn: () => void,
  ): void {
    pg.filters[key] = value;
    pg.page = 1;
    loaderFn();
  }

  clearAllFilters(pg: PaginationState, loaderFn: () => void): void {
    pg.search = "";
    pg.filters = {};
    pg.page = 1;
    loaderFn();
  }

  hasActiveFilters(pg: PaginationState): boolean {
    return (
      !!pg.search.trim() || Object.values(pg.filters).some((v) => !!v?.trim())
    );
  }

  getPageNumbers(pg: PaginationState): number[] {
    const pages: number[] = [];
    const total = pg.pages;
    const current = pg.page;

    if (total <= 7) {
      for (let i = 1; i <= total; i++) pages.push(i);
    } else {
      pages.push(1);
      if (current > 3) pages.push(-1);
      const start = Math.max(2, current - 1);
      const end = Math.min(total - 1, current + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (current < total - 2) pages.push(-1);
      pages.push(total);
    }
    return pages;
  }

  getRangeText(pg: PaginationState): string {
    if (pg.total === 0) return "بدون نتیجه";
    const start = (pg.page - 1) * pg.limit + 1;
    const end = Math.min(pg.page * pg.limit, pg.total);
    return `${start} تا ${end} از ${pg.total}`;
  }

  getLoaderFn(loader: string): () => void {
    switch (loader) {
      case "stages":
        return this.loadStagesPaginated.bind(this);
      case "demographics":
        return this.loadDemographicsPaginated.bind(this);
      case "questions":
        return this.loadQuestionsPaginated.bind(this);
      case "mtm":
        return this.loadMTMPaginated.bind(this);
      case "participants":
        return this.loadParticipantsPaginated.bind(this);
      default:
        return () => {};
    }
  }

  getFilterOptions(pg: PaginationState, key: string): any[] {
    return (pg.filterOptions[key] as any[]) || [];
  }

  hasFilterOptions(
    pg: PaginationState,
    key: string,
    minCount: number = 1,
  ): boolean {
    const opts = this.getFilterOptions(pg, key);
    return opts.length > minCount;
  }

  highlightSearch(text: string, search?: string): string {
    if (!text) return "";
    const q = (search || "").trim();
    if (!q) return text;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(${escaped})`, "gi");
    return text.replace(regex, '<mark class="search-highlight">$1</mark>');
  }

  getResponseStatusLabel(status: string | null): string {
    const map: Record<string, string> = {
      completed: "تکمیل شده",
      in_progress: "در حال انجام",
      paused: "متوقف",
      not_started: "شروع نشده",
    };
    return status ? map[status] || status : "پاسخ نداده";
  }

  getResponseStatusClass(status: string | null): string {
    const map: Record<string, string> = {
      completed: "status-completed",
      in_progress: "status-progress",
      paused: "status-paused",
      not_started: "status-not-started",
    };
    return status ? map[status] || "" : "status-none";
  }

  // ══════════════════════════════════════════════════════════
  // ★ FORM INITIALIZATION
  // ══════════════════════════════════════════════════════════
  initForm(): void {
    this.form = this.fb.group({
      title: ["", Validators.required],
      slug: ["", Validators.required],
      organization: [""],
      description: [""],
      isActive: [false],
      isPublic: [true],
      startDate: [null],
      endDate: [null],
      startTime: [""],
      endTime: [""],
      estimatedMinutes: [30],
      hasMTM: [false],

      accessMode: ["public"],
      loginTitle: ["ورود به پرسشنامه"],
      loginSubtitle: ["لطفاً اطلاعات خود را وارد کنید"],
      loginPhoneLabel: ["شماره تلفن همراه"],
      loginNationalCodeLabel: ["کد ملی / کد پرسنلی"],
      loginButtonText: ["ورود و شروع پرسشنامه"],
      loginErrorMessage: ["اطلاعات وارد شده در لیست شرکت‌کنندگان یافت نشد"],

      landingTitle: [""],
      landingSubtitle: [""],
      landingIntro: [""],
      landingIcon: ["📊"],
      landingColor: ["#6366F1"],
      landingButton: ["شروع پرسشنامه"],
      landingPrivacy: [""],

      demoTitle: ["اطلاعات فردی و شغلی"],
      demoIntro: [""],
      demoButton: ["ادامه به سؤالات"],

      mtmIntroTitle: [""],
      mtmIntroText: [""],
      mtmIntroIcon: ["💡"],
      mtmIntroColor: ["#F59E0B"],
      mtmStartButton: ["شروع بخش لحظات مهم"],
      mtmTransitionTitle: [""],
      mtmTransitionText: [""],

      completionTitle: ["پرسشنامه تکمیل شد"],
      completionMessage: [""],
      completionSubmitBtn: ["ثبت نهایی پاسخ‌ها"],
      completionSaveBtn: ["ذخیره و ادامه در آینده"],
      completionSuccess: ["پاسخ‌های شما با موفقیت ثبت شد."],
      completionRedirectUrl: [""],
      completionRedirectSec: [5],

      hasNotExperienced: [true],
      notExperiencedLabel: ["تجربه نکرده‌ام"],
      notExperiencedValue: [0],
      notExperiencedColor: ["#94A3B8"],

      musicEnabled: [false],
      musicVolume: [0.3],
      musicLoop: [true],
      musicAutoPlay: [true],
      musicShowPlayer: [true],
      musicFadeIn: [2],
      musicPlayerPosition: ["bottom-left"],
    });
  }

  initSubForms(): void {
    this.stageForm = this.fb.group({
      key: ["", Validators.required],
      label: ["", Validators.required],
      icon: ["📌"],
      color: ["#6366F1"],
      order: [0],
      description: [""],
    });

    this.questionForm = this.fb.group({
      code: ["", Validators.required],
      text: ["", Validators.required],
      stageKey: ["", Validators.required],
      substage: [""],
      order: [0],
      responseType: ["likert"],
      required: [true],
      helpText: [""],
    });

    this.mtmForm = this.fb.group({
      code: ["", Validators.required],
      questionText: ["", Validators.required],
      stage: [""],
      substage: [""],
      topic: [""],
      order: [0],
      impactQuestion: [
        "این تجربه تا چه اندازه بر تجربه کلی شما تأثیر داشته است؟",
      ],
      notExperiencedLabel: ["تجربه نکرده‌ام"],
    });

    this.demoForm = this.fb.group({
      key: ["", Validators.required],
      label: ["", Validators.required],
      section: ["عمومی"],
      required: [true],
      order: [0],
    });

    this.participantForm = this.fb.group({
      fullName: ["", Validators.required],
      phoneNumber: ["", [Validators.required]],
      nationalCode: ["", [Validators.required]],
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ DATE / TIME HELPERS
  // ══════════════════════════════════════════════════════════
  private extractLocalDate(dateValue: any): string {
    if (!dateValue) return "";
    if (typeof dateValue === "string") {
      return dateValue.includes("T") ? dateValue.split("T")[0] : dateValue;
    }
    if (dateValue instanceof Date) {
      const y = dateValue.getFullYear();
      const m = dateValue.getMonth() + 1;
      const d = dateValue.getDate();
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  private formatTime(rawTime: string | Date | undefined | null): string {
    if (!rawTime) return "";
    if (typeof rawTime === "string" && /^\d{2}:\d{2}$/.test(rawTime)) {
      return rawTime;
    }
    const d = rawTime instanceof Date ? rawTime : new Date(rawTime as string);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private toLocalISOString(date: Date): string {
    const pad = (n: number) => n.toString().padStart(2, "0");
    const offset = -date.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const absOffset = Math.abs(offset);
    const offHours = Math.floor(absOffset / 60);
    const offMins = absOffset % 60;

    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
      `T${pad(date.getHours())}:${pad(date.getMinutes())}:00.000` +
      `${sign}${pad(offHours)}:${pad(offMins)}`
    );
  }

  private combineDateAndTime(dateValue: any, timeStr: string): string | null {
    if (!dateValue) return null;
    const dateOnly = this.extractLocalDate(dateValue);
    if (!dateOnly) return null;

    if (timeStr && typeof timeStr === "string" && timeStr.includes(":")) {
      const [hours, minutes] = timeStr.split(":").map(Number);
      const [year, month, day] = dateOnly.split("-").map(Number);
      const localDate = new Date(year, month - 1, day, hours, minutes, 0, 0);
      return this.toLocalISOString(localDate);
    }

    return dateOnly;
  }

  private extractDateAndTime(isoStr: string | Date | null | undefined): {
    date: Date | null;
    time: string;
  } {
    if (!isoStr) return { date: null, time: "" };

    const d = isoStr instanceof Date ? isoStr : new Date(isoStr as string);
    if (isNaN(d.getTime())) return { date: null, time: "" };

    return {
      date: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0),
      time: this.formatTime(d),
    };
  }

  // ══════════════════════════════════════════════════════════
  // ★ TEMPLATE LOAD & SAVE
  // ══════════════════════════════════════════════════════════
  loadTemplate(): void {
    if (!this.templateId) return;

    this.isLoading = true;
    this.adminService.getTemplate(this.templateId).subscribe({
      next: (res) => {
        this.template = res.template;
        this.patchForm(res.template);
        this.isLoading = false;
        this.cdr.detectChanges();

        this.refreshActiveTabData();
      },
      error: () => {
        this.isLoading = false;
        this.notify("خطا در بارگذاری", "error");
      },
    });
  }

  private refreshActiveTabData(): void {
    switch (this.activeTab) {
      case 1:
        this.loadStagesPaginated();
        break;
      case 2:
        this.loadDemographicsPaginated();
        break;
      case 3:
        this.loadQuestionsPaginated();
        break;
      case 4:
        this.loadMTMPaginated();
        break;
      case 5:
        if (this.isRestricted) this.loadParticipantsPaginated();
        break;
    }
  }

  onTabChange(tabIndex: number): void {
    this.activeTab = tabIndex;
    this.refreshActiveTabData();
  }

  patchForm(t: any): void {
    const startParsed = this.extractDateAndTime(t.startDate);
    const endParsed = this.extractDateAndTime(t.endDate);

    this.form.patchValue({
      title: t.title,
      slug: t.slug,
      organization: t.organization,
      description: t.description,
      isActive: t.isActive,
      isPublic: t.isPublic,

      startDate: startParsed.date,
      startTime: startParsed.time,
      endDate: endParsed.date,
      endTime: endParsed.time,

      estimatedMinutes: t.estimatedMinutes,
      hasMTM: t.hasMTM,

      accessMode: t.accessMode || "public",
      loginTitle: t.loginConfig?.title || "ورود به پرسشنامه",
      loginSubtitle:
        t.loginConfig?.subtitle || "لطفاً اطلاعات خود را وارد کنید",
      loginPhoneLabel: t.loginConfig?.phoneLabel || "شماره تلفن همراه",
      loginNationalCodeLabel:
        t.loginConfig?.nationalCodeLabel || "کد ملی / کد پرسنلی",
      loginButtonText: t.loginConfig?.buttonText || "ورود و شروع پرسشنامه",
      loginErrorMessage:
        t.loginConfig?.errorMessage ||
        "اطلاعات وارد شده در لیست شرکت‌کنندگان یافت نشد",

      landingTitle: t.landingConfig?.title,
      landingSubtitle: t.landingConfig?.subtitle,
      landingIntro: t.landingConfig?.introText,
      landingIcon: t.landingConfig?.heroIcon,
      landingColor: t.landingConfig?.heroColor,
      landingButton: t.landingConfig?.startButtonText,
      landingPrivacy: t.landingConfig?.privacyNote,

      demoTitle: t.demographicsConfig?.title,
      demoIntro: t.demographicsConfig?.introText,
      demoButton: t.demographicsConfig?.buttonText,

      mtmIntroTitle: t.mtmConfig?.introTitle,
      mtmIntroText: t.mtmConfig?.introText,
      mtmIntroIcon: t.mtmConfig?.introIcon,
      mtmIntroColor: t.mtmConfig?.introColor,
      mtmStartButton: t.mtmConfig?.startButtonText,
      mtmTransitionTitle: t.mtmConfig?.transitionTitle,
      mtmTransitionText: t.mtmConfig?.transitionText,

      completionTitle: t.completionConfig?.title,
      completionMessage: t.completionConfig?.message,
      completionSubmitBtn: t.completionConfig?.submitButtonText,
      completionSaveBtn: t.completionConfig?.saveForLaterText,
      completionSuccess: t.completionConfig?.successMessage,
      completionRedirectUrl: t.completionConfig?.redirectUrl,
      completionRedirectSec: t.completionConfig?.redirectSeconds,

      hasNotExperienced: t.hasNotExperienced,
      notExperiencedLabel: t.notExperiencedLabel,
      notExperiencedValue: t.notExperiencedValue,
      notExperiencedColor: t.notExperiencedColor,

      musicEnabled: t.musicConfig?.enabled || false,
      musicVolume: t.musicConfig?.volume ?? 0.3,
      musicLoop: t.musicConfig?.loop ?? true,
      musicAutoPlay: t.musicConfig?.autoPlay ?? true,
      musicShowPlayer: t.musicConfig?.showPlayer ?? true,
      musicFadeIn: t.musicConfig?.fadeInDuration ?? 2,
      musicPlayerPosition: t.musicConfig?.playerPosition || "bottom-left",
    });
  }

  buildPayload(): any {
    const f = this.form.getRawValue();

    const startDateISO = this.combineDateAndTime(f.startDate, f.startTime);
    const endDateISO = this.combineDateAndTime(f.endDate, f.endTime);

    return {
      title: f.title,
      slug: f.slug,
      organization: f.organization,
      description: f.description,
      isActive: f.isActive,
      isPublic: f.isPublic,
      startDate: startDateISO || null,
      endDate: endDateISO || null,
      estimatedMinutes: f.estimatedMinutes,
      hasMTM: f.hasMTM,
      hasNotExperienced: f.hasNotExperienced,
      notExperiencedLabel: f.notExperiencedLabel,
      notExperiencedValue: f.notExperiencedValue,
      notExperiencedColor: f.notExperiencedColor,

      accessMode: f.accessMode,
      loginConfig: {
        title: f.loginTitle,
        subtitle: f.loginSubtitle,
        phoneLabel: f.loginPhoneLabel,
        nationalCodeLabel: f.loginNationalCodeLabel,
        buttonText: f.loginButtonText,
        errorMessage: f.loginErrorMessage,
      },

      musicConfig: {
        enabled: f.musicEnabled,
        volume: f.musicVolume,
        loop: f.musicLoop,
        autoPlay: f.musicAutoPlay,
        showPlayer: f.musicShowPlayer,
        fadeInDuration: f.musicFadeIn,
        playerPosition: f.musicPlayerPosition,
        fileUrl: this.template?.musicConfig?.fileUrl || "",
        fileName: this.template?.musicConfig?.fileName || "",
        fileSize: this.template?.musicConfig?.fileSize || 0,
        gridfsFileId: this.template?.musicConfig?.gridfsFileId || null,
      },

      landingConfig: {
        title: f.landingTitle,
        subtitle: f.landingSubtitle,
        introText: f.landingIntro,
        heroIcon: f.landingIcon,
        heroColor: f.landingColor,
        startButtonText: f.landingButton,
        privacyNote: f.landingPrivacy,
      },

      demographicsConfig: {
        title: f.demoTitle,
        introText: f.demoIntro,
        buttonText: f.demoButton,
      },

      mtmConfig: {
        introTitle: f.mtmIntroTitle,
        introText: f.mtmIntroText,
        introIcon: f.mtmIntroIcon,
        introColor: f.mtmIntroColor,
        startButtonText: f.mtmStartButton,
        transitionTitle: f.mtmTransitionTitle,
        transitionText: f.mtmTransitionText,
      },

      completionConfig: {
        title: f.completionTitle,
        message: f.completionMessage,
        submitButtonText: f.completionSubmitBtn,
        saveForLaterText: f.completionSaveBtn,
        successMessage: f.completionSuccess,
        redirectUrl: f.completionRedirectUrl,
        redirectSeconds: f.completionRedirectSec,
      },
    };
  }

  save(nextTab?: number): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.notify("لطفاً فیلدهای الزامی را پر کنید", "warning");
      this.activeTab = 0;
      this.scrollToSection("basic");
      return;
    }

    const startDate = this.form.get("startDate")?.value;
    const endDate = this.form.get("endDate")?.value;

    if (startDate && endDate) {
      const s = startDate instanceof Date ? startDate : new Date(startDate);
      const e = endDate instanceof Date ? endDate : new Date(endDate);
      if (s > e) {
        this.notify("تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد", "warning");
        this.activeTab = 0;
        return;
      }
    }

    this.isSaving = true;
    const payload = this.buildPayload();
    const wasNew = this.isNew;

    const req = wasNew
      ? this.adminService.createTemplate(payload)
      : this.adminService.updateTemplate(this.templateId, payload);

    req.subscribe({
      next: (res) => {
        this.isSaving = false;
        this.notify(
          wasNew
            ? "پرسشنامه ایجاد شد — به مرحله بعد بروید"
            : "تغییرات ذخیره شد",
          "success",
        );

        if (wasNew && res.template?._id) {
          const targetTab = nextTab !== undefined ? nextTab : 1;
          this.router.navigate(["/admin/surveys/edit", res.template._id], {
            queryParams: { mode: "create", tab: targetTab },
            replaceUrl: true,
          });
          return;
        }

        if (nextTab !== undefined) {
          this.activeTab = nextTab;
        }

        this.loadTemplate();
      },
      error: (err) => {
        this.isSaving = false;
        this.notify(err.error?.message || "خطا در ذخیره", "error");
      },
    });
  }

  quickSave(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.notify("لطفاً فیلدهای الزامی را پر کنید", "warning");
      return;
    }

    this.isSaving = true;
    const payload = this.buildPayload();

    const req = this.isNew
      ? this.adminService.createTemplate(payload)
      : this.adminService.updateTemplate(this.templateId, payload);

    req.subscribe({
      next: (res) => {
        this.isSaving = false;
        this.notify("ذخیره شد", "success");

        if (this.isNew && res.template?._id) {
          this.router.navigate(["/admin/surveys/edit", res.template._id], {
            queryParams: { mode: "create", tab: 0 },
            replaceUrl: true,
          });
          return;
        }
        this.loadTemplate();
      },
      error: (err) => {
        this.isSaving = false;
        this.notify(err.error?.message || "خطا در ذخیره", "error");
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ MUSIC CRUD
  // ══════════════════════════════════════════════════════════
  onMusicFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const allowedExts = [
      ".mp3",
      ".wav",
      ".ogg",
      ".aac",
      ".m4a",
      ".webm",
      ".flac",
    ];
    const allowedMimes = [
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/wave",
      "audio/x-wav",
      "audio/ogg",
      "audio/aac",
      "audio/mp4",
      "audio/x-m4a",
      "audio/webm",
      "audio/flac",
    ];
    const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();

    if (!allowedMimes.includes(file.type) && !allowedExts.includes(ext)) {
      this.notify(
        "فرمت فایل پشتیبانی نمی‌شود. فرمت‌های مجاز: MP3, WAV, OGG, AAC, M4A, WebM, FLAC",
        "error",
      );
      input.value = "";
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      this.notify("حجم فایل بیش از ۵۰ مگابایت است", "error");
      input.value = "";
      return;
    }

    this.musicFile = file;
    this.uploadMusic();
    input.value = "";
  }

  uploadMusic(): void {
    if (!this.musicFile || !this.templateId) return;

    this.isUploadingMusic = true;
    this.cdr.detectChanges();

    this.adminService.uploadMusic(this.templateId, this.musicFile).subscribe({
      next: () => {
        this.isUploadingMusic = false;
        this.musicFile = null;
        this.notify("فایل موسیقی با موفقیت آپلود شد", "success");
        this.loadTemplate();
      },
      error: (err) => {
        this.isUploadingMusic = false;
        this.musicFile = null;
        const msg = err.error?.message || "خطا در آپلود فایل";
        this.notify(msg, "error");
        this.cdr.detectChanges();
      },
    });
  }

  deleteMusic(): void {
    if (!confirm("آیا از حذف فایل موسیقی مطمئنید؟")) return;

    this.adminService.deleteMusic(this.templateId).subscribe({
      next: () => {
        this.notify("فایل موسیقی حذف شد", "info");
        this.loadTemplate();
      },
      error: (err) =>
        this.notify(err.error?.message || "خطا در حذف فایل", "error"),
    });
  }

  get musicEnabled(): boolean {
    return this.template?.musicConfig?.enabled || false;
  }
  get musicFileName(): string {
    return this.template?.musicConfig?.fileName || "";
  }
  get musicFileSize(): number {
    return this.template?.musicConfig?.fileSize || 0;
  }
  get hasMusicFile(): boolean {
    return !!this.template?.musicConfig?.fileUrl;
  }

  formatFileSize(bytes: number): string {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  // ══════════════════════════════════════════════════════════
  // ★ STAGE CRUD
  // ══════════════════════════════════════════════════════════
  openStageDialog(stage?: any): void {
    this.editingStage = stage || null;
    if (stage) {
      this.stageForm.patchValue(stage);
    } else {
      this.stageForm.reset({
        icon: "📌",
        color: "#6366F1",
        order: this.stagePg.total + 1,
      });
    }
    this.showStageDialog = true;
  }

  saveStage(): void {
    if (this.stageForm.invalid) return;
    const data = this.stageForm.value;

    const req = this.editingStage
      ? this.adminService.updateStage(
          this.templateId,
          this.editingStage._id,
          data,
        )
      : this.adminService.addStage(this.templateId, data);

    req.subscribe({
      next: () => {
        this.showStageDialog = false;
        this.notify("مرحله ذخیره شد", "success");
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  deleteStage(stageId: string): void {
    if (!confirm("آیا از حذف این مرحله مطمئنید؟")) return;
    this.adminService.deleteStage(this.templateId, stageId).subscribe({
      next: () => {
        this.notify("مرحله حذف شد", "info");
        this.loadTemplate();
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ DEMOGRAPHIC CRUD
  // ══════════════════════════════════════════════════════════
  openDemoDialog(field?: any): void {
    this.editingDemo = field || null;
    if (field) {
      this.demoForm.patchValue(field);
    } else {
      this.demoForm.reset({
        section: "عمومی",
        required: true,
        order: this.demoPg.total + 1,
      });
    }
    this.showDemoDialog = true;
  }

  saveDemographic(): void {
    if (this.demoForm.invalid) return;
    const data = this.demoForm.value;
    data.options = this.editingDemo ? this.editingDemo.options || [] : [];

    const req = this.editingDemo
      ? this.adminService.updateDemographic(
          this.templateId,
          this.editingDemo._id,
          data,
        )
      : this.adminService.addDemographic(this.templateId, data);

    req.subscribe({
      next: () => {
        this.showDemoDialog = false;
        this.notify("فیلد ذخیره شد", "success");
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  deleteDemographic(fieldId: string): void {
    if (!confirm("آیا از حذف این فیلد مطمئنید؟")) return;
    this.adminService.deleteDemographic(this.templateId, fieldId).subscribe({
      next: () => {
        this.notify("فیلد حذف شد", "info");
        this.loadTemplate();
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ QUESTION CRUD
  // ══════════════════════════════════════════════════════════
  openQuestionDialog(question?: any): void {
    this.editingQuestion = question || null;
    if (question) {
      this.questionForm.patchValue(question);
    } else {
      this.questionForm.reset({
        responseType: "likert",
        required: true,
        order: this.questionPg.total + 1,
      });
    }
    this.showQuestionDialog = true;
  }

  saveQuestion(): void {
    if (this.questionForm.invalid) return;
    const data = this.questionForm.value;

    const req = this.editingQuestion
      ? this.adminService.updateQuestion(
          this.templateId,
          this.editingQuestion._id,
          data,
        )
      : this.adminService.addQuestion(this.templateId, data);

    req.subscribe({
      next: () => {
        this.showQuestionDialog = false;
        this.notify("سؤال ذخیره شد", "success");
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  deleteQuestion(qId: string): void {
    if (!confirm("آیا از حذف این سؤال مطمئنید؟")) return;
    this.adminService.deleteQuestion(this.templateId, qId).subscribe({
      next: () => {
        this.notify("سؤال حذف شد", "info");
        this.loadTemplate();
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ MTM CRUD
  // ══════════════════════════════════════════════════════════
  openMTMDialog(mtm?: any): void {
    this.editingMTM = mtm || null;
    if (mtm) {
      this.mtmForm.patchValue(mtm);
    } else {
      this.mtmForm.reset({
        order: this.mtmPg.total + 1,
        impactQuestion:
          "این تجربه تا چه اندازه بر تجربه کلی شما تأثیر داشته است؟",
        notExperiencedLabel: "تجربه نکرده‌ام",
      });
    }
    this.showMTMDialog = true;
  }

  saveMTM(): void {
    if (this.mtmForm.invalid) return;
    const data = this.mtmForm.value;

    if (this.editingMTM) {
      data.options = this.editingMTM.options || [];
      data.impactScale = this.editingMTM.impactScale || [];
    }

    const req = this.editingMTM
      ? this.adminService.updateMTM(this.templateId, this.editingMTM._id, data)
      : this.adminService.addMTM(this.templateId, data);

    req.subscribe({
      next: () => {
        this.showMTMDialog = false;
        this.notify("MTM ذخیره شد", "success");
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  deleteMTM(mtmId: string): void {
    if (!confirm("آیا از حذف این MTM مطمئنید؟")) return;
    this.adminService.deleteMTM(this.templateId, mtmId).subscribe({
      next: () => {
        this.notify("MTM حذف شد", "info");
        this.loadTemplate();
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // ★ PARTICIPANT CRUD
  // ══════════════════════════════════════════════════════════
  openParticipantDialog(participant?: any): void {
    this.editingParticipant = participant || null;
    if (participant) {
      this.participantForm.patchValue({
        fullName: participant.fullName,
        phoneNumber: participant.phoneNumber,
        nationalCode: participant.nationalCode,
      });
    } else {
      this.participantForm.reset();
    }
    this.showParticipantDialog = true;
  }

  saveParticipant(): void {
    if (this.participantForm.invalid) {
      this.participantForm.markAllAsTouched();
      return;
    }
    const data = this.participantForm.value;

    const req = this.editingParticipant
      ? this.adminService.updateParticipant(
          this.templateId,
          this.editingParticipant._id,
          data,
        )
      : this.adminService.addParticipant(this.templateId, data);

    req.subscribe({
      next: () => {
        this.showParticipantDialog = false;
        this.notify(
          this.editingParticipant
            ? "شرکت‌کننده بروزرسانی شد"
            : "شرکت‌کننده اضافه شد",
          "success",
        );
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  deleteParticipant(participantId: string): void {
    if (!confirm("آیا از حذف این شرکت‌کننده مطمئنید؟")) return;
    this.adminService
      .deleteParticipant(this.templateId, participantId)
      .subscribe({
        next: () => {
          this.notify("شرکت‌کننده حذف شد", "info");
          this.loadTemplate();
        },
        error: (err) => this.notify(err.error?.message || "خطا", "error"),
      });
  }

  openBulkParticipantImport(): void {
    this.bulkParticipantJson = "";
    this.showBulkParticipantImport = true;
  }

  executeBulkParticipantImport(): void {
    try {
      const raw = JSON.parse(this.bulkParticipantJson);
      let participants: any[] = [];

      if (Array.isArray(raw)) {
        participants = raw;
      } else if (Array.isArray(raw?.participants)) {
        participants = raw.participants;
      } else {
        this.notify("فرمت JSON پشتیبانی نمی‌شود — آرایه ارسال کنید", "error");
        return;
      }

      if (!participants.length) {
        this.notify("آرایه خالی است", "warning");
        return;
      }

      this.adminService
        .bulkImportParticipants(this.templateId, participants)
        .subscribe({
          next: (res) => {
            this.showBulkParticipantImport = false;
            this.notify(
              `${res.added} نفر اضافه شد` +
                `${res.skipped ? `، ${res.skipped} تکراری` : ""}` +
                `${res.invalid ? `، ${res.invalid} نامعتبر` : ""}`,
              "success",
            );
            this.loadTemplate();
          },
          error: (err) => this.notify(err.error?.message || "خطا", "error"),
        });
    } catch {
      this.notify("JSON نامعتبر است", "error");
    }
  }

  openParticipantExcelImport(): void {
    this.excelImportType = "participants";
    this.excelFile = null;
    this.showExcelImport = true;
  }

  // ══════════════════════════════════════════════════════════
  // ★ OPTIONS GRID EDITOR
  // ══════════════════════════════════════════════════════════
  openOptionsEditor(item: any, type: "demographic" | "mtm"): void {
    this.editingOptionsFor = type;
    this.editingOptionsItem = item;
    this.editingOptionsList = [...(item.options || [])].map((o) => ({
      value: o.value,
      label: o.label,
    }));
    this.showOptionsDialog = true;
  }

  addOption(): void {
    this.editingOptionsList.push({
      value: `opt_${this.editingOptionsList.length + 1}`,
      label: "",
    });
  }

  removeOption(idx: number): void {
    this.editingOptionsList.splice(idx, 1);
  }

  autoGenerateValue(idx: number): void {
    const label = this.editingOptionsList[idx].label;
    this.editingOptionsList[idx].value =
      label
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_\u0600-\u06FF]/g, "") || `opt_${idx + 1}`;
  }

  saveOptions(): void {
    const cleaned = this.editingOptionsList
      .filter((o) => o.label.trim())
      .map((o, i) => ({
        value: o.value || `opt_${i + 1}`,
        label: o.label.trim(),
        order: i,
      }));

    const req =
      this.editingOptionsFor === "demographic"
        ? this.adminService.updateDemographic(
            this.templateId,
            this.editingOptionsItem._id,
            { options: cleaned },
          )
        : this.adminService.updateMTM(
            this.templateId,
            this.editingOptionsItem._id,
            { options: cleaned },
          );

    req.subscribe({
      next: () => {
        this.showOptionsDialog = false;
        this.notify("گزینه‌ها ذخیره شد", "success");
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  openBulkPaste(): void {
    this.bulkPasteText = "";
    this.showBulkPaste = true;
  }

  applyBulkPaste(): void {
    const items = this.bulkPasteText
      .split(/[;؛\n]/)
      .map((s) => s.trim())
      .filter(Boolean);

    this.editingOptionsList = items.map((label, i) => ({
      value: `opt_${i + 1}`,
      label,
    }));

    this.showBulkPaste = false;
  }

  // ══════════════════════════════════════════════════════════
  // ★ BULK IMPORT & SPECIFICATION BUILDERS
  // ══════════════════════════════════════════════════════════
  openBulkImport(type: "questions" | "mtm"): void {
    this.bulkType = type;
    this.bulkJson = "";
    this.showBulkImport = true;
  }

  executeBulkImport(): void {
    try {
      const raw = JSON.parse(this.bulkJson);

      if (this.bulkType === "questions") {
        if (Array.isArray(raw)) {
          this._sendQuestions(raw);
          return;
        }
        if (Array.isArray(raw?.questions)) {
          this._sendQuestions(raw.questions);
          return;
        }
        if (this._isBuilderSpec(raw)) {
          const stages = this._buildStagesFromSpec(raw);
          const questions = this._buildQuestionsFromSpec(raw);
          if (!questions.length) {
            this.notify("از این JSON هیچ سؤالی استخراج نشد", "warning");
            return;
          }
          this._ensureStagesExist(stages).subscribe({
            next: () => {
              this.adminService
                .bulkImportQuestions(this.templateId, questions)
                .subscribe({
                  next: (res) => {
                    this.showBulkImport = false;
                    this.notify(
                      `${res.count || questions.length} سؤال وارد شد`,
                      "success",
                    );
                    this.loadTemplate();
                  },
                  error: (err) =>
                    this.notify(err.error?.message || "خطا", "error"),
                });
            },
            error: (err) => this.notify(err.error?.message || "خطا", "error"),
          });
          return;
        }
        this.notify("فرمت JSON پشتیبانی نمی‌شود", "error");
        return;
      }

      if (this.bulkType === "mtm") {
        if (Array.isArray(raw)) {
          this._sendMTM(raw);
          return;
        }
        if (Array.isArray(raw?.mtmQuestions)) {
          this._sendMTM(raw.mtmQuestions);
          return;
        }
        if (this._isBuilderSpec(raw)) {
          const mtmQuestions = this._buildMTMFromSpec(raw);
          if (!mtmQuestions.length) {
            this.notify("از این JSON هیچ آیتم MTM استخراج نشد", "warning");
            return;
          }
          this._sendMTM(mtmQuestions);
          return;
        }
        this.notify("فرمت JSON پشتیبانی نمی‌شود", "error");
      }
    } catch {
      this.notify("JSON نامعتبر است — لطفاً فرمت را بررسی کنید", "error");
    }
  }

  private _isBuilderSpec(data: any): boolean {
    return (
      !!data?.questionnaire_builder?.sections &&
      Array.isArray(data.questionnaire_builder.sections)
    );
  }

  private _buildStagesFromSpec(data: any): any[] {
    const colors = [
      "#6366F1",
      "#10B981",
      "#F59E0B",
      "#8B5CF6",
      "#EF4444",
      "#06B6D4",
      "#EC4899",
      "#14B8A6",
      "#F97316",
      "#84CC16",
    ];
    return (data.questionnaire_builder.sections || []).map(
      (section: any, index: number) => ({
        key: section.id || `stage_${index + 1}`,
        label: section.title || `مرحله ${index + 1}`,
        icon: "📌",
        color: colors[index % colors.length],
        order: index + 1,
        description: "",
      }),
    );
  }

  private _buildQuestionsFromSpec(data: any): any[] {
    const sections = data.questionnaire_builder.sections || [];
    const existingCodes = new Set(
      (this.template?.questions || []).map((q: any) => q.code),
    );
    const questions: any[] = [];
    let order = (this.template?.questions?.length || 0) + 1;

    const makeUniqueCode = (base: string): string => {
      let code = base;
      let counter = 1;
      while (existingCodes.has(code)) {
        code = `${base}_${counter++}`;
      }
      existingCodes.add(code);
      return code;
    };

    sections.forEach((section: any, sectionIndex: number) => {
      const items: string[] = [
        ...(Array.isArray(section.features) ? section.features : []),
        ...(Array.isArray(section.types) ? section.types : []),
        ...(Array.isArray(section.settings) ? section.settings : []),
      ];

      items.forEach((item: string, itemIndex: number) => {
        const text = String(item || "").trim();
        if (!text) return;
        const prefix = String(section.id || `SEC${sectionIndex + 1}`)
          .toUpperCase()
          .slice(0, 8);
        const baseCode = `${prefix}-${String(itemIndex + 1).padStart(2, "00")}`;
        questions.push({
          code: makeUniqueCode(baseCode),
          text,
          stageKey: section.id || "",
          substage: section.title || "",
          order: order++,
          isActive: true,
          responseType: "likert",
          required: true,
          helpText: "",
        });
      });
    });

    return questions;
  }

  private _buildMTMFromSpec(data: any): any[] {
    const sections = data.questionnaire_builder.sections || [];
    const existingCodes = new Set(
      (this.template?.mtmQuestions || []).map((q: any) => q.code),
    );
    const mtmQuestions: any[] = [];
    let order = (this.template?.mtmQuestions?.length || 0) + 1;

    const makeUniqueCode = (base: string): string => {
      let code = base;
      let counter = 1;
      while (existingCodes.has(code)) {
        code = `${base}_${counter++}`;
      }
      existingCodes.add(code);
      return code;
    };

    sections.forEach((section: any, sectionIndex: number) => {
      const items: string[] = [
        ...(Array.isArray(section.features) ? section.features : []),
        ...(Array.isArray(section.types) ? section.types : []),
        ...(Array.isArray(section.settings) ? section.settings : []),
      ];

      items.forEach((item: string, itemIndex: number) => {
        const text = String(item || "").trim();
        if (!text) return;
        const prefix = String(section.id || `SEC${sectionIndex + 1}`)
          .toUpperCase()
          .slice(0, 8);
        const baseCode = `MTM-${prefix}-${String(itemIndex + 1).padStart(2, "00")}`;
        mtmQuestions.push({
          code: makeUniqueCode(baseCode),
          questionText: text,
          stage: section.title || section.id || "",
          substage: "",
          topic: section.title || "",
          order: order++,
          isActive: true,
          impactQuestion:
            "این تجربه تا چه اندازه بر تجربه کلی شما تأثیر داشته است؟",
          notExperiencedLabel: "تجربه نکرده‌ام",
          notExperiencedValue: "not_experienced",
          options: [],
          impactScale: [
            { value: 1, label: "بسیار کم" },
            { value: 2, label: "کم" },
            { value: 3, label: "متوسط" },
            { value: 4, label: "زیاد" },
            { value: 5, label: "بسیار زیاد" },
          ],
        });
      });
    });

    return mtmQuestions;
  }

  private _sendQuestions(questions: any[]): void {
    if (!questions.length) {
      this.notify("آرایه سؤالات خالی است", "warning");
      return;
    }
    this.adminService
      .bulkImportQuestions(this.templateId, questions)
      .subscribe({
        next: (res) => {
          this.showBulkImport = false;
          this.notify(
            `${res.count || questions.length} سؤال وارد شد`,
            "success",
          );
          this.loadTemplate();
        },
        error: (err) => this.notify(err.error?.message || "خطا", "error"),
      });
  }

  private _sendMTM(mtmQuestions: any[]): void {
    if (!mtmQuestions.length) {
      this.notify("آرایه MTM خالی است", "warning");
      return;
    }
    this.adminService.bulkImportMTM(this.templateId, mtmQuestions).subscribe({
      next: (res) => {
        this.showBulkImport = false;
        this.notify(
          `${res.count || mtmQuestions.length} مورد MTM وارد شد`,
          "success",
        );
        this.loadTemplate();
      },
      error: (err) => this.notify(err.error?.message || "خطا", "error"),
    });
  }

  private _ensureStagesExist(stages: any[]) {
    const existingKeys = new Set(
      (this.template?.stages || []).map((s: any) => s.key),
    );
    const missing = stages.filter((s) => s.key && !existingKeys.has(s.key));
    if (!missing.length) return of(null as any);
    return forkJoin(
      missing.map((stage) =>
        this.adminService.addStage(this.templateId, stage),
      ),
    );
  }

  openBulkDemoImport(): void {
    this.bulkDemoJson = "";
    this.showBulkDemoImport = true;
  }

  executeBulkDemoImport(): void {
    try {
      const raw = JSON.parse(this.bulkDemoJson);
      let demographics: any[] = [];

      if (Array.isArray(raw)) {
        demographics = raw;
      } else if (Array.isArray(raw?.demographics)) {
        demographics = raw.demographics;
      } else {
        this.notify("فرمت JSON پشتیبانی نمی‌شود — آرایه ارسال کنید", "error");
        return;
      }

      if (!demographics.length) {
        this.notify("آرایه خالی است", "warning");
        return;
      }

      this.adminService
        .bulkImportDemographics(this.templateId, demographics)
        .subscribe({
          next: (res) => {
            this.showBulkDemoImport = false;
            this.notify(
              `${res.count || demographics.length} فیلد وارد شد`,
              "success",
            );
            this.loadTemplate();
          },
          error: (err) => this.notify(err.error?.message || "خطا", "error"),
        });
    } catch {
      this.notify("JSON نامعتبر است", "error");
    }
  }

  // ══════════════════════════════════════════════════════════
  // ★ EXCEL & CSV PARSING & FILE HANDLERS
  // ══════════════════════════════════════════════════════════
  openExcelImport(type: "stages" | "demographics" | "questions" | "mtm"): void {
    this.excelImportType = type;
    this.excelFile = null;
    this.showExcelImport = true;
  }

  onExcelFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.excelFile = input.files[0];
    }
  }

  onFileDrop(event: DragEvent): void {
    event.preventDefault();
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      this.excelFile = files[0];
    }
  }

  downloadExcelTemplate(type: string): void {
    const templates: Record<
      string,
      { headers: string[]; sampleRows: any[][]; helpText: string[] }
    > = {
      stages: {
        headers: ["key", "label", "icon", "color", "order", "description"],
        helpText: [
          "کلید انگلیسی",
          "عنوان فارسی",
          "ایموجی",
          "کد رنگ HEX",
          "ترتیب",
          "توضیحات",
        ],
        sampleRows: [
          ["entry", "ورود و استخدام", "🚪", "#3B82F6", 1, "تجربه اول"],
        ],
      },
      demographics: {
        headers: [
          "key",
          "label",
          "section",
          "required",
          "order",
          "isActive",
          "options_json",
        ],
        helpText: [
          "کلید",
          "عنوان",
          "بخش",
          "الزامی",
          "ترتیب",
          "فعال",
          "گزینه‌ها JSON",
        ],
        sampleRows: [
          [
            "gender",
            "جنسیت",
            "مشخصات فردی",
            true,
            1,
            true,
            JSON.stringify([{ value: "male", label: "مرد" }]),
          ],
        ],
      },
      questions: {
        headers: [
          "code",
          "text",
          "stageKey",
          "substage",
          "order",
          "responseType",
          "required",
          "helpText",
        ],
        helpText: [
          "کد",
          "متن",
          "مرحله",
          "زیرمرحله",
          "ترتیب",
          "نوع",
          "الزامی",
          "راهنما",
        ],
        sampleRows: [
          ["Q001", "فرایند شفاف بود.", "entry", "جذب", 1, "likert", true, ""],
        ],
      },
      mtm: {
        headers: [
          "code",
          "questionText",
          "stage",
          "substage",
          "topic",
          "order",
          "impactQuestion",
          "notExperiencedLabel",
          "notExperiencedValue",
          "options_json",
          "impactScale_json",
        ],
        helpText: [
          "کد",
          "متن",
          "مرحله",
          "زیرمرحله",
          "موضوع",
          "ترتیب",
          "سؤال تأثیر",
          "برچسب",
          "مقدار",
          "گزینه‌ها",
          "مقیاس",
        ],
        sampleRows: [],
      },
      participants: {
        headers: ["fullName", "phoneNumber", "nationalCode"],
        helpText: ["نام کامل", "شماره موبایل", "کد ملی یا پرسنلی"],
        sampleRows: [["علی محمدی", "09121234567", "12345"]],
      },
    };

    const config = templates[type];
    if (!config) return;

    const dataSheet: any[][] = [config.headers, ...config.sampleRows];
    const ws = XLSX.utils.aoa_to_sheet(dataSheet);
    ws["!cols"] = config.headers.map(() => ({ wch: 25 }));

    const guideSheet: any[][] = [
      ["ستون", "توضیحات"],
      ...config.headers.map((h, i) => [h, config.helpText[i] || ""]),
    ];
    const wsGuide = XLSX.utils.aoa_to_sheet(guideSheet);
    wsGuide["!cols"] = [{ wch: 25 }, { wch: 60 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "داده‌ها");
    XLSX.utils.book_append_sheet(wb, wsGuide, "راهنما");

    XLSX.writeFile(wb, `template-${type}-${Date.now()}.xlsx`);
    this.notify("فایل قالب دانلود شد", "success");
  }

  importExcelFile(): void {
    if (!this.excelFile) {
      this.notify("فایلی انتخاب نشده", "warning");
      return;
    }

    this.isImporting = true;
    const reader = new FileReader();
    const fileName = this.excelFile.name.toLowerCase();
    const isExcel = fileName.endsWith(".xlsx") || fileName.endsWith(".xls");

    reader.onload = (e: any) => {
      try {
        let rows: string[][];

        if (isExcel) {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: "array" });
          const firstSheet = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheet];
          const jsonData: any[][] = XLSX.utils.sheet_to_json(worksheet, {
            header: 1,
            defval: "",
            raw: false,
          });
          rows = jsonData.map((row) => row.map((cell) => String(cell ?? "")));
        } else {
          const text = e.target.result as string;
          rows = this.parseCSV(text);
        }

        if (rows.length < 2) {
          this.notify("فایل خالی است یا فقط هدر دارد", "warning");
          this.isImporting = false;
          return;
        }

        const headers = rows[0].map((h: string) =>
          h.trim().replace(/^\uFEFF/, ""),
        );
        const dataRows = rows
          .slice(1)
          .filter((row) => row.some((cell) => cell && cell.trim()));

        if (!dataRows.length) {
          this.notify("هیچ ردیف داده‌ای در فایل نیست", "warning");
          this.isImporting = false;
          return;
        }

        switch (this.excelImportType) {
          case "stages":
            this._importStagesFromCSV(headers, dataRows);
            break;
          case "demographics":
            this._importDemographicsFromCSV(headers, dataRows);
            break;
          case "questions":
            this._importQuestionsFromCSV(headers, dataRows);
            break;
          case "mtm":
            this._importMTMFromCSV(headers, dataRows);
            break;
          case "participants":
            this._importParticipantsFromCSV(headers, dataRows);
            break;
        }
      } catch (err: any) {
        this.notify("خطا در خواندن فایل: " + (err.message || ""), "error");
        this.isImporting = false;
      }
    };

    if (isExcel) {
      reader.readAsArrayBuffer(this.excelFile);
    } else {
      reader.readAsText(this.excelFile, "utf-8");
    }
  }

  exportStagesToExcel(): void {
    if (!this.template?.stages?.length) {
      this.notify("هیچ مرحله‌ای برای خروجی وجود ندارد", "warning");
      return;
    }
    const headers = ["key", "label", "icon", "color", "order", "description"];
    const rows = this.template.stages.map((s: any) => [
      s.key,
      s.label,
      s.icon,
      s.color,
      s.order,
      s.description || "",
    ]);
    this._exportToExcel(headers, rows, "stages", "مراحل");
  }

  exportDemographicsToExcel(): void {
    if (!this.template?.demographics?.length) {
      this.notify("هیچ فیلدی برای خروجی وجود ندارد", "warning");
      return;
    }
    const headers = [
      "key",
      "label",
      "section",
      "required",
      "order",
      "isActive",
      "options_json",
    ];
    const rows = this.template.demographics.map((d: any) => [
      d.key,
      d.label,
      d.section,
      d.required,
      d.order,
      d.isActive,
      JSON.stringify(d.options || []),
    ]);
    this._exportToExcel(headers, rows, "demographics", "اطلاعات فردی");
  }

  exportQuestionsToExcel(): void {
    if (!this.template?.questions?.length) {
      this.notify("هیچ سؤالی برای خروجی وجود ندارد", "warning");
      return;
    }
    const headers = [
      "code",
      "text",
      "stageKey",
      "substage",
      "order",
      "responseType",
      "required",
      "helpText",
    ];
    const rows = this.template.questions.map((q: any) => [
      q.code,
      q.text,
      q.stageKey,
      q.substage || "",
      q.order,
      q.responseType,
      q.required,
      q.helpText || "",
    ]);
    this._exportToExcel(headers, rows, "questions", "سؤالات");
  }

  exportMTMToExcel(): void {
    if (!this.template?.mtmQuestions?.length) {
      this.notify("هیچ سؤال MTM برای خروجی وجود ندارد", "warning");
      return;
    }
    const headers = [
      "code",
      "questionText",
      "stage",
      "substage",
      "topic",
      "order",
      "impactQuestion",
      "notExperiencedLabel",
      "notExperiencedValue",
      "options_json",
      "impactScale_json",
    ];
    const rows = this.template.mtmQuestions.map((m: any) => [
      m.code,
      m.questionText,
      m.stage || "",
      m.substage || "",
      m.topic || "",
      m.order,
      m.impactQuestion || "",
      m.notExperiencedLabel || "",
      m.notExperiencedValue || "",
      JSON.stringify(m.options || []),
      JSON.stringify(m.impactScale || []),
    ]);
    this._exportToExcel(headers, rows, "mtm", "MTM");
  }

  exportParticipantsToExcel(): void {
    if (!this.participantPg.total) {
      this.notify("شرکت‌کننده‌ای برای خروجی وجود ندارد", "warning");
      return;
    }

    this.adminService
      .listParticipantsPaginated(this.templateId, { page: 1, limit: 100000 })
      .subscribe({
        next: (res: any) => {
          const headers = [
            "نام و نام خانوادگی",
            "شماره تلفن",
            "کد ملی / کد پرسنلی",
            "وضعیت پاسخ",
            "تاریخ افزوده شدن",
          ];
          const rows = (res.items || []).map((p: any) => [
            p.fullName,
            p.phoneNumber,
            p.nationalCode,
            p.hasResponded
              ? this.getResponseStatusLabel(p.responseStatus)
              : "پاسخ نداده",
            p.addedAt ? new Date(p.addedAt).toLocaleDateString("fa-IR") : "",
          ]);
          this._exportToExcel(headers, rows, "participants", "شرکت‌کنندگان");
        },
      });
  }

  private _exportToExcel(
    headers: string[],
    rows: any[][],
    type: string,
    label: string,
  ): void {
    const sheetData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws["!cols"] = headers.map(() => ({ wch: 25 }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, label);

    const templateSlug = this.template?.slug || "survey";
    XLSX.writeFile(wb, `${templateSlug}-${type}-${Date.now()}.xlsx`);
    this.notify(`${rows.length} ردیف ${label} خروجی گرفته شد`, "success");
  }

  private parseCSV(text: string): string[][] {
    const rows: string[][] = [];
    let current = "";
    let inQuotes = false;
    let row: string[] = [];

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const next = text[i + 1];

      if (inQuotes) {
        if (char === '"' && next === '"') {
          current += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          current += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ",") {
          row.push(current);
          current = "";
        } else if (char === "\n" || (char === "\r" && next === "\n")) {
          row.push(current);
          current = "";
          rows.push(row);
          row = [];
          if (char === "\r") i++;
        } else if (char === "\r") {
          row.push(current);
          current = "";
          rows.push(row);
          row = [];
        } else {
          current += char;
        }
      }
    }

    if (current || row.length > 0) {
      row.push(current);
      rows.push(row);
    }
    return rows;
  }

  private _importStagesFromCSV(headers: string[], rows: string[][]): void {
    const stages = rows
      .map((row) => ({
        key: this._getCol(headers, row, "key"),
        label: this._getCol(headers, row, "label"),
        icon: this._getCol(headers, row, "icon") || "📌",
        color: this._getCol(headers, row, "color") || "#6366F1",
        order: this._getNum(this._getCol(headers, row, "order"), 0),
        description: this._getCol(headers, row, "description"),
      }))
      .filter((s) => s.key && s.label);

    if (!stages.length) {
      this.notify("هیچ مرحله معتبری پیدا نشد", "warning");
      this.isImporting = false;
      return;
    }

    this._ensureStagesExist(stages).subscribe({
      next: () => {
        this.showExcelImport = false;
        this.isImporting = false;
        this.notify(`${stages.length} مرحله وارد شد`, "success");
        this.loadTemplate();
      },
      error: (err) => {
        this.isImporting = false;
        this.notify(err.error?.message || "خطا", "error");
      },
    });
  }

  private _importDemographicsFromCSV(
    headers: string[],
    rows: string[][],
  ): void {
    const demographics = rows
      .map((row) => ({
        key: this._getCol(headers, row, "key"),
        label: this._getCol(headers, row, "label"),
        section: this._getCol(headers, row, "section") || "عمومی",
        required: this._getBool(
          this._getCol(headers, row, "required") || "true",
        ),
        order: this._getNum(this._getCol(headers, row, "order"), 0),
        isActive: this._getBool(
          this._getCol(headers, row, "isActive") || "true",
        ),
        options:
          this._tryParseJSON(this._getCol(headers, row, "options_json")) || [],
      }))
      .filter((d) => d.key && d.label);

    if (!demographics.length) {
      this.notify("هیچ فیلد معتبری پیدا نشد", "warning");
      this.isImporting = false;
      return;
    }

    this.adminService
      .bulkImportDemographics(this.templateId, demographics)
      .subscribe({
        next: (res) => {
          this.showExcelImport = false;
          this.isImporting = false;
          this.notify(
            `${res.count || demographics.length} فیلد وارد شد`,
            "success",
          );
          this.loadTemplate();
        },
        error: (err) => {
          this.isImporting = false;
          this.notify(err.error?.message || "خطا", "error");
        },
      });
  }

  private _importQuestionsFromCSV(headers: string[], rows: string[][]): void {
    const questions = rows
      .map((row) => ({
        code: this._getCol(headers, row, "code"),
        text: this._getCol(headers, row, "text"),
        stageKey: this._getCol(headers, row, "stageKey"),
        substage: this._getCol(headers, row, "substage"),
        order: this._getNum(this._getCol(headers, row, "order"), 0),
        responseType: this._getCol(headers, row, "responseType") || "likert",
        required: this._getBool(
          this._getCol(headers, row, "required") || "true",
        ),
        helpText: this._getCol(headers, row, "helpText"),
        isActive: true,
      }))
      .filter((q) => q.code && q.text);

    if (!questions.length) {
      this.notify("هیچ سؤال معتبری پیدا نشد", "warning");
      this.isImporting = false;
      return;
    }

    this.adminService
      .bulkImportQuestions(this.templateId, questions)
      .subscribe({
        next: (res) => {
          this.showExcelImport = false;
          this.isImporting = false;
          this.notify(
            `${res.count || questions.length} سؤال وارد شد`,
            "success",
          );
          this.loadTemplate();
        },
        error: (err) => {
          this.isImporting = false;
          this.notify(err.error?.message || "خطا", "error");
        },
      });
  }

  private _importMTMFromCSV(headers: string[], rows: string[][]): void {
    const mtmQuestions = rows
      .map((row) => ({
        code: this._getCol(headers, row, "code"),
        questionText: this._getCol(headers, row, "questionText"),
        stage: this._getCol(headers, row, "stage"),
        substage: this._getCol(headers, row, "substage"),
        topic: this._getCol(headers, row, "topic"),
        order: this._getNum(this._getCol(headers, row, "order"), 0),
        impactQuestion:
          this._getCol(headers, row, "impactQuestion") ||
          "این تجربه تا چه اندازه بر تجربه کلی شما تأثیر داشته است؟",
        notExperiencedLabel:
          this._getCol(headers, row, "notExperiencedLabel") || "تجربه نکرده‌ام",
        notExperiencedValue:
          this._getCol(headers, row, "notExperiencedValue") ||
          "not_experienced",
        options:
          this._tryParseJSON(this._getCol(headers, row, "options_json")) || [],
        impactScale: this._tryParseJSON(
          this._getCol(headers, row, "impactScale_json"),
        ) || [
          { value: 1, label: "بسیار کم" },
          { value: 2, label: "کم" },
          { value: 3, label: "متوسط" },
          { value: 4, label: "زیاد" },
          { value: 5, label: "بسیار زیاد" },
        ],
        isActive: true,
      }))
      .filter((m) => m.code && m.questionText);

    if (!mtmQuestions.length) {
      this.notify("هیچ MTM معتبری پیدا نشد", "warning");
      this.isImporting = false;
      return;
    }

    this.adminService.bulkImportMTM(this.templateId, mtmQuestions).subscribe({
      next: (res) => {
        this.showExcelImport = false;
        this.isImporting = false;
        this.notify(
          `${res.count || mtmQuestions.length} مورد MTM وارد شد`,
          "success",
        );
        this.loadTemplate();
      },
      error: (err) => {
        this.isImporting = false;
        this.notify(err.error?.message || "خطا", "error");
      },
    });
  }

  private _importParticipantsFromCSV(
    headers: string[],
    rows: string[][],
  ): void {
    const participants = rows
      .map((row) => ({
        fullName: this._getCol(headers, row, "fullName"),
        phoneNumber: this._getCol(headers, row, "phoneNumber"),
        nationalCode: this._getCol(headers, row, "nationalCode"),
      }))
      .filter((p) => p.fullName && p.phoneNumber && p.nationalCode);

    if (!participants.length) {
      this.notify("هیچ شرکت‌کننده معتبری پیدا نشد", "warning");
      this.isImporting = false;
      return;
    }

    this.adminService
      .bulkImportParticipants(this.templateId, participants)
      .subscribe({
        next: (res) => {
          this.showExcelImport = false;
          this.isImporting = false;
          this.notify(
            `${res.added} نفر اضافه شد${res.skipped ? `، ${res.skipped} تکراری` : ""}`,
            "success",
          );
          this.loadTemplate();
        },
        error: (err) => {
          this.isImporting = false;
          this.notify(err.error?.message || "خطا", "error");
        },
      });
  }

  private _getCol(headers: string[], row: string[], key: string): string {
    const idx = headers.indexOf(key);
    return idx >= 0 && idx < row.length ? row[idx].trim() : "";
  }

  private _getBool(val: string): boolean {
    const v = val.toLowerCase().trim();
    return v === "true" || v === "1" || v === "بله" || v === "yes";
  }

  private _getNum(val: string, def: number = 0): number {
    const n = parseInt(val, 10);
    return isNaN(n) ? def : n;
  }

  private _tryParseJSON(val: string): any {
    if (!val || !val.trim()) return undefined;
    try {
      return JSON.parse(val);
    } catch {
      return undefined;
    }
  }

  // ══════════════════════════════════════════════════════════
  // ★ GENERAL CONTROLS
  // ══════════════════════════════════════════════════════════
  generateSlug(): void {
    const title = this.form.get("title")?.value || "";
    const slug =
      title
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9\u0600-\u06FF-]/g, "") +
      "-" +
      Date.now().toString(36);
    this.form.patchValue({ slug });
  }

  goBack(): void {
    this.router.navigate(["/admin/surveys"]);
  }

  getStageQuestionCount(stageKey: string): number {
    return (this.template?.questions || []).filter(
      (q: any) => q.stageKey === stageKey,
    ).length;
  }

  getQuestionsForStage(stageKey: string): any[] {
    return (this.template?.questions || [])
      .filter((q: any) => q.stageKey === stageKey)
      .sort((a: any, b: any) => a.order - b.order);
  }

  demoOptionsText(field: any): string {
    return (field.options || []).map((o: any) => o.label).join("، ");
  }

  private notify(message: string, type: NotificationType): void {
    const icons: Record<NotificationType, string> = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️",
    };
    this.snackBar.open(`${icons[type]} ${message}`, "بستن", {
      duration: 3500,
      horizontalPosition: "center",
      verticalPosition: "top",
      panelClass: [`snack-${type}`],
    });
  }
}
