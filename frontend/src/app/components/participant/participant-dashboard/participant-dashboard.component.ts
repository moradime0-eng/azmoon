import {
  Component, OnInit, OnDestroy,
  ChangeDetectionStrategy, ChangeDetectorRef
} from '@angular/core';
import { Router } from '@angular/router';
import { Subject, interval, forkJoin } from 'rxjs';
import { takeUntil, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AuthService }               from '../../../services/auth.service';
import { TestService, TestFilter }   from '../../../services/test.service';
import { ExamSessionService }        from '../../../services/exam-session.service';
import { ExamOfflineStorageService } from '../../../services/exam-offline-storage.service';
import { PaginationMeta }            from '../../../services/api.service';
import { Test, TestGroup }           from '../../../models/test.model';
import { SurveyService }             from '../../../features/survey/services/survey.service';

export type TestStatus = 'upcoming' | 'ongoing' | 'finished' | 'completed';

export interface DashboardSurvey {
  _id:            string;
  title:          string;
  slug:           string;
  organization:   string;
  description:    string;
  estimatedMinutes: number;
  startDate:      string | null;
  endDate:        string | null;
  heroIcon:       string;
  heroColor:      string;
  responseStatus: 'not_started' | 'in_progress' | 'paused' | 'completed' | null;
  sessionToken:   string | null;
  completedAt:    string | null;
  startedAt:      string | null;
  currentStep:    string | null;
}

