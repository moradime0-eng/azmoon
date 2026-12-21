import { Component, OnInit, OnDestroy } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { MatSnackBar } from "@angular/material/snack-bar";
import { DomSanitizer, SafeHtml } from "@angular/platform-browser";
import { Subject } from "rxjs";
import { takeUntil } from "rxjs/operators";
import {
  trigger,
  transition,
  style,
  animate,
  query,
  stagger,
} from "@angular/animations";

import {
  TestService,
  TestDetailsResponse,
  TestDetailsParticipant,
} from "../../../services/test.service";
import { Test } from "../../../models/test.model";
import { ExportService } from "../../../services/export.service";

@Component({
  selector: "app-test-details",
  templateUrl: "./test-details.component.html",
  styleUrls: ["./test-details.component.scss"],
  animations: [
    trigger("fadeIn", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(16px)" }),
        animate(
          "400ms cubic-bezier(.25,.8,.25,1)",
          style({ opacity: 1, transform: "translateY(0)" }),
        ),
      ]),
    ]),
    trigger("fadeInFast", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(10px)" }),
        animate(
          "280ms cubic-bezier(.25,.8,.25,1)",
          style({ opacity: 1, transform: "translateY(0)" }),
        ),
      ]),
    ]),
    trigger("slideDown", [
      transition(":enter", [
        style({ opacity: 0, height: 0, overflow: "hidden" }),
        animate(
          "300ms cubic-bezier(.25,.8,.25,1)",
          style({ opacity: 1, height: "*" }),
        ),
      ]),
      transition(":leave", [
        style({ opacity: 1, height: "*", overflow: "hidden" }),
        animate(
          "250ms cubic-bezier(.25,.8,.25,1)",
          style({ opacity: 0, height: 0 }),
        ),
      ]),
    ]),
    trigger("listStagger", [
      transition("* => *", [
        query(
          ":enter",
          [
            style({ opacity: 0, transform: "translateY(14px)" }),
            stagger("50ms", [
              animate(
                "300ms cubic-bezier(.25,.8,.25,1)",
                style({ opacity: 1, transform: "translateY(0)" }),
              ),
            ]),
          ],
          { optional: true },
        ),
      ]),
    ]),
  ],
})
export class TestDetailsComponent implements OnInit, OnDestroy {
  testId: string | null = null;
  isLoading = true;
  notFound  = false;

  details:      TestDetailsResponse | null    = null;
  test:         Test | null                   = null;
  questions:    any[]                         = [];
  participants: TestDetailsParticipant[]      = [];

  activeTab: "questions" | "participants" | "results" = "questions";
  expandedQuestionIndex: number | null = null;

  // ── Test code copy state ──────────────────────────────
  codeCopied = false;

  // ── Question filters ──────────────────────────────────
  questionSearch     = "";
  questionTypeFilter: "all" | "test" | "descriptive" | "numerical" = "all";

  // ── Question pagination ───────────────────────────────
  questionPage     = 1;
  questionPageSize = 10;
  readonly questionPageSizeOptions = [5, 10, 20, 50];

  // ── Participant filters ───────────────────────────────
  participantSearch       = "";
  participantStatusFilter:
    | "all"
    | "completed"
    | "in_progress"
    | "timed_out"
    | "force_submitted"
    | "not_taken" = "all";

  // ── Participant pagination ────────────────────────────
  participantPage     = 1;
  participantPageSize = 10;
  readonly participantPageSizeOptions = [5, 10, 20, 50];

  // ── Auto-refresh for live status ──────────────────────
  private refreshInterval: any = null;
  private readonly REFRESH_INTERVAL_MS = 15_000;

  private destroy$ = new Subject<void>();
  readonly persianLetters = ["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"];

  constructor(
    private route:         ActivatedRoute,
    private router:        Router,
    private testService:   TestService,
    private snackBar:      MatSnackBar,
    private exportService: ExportService,
    private sanitizer:     DomSanitizer,
  ) {}

