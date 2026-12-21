import { Component, OnInit, ChangeDetectorRef, OnDestroy } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { MatSnackBar } from "@angular/material/snack-bar";
import { SurveyAdminService } from "../../../../services/survey-admin.service";
import { faIR } from "date-fns/locale";
import { provideDateFnsAdapter } from "ngx-material-date-fns-adapter";
import { MAT_DATE_LOCALE } from "@angular/material/core";

type NotificationType = "success" | "error" | "warning" | "info";

interface AnalyticsFilters {
  status: string;
  from: string | Date | null;
  to: string | Date | null;
  department: string;
  orgLevel: string;
  gender: string;
  location: string;
  [key: string]: string | Date | null;
}

@Component({
  selector: "app-survey-responses",
  templateUrl: "./survey-responses.component.html",
  styleUrls: ["./survey-responses.component.scss"],
  providers: [
    provideDateFnsAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: faIR },
  ],
})
export class SurveyResponsesComponent implements OnInit, OnDestroy {
  templateId = "";
  template: any = null;
  responses: any[] = [];
  stats: any = null;

  // ══════════════════════════════════════
  // Responses State
  // ══════════════════════════════════════
  page = 1;
  limit = 20;
  total = 0;
  totalPages = 0;
  statusFilter = "";

  isLoading = true;
  isStatsLoading = true;
  isExporting = false;
  exportType: "excel" | "csv" | null = null;

  selectedResponse: any = null;
  showDetail = false;
  isDetailLoading = false;
  detailTab: string = "info";

  statusOptions = [
    { value: "", label: "همه", icon: "filter_list" },
    { value: "completed", label: "تکمیل شده", icon: "check_circle" },
    { value: "in_progress", label: "در حال انجام", icon: "pending" },
    { value: "paused", label: "متوقف", icon: "pause_circle" },
  ];

  readonly pageSizes = [10, 20, 50, 100];

  // ══════════════════════════════════════
  // Analytics State
  // ══════════════════════════════════════
  analytics: any = null;
  isAnalyticsLoading = false;
  isAnalyticsExporting = false;

  analyticsFilters: AnalyticsFilters = {
    status: "completed",
    from: null,
    to: null,
    department: "",
    orgLevel: "",
    gender: "",
    location: "",
  };

  analyticsTab: string = "overview";
  crossTabQuestion = "";
  crossTabDemographic = "";
  crossTabData: any = null;
  isCrossTabLoading = false;
  questionSearch = "";

  analyticsStatusOptions = [
    { value: "completed", label: "تکمیل‌شده" },
    { value: "in_progress", label: "در حال انجام" },
    { value: "", label: "همه" },
  ];

