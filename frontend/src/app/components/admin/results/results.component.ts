import {
  Component,
  OnInit,
  OnDestroy,
  ViewChild,
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from "@angular/core";
import { MatSort } from "@angular/material/sort";
import { ActivatedRoute } from "@angular/router";
import { MatDialog } from "@angular/material/dialog";
import { MatDatepickerInputEvent } from "@angular/material/datepicker";
import { MAT_DATE_LOCALE } from "@angular/material/core";
import { provideDateFnsAdapter } from "ngx-material-date-fns-adapter";
import { faIR } from "date-fns/locale";
import { Subject, of } from "rxjs";
import {
  debounceTime,
  distinctUntilChanged,
  takeUntil,
  catchError,
} from "rxjs/operators";

import {
  TestService,
  ResultFilter,
  TestResultsWithStats,
} from "../../../services/test.service";
import { PaginationMeta } from "../../../services/api.service";
import { TestResult } from "../../../models/test.model";
import { ResultDetailComponent } from "../result-detail/result-detail.component";
import { ExamSessionService } from "../../../services/exam-session.service";
import { MatSnackBar } from "@angular/material/snack-bar";
import { ExportService } from "../../../services/export.service";
import { HttpClient, HttpHeaders } from "@angular/common/http";
import { environment } from "../../../../environments/environment";

// ── Upload file info ──────────────────────────────────────
export interface ParticipantUploadInfo {
  sessionToken: string;
  originalName: string;
  fileSize: number;
  mimeType: string;
  filePath: string;
  uploadedAt: string;
}

export type UploadMap = Map<string, ParticipantUploadInfo[]>;

@Component({
  selector: "app-results",
  templateUrl: "./results.component.html",
  styleUrls: ["./results.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    provideDateFnsAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: faIR },
  ],
})
export class ResultsComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild(MatSort) sort!: MatSort;

  displayedColumns: string[] = [
    "participant",
    "phone",
    "nationalCode",
    "score",
    "duration",
    "date",
    "status",
    "uploadedFiles",
    "actions",
  ];

  results: TestResult[] = [];

  pagination: PaginationMeta = {
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  };

  readonly limitOptions = [5, 10, 25, 50, 100];

  sortBy: ResultFilter["sortBy"] = "createdAt";
  sortOrder: "asc" | "desc" = "desc";

  searchTerm = "";
  selectedTestId: string | null = null;
  isCompleted = "";
  isFullyGraded = "";

  dateFromValue: Date | null = null;
  dateToValue: Date | null = null;
  dateFrom = "";
  dateTo = "";

  tests: any[] = [];
  isTestsLoading = false;

  testStats: TestResultsWithStats["stats"] | null = null;

  isLoading = true;
  isExporting = false;

  selectedTestMeta: any | null = null;
  isSelectedTestMetaLoading = false;

  // ── Upload tracking ──────────────────────────────────
  uploadMap: UploadMap = new Map();
  isLoadingUploads = false;
  downloadingFiles = new Set<string>();

  // ── Upload dialog ────────────────────────────────────
  showUploadDialog = false;
  uploadDialogFiles: ParticipantUploadInfo[] = [];
  uploadDialogParticipantName = "";
  uploadDialogResult: any = null;

  private testMetaCache = new Map<string, any>();
  private searchSubject = new Subject<string>();
  private destroy$ = new Subject<void>();
  private reSyncTimer: any = null;

  constructor(
    private testService: TestService,
    private route: ActivatedRoute,
    private dialog: MatDialog,
    private examSessionService: ExamSessionService,
    private snackBar: MatSnackBar,
    private exportService: ExportService,
    private cdr: ChangeDetectorRef,
    private http: HttpClient,
  ) {}

  // ══════════════════════════════════════════════════════
  // Lifecycle
  // ══════════════════════════════════════════════════════

  ngOnInit(): void {
    this.searchSubject
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => {
        this.pagination.page = 1;
        this.loadData();
      });

    this.examSessionService
      .syncServerTime()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.loadTests();
        this.cdr.markForCheck();
      });

    this.route.queryParams
      .pipe(takeUntil(this.destroy$))
      .subscribe((params) => {
        const routeTestId =
          typeof params["testId"] === "string" &&
          params["testId"] &&
          params["testId"] !== "null"
            ? params["testId"]
            : null;

        this.selectedTestId = routeTestId;
        this.selectedTestMeta = null;
        this.testStats = null;
        this.pagination.page = 1;
        this.uploadMap = new Map();
        this.loadData();
      });

    this.reSyncTimer = setInterval(() => {
      this.examSessionService
        .syncServerTime()
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => this.cdr.markForCheck());
    }, 5 * 60 * 1000);
  }

  ngAfterViewInit(): void {
    if (this.sort) {
      this.sort.sortChange
        .pipe(takeUntil(this.destroy$))
        .subscribe((sortState) => {
          this.sortBy = this.mapSortActive(sortState.active);
          this.sortOrder = (sortState.direction || "desc") as "asc" | "desc";
          this.pagination.page = 1;
          this.loadData();
        });
    }
  }

  ngOnDestroy(): void {
    if (this.reSyncTimer) clearInterval(this.reSyncTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Private helpers
  // ══════════════════════════════════════════════════════

  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem("token");
    let headers = new HttpHeaders();
    if (token) headers = headers.set("Authorization", `Bearer ${token}`);
    return headers;
  }

  private mapSortActive(active: string): ResultFilter["sortBy"] {
    const map: Record<string, ResultFilter["sortBy"]> = {
      participant: "createdAt",
      score: "score",
      duration: "duration",
      date: "createdAt",
    };
    return map[active] ?? "createdAt";
  }

  private toISODateString(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  private buildFilter(): ResultFilter {
    const filter: ResultFilter = {
      page: this.pagination.page,
      limit: this.pagination.limit,
      sortBy: this.sortBy,
      sortOrder: this.sortOrder,
    };
    if (this.searchTerm.trim()) filter.search = this.searchTerm.trim();
    if (this.isCompleted !== "") filter.isCompleted = this.isCompleted;
    if (this.isFullyGraded !== "") filter.isFullyGraded = this.isFullyGraded;
    if (this.dateFrom) filter.dateFrom = this.dateFrom;
    if (this.dateTo) filter.dateTo = this.dateTo;
    return filter;
  }

  private hydrateTestCacheFromResults(results: TestResult[]): void {
    for (const result of results) {
      const test = (result as any)?.testId;
      if (test && typeof test === "object" && test._id) {
        this.testMetaCache.set(String(test._id), test);
      }
    }
  }

  private getDateStamp(): string {
    const now = this.examSessionService.getServerNow();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  }

  private extractParticipantId(result: any): string | null {
    const pid = result?.participantId;
    if (!pid) return null;
    if (typeof pid === "string") return pid;
    if (typeof pid === "object" && pid._id) return String(pid._id);
    return null;
  }

  // ══════════════════════════════════════════════════════
  // Upload tracking
  // ══════════════════════════════════════════════════════

  private loadUploadsForTest(testId: string): void {
    if (!testId) return;

    this.isLoadingUploads = true;
    this.cdr.markForCheck();

    this.http
      .get<any>(`${environment.apiUrl}/exam/upload/test/${testId}`, {
        headers: this.getAuthHeaders(),
      })
      .pipe(
        takeUntil(this.destroy$),
        catchError((err) => {
          console.error("[ResultsComponent] Failed to load uploads:", err);
          return of({ success: false, files: [] });
        }),
      )
      .subscribe((response) => {
        this.isLoadingUploads = false;

        if (!response?.success || !Array.isArray(response.files)) {
          this.uploadMap = new Map();
          this.cdr.markForCheck();
          return;
        }

        const newMap: UploadMap = new Map();

        for (const file of response.files) {
          const rawPid = file.participantId;
          const pid =
            rawPid && typeof rawPid === "object" && rawPid._id
              ? String(rawPid._id)
              : String(rawPid || "");

          if (!pid) continue;

          const arr = newMap.get(pid) || [];
          arr.push({
            sessionToken: file.sessionToken || "",
            originalName: file.originalName || "",
            fileSize: file.fileSize || 0,
            mimeType: file.mimeType || "application/octet-stream",
            filePath: file.filePath || "",
            uploadedAt: file.uploadedAt || "",
          });
          newMap.set(pid, arr);
        }

        this.uploadMap = newMap;
        this.cdr.markForCheck();
      });
  }

  getUploadedFiles(result: any): ParticipantUploadInfo[] {
    const pid = this.extractParticipantId(result);
    if (!pid) return [];
    return this.uploadMap.get(pid) || [];
  }

  hasUploads(result: any): boolean {
    return this.getUploadedFiles(result).length > 0;
  }

  getUploadCount(result: any): number {
    return this.getUploadedFiles(result).length;
  }

  // ══════════════════════════════════════════════════════
  // Upload Dialog
  // ══════════════════════════════════════════════════════

  openUploadDialog(result: any): void {
    const files = this.getUploadedFiles(result);
    if (files.length === 0) return;

    this.uploadDialogFiles = files;
    this.uploadDialogParticipantName =
      result?.participantInfo?.fullName || "شرکت‌کننده";
    this.uploadDialogResult = result;
    this.showUploadDialog = true;
    this.cdr.markForCheck();
  }

  closeUploadDialog(): void {
    this.showUploadDialog = false;
    this.uploadDialogFiles = [];
    this.uploadDialogParticipantName = "";
    this.uploadDialogResult = null;
    this.cdr.markForCheck();
  }

  // ══════════════════════════════════════════════════════
  // Download file
  // ══════════════════════════════════════════════════════

  downloadFile(file: ParticipantUploadInfo): void {
    if (!file.filePath) return;

    const key = file.filePath;
    if (this.downloadingFiles.has(key)) return;

    this.downloadingFiles.add(key);
    this.cdr.markForCheck();

    this.http
      .get(
        `${environment.apiUrl}/exam/upload/download?filePath=${encodeURIComponent(file.filePath)}`,
        {
          headers: this.getAuthHeaders(),
          responseType: "blob",
        },
      )
      .pipe(
        takeUntil(this.destroy$),
        catchError((err) => {
          console.error("[ResultsComponent] Download error:", err);
          this.snackBar.open("❌ خطا در دانلود فایل", "بستن", {
            duration: 3000,
          });
          this.downloadingFiles.delete(key);
          this.cdr.markForCheck();
          return of(null);
        }),
      )
      .subscribe((blob) => {
        this.downloadingFiles.delete(key);
        this.cdr.markForCheck();

        if (!blob) return;

        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = file.originalName || "exam-file";
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);

        this.snackBar.open(
          `✅ فایل "${file.originalName}" دانلود شد`,
          "",
          { duration: 3000 },
        );
      });
  }

  isFileDownloading(file: ParticipantUploadInfo): boolean {
    return this.downloadingFiles.has(file.filePath);
  }

  // ══════════════════════════════════════════════════════
  // Load data
  // ══════════════════════════════════════════════════════

  loadTests(): void {
    this.isTestsLoading = true;
    this.testService.getAllTests({ page: 1, limit: 100 }).subscribe({
      next: (response) => {
        if (response.success) this.tests = response.tests;
        this.isTestsLoading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error("Error loading tests:", err);
        this.isTestsLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  loadData(): void {
    const selectedId = this.selectedTestId;

    if (selectedId) {
      this.loadUploadsForTest(selectedId);

      const cached = this.testMetaCache.get(selectedId);
      if (cached) {
        this.selectedTestMeta = cached;
        this.loadTestResults(selectedId);
      } else {
        this.loadSelectedTestMetaAndThenResults(selectedId);
      }
    } else {
      this.uploadMap = new Map();
      this.selectedTestMeta = null;
      this.loadAllResults();
    }
  }

  private loadSelectedTestMetaAndThenResults(testId: string): void {
    const cached = this.testMetaCache.get(testId);
    if (cached) {
      this.selectedTestMeta = cached;
      this.loadTestResults(testId);
      return;
    }

    this.isLoading = true;
    this.isSelectedTestMetaLoading = true;
    this.cdr.markForCheck();

    this.testService
      .getTest(testId, {
        questionPage: 1,
        questionLimit: 1000,
        participantPage: 1,
        participantLimit: 1,
      })
      .subscribe({
        next: (response: any) => {
          if (response?.success && response.test) {
            this.testMetaCache.set(testId, response.test);
            if (this.selectedTestId === testId) {
              this.selectedTestMeta = response.test;
            }
          }
          this.isSelectedTestMetaLoading = false;
          this.loadTestResults(testId);
          this.cdr.markForCheck();
        },
        error: (err) => {
          console.error("Error loading selected test meta:", err);
          this.isSelectedTestMetaLoading = false;
          this.loadTestResults(testId);
          this.cdr.markForCheck();
        },
      });
  }

  loadAllResults(): void {
    this.isLoading = true;
    this.testStats = null;
    this.cdr.markForCheck();

    this.testService.getResults(this.buildFilter()).subscribe({
      next: (response) => {
        if (response.success) {
          this.results = response.results;
          this.pagination = response.pagination;
          this.hydrateTestCacheFromResults(this.results);
        }
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error("Error loading results:", err);
        this.isLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  loadTestResults(testId: string): void {
    this.isLoading = true;
    this.cdr.markForCheck();

    this.testService.getTestResults(testId, this.buildFilter()).subscribe({
      next: (response) => {
        if (response.success) {
          this.results = response.results;
          this.pagination = response.pagination;
          this.testStats = response.stats ?? null;
          this.hydrateTestCacheFromResults(this.results);
        }
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error("Error loading test results:", err);
        this.isLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  // ══════════════════════════════════════════════════════
  // Pagination / filter events
  // ══════════════════════════════════════════════════════

  goToPage(page: number): void {
    if (page < 1 || page > this.pagination.totalPages) return;
    this.pagination.page = page;
    this.loadData();
  }

  onPageChange(page: number): void {
    this.goToPage(page);
  }

  onLimitChange(newLimit: number): void {
    this.pagination.limit = newLimit;
    this.pagination.page = 1;
    this.loadData();
  }

  get pageNumbers(): number[] {
    const total = this.pagination.totalPages;
    const current = this.pagination.page;
    const pages: number[] = [];
    let start = Math.max(1, current - 2);
    let end = Math.min(total, start + 4);
    if (end - start < 4) start = Math.max(1, end - 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  onSearchChange(value: string): void {
    this.searchTerm = value;
    this.searchSubject.next(value);
  }

  onTestSelect(testId: string): void {
    const selectedId = testId && testId !== "null" ? testId : null;
    this.selectedTestId = selectedId;
    this.testStats = null;
    this.selectedTestMeta = null;
    this.uploadMap = new Map();
    this.pagination.page = 1;
    this.loadData();
  }

  onFilterChange(): void {
    this.pagination.page = 1;
    this.loadData();
  }

  onDateFromChange(event: MatDatepickerInputEvent<Date>): void {
    this.dateFrom = event.value ? this.toISODateString(event.value) : "";
    this.onFilterChange();
  }

  onDateToChange(event: MatDatepickerInputEvent<Date>): void {
    this.dateTo = event.value ? this.toISODateString(event.value) : "";
    this.onFilterChange();
  }

  resetFilters(): void {
    this.searchTerm = "";
    this.isCompleted = "";
    this.isFullyGraded = "";
    this.dateFrom = "";
    this.dateTo = "";
    this.dateFromValue = null;
    this.dateToValue = null;
    this.pagination.page = 1;
    this.loadData();
  }

  // ══════════════════════════════════════════════════════
  // Dialog
  // ══════════════════════════════════════════════════════

  viewDetails(result: TestResult): void {
    const ref = this.dialog.open(ResultDetailComponent, {
      width: "95vw",
      maxWidth: "960px",
      maxHeight: "92vh",
      data: { resultId: result._id },
      panelClass: "result-detail-dialog",
      autoFocus: false,
    });

    ref.afterClosed().subscribe((updatedResult: TestResult | null) => {
      if (updatedResult) {
        const index = this.results.findIndex(
          (r) => r._id === updatedResult._id,
        );
        if (index !== -1) {
          this.results[index] = updatedResult;
          this.results = [...this.results];
        }
        const populatedTest = (updatedResult as any)?.testId;
        if (
          populatedTest &&
          typeof populatedTest === "object" &&
          populatedTest._id
        ) {
          const tid = String(populatedTest._id);
          this.testMetaCache.set(tid, populatedTest);
          if (this.selectedTestId === tid) {
            this.selectedTestMeta = populatedTest;
          }
        }
      } else {
        this.loadData();
      }
      this.cdr.markForCheck();
    });
  }

  // ══════════════════════════════════════════════════════
  // Export
  // ══════════════════════════════════════════════════════

  exportResults(): void {
    const selectedId = this.selectedTestId;

    if (!selectedId) {
      this.snackBar.open("⚠️ لطفاً ابتدا یک آزمون انتخاب کنید", "بستن", {
        duration: 3000,
      });
      return;
    }

    this.isExporting = true;
    this.cdr.markForCheck();

    const allFilter: ResultFilter = {
      ...this.buildFilter(),
      page: 1,
      limit: 10000,
    };

    const currentMeta =
      this.selectedTestMeta || this.testMetaCache.get(selectedId);

    const hasFreshMeta =
      currentMeta &&
      Array.isArray(currentMeta.questions) &&
      currentMeta.questions.length > 0;

    if (hasFreshMeta) {
      this.testService.getTestResults(selectedId, allFilter).subscribe({
        next: (response) => {
          if (response.success) {
            this.doExport(response.results, currentMeta, selectedId);
          } else {
            this.snackBar.open("⚠️ خطا در دریافت نتایج", "بستن", {
              duration: 3000,
            });
          }
          this.isExporting = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          console.error("Export error:", err);
          this.snackBar.open("❌ خطا در دریافت نتایج", "بستن", {
            duration: 3000,
          });
          this.isExporting = false;
          this.cdr.markForCheck();
        },
      });
    } else {
      this.testService
        .getTest(selectedId, {
          questionPage: 1,
          questionLimit: 1000,
          participantPage: 1,
          participantLimit: 1,
        })
        .pipe(
          catchError((err) => {
            console.error("Error loading test meta for export:", err);
            return of(null);
          }),
        )
        .subscribe((metaResponse: any) => {
          const loadedMeta =
            metaResponse?.success && metaResponse.test
              ? metaResponse.test
              : null;

          if (loadedMeta) {
            this.testMetaCache.set(selectedId, loadedMeta);
            if (this.selectedTestId === selectedId) {
              this.selectedTestMeta = loadedMeta;
            }
          }

          this.testService.getTestResults(selectedId, allFilter).subscribe({
            next: (response) => {
              if (response.success) {
                this.doExport(
                  response.results,
                  loadedMeta || currentMeta || {},
                  selectedId,
                );
              } else {
                this.snackBar.open("⚠️ خطا در دریافت نتایج", "بستن", {
                  duration: 3000,
                });
              }
              this.isExporting = false;
              this.cdr.markForCheck();
            },
            error: (err) => {
              console.error("Export results error:", err);
              this.snackBar.open("❌ خطا در دریافت نتایج", "بستن", {
                duration: 3000,
              });
              this.isExporting = false;
              this.cdr.markForCheck();
            },
          });
        });
    }
  }

  private doExport(results: any[], testMeta: any, testId: string): void {
    if (!results || results.length === 0) {
      this.snackBar.open("⚠️ هیچ نتیجه‌ای برای خروجی وجود ندارد", "بستن", {
        duration: 3000,
      });
      return;
    }

    const testName =
      testMeta?.title ||
      testMeta?.name ||
      this.tests.find((t) => String(t._id) === String(testId))?.title ||
      "آزمون";

    const fileName = `نتایج_${testName}_${this.getDateStamp()}`;

    try {
      this.exportService.exportResultsToExcel(results, testMeta, fileName);
      this.snackBar.open(
        `✅ فایل اکسل با ${results.length} نتیجه و ${testMeta?.questions?.length ?? 0} سوال دانلود شد`,
        "بستن",
        { duration: 5000, panelClass: ["snack-success"] },
      );
    } catch (err) {
      console.error("Excel generation error:", err);
      this.snackBar.open("❌ خطا در ساخت فایل اکسل", "بستن", {
        duration: 3000,
      });
    }
  }

  // ══════════════════════════════════════════════════════
  // Score helpers
  // ══════════════════════════════════════════════════════

  getScoreValue(result: any): number {
    if (result?.score !== null && result?.score !== undefined)
      return Number(result.score);
    if (result?.finalScore !== null && result?.finalScore !== undefined)
      return Number(result.finalScore);
    return Number(result?.correctAnswers ?? 0);
  }

  private extractTestId(result: any): string | null {
    const test = result?.testId;
    if (!test) return this.selectedTestId || null;
    if (typeof test === "string") return test;
    if (typeof test === "object" && test._id) return String(test._id);
    return this.selectedTestId || null;
  }

  private sumQuestionWeights(questions: any[]): number {
    if (!Array.isArray(questions) || !questions.length) return 0;
    return questions.reduce((sum: number, q: any) => {
      const w = Number(q?.weight);
      return sum + (Number.isFinite(w) && w > 0 ? w : 1);
    }, 0);
  }

  private getMaxScoreFromTestObject(test: any): number {
    if (!test) return 0;
    if (Array.isArray(test.questions) && test.questions.length)
      return this.sumQuestionWeights(test.questions);
    return 0;
  }

  getMaxScore(result: any): number | null {
    if (
      result?.maxScore !== null &&
      result?.maxScore !== undefined &&
      Number(result.maxScore) > 0
    ) {
      return Number(result.maxScore);
    }

    if (result?.testId && typeof result.testId === "object") {
      const v = this.getMaxScoreFromTestObject(result.testId);
      if (v > 0) return v;
    }

    const testId = this.extractTestId(result);

    if (testId && this.selectedTestId === testId && this.selectedTestMeta) {
      const v = this.getMaxScoreFromTestObject(this.selectedTestMeta);
      if (v > 0) return v;
    }

    if (testId && this.testMetaCache.has(testId)) {
      const v = this.getMaxScoreFromTestObject(this.testMetaCache.get(testId));
      if (v > 0) return v;
    }

    if (testId) {
      const listTest = this.tests.find(
        (t) => String(t._id) === String(testId),
      );
      if (listTest) {
        const v = this.getMaxScoreFromTestObject(listTest);
        if (v > 0) return v;
      }
    }

    return null;
  }

  getScorePercentage(result: any): number {
    const max = this.getMaxScore(result);
    if (!max || max <= 0) return 0;
    return Math.round((this.getScoreValue(result) / max) * 100);
  }

  getScoreColorClass(result: any): string {
    const pct = this.getScorePercentage(result);
    if (pct >= 80) return "score-excellent";
    if (pct >= 60) return "score-good";
    if (pct >= 40) return "score-average";
    return "score-weak";
  }

  getScoreDisplay(result: any): string {
    const score = this.getScoreValue(result);
    const max = this.getMaxScore(result);
    if (!max || max <= 0) return `${score} / —`;
    return `${score} / ${max}`;
  }

  // ══════════════════════════════════════════════════════
  // Stats helpers
  // ══════════════════════════════════════════════════════

  get resultsCount(): number {
    return this.pagination.total;
  }
  get hasResults(): boolean {
    return this.results.length > 0;
  }

  getTotalCompleted(): number {
    if (this.testStats) return this.testStats.totalCompleted;
    return this.results.filter((r) => (r as any).isCompleted).length;
  }

  getHighestScore(): number {
    if (!this.results.length) return 0;
    return Math.max(...this.results.map((r) => this.getScoreValue(r)));
  }

  getAverageDuration(): number {
    if (this.testStats) return this.testStats.avgDuration;
    if (!this.results.length) return 0;
    const sum = this.results.reduce((acc, r) => acc + (r.duration || 0), 0);
    return Math.round(sum / this.results.length);
  }

  // ══════════════════════════════════════════════════════
  // Exam running check
  // ══════════════════════════════════════════════════════

  isExamStillRunning(result: any): boolean {
    const populatedTest = result?.testId;
    if (
      populatedTest &&
      typeof populatedTest === "object" &&
      populatedTest.startTime
    ) {
      return this.isTestRunning(populatedTest);
    }
    if (this.selectedTestMeta) return this.isTestRunning(this.selectedTestMeta);
    const testId = this.extractTestId(result);
    if (testId && this.testMetaCache.has(testId)) {
      return this.isTestRunning(this.testMetaCache.get(testId));
    }
    if (testId) {
      const listTest = this.tests.find(
        (t) => String(t._id) === String(testId),
      );
      if (listTest) return this.isTestRunning(listTest);
    }
    return false;
  }

  private isTestRunning(test: any): boolean {
    if (!test?.startTime || !test?.duration) return false;
    const base = new Date(test.startTime);
    if (isNaN(base.getTime())) return false;

    const delayMs = (Number(test.delayMinutes) || 0) * 60_000;
    const start = new Date(base.getTime() + delayMs);
    const end = new Date(
      start.getTime() + (Number(test.duration) || 0) * 60_000,
    );

    return this.examSessionService.getServerNow() < end;
  }

  // ══════════════════════════════════════════════════════
  // Grading status
  // ══════════════════════════════════════════════════════

  getGradingStatus(result: any): { label: string; cssClass: string } {
    return result.isFullyGraded === true
      ? { label: "تصحیح شده", cssClass: "r-status--graded" }
      : { label: "در انتظار تصحیح", cssClass: "r-status--pending" };
  }

  // ══════════════════════════════════════════════════════
  // Misc helpers
  // ══════════════════════════════════════════════════════

  getInitial(fullName: string | undefined | null): string {
    if (!fullName) return "؟";
    const parts = fullName.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0][0]?.toUpperCase() || "؟";
  }

  formatDuration(seconds: number | undefined | null): string {
    if (!seconds || seconds < 0) return "۰ ثانیه";
    if (seconds < 60) return `${Math.round(seconds)} ثانیه`;
    const minutes = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    if (secs === 0) return `${minutes} دقیقه`;
    return `${minutes}:${secs.toString().padStart(2, "0")}`;
  }

  formatFileSize(bytes: number): string {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  }

  getFileIconName(mimeType: string): string {
    if (mimeType?.startsWith("image/")) return "image";
    if (mimeType?.startsWith("video/")) return "videocam";
    if (mimeType?.startsWith("audio/")) return "audiotrack";
    if (mimeType === "application/pdf") return "picture_as_pdf";
    if (mimeType?.includes("word")) return "description";
    if (mimeType?.includes("excel") || mimeType?.includes("spreadsheet"))
      return "table_chart";
    if (mimeType?.includes("zip") || mimeType?.includes("rar"))
      return "folder_zip";
    return "insert_drive_file";
  }

  goBack(): void {
    window.history.back();
  }

  trackByTestId(index: number, test: any): string {
    return test._id || String(index);
  }

  trackByResultId(index: number, result: TestResult): string {
    return result._id || String(index);
  }

  trackByFilePath(index: number, file: ParticipantUploadInfo): string {
    return file.filePath || String(index);
  }

  // ══════════════════════════════════════════════════════
  // Allow Resume
  // ══════════════════════════════════════════════════════

  allowResume(result: TestResult): void {
    const testId = this.selectedTestId;

    if (!testId) {
      this.snackBar.open("لطفاً ابتدا یک آزمون انتخاب کنید", "بستن", {
        duration: 3000,
      });
      return;
    }

    const participantId =
      result.participantId || (result as any).participantInfo?._id;
    if (!participantId) {
      this.snackBar.open("شناسه شرکت‌کننده یافت نشد", "بستن", {
        duration: 3000,
      });
      return;
    }

    if (!result.isCompleted) {
      this.snackBar.open("این نتیجه هنوز ثبت نهایی نشده است", "بستن", {
        duration: 3000,
      });
      return;
    }

    if (
      confirm(
        `آیا مطمئن هستید که می‌خواهید به ${result.participantInfo?.fullName} اجازه ادامه آزمون را بدهید?\n\nپاسخ‌های قبلی شرکت‌کننده حفظ می‌شود.`,
      )
    ) {
      this.examSessionService
        .adminAllowResume(testId, participantId)
        .subscribe({
          next: (res) => {
            if (res.success) {
              this.snackBar.open(
                "✅ اجازه ادامه آزمون با موفقیت صادر شد",
                "بستن",
                { duration: 4000 },
              );
              this.loadData();
            }
            this.cdr.markForCheck();
          },
          error: (err) => {
            const msg = err.error?.message || "خطا در صدور اجازه";
            this.snackBar.open(msg, "بستن", { duration: 4000 });
            this.cdr.markForCheck();
          },
        });
    }
  }

  canAllowResume(result: TestResult): boolean {
    const testId = this.selectedTestId;
    if (!result.isCompleted || !testId) return false;

    const test = this.tests.find((t) => String(t._id) === String(testId));
    if (!test) return false;

    const examStart = new Date(test.startTime);
    const delayMs = (Number(test.delayMinutes) || 0) * 60_000;
    const start = new Date(examStart.getTime() + delayMs);
    const examEnd = new Date(
      start.getTime() + (Number(test.duration) || 0) * 60_000,
    );

    return this.examSessionService.getServerNow() <= examEnd;
  }
}