  // ══════════════════════════════════════════════════════
  // Safe getters
  // ══════════════════════════════════════════════════════

  get statistics() {
    return this.details?.statistics ?? null;
  }

  get results() {
    return this.details?.results ?? null;
  }

  get testCode(): string | null {
    return (this.test as any)?.testCode ?? null;
  }

  // ══════════════════════════════════════════════════════
  // Filtered lists
  // ══════════════════════════════════════════════════════

  get filteredQuestions(): any[] {
    let list = this.questions;
    if (this.questionTypeFilter !== "all") {
      list = list.filter((q) => q.questionType === this.questionTypeFilter);
    }
    const term = this.questionSearch.trim().toLowerCase();
    if (term) {
      list = list.filter((q) => {
        const text    = this.stripHtml(q.questionText || "").toLowerCase();
        const optText = (q.options || [])
          .map((o: any) => (o.text || "").toLowerCase())
          .join(" ");
        return text.includes(term) || optText.includes(term);
      });
    }
    return list;
  }

  get filteredParticipants(): TestDetailsParticipant[] {
    let list = this.participants;
    if (this.participantStatusFilter !== "all") {
      if (this.participantStatusFilter === "not_taken") {
        list = list.filter(
          (p) =>
            p.participationStatus !== "completed" &&
            p.participationStatus !== "in_progress" &&
            p.participationStatus !== "timed_out" &&
            p.participationStatus !== "force_submitted",
        );
      } else {
        list = list.filter(
          (p) => p.participationStatus === this.participantStatusFilter,
        );
      }
    }
    const term = this.participantSearch.trim().toLowerCase();
    if (term) {
      list = list.filter((p) => {
        const name  = (p.fullName     || "").toLowerCase();
        const phone = (p.phoneNumber  || "").toLowerCase();
        const code  = (p.nationalCode || "").toLowerCase();
        return name.includes(term) || phone.includes(term) || code.includes(term);
      });
    }
    return list;
  }

  // ══════════════════════════════════════════════════════
  // Paginated slices
  // ══════════════════════════════════════════════════════

  get pagedQuestions(): any[] {
    const start = (this.questionPage - 1) * this.questionPageSize;
    return this.filteredQuestions.slice(start, start + this.questionPageSize);
  }

  get questionTotalPages(): number {
    return Math.max(1, Math.ceil(this.filteredQuestions.length / this.questionPageSize));
  }

  get questionPageNumbers(): number[] {
    return this.buildPageNumbers(this.questionPage, this.questionTotalPages);
  }

  get questionRangeStart(): number {
    if (this.filteredQuestions.length === 0) return 0;
    return (this.questionPage - 1) * this.questionPageSize + 1;
  }

  get questionRangeEnd(): number {
    return Math.min(
      this.questionPage * this.questionPageSize,
      this.filteredQuestions.length,
    );
  }

  get pagedParticipants(): TestDetailsParticipant[] {
    const start = (this.participantPage - 1) * this.participantPageSize;
    return this.filteredParticipants.slice(start, start + this.participantPageSize);
  }

  get participantTotalPages(): number {
    return Math.max(1, Math.ceil(this.filteredParticipants.length / this.participantPageSize));
  }

  get participantPageNumbers(): number[] {
    return this.buildPageNumbers(this.participantPage, this.participantTotalPages);
  }

  get participantRangeStart(): number {
    if (this.filteredParticipants.length === 0) return 0;
    return (this.participantPage - 1) * this.participantPageSize + 1;
  }

  get participantRangeEnd(): number {
    return Math.min(
      this.participantPage * this.participantPageSize,
      this.filteredParticipants.length,
    );
  }

  get questionGlobalIndex(): number {
    return (this.questionPage - 1) * this.questionPageSize;
  }

  // ══════════════════════════════════════════════════════
  // Count helpers
  // ══════════════════════════════════════════════════════