@Component({
  selector:        'app-participant-dashboard',
  templateUrl:     './participant-dashboard.component.html',
  styleUrls:       ['./participant-dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParticipantDashboardComponent implements OnInit, OnDestroy {

  participant:    any    = null;
  availableTests: Test[] = [];
  isLoading        = true;
  isSyncingTime    = true;

  // ── Surveys ─────────────────────────────────────────────
  mySurveys:       DashboardSurvey[] = [];
  isSurveysLoading = false;
  surveysError:    string | null = null;
  activeSurveyTab: 'surveys' | 'tests' = 'tests';

  // ── Pagination ───────────────────────────────────────────
  pagination: PaginationMeta = {
    total:       0,
    page:        1,
    limit:       9,
    totalPages:  0,
    hasNextPage: false,
    hasPrevPage: false,
  };

  readonly limitOptions = [6, 9, 12, 18];

  // ── Filters ──────────────────────────────────────────────
  searchTerm   = '';
  activeFilter: 'all' | 'ongoing' | 'upcoming' = 'all';
  statusCounts = { ongoing: 0, upcoming: 0, total: 0 };

  // ── Groups ───────────────────────────────────────────────
  testGroups:      TestGroup[] = [];
  selectedGroupId: string      = '';
  isGroupsLoading              = false;

  // ── Code Dialog ──────────────────────────────────────────
  showCodeDialog = false;
  codeInput      = '';
  codeLoading    = false;
  codeError:     string | null = null;
  resolvedTest:  Test | null   = null;

  // ── Code-Required Dialog ─────────────────────────────────
  showCodeRequiredDialog = false;
  codeRequiredTestId     = '';
  codeRequiredTestCode   = '';
  codeRequiredInput      = '';
  codeRequiredLoading    = false;
  codeRequiredError:     string | null = null;

  private destroy$      = new Subject<void>();
  private searchSubject = new Subject<string>();

  constructor(
    public  authService:   AuthService,
    private testService:   TestService,
    private examSession:   ExamSessionService,
    private offline:       ExamOfflineStorageService,
    private router:        Router,
    private cdr:           ChangeDetectorRef,
    private surveyService: SurveyService,
  ) {}

  // ══════════════════════════════════════════════════════════
  // Lifecycle
  // ══════════════════════════════════════════════════════════

  ngOnInit(): void {
    this.participant = this.authService.getUser();
    this.cleanStaleOfflineData();

    this.examSession.syncServerTime()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.isSyncingTime = false;
        this.loadTestGroups();
        this.loadAvailableTests();
        this.loadStatusCounts();
        this.loadMySurveys();
        this.cdr.markForCheck();
      });

    this.searchSubject
      .pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => {
        this.pagination.page = 1;
        this.loadAvailableTests();
      });

    // بروزرسانی UI هر ثانیه برای نمایش تایمر
    interval(1000)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.cdr.markForCheck());

    // sync ساعت سرور هر ۵ دقیقه
    interval(5 * 60 * 1000)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.examSession.syncServerTime()
          .pipe(takeUntil(this.destroy$))
          .subscribe(() => this.cdr.markForCheck());
      });

    // بروزرسانی لیست آزمون‌ها هر ۱۰ ثانیه
    interval(10_000)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.loadAvailableTests(true);
        this.loadStatusCounts();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private cleanStaleOfflineData(): void {
    const stored   = this.examSession.loadFromStorage();
    const snapshot = this.offline.loadSnapshot();
    if (!snapshot) return;
    if (!stored.token) { this.offline.clearAll(); return; }
    if (snapshot.sessionToken !== stored.token) this.offline.clearAll();
  }

  // ══════════════════════════════════════════════════════════
  // Surveys
  // ══════════════════════════════════════════════════════════

  loadMySurveys(): void {
    const user = this.participant;
    if (!user?.phoneNumber) return;

    this.isSurveysLoading = true;
    this.surveysError     = null;
    this.cdr.markForCheck();

    this.surveyService
      .getMySurveys(user.phoneNumber, user.nationalCode || '')
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.isSurveysLoading = false;
          this.mySurveys        = res.success ? (res.surveys || []) : [];
          this.cdr.markForCheck();
        },
        error: () => {
          this.isSurveysLoading = false;
          this.surveysError     = 'خطا در بارگذاری پرسشنامه‌ها';
          this.cdr.markForCheck();
        },
      });
  }

  // ── Survey status helpers ──────────────────────────────

  getSurveyStatusLabel(survey: DashboardSurvey): string {
    const map: Record<string, string> = {
      completed:   'تکمیل شده',
      in_progress: 'در حال انجام',
      paused:      'متوقف شده',
      not_started: 'شروع نشده',
    };
    return survey.responseStatus
      ? (map[survey.responseStatus] || 'شروع نشده')
      : 'شروع نشده';
  }

  getSurveyStatusClass(survey: DashboardSurvey): string {
    const map: Record<string, string> = {
      completed:   'survey-badge-completed',
      in_progress: 'survey-badge-progress',
      paused:      'survey-badge-paused',
      not_started: 'survey-badge-new',
    };
    return survey.responseStatus
      ? (map[survey.responseStatus] || 'survey-badge-new')
      : 'survey-badge-new';
  }

  getSurveyActionLabel(survey: DashboardSurvey): string {
    switch (survey.responseStatus) {
      case 'completed':   return 'مشاهده نتیجه';
      case 'in_progress': return 'ادامه پرسشنامه';
      case 'paused':      return 'ادامه پرسشنامه';
      default:            return 'شروع پرسشنامه';
    }
  }

  getSurveyActionIcon(survey: DashboardSurvey): string {
    switch (survey.responseStatus) {
      case 'completed':   return 'check_circle';
      case 'in_progress': return 'play_circle';
      case 'paused':      return 'play_circle';
      default:            return 'assignment';
    }
  }

  getSurveyBtnClass(survey: DashboardSurvey): string {
    switch (survey.responseStatus) {
      case 'completed':   return 'btn-survey-completed';
      case 'in_progress':
      case 'paused':      return 'btn-survey-resume';
      default:            return 'btn-survey-start';
    }
  }

  canStartSurvey(survey: DashboardSurvey): boolean {
    return survey.responseStatus !== 'completed';
  }

  // ── Start survey ───────────────────────────────────────

  startSurvey(survey: DashboardSurvey): void {
    if (survey.responseStatus === 'completed') return;

    const user = this.participant;
    if (!user?.phoneNumber) {
      alert('اطلاعات کاربری یافت نشد');
      return;
    }

    // اگر توکن فعال دارد مستقیم برو
    if (
      survey.sessionToken &&
      (survey.responseStatus === 'in_progress' || survey.responseStatus === 'paused')
    ) {
      localStorage.setItem(`survey_token_${survey.slug}`, survey.sessionToken);
      this.router.navigate(['/survey', survey.slug]);
      return;
    }

    // درخواست verify برای شروع جدید
    this.surveyService
      .verifyAndStart(
        survey.slug,
        user.phoneNumber,
        user.nationalCode || '',
        navigator.userAgent,
        `${window.innerWidth}x${window.innerHeight}`,
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (res.success) {
            localStorage.setItem(`survey_token_${survey.slug}`, res.sessionToken);
            this.router.navigate(['/survey', survey.slug]);
          }
        },
        error: (err) => {
          alert(err?.error?.message || 'خطا در شروع پرسشنامه');
        },
      });
  }

  // ── Survey counts ──────────────────────────────────────

  get mySurveysCount(): number {
    return this.mySurveys.length;
  }

  get pendingSurveysCount(): number {
    return this.mySurveys.filter(
      (s) => !s.responseStatus || s.responseStatus !== 'completed'
    ).length;
  }

  get completedSurveysCount(): number {
    return this.mySurveys.filter(
      (s) => s.responseStatus === 'completed'
    ).length;
  }

  trackBySurveyId(index: number, survey: DashboardSurvey): string {
    return survey._id || String(index);
  }

  // ══════════════════════════════════════════════════════════
  // Test Groups
  // ══════════════════════════════════════════════════════════

  private loadTestGroups(): void {
    this.isGroupsLoading = true;
    this.testService
      .getTestGroups({ page: 1, limit: 100, isActive: true })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, testGroups }) => {
          this.testGroups      = success ? testGroups : [];
          this.isGroupsLoading = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.testGroups      = [];
          this.isGroupsLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  onGroupFilterChange(groupId: string): void {
    this.selectedGroupId = groupId;
    this.pagination.page = 1;
    this.loadAvailableTests();
  }

  getGroupName(groupId: string): string {
    if (!groupId) return '';
    return this.testGroups.find((g) => g._id === groupId)?.name ?? '';
  }

  getTestGroupName(test: Test): string {
    const tAny = test as any;
    if (!tAny.testGroupId) return '';
    if (typeof tAny.testGroupId === 'object') return tAny.testGroupId.name ?? '';
    return this.getGroupName(tAny.testGroupId as string);
  }

  // ══════════════════════════════════════════════════════════
  // Load Tests
  // ══════════════════════════════════════════════════════════

  private buildFilter(): TestFilter {
    const filter: TestFilter = {
      page:            this.pagination.page,
      limit:           this.pagination.limit,
      sortBy:          'startTime',
      sortOrder:       'asc',
      excludeFinished: 'true',
    };

    if (this.searchTerm.trim())  filter.search      = this.searchTerm.trim();
    if (this.selectedGroupId)    filter.testGroupId  = this.selectedGroupId;

    if (this.activeFilter === 'upcoming') {
      filter.startFrom = this.examSession.getServerNow().toISOString();
    }

    return filter;
  }

  private loadAvailableTests(silent = false): void {
    if (!silent) this.isLoading = true;

    this.testService
      .getAllTests(this.buildFilter())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (response.success) {
            let tests = response.tests;
            if (this.activeFilter === 'ongoing') {
              tests = tests.filter((t) => this.getStatus(t) === 'ongoing');
            }
            this.availableTests = tests;
            this.pagination     = response.pagination;
          }
          if (!silent) this.isLoading = false;
          this.cdr.markForCheck();
        },
        error: () => {
          if (!silent) this.isLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  private loadStatusCounts(): void {
    const nowIso      = this.examSession.getServerNow().toISOString();
    const groupFilter = this.selectedGroupId
      ? { testGroupId: this.selectedGroupId }
      : {};

    forkJoin({
      totalResp: this.testService.getAllTests({
        page: 1, limit: 1, excludeFinished: 'true', ...groupFilter,
      }),
      upcomingResp: this.testService.getAllTests({
        page: 1, limit: 1, startFrom: nowIso, excludeFinished: 'true', ...groupFilter,
      }),
    })
    .pipe(takeUntil(this.destroy$))
    .subscribe({
      next: ({ totalResp, upcomingResp }) => {
        if (totalResp.success)    this.statusCounts.total    = totalResp.pagination.total;
        if (upcomingResp.success) this.statusCounts.upcoming = upcomingResp.pagination.total;
        this.statusCounts.ongoing = Math.max(
          0, this.statusCounts.total - this.statusCounts.upcoming
        );
        this.cdr.markForCheck();
      },
    });
  }

  // ══════════════════════════════════════════════════════════
  // Pagination
  // ══════════════════════════════════════════════════════════

  goToPage(page: number): void {
    if (page < 1 || page > this.pagination.totalPages) return;
    this.pagination.page = page;
    this.loadAvailableTests();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onLimitChange(newLimit: number): void {
    this.pagination.limit = newLimit;
    this.pagination.page  = 1;
    this.loadAvailableTests();
  }

  get pageNumbers(): number[] {
    const total   = this.pagination.totalPages;
    const current = this.pagination.page;
    const pages:  number[] = [];
    let start = Math.max(1, current - 2);
    let end   = Math.min(total, start + 4);
    if (end - start < 4) start = Math.max(1, end - 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  // ══════════════════════════════════════════════════════════
  // Filter Controls
  // ══════════════════════════════════════════════════════════

  onSearchChange(value: string): void {
    this.searchTerm = value;
    this.searchSubject.next(value);
  }

  setFilter(filter: 'all' | 'ongoing' | 'upcoming'): void {
    this.activeFilter    = filter;
    this.pagination.page = 1;
    this.loadAvailableTests();
  }

  resetFilters(): void {
    this.searchTerm      = '';
    this.activeFilter    = 'all';
    this.selectedGroupId = '';
    this.pagination.page = 1;
    this.loadAvailableTests();
    this.loadStatusCounts();
  }

  get hasActiveFilters(): boolean {
    return !!this.searchTerm.trim() ||
           this.activeFilter !== 'all' ||
           !!this.selectedGroupId;
  }

  // ══════════════════════════════════════════════════════════
  // Status Helpers
  // ══════════════════════════════════════════════════════════

  getStatus(test: Test): TestStatus {
    const tAny     = test as any;
    const startStr = tAny.actualStartTime || tAny.startTime;
    return this.examSession.getTestStatus(startStr, tAny.duration) as TestStatus;
  }

  isResumeAllowed(test: Test): boolean {
    return (test as any).resumeAllowed === true;
  }

  isCompleted(test: Test): boolean {
    return (test as any).completedResult === true && !this.isResumeAllowed(test);
  }

  hasTestCode(test: Test): boolean {
    return !!(test as any).testCode;
  }

  getStatusLabel(test: Test): string {
    if (this.isResumeAllowed(test)) return 'اجازه ادامه';
    if (this.isCompleted(test))     return 'ثبت شده';
    const map: Record<TestStatus, string> = {
      upcoming:  'برگزاری آینده',
      ongoing:   'در حال برگزاری',
      finished:  'پایان یافته',
      completed: 'ثبت شده',
    };
    return map[this.getStatus(test)];
  }

  canStart(test: Test): boolean {
    return this.getStatus(test) === 'ongoing' && !this.isCompleted(test);
  }

  getActionLabel(test: Test): string {
    if (this.isResumeAllowed(test)) return 'ادامه آزمون';
    if (this.isCompleted(test))     return 'ثبت شده';
    if (this.canStart(test))        return 'شروع آزمون';
    return 'هنوز شروع نشده';
  }

  getActionIcon(test: Test): string {
    if (this.isResumeAllowed(test)) return 'replay';
    if (this.isCompleted(test))     return 'check_circle';
    if (this.canStart(test))        return 'play_arrow';
    return 'lock_clock';
  }

  getDelayMinutes(test: Test): number    { return (test as any).delayMinutes ?? 0; }
  hasDelay(test: Test): boolean          { return this.getDelayMinutes(test) > 0; }
  getActualStartTime(test: Test): string { return (test as any).actualStartTime ?? ''; }

  formatActualStartTime(test: Test): string {
    const str = this.getActualStartTime(test);
    if (!str) return '';
    const d = new Date(str);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  }

  // ══════════════════════════════════════════════════════════
  // Format Helpers
  // ══════════════════════════════════════════════════════════

  formatDate(dateStr: string | undefined | null): string {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('fa-IR');
  }

  formatTime(dateStr: string | undefined | null): string {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  }

  getCountdown(test: Test): string {
    const tAny     = test as any;
    const startStr = tAny.actualStartTime || tAny.startTime;
    const diffMs   = this.examSession.getMsUntilStart(startStr);
    if (diffMs <= 0) return '';
    const totalSec = Math.floor(diffMs / 1000);
    const days     = Math.floor(totalSec / 86400);
    const hours    = Math.floor((totalSec % 86400) / 3600);
    const minutes  = Math.floor((totalSec % 3600) / 60);
    const seconds  = totalSec % 60;
    if (days > 0)  return `${days} روز و ${hours} ساعت دیگر`;
    if (hours > 0) return `${hours}:${this.pad(minutes)}:${this.pad(seconds)}`;
    return `${minutes}:${this.pad(seconds)}`;
  }

  getRemainingTime(test: Test): string {
    const tAny     = test as any;
    const startStr = tAny.actualStartTime || tAny.startTime;
    const diffMs   = this.examSession.getRemainingMs(startStr, tAny.duration);
    if (diffMs <= 0) return '۰:۰۰';
    const totalSec = Math.floor(diffMs / 1000);
    const hours    = Math.floor(totalSec / 3600);
    const minutes  = Math.floor((totalSec % 3600) / 60);
    const seconds  = totalSec % 60;
    if (hours > 0) return `${hours}:${this.pad(minutes)}:${this.pad(seconds)}`;
    return `${minutes}:${this.pad(seconds)}`;
  }

  private pad(n: number): string {
    return n.toString().padStart(2, '0');
  }

  // ══════════════════════════════════════════════════════════
  // Getters
  // ══════════════════════════════════════════════════════════

  get ongoingCount():        number { return this.statusCounts.ongoing; }
  get upcomingCount():       number { return this.statusCounts.upcoming; }
  get totalAvailableCount(): number {
    return this.statusCounts.total || this.pagination.total;
  }
  get participantInitial(): string {
    return this.participant?.fullName?.charAt(0) ?? '؟';
  }

  // ══════════════════════════════════════════════════════════
  // Start Test
  // ══════════════════════════════════════════════════════════

  startTest(test: Test): void {
    if (!this.canStart(test) && !this.isResumeAllowed(test)) return;

    const testId   = String((test as any)._id || (test as any).id);
    const testCode = ((test as any).testCode as string | null | undefined) ?? null;

    if (testCode) {
      this.openCodeRequiredDialog(testId, testCode);
    } else {
      localStorage.removeItem('pendingTestCode');
      this.router.navigate(['/test', testId]);
    }
  }

  // ══════════════════════════════════════════════════════════
  // Code-Required Dialog
  // ══════════════════════════════════════════════════════════

  openCodeRequiredDialog(testId: string, requiredCode: string): void {
    this.codeRequiredTestId     = testId;
    this.codeRequiredTestCode   = requiredCode;
    this.codeRequiredInput      = '';
    this.codeRequiredError      = null;
    this.codeRequiredLoading    = false;
    this.showCodeRequiredDialog = true;
    this.cdr.markForCheck();
  }

  closeCodeRequiredDialog(): void {
    this.showCodeRequiredDialog = false;
    this.codeRequiredTestId     = '';
    this.codeRequiredTestCode   = '';
    this.codeRequiredInput      = '';
    this.codeRequiredError      = null;
    this.codeRequiredLoading    = false;
    this.cdr.markForCheck();
  }

  confirmCodeRequired(): void {
    const entered  = this.codeRequiredInput.trim().toUpperCase();
    const required = this.codeRequiredTestCode.trim().toUpperCase();

    if (!entered) {
      this.codeRequiredError = 'لطفاً کد آزمون را وارد کنید';
      this.cdr.markForCheck();
      return;
    }

    if (entered !== required) {
      this.codeRequiredError = 'کد آزمون اشتباه است. لطفاً دوباره بررسی کنید.';
      this.cdr.markForCheck();
      return;
    }

    this.codeRequiredError      = null;
    this.showCodeRequiredDialog = false;
    localStorage.setItem('pendingTestCode', entered);
    this.router.navigate(['/test', this.codeRequiredTestId]);
  }

  // ══════════════════════════════════════════════════════════
  // Enter Test Code Dialog
  // ══════════════════════════════════════════════════════════

  openCodeDialog(): void {
    this.showCodeDialog = true;
    this.codeInput      = '';
    this.codeError      = null;
    this.resolvedTest   = null;
    this.cdr.markForCheck();
  }

  closeCodeDialog(): void {
    this.showCodeDialog = false;
    this.codeInput      = '';
    this.codeError      = null;
    this.resolvedTest   = null;
    this.cdr.markForCheck();
  }

  lookupCode(): void {
    const code = this.codeInput.trim();
    if (!code) {
      this.codeError = 'لطفاً کد آزمون را وارد کنید';
      this.cdr.markForCheck();
      return;
    }

    this.codeLoading  = true;
    this.codeError    = null;
    this.resolvedTest = null;
    this.cdr.markForCheck();

    this.testService
      .getTestByCode(code)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.codeLoading = false;

          if (!res.success || !res.test) {
            this.codeError = 'آزمونی با این کد یافت نشد';
            this.cdr.markForCheck();
            return;
          }

          const test   = res.test;
          const status = this.getStatus(test);

          if (status === 'finished') {
            this.codeError    = 'این آزمون به پایان رسیده است و امکان ورود وجود ندارد.';
            this.resolvedTest = null;
            this.cdr.markForCheck();
            return;
          }

          if (status === 'upcoming') {
            const tAny      = test as any;
            const startStr  = tAny.actualStartTime || tAny.startTime;
            const formatted = this.formatDate(tAny.testDate);
            const time      = this.formatTime(startStr);
            this.codeError    = `این آزمون هنوز شروع نشده است. زمان شروع: ${formatted} ساعت ${time}`;
            this.resolvedTest = null;
            this.cdr.markForCheck();
            return;
          }

          if (this.isCompleted(test)) {
            this.codeError    = 'شما قبلاً در این آزمون شرکت کرده‌اید.';
            this.resolvedTest = null;
            this.cdr.markForCheck();
            return;
          }

          this.resolvedTest = test;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.codeLoading = false;
          this.codeError   = err?.error?.message || 'خطا در بررسی کد آزمون';
          this.cdr.markForCheck();
        },
      });
  }

  startByCode(): void {
    if (!this.resolvedTest) return;

    const status = this.getStatus(this.resolvedTest);

    if (status === 'finished') {
      this.codeError    = 'این آزمون به پایان رسیده است.';
      this.resolvedTest = null;
      this.cdr.markForCheck();
      return;
    }

    if (status === 'upcoming') {
      this.codeError    = 'این آزمون هنوز شروع نشده است.';
      this.resolvedTest = null;
      this.cdr.markForCheck();
      return;
    }

    const id   = String((this.resolvedTest as any)._id || (this.resolvedTest as any).id);
    const code = this.codeInput.trim().toUpperCase();
    localStorage.setItem('pendingTestCode', code);
    this.showCodeDialog = false;
    this.router.navigate(['/test', id]);
  }

  // ══════════════════════════════════════════════════════════
  // Auth
  // ══════════════════════════════════════════════════════════

  logout(): void {
    this.examSession.clearStorage();
    this.offline.clearAll();
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  // ══════════════════════════════════════════════════════════
  // Track By
  // ══════════════════════════════════════════════════════════

  trackByTestId(index: number, test: Test): string {
    return String((test as any)._id || (test as any).id || index);
  }
}