  // ══════════════════════════════════════
  // Main View Mode
  // ══════════════════════════════════════
  viewMode: "responses" | "analytics" = "responses";

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private adminService: SurveyAdminService,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.templateId = this.route.snapshot.paramMap.get("id") || "";
    if (!this.templateId) {
      this.router.navigate(["/admin/surveys"]);
      return;
    }
    this.loadTemplate();
    this.loadStats();
    this.loadResponses();
  }

  ngOnDestroy(): void {
    document.body.style.overflow = "";
  }

  // ══════════════════════════════════════
  // View Mode
  // ══════════════════════════════════════

  switchToResponses(): void {
    this.viewMode = "responses";
  }

  switchToAnalytics(): void {
    this.viewMode = "analytics";
    if (!this.analytics) this.loadAnalytics();
  }

  // ══════════════════════════════════════
  // Data Loading
  // ══════════════════════════════════════

  loadTemplate(): void {
    this.adminService.getTemplate(this.templateId).subscribe({
      next: (res) => {
        this.template = res.template;
        this.cdr.detectChanges();
      },
      error: () => this.notify("خطا در بارگذاری اطلاعات پرسشنامه", "error"),
    });
  }

  loadStats(): void {
    this.isStatsLoading = true;
    this.adminService.getStats(this.templateId).subscribe({
      next: (res) => {
        this.stats = res.stats;
        this.isStatsLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.isStatsLoading = false;
        this.cdr.detectChanges();
      },
    });
  }

  loadResponses(): void {
    this.isLoading = true;
    const params: any = { page: this.page, limit: this.limit };
    if (this.statusFilter) params.status = this.statusFilter;

    this.adminService.listResponses(this.templateId, params).subscribe({
      next: (res) => {
        this.responses = res.items || [];
        this.total = res.total || 0;
        this.totalPages = res.pages || 0;
        this.isLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.isLoading = false;
        this.notify("خطا در بارگذاری پاسخ‌ها", "error");
        this.cdr.detectChanges();
      },
    });
  }

  loadAnalytics(): void {
    this.isAnalyticsLoading = true;
    const params: any = {};
    if (this.analyticsFilters.status)
      params.status = this.analyticsFilters.status;
    if (this.analyticsFilters.from)
      params.from = this.extractLocalDate(this.analyticsFilters.from);
    if (this.analyticsFilters.to)
      params.to = this.extractLocalDate(this.analyticsFilters.to);
    if (this.analyticsFilters.department)
      params.department = this.analyticsFilters.department;
    if (this.analyticsFilters.orgLevel)
      params.orgLevel = this.analyticsFilters.orgLevel;
    if (this.analyticsFilters.gender)
      params.gender = this.analyticsFilters.gender;
    if (this.analyticsFilters.location)
      params.location = this.analyticsFilters.location;

    this.adminService.getAnalytics(this.templateId, params).subscribe({
      next: (res) => {
        this.analytics = res;
        this.isAnalyticsLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.isAnalyticsLoading = false;
        this.notify("خطا در بارگذاری آمار", "error");
        this.cdr.detectChanges();
      },
    });
  }

  applyAnalyticsFilters(): void {
    this.loadAnalytics();
  }

  resetAnalyticsFilters(): void {
    this.analyticsFilters = {
      status: "completed",
      from: null,
      to: null,
      department: "",
      orgLevel: "",
      gender: "",
      location: "",
    };
    this.loadAnalytics();
  }

  // ══════════════════════════════════════
  // Date helpers (Shamsi)
  // ══════════════════════════════════════

  private extractLocalDate(val: any): string {
    if (!val) return "";
    if (typeof val === "string")
      return val.includes("T") ? val.split("T")[0] : val;
    if (val instanceof Date) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, "0");
      const d = String(val.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
    return "";
  }

  clearFromDate(): void {
    this.analyticsFilters.from = null;
  }
  clearToDate(): void {
    this.analyticsFilters.to = null;
  }

  // ══════════════════════════════════════
  // Cross-Tab
  // ══════════════════════════════════════

  loadCrossTab(): void {
    if (!this.crossTabQuestion || !this.crossTabDemographic) return;
    this.isCrossTabLoading = true;
    this.adminService
      .getCrossTab(
        this.templateId,
        this.crossTabQuestion,
        this.crossTabDemographic,
        { status: this.analyticsFilters.status as string },
      )
      .subscribe({
        next: (res) => {
          this.crossTabData = res;
          this.isCrossTabLoading = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.isCrossTabLoading = false;
          this.notify("خطا در بارگذاری cross-tab", "error");
          this.cdr.detectChanges();
        },
      });
  }

  // ══════════════════════════════════════
  // Filters & Pagination
  // ══════════════════════════════════════

  onFilterChange(): void {
    this.page = 1;
    this.loadResponses();
  }
  onPageSizeChange(size: number): void {
    this.limit = size;
    this.page = 1;
    this.loadResponses();
  }

  goToPage(p: number): void {
    if (p < 1 || p > this.totalPages) return;
    this.page = p;
    this.loadResponses();
  }

  get rangeStart(): number {
    return (this.page - 1) * this.limit + 1;
  }
  get rangeEnd(): number {
    return Math.min(this.page * this.limit, this.total);
  }

  // ══════════════════════════════════════
  // Detail Panel
  // ══════════════════════════════════════

  viewDetail(r: any): void {
    this.selectedResponse = null;
    this.isDetailLoading = true;
    this.detailTab = "info";
    this.showDetail = true;
    document.body.style.overflow = "hidden";

    this.adminService.getResponseDetail(r._id).subscribe({
      next: (res) => {
        this.selectedResponse = res.response;
        this.isDetailLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.isDetailLoading = false;
        this.notify("خطا در بارگذاری جزئیات", "error");
        this.cdr.detectChanges();
      },
    });
  }

  closeDetail(): void {
    this.showDetail = false;
    this.selectedResponse = null;
    document.body.style.overflow = "";
  }

  get detailTabs(): {
    key: string;
    label: string;
    icon: string;
    count: number | null;
  }[] {
    const tabs: {
      key: string;
      label: string;
      icon: string;
      count: number | null;
    }[] = [
      { key: "info", label: "اطلاعات کلی", icon: "info", count: null },
      {
        key: "demographics",
        label: "اطلاعات فردی",
        icon: "person",
        count: this.getDemographicsList().length,
      },
      {
        key: "answers",
        label: "پاسخ‌های اصلی",
        icon: "quiz",
        count: this.getMainAnswersList().length,
      },
    ];
    if (this.template?.hasMTM) {
      tabs.push({
        key: "mtm",
        label: "MTM",
        icon: "lightbulb",
        count: this.getMTMAnswersList().length,
      });
    }
    return tabs;
  }

  // ══════════════════════════════════════
  // Actions
  // ══════════════════════════════════════

  deleteResponse(id: string): void {
    if (!confirm("آیا از حذف این پاسخ مطمئن هستید؟")) return;
    this.adminService.deleteResponse(id).subscribe({
      next: () => {
        this.notify("پاسخ حذف شد", "success");
        this.loadResponses();
        this.loadStats();
      },
      error: () => this.notify("خطا در حذف پاسخ", "error"),
    });
  }

  exportExcel(): void {
    this.isExporting = true;
    this.exportType = "excel";
    this.adminService
      .exportExcel(this.templateId, this.statusFilter)
      .subscribe({
        next: (blob) => {
          this.downloadBlob(
            blob,
            `${this.template?.slug || "survey"}-${Date.now()}.xlsx`,
          );
          this.isExporting = false;
          this.exportType = null;
          this.notify("فایل اکسل دانلود شد", "success");
          this.cdr.detectChanges();
        },
        error: () => {
          this.isExporting = false;
          this.exportType = null;
          this.notify("خطا در خروجی اکسل", "error");
          this.cdr.detectChanges();
        },
      });
  }

  exportCsv(): void {
    this.isExporting = true;
    this.exportType = "csv";
    this.adminService.exportCsv(this.templateId, this.statusFilter).subscribe({
      next: (blob) => {
        this.downloadBlob(
          blob,
          `${this.template?.slug || "survey"}-${Date.now()}.csv`,
        );
        this.isExporting = false;
        this.exportType = null;
        this.notify("فایل CSV دانلود شد", "success");
        this.cdr.detectChanges();
      },
      error: () => {
        this.isExporting = false;
        this.exportType = null;
        this.notify("خطا در خروجی CSV", "error");
        this.cdr.detectChanges();
      },
    });
  }

  exportAnalyticsExcel(): void {
    this.isAnalyticsExporting = true;
    const params: any = { status: this.analyticsFilters.status };
    if (this.analyticsFilters.from)
      params.from = this.extractLocalDate(this.analyticsFilters.from);
    if (this.analyticsFilters.to)
      params.to = this.extractLocalDate(this.analyticsFilters.to);

    this.adminService.exportAnalyticsExcel(this.templateId, params).subscribe({
      next: (blob) => {
        this.downloadBlob(
          blob,
          `analytics-${this.templateId}-${Date.now()}.xlsx`,
        );
        this.isAnalyticsExporting = false;
        this.notify("فایل تحلیل آماری دانلود شد", "success");
        this.cdr.detectChanges();
      },
      error: () => {
        this.isAnalyticsExporting = false;
        this.notify("خطا در خروجی اکسل تحلیلی", "error");
        this.cdr.detectChanges();
      },
    });
  }

  refreshData(): void {
    if (this.viewMode === "responses") {
      this.loadStats();
      this.loadResponses();
    } else {
      this.loadAnalytics();
    }
    this.notify("داده‌ها بروزرسانی شد", "info");
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.URL.revokeObjectURL(url);
  }

  // ══════════════════════════════════════
  // Navigation
  // ══════════════════════════════════════

  goBack(): void {
    this.router.navigate(["/admin/surveys"]);
  }
  goToEdit(): void {
    this.router.navigate(["/admin/surveys/edit", this.templateId]);
  }

  // ══════════════════════════════════════
  // Formatters
  // ══════════════════════════════════════

  getStatusLabel(s: string): string {
    return (
      (
        {
          completed: "تکمیل شده",
          in_progress: "در حال انجام",
          paused: "متوقف",
          not_started: "شروع نشده",
        } as any
      )[s] || s
    );
  }

  getStatusIcon(s: string): string {
    return (
      (
        {
          completed: "check_circle",
          in_progress: "pending",
          paused: "pause_circle",
          not_started: "radio_button_unchecked",
        } as any
      )[s] || "help"
    );
  }

  getStatusClass(s: string): string {
    return "st-" + (s || "").replace(/_/g, "-");
  }

  formatDate(d: string): string {
    if (!d) return "—";
    return new Date(d).toLocaleString("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  formatShortDate(d: string): string {
    if (!d) return "—";
    return new Date(d).toLocaleString("fa-IR", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  formatMinutes(sec?: number): string {
    if (!sec) return "—";
    const m = Math.round(sec / 60);
    return m < 1 ? "کمتر از ۱ دقیقه" : `${m} دقیقه`;
  }

  formatDuration(sec?: number): string {
    if (!sec) return "—";
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m === 0 ? `${s} ثانیه` : `${m}:${String(s).padStart(2, "0")} دقیقه`;
  }

  getCompletionPercent(r: any): number {
    if (r.status === "completed") return 100;
    return r.metadata?.progress ? Math.round(r.metadata.progress * 100) : 0;
  }

  get filteredQuestions(): any[] {
    if (!this.analytics?.questionStats) return [];
    if (!this.questionSearch) return this.analytics.questionStats;
    const s = this.questionSearch.toLowerCase();
    return this.analytics.questionStats.filter(
      (q: any) =>
        q.text.toLowerCase().includes(s) || q.code.toLowerCase().includes(s),
    );
  }

  getBarWidth(percent: number): string {
    return Math.min(percent, 100) + "%";
  }

  getScoreColor(mean: number | null): string {
    if (mean === null) return "#94A3B8";
    if (mean >= 4) return "#10B981";
    if (mean >= 3) return "#F59E0B";
    return "#EF4444";
  }

  formatPercent(val: number): string {
    return (val || 0).toFixed(1) + "%";
  }

  getPageNumbers(): number[] {
    const pages: number[] = [];
    const total = this.totalPages,
      cur = this.page;
    if (total <= 7) {
      for (let i = 1; i <= total; i++) pages.push(i);
    } else {
      pages.push(1);
      if (cur > 3) pages.push(-1);
      for (let i = Math.max(2, cur - 1); i <= Math.min(total - 1, cur + 1); i++)
        pages.push(i);
      if (cur < total - 2) pages.push(-1);
      pages.push(total);
    }
    return pages;
  }

  // ══════════════════════════════════════
  // Detail Helpers
  // ══════════════════════════════════════

  getDemographicsList(): { label: string; value: string; key: string }[] {
    if (!this.selectedResponse || !this.template) return [];
    return (this.template.demographics || []).map((d: any) => {
      const val = this.selectedResponse.demographics?.[d.key];
      const opt = (d.options || []).find((o: any) => o.value === val);
      return { key: d.key, label: d.label, value: opt?.label || val || "—" };
    });
  }

  getMainAnswersList(): {
    code: string;
    text: string;
    value: string;
    stageKey?: string;
  }[] {
    if (!this.selectedResponse || !this.template) return [];
    const responses = this.selectedResponse.mainResponses || {};
    return (this.template.questions || [])
      .sort((a: any, b: any) => a.order - b.order)
      .map((q: any) => {
        const val = responses[q.code];
        let display = val;
        if (q.responseType === "likert" && val != null) {
          const scale = q.customScale?.length
            ? q.customScale
            : this.template.defaultScale;
          const item = (scale || []).find((s: any) => s.value === val);
          display = item?.label || val;
          if (
            this.template.hasNotExperienced &&
            val === this.template.notExperiencedValue
          )
            display = this.template.notExperiencedLabel;
        } else if (
          (q.responseType === "single_select" ||
            q.responseType === "multi_select") &&
          val
        ) {
          display = Array.isArray(val)
            ? val
                .map(
                  (v) =>
                    (q.options || []).find((o: any) => o.value === v)?.label ||
                    v,
                )
                .join("، ")
            : (q.options || []).find((o: any) => o.value === val)?.label || val;
        }
        return {
          code: q.code,
          text: q.text,
          stageKey: q.stageKey,
          value: display != null && display !== "" ? String(display) : "—",
        };
      });
  }

  getMTMAnswersList(): any[] {
    if (!this.selectedResponse || !this.template) return [];
    const mtmResps = this.selectedResponse.mtmResponses || [];
    return (this.template.mtmQuestions || [])
      .sort((a: any, b: any) => a.order - b.order)
      .map((m: any) => {
        const item = mtmResps.find((r: any) => r.questionCode === m.code);
        if (!item)
          return {
            code: m.code,
            text: m.questionText,
            moment: "—",
            impact: "—",
            hasAnswer: false,
          };
        const optLabel =
          (m.options || []).find((o: any) => o.value === item.selectedMoment)
            ?.label ||
          (item.selectedMoment === m.notExperiencedValue
            ? m.notExperiencedLabel
            : item.selectedMoment);
        let impactLabel = "—";
        if (item.impactLevel != null) {
          const si = (m.impactScale || []).find(
            (s: any) => s.value === item.impactLevel,
          );
          impactLabel = si?.label || String(item.impactLevel);
        }
        return {
          code: m.code,
          text: m.questionText,
          moment: optLabel || "—",
          impact: impactLabel,
          hasAnswer: true,
        };
      });
  }

  getStageName(k: string): string {
    return this.template?.stages?.find((s: any) => s.key === k)?.label || "";
  }
  getStageIcon(k: string): string {
    return this.template?.stages?.find((s: any) => s.key === k)?.icon || "📌";
  }
  getStageColorByKey(k: string): string {
    return (
      this.template?.stages?.find((s: any) => s.key === k)?.color || "#6366F1"
    );
  }

  // ══════════════════════════════════════
  // Tracking
  // ══════════════════════════════════════

  trackByResponse(_: number, r: any): string {
    return r._id;
  }
  trackByIndex(i: number): number {
    return i;
  }
  trackByCode(_: number, item: any): string {
    return item.code;
  }
  trackByKey(_: number, item: any): string {
    return item.key || item.value;
  }
  trackByValue(_: number, item: any): string {
    return item.value;
  }

  // ══════════════════════════════════════
  // Notify
  // ══════════════════════════════════════

  private notify(message: string, type: NotificationType): void {
    const icons = { success: "✅", error: "❌", warning: "⚠️", info: "ℹ️" };
    this.snackBar.open(`${icons[type]} ${message}`, "بستن", {
      duration: 3500,
      horizontalPosition: "center",
      verticalPosition: "top",
      panelClass: [`snack-${type}`],
    });
  }
}