  get questionTypeCounts() {
    return {
      all:         this.questions.length,
      test:        this.questions.filter((q) => q.questionType === "test").length,
      descriptive: this.questions.filter((q) => q.questionType === "descriptive").length,
      numerical:  this.questions.filter((q) => q.questionType === "numerical").length,
    };
  }

  get participantStatusCounts() {
    return {
      all:             this.participants.length,
      completed:       this.participants.filter((p) => p.participationStatus === "completed").length,
      in_progress:     this.participants.filter((p) => p.participationStatus === "in_progress").length,
      timed_out:       this.participants.filter((p) => p.participationStatus === "timed_out").length,
      force_submitted: this.participants.filter((p) => p.participationStatus === "force_submitted").length,
      not_taken:       this.participants.filter(
        (p) => p.participationStatus === "not_taken" || !p.participationStatus,
      ).length,
    };
  }

  get isExamOngoing(): boolean {
    return this.participantStatusCounts.in_progress > 0;
  }

  get hasActiveFilters(): boolean {
    return this.questionSearch !== "" || this.questionTypeFilter !== "all";
  }

  get hasActiveParticipantFilters(): boolean {
    return this.participantSearch !== "" || this.participantStatusFilter !== "all";
  }

  // ══════════════════════════════════════════════════════
  // Lifecycle
  // ══════════════════════════════════════════════════════

  ngOnInit(): void {
    this.testId = this.route.snapshot.paramMap.get("id");
    if (!this.testId) {
      this.notFound  = true;
      this.isLoading = false;
      return;
    }
    this.loadDetails();
  }

  ngOnDestroy(): void {
    this.stopAutoRefresh();
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Auto-refresh
  // ══════════════════════════════════════════════════════

  private startAutoRefresh(): void {
    this.stopAutoRefresh();
    this.refreshInterval = setInterval(() => {
      this.silentRefresh();
    }, this.REFRESH_INTERVAL_MS);
  }

  private stopAutoRefresh(): void {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
  }

  private silentRefresh(): void {
    if (!this.testId) return;
    this.testService
      .getTestDetails(this.testId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (res.success && res.test) {
            this.details      = res;
            this.test         = res.test;
            this.questions    = res.questions    || [];
            this.participants = res.participants || [];
            if (!this.isExamOngoing) this.stopAutoRefresh();
          }
        },
        error: () => {},
      });
  }

  // ══════════════════════════════════════════════════════
  // Data loading
  // ══════════════════════════════════════════════════════

  loadDetails(): void {
    if (!this.testId) return;
    this.isLoading = true;
    this.notFound  = false;

    this.testService
      .getTestDetails(this.testId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (res.success && res.test) {
            this.details      = res;
            this.test         = res.test;
            this.questions    = res.questions    || [];
            this.participants = res.participants || [];
            if (this.isExamOngoing) this.startAutoRefresh();
          } else {
            this.notFound = true;
          }
          this.isLoading = false;
        },
        error: (err) => {
          const status = err?.status;
          if (status === 404)      this.notFound = true;
          else if (status === 403) this.notify("فقط مدیران به این بخش دسترسی دارند", "error");
          else                     this.notify("خطا در بارگذاری جزئیات آزمون", "error");
          this.isLoading = false;
        },
      });
  }

  refreshData(): void {
    this.loadDetails();
    this.notify("در حال بروزرسانی...", "info");
  }

  // ══════════════════════════════════════════════════════
  // Test Code copy
  // ══════════════════════════════════════════════════════

  copyTestCode(): void {
    if (!this.testCode) return;
    navigator.clipboard
      .writeText(this.testCode)
      .then(() => {
        this.codeCopied = true;
        this.notify(`کد آزمون «${this.testCode}» کپی شد`, "success");
        setTimeout(() => { this.codeCopied = false; }, 2500);
      })
      .catch(() => {
        this.notify("خطا در کپی کردن کد", "error");
      });
  }

  // ══════════════════════════════════════════════════════
  // Tab / Accordion
  // ══════════════════════════════════════════════════════

  setTab(tab: "questions" | "participants" | "results"): void {
    this.activeTab             = tab;
    this.expandedQuestionIndex = null;
  }

  toggleQuestion(globalIndex: number): void {
    this.expandedQuestionIndex =
      this.expandedQuestionIndex === globalIndex ? null : globalIndex;
  }

  // ══════════════════════════════════════════════════════
  // Question filter + pagination
  // ══════════════════════════════════════════════════════

  clearQuestionFilters(): void {
    this.questionSearch     = "";
    this.questionTypeFilter = "all";
    this.questionPage       = 1;
  }

  onQuestionFilterChange(): void {
    this.questionPage             = 1;
    this.expandedQuestionIndex    = null;
  }

  goToQuestionPage(page: number): void {
    if (page < 1 || page > this.questionTotalPages) return;
    this.questionPage             = page;
    this.expandedQuestionIndex    = null;
  }

  onQuestionPageSizeChange(size: number): void {
    this.questionPageSize         = Number(size);
    this.questionPage             = 1;
    this.expandedQuestionIndex    = null;
  }

  // ══════════════════════════════════════════════════════
  // Participant filter + pagination
  // ══════════════════════════════════════════════════════

  clearParticipantFilters(): void {
    this.participantSearch        = "";
    this.participantStatusFilter  = "all";
    this.participantPage          = 1;
  }

  onParticipantFilterChange(): void {
    this.participantPage = 1;
  }

  goToParticipantPage(page: number): void {
    if (page < 1 || page > this.participantTotalPages) return;
    this.participantPage = page;
  }

  onParticipantPageSizeChange(size: number): void {
    this.participantPageSize = Number(size);
    this.participantPage     = 1;
  }

  // ══════════════════════════════════════════════════════
  // Status helpers
  // ══════════════════════════════════════════════════════

  getStatusLabel(): string {
    if (!this.test) return '';
    if (this.test.isActive === false) return 'غیرفعال';
    const now   = new Date();
  
    if (!this.test.startTime) return 'آینده';
  
    const start = new Date(this.test.startTime);
    const end   = new Date(start.getTime() + (this.test.duration ?? 0) * 60_000);
    if (now < start)  return 'آینده';
    if (now <= end)   return 'در جریان';
    return 'پایان یافته';
  }

  getStatusClass(): string {
    const l = this.getStatusLabel();
    if (l === "آینده")        return "status-upcoming";
    if (l === "در جریان")    return "status-ongoing";
    if (l === "پایان یافته") return "status-finished";
    return "status-inactive";
  }

  getStatusIcon(): string {
    const l = this.getStatusLabel();
    if (l === "آینده")        return "schedule";
    if (l === "در جریان")    return "play_circle";
    if (l === "پایان یافته") return "check_circle";
    return "cancel";
  }

  // ══════════════════════════════════════════════════════
  // Question type helpers
  // ══════════════════════════════════════════════════════

  getQuestionTypeLabel(type: string): string {
    const map: Record<string, string> = {
      test:        "چند گزینه‌ای",
      descriptive: "تشریحی",
      numerical:  "عددی",
    };
    return map[type] || type || "—";
  }

  getQuestionTypeIcon(type: string): string {
    const map: Record<string, string> = {
      test:        "radio_button_checked",
      descriptive: "edit_note",
      numerical:  "pin",
    };
    return map[type] || "help";
  }

  getQuestionTypeClass(type: string): string {
    const map: Record<string, string> = {
      test:        "qt-test",
      descriptive: "qt-descriptive",
      numerical:  "qt-numerical",
    };
    return map[type] || "";
  }

  // ══════════════════════════════════════════════════════
  // Participant helpers
  // ══════════════════════════════════════════════════════

  getParticipantStatusLabel(status: string): string {
    const map: Record<string, string> = {
      completed:       "تکمیل شده",
      in_progress:     "در حال آزمون‌دهی",
      timed_out:       "زمان تمام شده",
      force_submitted: "اجباری تحویل داده شده",
      not_taken:       "شرکت نکرده",
    };
    return map[status] || "شرکت نکرده";
  }

  getParticipantStatusClass(status: string): string {
    const map: Record<string, string> = {
      completed:       "ps-completed",
      in_progress:     "ps-progress",
      timed_out:       "ps-timedout",
      force_submitted: "ps-forcesubmitted",
      not_taken:       "ps-nottaken",
    };
    return map[status] || "ps-nottaken";
  }

  getParticipantStatusIcon(status: string): string {
    const map: Record<string, string> = {
      completed:       "check_circle",
      in_progress:     "hourglass_top",
      timed_out:       "timer_off",
      force_submitted: "send",
      not_taken:       "radio_button_unchecked",
    };
    return map[status] || "radio_button_unchecked";
  }

  getCorrectAnswerText(q: any): string {
    if (q.questionType === "test") {
      if (q.correctAnswer == null) return "—";
      const opt = q.options?.[q.correctAnswer];
      return opt ? opt.text : `گزینه ${q.correctAnswer + 1}`;
    }
    if (q.questionType === "numerical")  return "بر اساس جواب موجود در دیتاست";
    if (q.questionType === "descriptive") return "بررسی توسط تصحیح کننده";
    return "—";
  }

  // ══════════════════════════════════════════════════════
  // Results helpers
  // ══════════════════════════════════════════════════════

  getPassRate(): number {
    if (!this.results) return 0;
    const total =
      (this.results.passedParticipants || 0) +
      (this.results.failedParticipants || 0);
    return total > 0
      ? Math.round((this.results.passedParticipants / total) * 100)
      : 0;
  }

  getProgressPercentage(): number {
    if (!this.statistics) return 0;
    const total     = this.statistics.totalParticipants     || 0;
    const completed = this.statistics.completedParticipants || 0;
    return total > 0 ? Math.round((completed / total) * 100) : 0;
  }

  getScoreColor(score: number): string {
    if (score >= 70) return "#10b981";
    if (score >= 50) return "#f59e0b";
    return "#ef4444";
  }

  // ══════════════════════════════════════════════════════
  // Date helpers
  // ══════════════════════════════════════════════════════

  formatDate(dateStr: string | undefined): string {
    if (!dateStr) return "—";
    try {
      return new Intl.DateTimeFormat("fa-IR", {
        year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date(dateStr));
    } catch { return "—"; }
  }

  formatDateTime(dateStr: string | undefined): string {
    if (!dateStr) return "—";
    try {
      const d       = new Date(dateStr);
      const datePart = new Intl.DateTimeFormat("fa-IR", {
        year: "numeric", month: "2-digit", day: "2-digit",
      }).format(d);
      const pad = (n: number) => n.toString().padStart(2, "0");
      return `${datePart} — ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch { return "—"; }
  }

  formatTime(dateStr: string | undefined): string {
    if (!dateStr) return "—";
    const d   = new Date(dateStr);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ══════════════════════════════════════════════════════
  // Navigation
  // ══════════════════════════════════════════════════════

  goBack(): void {
    this.router.navigate(["/admin/tests"]);
  }

  editTest(): void {
    if (this.testId)
      this.router.navigate([`/admin/tests/edit/${this.testId}`]);
  }

  viewResults(): void {
    if (this.testId) {
      this.router.navigate(["/admin/results"], {
        queryParams: { testId: this.testId },
      });
    }
  }

  // ══════════════════════════════════════════════════════
  // Track helpers
  // ══════════════════════════════════════════════════════

  trackByQuestionId(_: number, q: any): string {
    return q._id || String(_);
  }

  trackByParticipantId(_: number, p: TestDetailsParticipant): string {
    return p._id || `${p.phoneNumber}_${p.nationalCode}`;
  }

  // ══════════════════════════════════════════════════════
  // Export helpers
  // ══════════════════════════════════════════════════════

  exportParticipantsToExcel(statusFilter?: string): void {
    if (!this.test || !this.details) return;

    let participantsToExport: TestDetailsParticipant[] = this.participants;

    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "not_taken") {
        participantsToExport = this.participants.filter(
          (p) => p.participationStatus === "not_taken" || !p.participationStatus,
        );
      } else {
        participantsToExport = this.participants.filter(
          (p) => p.participationStatus === statusFilter,
        );
      }
    }

    const term = this.participantSearch.trim().toLowerCase();
    if (term) {
      participantsToExport = participantsToExport.filter((p) => {
        const name  = (p.fullName     || "").toLowerCase();
        const phone = (p.phoneNumber  || "").toLowerCase();
        const code  = (p.nationalCode || "").toLowerCase();
        return name.includes(term) || phone.includes(term) || code.includes(term);
      });
    }

    if (participantsToExport.length === 0) {
      this.notify("هیچ شرکت‌کننده‌ای برای خروجی وجود ندارد", "warning");
      return;
    }

    const fileName = `${this.test.title}_شرکت‌کنندگان_${this.getStatusFilterLabel(statusFilter)}_${this.formatPersianDateForFile(new Date())}`;

    this.exportService.exportParticipantsToExcel(
      participantsToExport,
      this.test,
      this.details.questions || [],
      fileName,
    );

    this.notify(
      `خروجی اکسل ${participantsToExport.length} شرکت‌کننده صادر شد`,
      "success",
    );
  }

  private getStatusFilterLabel(statusFilter?: string): string {
    if (!statusFilter || statusFilter === "all") return "همه";
    const labels: Record<string, string> = {
      completed:       "تکمیل‌شده",
      in_progress:     "در-جریان",
      timed_out:       "زمان-تمام‌شده",
      force_submitted: "تحویل-اجباری",
      not_taken:       "شرکت‌نکرده",
    };
    return labels[statusFilter] || statusFilter;
  }

  private formatPersianDateForFile(date: Date): string {
    try {
      return new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
        year: "numeric", month: "2-digit", day: "2-digit",
      })
        .format(date)
        .replace(/\//g, "-");
    } catch {
      return new Date().toISOString().split("T")[0];
    }
  }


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
      "1": "12px",
      "2": "13px",
      "3": "15px",
      "4": "18px",
      "5": "24px",
      "6": "30px",
      "7": "36px",
    };

    // <font> → <span>
    container.querySelectorAll("font").forEach((node) => {
      const font  = node as HTMLElement;
      const span  = document.createElement("span");
      const color = font.getAttribute("color");
      const size  = font.getAttribute("size");
      if (color)              span.style.color    = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];
      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    // <b> → <strong>
    container.querySelectorAll("b").forEach((node) => {
      const strong     = document.createElement("strong");
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    // <i> → <em>
    container.querySelectorAll("i").forEach((node) => {
      const em     = document.createElement("em");
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }

  // ══════════════════════════════════════════════════════
  // Private helpers
  // ══════════════════════════════════════════════════════

  private buildPageNumbers(current: number, total: number): number[] {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: number[] = [1];
    if (current > 3)          pages.push(-1);
    const start = Math.max(2, current - 1);
    const end   = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current < total - 2)  pages.push(-1);
    pages.push(total);
    return pages;
  }

  private notify(
    message: string,
    type: "success" | "error" | "warning" | "info",
  ): void {
    const icons: Record<string, string> = {
      success: "✅",
      error:   "❌",
      warning: "⚠️",
      info:    "ℹ️",
    };
    this.snackBar.open(`${icons[type]} ${message}`, "بستن", {
      duration:           3500,
      horizontalPosition: "center",
      verticalPosition:   "top",
      panelClass:         [`snack-${type}`],
    });
  }
}