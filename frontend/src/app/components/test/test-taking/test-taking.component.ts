import {
  Component, OnInit, OnDestroy, HostListener,
  ChangeDetectionStrategy, ChangeDetectorRef
} from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { MatDialog }   from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Subject, interval, Subscription, forkJoin, of } from 'rxjs';
import { takeUntil, debounceTime, catchError, finalize } from 'rxjs/operators';
import { trigger, transition, style, animate } from '@angular/animations';

import { TestService }               from '../../../services/test.service';
import { AuthService }               from '../../../services/auth.service';
import { ExamSessionService }        from '../../../services/exam-session.service';
import { ExamTabService }            from '../../../services/exam-tab.service';
import { ExamOfflineStorageService } from '../../../services/exam-offline-storage.service';
import { PaginationMeta }            from '../../../services/api.service';
import { TabMessage }                from '../../../services/exam-tab.service';
import {
  ExamUploadDialogComponent, UploadedFile
} from '../exam-upload-dialog/exam-upload-dialog.component';
import { Question, Test } from '../../../models/test.model';

export type QuestionType = 'test' | 'descriptive' | 'numerical';
export type SaveStatus   = 'saved' | 'saving' | 'pending' | 'error' | 'offline';
export type TimerClass   = 'timer-normal' | 'timer-warning' | 'timer-danger';

export interface AnswerStore {
  multiple:    Map<string, number>;
  descriptive: Map<string, string>;
  numerical:   Map<string, string | null>;
}

interface SessionRestoreData {
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:   Record<string, string | null>;
  flaggedQuestions?:   string[];
  startTime?:          string;
  endTime?:            string;
  datasetId?:          string | null;
  answersSnapshot?:    any;
  duration?:           number;
}

const WARN_5_MIN_SECS         = 300;
const WARN_1_MIN_SECS         = 60;
const AUTOSAVE_INTERVAL_MS    = 30_000;
const AUTOSAVE_DEBOUNCE_MS    = 2_000;
const SNACKBAR_SHORT          = 3_000;
const SNACKBAR_LONG           = 5_000;
const TIME_RESYNC_INTERVAL_MS = 2 * 60 * 1000;
const STATUS_POLL_INTERVAL_MS = 10_000;

@Component({
  selector:        'app-test-taking',
  templateUrl:     './test-taking.component.html',
  styleUrls:       ['./test-taking.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('slideQuestion', [
      transition('* => *', [
        style({ opacity: 0, transform: 'translateY(16px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ]),
    trigger('slidePanel', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-20px) scale(0.97)' }),
        animate('300ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 1, transform: 'translateY(0) scale(1)' }))
      ]),
      transition(':leave', [
        animate('200ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 0, transform: 'translateY(-20px) scale(0.97)' }))
      ])
    ]),
    trigger('fadeOverlay', [
      transition(':enter', [
        style({ opacity: 0 }),
        animate('200ms ease-out', style({ opacity: 1 }))
      ]),
      transition(':leave', [
        animate('200ms ease-in', style({ opacity: 0 }))
      ])
    ])
  ]
})
export class TestTakingComponent implements OnInit, OnDestroy {

  // ── Test data ─────────────────────────────────────────
  test:                Test | null           = null;
  allQuestions:        Question[]            = [];
  questionsPagination: PaginationMeta | null = null;

  // ── Session ───────────────────────────────────────────
  sessionToken      = '';
  sessionValidated  = false;
  selectedDatasetId = '';
  private pendingTestCode = '';
  private currentTestId   = '';

  // ── Navigation ────────────────────────────────────────
  currentQuestionIndex = 0;
  animationKey         = 0;

  // ── Answer store ──────────────────────────────────────
  readonly answerStore: AnswerStore = {
    multiple:    new Map(),
    descriptive: new Map(),
    numerical:   new Map(),
  };

  flaggedQuestions = new Set<string>();

  // ── Timer ─────────────────────────────────────────────
  timeRemaining  = 0;
  startTime      = new Date();
  private examEndTime:  Date | null = null;
  private examDuration: number      = 0;

  // ── UI state ──────────────────────────────────────────
  isLoading    = true;
  isSubmitting = false;
  showSidebar  = true;
  isOffline    = false;
  saveStatus: SaveStatus = 'saved';

  showDescriptionPanel                                   = false;
  activeDescriptionTab: 'test' | 'dataset' | 'testbank' = 'test';

  // ── Descriptions ──────────────────────────────────────
  testDescription     = '';
  datasetDescription  = '';
  testBankDescription = '';
  datasetTitle        = '';
  testBankTitle       = '';

  readonly optionLabels = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];

  uploadedFilesCount = 0;

  // ── Streams ───────────────────────────────────────────
  private destroy$      = new Subject<void>();
  private answerChange$ = new Subject<void>();
  private timerSub:    Subscription | null = null;
  private autoSaveSub: Subscription | null = null;
  private reSyncSub:   Subscription | null = null;

  // ── Warning flags ─────────────────────────────────────
  private warned5Min = false;
  private warned1Min = false;

  // ── Locks ─────────────────────────────────────────────
  private isFlushing      = false;
  private submitInitiated = false;

  // ── Tab takeover state ────────────────────────────────
  private waitingForTakeoverAck = false;

  constructor(
    private testService:  TestService,
    private authService:  AuthService,
    private examSession:  ExamSessionService,
    private examTab:      ExamTabService,
    private offline:      ExamOfflineStorageService,
    private router:       Router,
    private route:        ActivatedRoute,
    private dialog:       MatDialog,
    private snackBar:     MatSnackBar,
    private cdr:          ChangeDetectorRef,
    private sanitizer:    DomSanitizer
  ) {}

  // ══════════════════════════════════════════════════════
  // Lifecycle
  // ══════════════════════════════════════════════════════

  ngOnInit(): void {
    const stored = this.examSession.loadFromStorage();
    this.selectedDatasetId = stored.datasetId ?? '';

    const rawCode = localStorage.getItem('pendingTestCode');
    if (rawCode) {
      this.pendingTestCode = rawCode.trim().toUpperCase();
    }

    this.examTab.conflictDetected$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.handleTabConflict());

    this.examTab.shouldClose$
      .pipe(takeUntil(this.destroy$))
      .subscribe((msg) => this.handleShouldClose(msg));

    this.examTab.takeoverAck$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.handleTakeoverAck());

    this.examTab.syncReceived$
      .pipe(takeUntil(this.destroy$))
      .subscribe((msg) => this.handleTabSync(msg));

    this.offline.online$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.onNetworkRestored());

    this.offline.offline$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.onNetworkLost());

    this.isOffline = !this.offline.isOnline;

    const testId = this.route.snapshot.paramMap.get('id');
    if (testId) {
      this.currentTestId = testId;
      this.examSession.syncServerTime()
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => {
          this.initSession(testId);
        });
    } else {
      this.navigateToDashboard();
    }
  }

  ngOnDestroy(): void {
    this.stopTimer();
    this.stopAutoSave();
    this.stopReSync();
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Host Listeners
  // ══════════════════════════════════════════════════════

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasAnyAnswer && !this.isSubmitting) {
      this.saveOfflineSnapshot();
      this.examSession.sendBeacon(
        this.sessionToken,
        Object.fromEntries(this.answerStore.multiple),
        Object.fromEntries(this.answerStore.descriptive),
        Object.fromEntries(this.answerStore.numerical) as Record<string, string | null>,
        Array.from(this.flaggedQuestions)
      );
      event.preventDefault();
      event.returnValue = '';
    }
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (document.hidden && !this.isSubmitting && this.sessionToken) {
      this.saveOfflineSnapshot();
      this.saveProgress();
    }
    if (!document.hidden && this.sessionToken) {
      this.resyncAndCorrectTimer();
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const tag = (event.target as HTMLElement).tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;

    switch (event.key) {
      case 'ArrowRight': this.previousQuestion(); break;
      case 'ArrowLeft':  this.nextQuestion();     break;
      case '1':          this.selectOption(0);    break;
      case '2':          this.selectOption(1);    break;
      case '3':          this.selectOption(2);    break;
      case '4':          this.selectOption(3);    break;
      case 'f':
      case 'F':
        this.toggleFlag(this.getQuestionKey(this.currentQuestionIndex));
        break;
    }
  }

  // ══════════════════════════════════════════════════════
  // Network Events
  // ══════════════════════════════════════════════════════

  private onNetworkLost(): void {
    this.isOffline  = true;
    this.saveStatus = 'offline';
    this.snackBar.open(
      '⚠️ اتصال اینترنت قطع شد. پاسخ‌ها به‌صورت آفلاین ذخیره می‌شوند.',
      'باشه',
      { duration: SNACKBAR_LONG }
    );
    this.cdr.markForCheck();
  }

  private onNetworkRestored(): void {
    this.isOffline = false;
    this.snackBar.open(
      '✅ اتصال اینترنت برقرار شد. در حال ارسال پاسخ‌های ذخیره‌شده...',
      '',
      { duration: SNACKBAR_SHORT }
    );
    this.cdr.markForCheck();
    this.resyncAndCorrectTimer();
    this.flushPendingAnswers();
  }

  // ══════════════════════════════════════════════════════
  // Multi-Tab
  // ══════════════════════════════════════════════════════

  private handleShouldClose(msg: TabMessage): void {
    if (this.isSubmitting || this.submitInitiated) return;

    this.stopTimer();
    this.stopAutoSave();
    this.stopReSync();

    this.snackBar.open(
      '⚠️ آزمون در یک تب جدید باز شد. در حال ذخیره پاسخ‌ها...',
      '',
      { duration: 4_000 }
    );

    this.saveOfflineSnapshot();

    this.examSession.saveProgress(
      this.sessionToken,
      this.currentTestId,
      this.buildProgressPayload(),
      {
        startTime: this.startTime.toISOString(),
        endTime:   this.examEndTime?.toISOString() ?? '',
        duration:  this.examDuration,
        datasetId: this.selectedDatasetId || null,
      }
    )
    .pipe(
      takeUntil(this.destroy$),
      catchError(() => of(null)),
      finalize(() => {
        this.examTab.sendTakeoverAck(this.currentTestId, this.sessionToken);
        setTimeout(() => {
          this.snackBar.open(
            '✅ پاسخ‌ها ذخیره شدند. این تب بسته می‌شود.',
            '',
            { duration: 2_000 }
          );
          setTimeout(() => {
            this.router.navigate(['/participant/dashboard']);
          }, 2_000);
        }, 500);
      })
    )
    .subscribe();
  }

  private handleTakeoverAck(): void {
    if (!this.sessionToken || !this.waitingForTakeoverAck) return;
    this.waitingForTakeoverAck = false;

    this.examSession.validate(this.sessionToken)
      .pipe(
        takeUntil(this.destroy$),
        catchError(() => of(null))
      )
      .subscribe((res) => {
        if (res?.valid && res.session) {
          this.mergeServerAnswers(res.session);
          this.snackBar.open(
            '✅ پاسخ‌های تب قبلی همگام‌سازی شدند.',
            '',
            { duration: SNACKBAR_SHORT }
          );
          this.cdr.markForCheck();
        }
      });
  }

  private handleTabConflict(): void {
    this.stopTimer();
    this.stopAutoSave();
    this.stopReSync();
    this.snackBar.open(
      '⚠️ یک جلسه آزمون متفاوت در تب دیگری شناسایی شد. این جلسه بسته می‌شود.',
      'متوجه شدم',
      { duration: 8_000 }
    );
    setTimeout(() => this.navigateToDashboard(), 3_000);
  }

  private handleTabSync(msg: TabMessage): void {
    if (msg.sessionToken !== this.sessionToken) return;

    if (msg.type === 'EXAM_SYNC_REQUEST') {
      if (this.hasAnyAnswer) {
        this.examTab.sendSync(
          this.currentTestId,
          this.sessionToken,
          Object.fromEntries(this.answerStore.multiple),
          Object.fromEntries(this.answerStore.descriptive),
          Object.fromEntries(this.answerStore.numerical) as Record<string, string | null>,
          Array.from(this.flaggedQuestions)
        );
      }
      return;
    }

    if (msg.type === 'EXAM_SYNC_RESPONSE') {
      let changed = false;

      if (msg.answers) {
        Object.entries(msg.answers).forEach(([k, v]) => {
          if (!this.answerStore.multiple.has(k) && v !== null && v !== undefined) {
            this.answerStore.multiple.set(k, v as number);
            changed = true;
          }
        });
      }
      if (msg.descriptiveAnswers) {
        Object.entries(msg.descriptiveAnswers).forEach(([k, v]) => {
          if (!this.answerStore.descriptive.has(k) && v) {
            this.answerStore.descriptive.set(k, v as string);
            changed = true;
          }
        });
      }
      if (msg.numericalAnswers) {
        Object.entries(msg.numericalAnswers).forEach(([k, v]) => {
          if (!this.answerStore.numerical.has(k) && v !== undefined) {
            this.answerStore.numerical.set(k, v as string | null);
            changed = true;
          }
        });
      }

      if (changed) {
        this.saveOfflineSnapshot();
        this.cdr.markForCheck();
      }
    }
  }

  // ══════════════════════════════════════════════════════
  // Server Time Re-sync
  // ══════════════════════════════════════════════════════

  private startReSync(): void {
    this.stopReSync();

    this.reSyncSub = interval(TIME_RESYNC_INTERVAL_MS)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.resyncAndCorrectTimer());

    interval(STATUS_POLL_INTERVAL_MS)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.pollExamStatus());
  }

  private stopReSync(): void {
    this.reSyncSub?.unsubscribe();
    this.reSyncSub = null;
  }

  private resyncAndCorrectTimer(): void {
    if (!this.sessionToken || !this.examEndTime) return;

    this.examSession.syncServerTime()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        if (!this.examEndTime) return;

        const corrected = this.examSession.calculateRemainingSeconds(
          this.startTime.toISOString(),
          this.examDuration || this.test?.duration || 0,
          this.examEndTime.toISOString()
        );

        if (Math.abs(corrected - this.timeRemaining) > 2) {
          this.timeRemaining = corrected;
        }

        this.cdr.markForCheck();
      });
  }

  private pollExamStatus(): void {
    if (!this.sessionToken || this.isSubmitting || this.submitInitiated) return;

    this.examSession.getExamStatus(this.sessionToken)
      .pipe(takeUntil(this.destroy$), catchError(() => of(null)))
      .subscribe((res) => {
        if (!res?.success) return;
        if (this.isSubmitting || this.submitInitiated) return;

        const newRemaining = res.remainingSeconds ?? 0;

        if (res.expired || newRemaining <= 0) {
          this.triggerTimedOutSubmit();
          return;
        }

        const timeDiff = this.timeRemaining - newRemaining;
        if (timeDiff > 30) {
          this.snackBar.open(
            `⚠️ مدت زمان آزمون توسط مسئول تغییر کرد. زمان باقیمانده: ${this.formatTime(newRemaining)}`,
            'متوجه شدم',
            { duration: SNACKBAR_LONG }
          );
        }

        this.examEndTime   = new Date(res.endTime);
        this.examDuration  = res.duration;
        this.timeRemaining = newRemaining;

        if (!this.warned5Min && this.timeRemaining <= WARN_5_MIN_SECS && this.timeRemaining > WARN_1_MIN_SECS) {
          this.warned5Min = true;
          this.snackBar.open('⚠️ ۵ دقیقه تا پایان آزمون', 'متوجه شدم', { duration: SNACKBAR_LONG });
        }
        if (!this.warned1Min && this.timeRemaining <= WARN_1_MIN_SECS) {
          this.warned1Min = true;
          this.snackBar.open('🔴 ۱ دقیقه تا پایان آزمون!', 'متوجه شدم', { duration: SNACKBAR_LONG });
        }

        this.cdr.markForCheck();
      });
  }

  private triggerTimedOutSubmit(): void {
    if (this.isSubmitting || this.submitInitiated) return;

    this.submitInitiated = true;
    this.isSubmitting    = true;

    this.stopTimer();
    this.stopAutoSave();
    this.stopReSync();
    this.cdr.markForCheck();

    this.snackBar.open('زمان آزمون به پایان رسید. در حال ذخیره پاسخ‌ها...', '', { duration: 4000 });
    this.saveOfflineSnapshot();

    this.examSession.submit(this.sessionToken, {
      ...this.buildProgressPayload(),
      datasetId: this.selectedDatasetId || undefined,
    }).subscribe({
      next: () => {
        this.snackBar.open('✅ پاسخ‌ها با موفقیت ذخیره شدند', '', { duration: 3000 });
        this.examTab.release();
        this.examSession.clearStorage();
        this.offline.clearAll();
        localStorage.removeItem('pendingTestCode');
        setTimeout(() => {
          this.isSubmitting    = false;
          this.submitInitiated = false;
          this.cdr.markForCheck();
          this.navigateToDashboard();
        }, 1500);
      },
      error: () => {
        this.isSubmitting    = false;
        this.submitInitiated = false;
        this.cdr.markForCheck();
        this.snackBar.open(
          '⚠️ ارسال کامل نشد. پاسخ‌ها در این دستگاه حفظ شدند.',
          'بستن',
          { duration: 5000 }
        );
      }
    });
  }

  // ══════════════════════════════════════════════════════
  // Offline Handling
  // ══════════════════════════════════════════════════════

  private flushPendingAnswers(): void {
    if (!this.sessionToken || this.isFlushing) return;
    this.isFlushing = true;
    this.saveStatus = 'saving';
    this.cdr.markForCheck();

    this.examSession.flushPendingAnswers(this.sessionToken, this.currentTestId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((result) => {
        this.isFlushing = false;
        if (result.success && result.flushed > 0) {
          this.saveStatus = 'saved';
          this.snackBar.open(
            `✅ ${result.flushed} پاسخ آفلاین به سرور ارسال شد`,
            'بستن',
            { duration: SNACKBAR_SHORT }
          );
        } else {
          this.saveStatus = 'saved';
        }
        this.cdr.markForCheck();
      });
  }

  private saveOfflineSnapshot(): void {
    if (!this.sessionToken) return;
    this.offline.saveSnapshot({
      sessionToken:       this.sessionToken,
      testId:             this.currentTestId,
      answers:            Object.fromEntries(this.answerStore.multiple),
      descriptiveAnswers: Object.fromEntries(this.answerStore.descriptive),
      numericalAnswers:   Object.fromEntries(this.answerStore.numerical),
      flaggedQuestions:   Array.from(this.flaggedQuestions),
      pendingAnswers:     this.offline.loadPendingAnswers(this.sessionToken),
      lastSavedAt:        Date.now(),
      startTime:          this.startTime.toISOString(),
      endTime:            this.examEndTime?.toISOString() ?? '',
      duration:           this.examDuration,
      datasetId:          this.selectedDatasetId || null,
    });
  }

  // ══════════════════════════════════════════════════════
  // Session Init
  // ══════════════════════════════════════════════════════

  private initSession(testId: string): void {
    const stored          = this.examSession.loadFromStorage();
    const offlineSnapshot = this.offline.loadSnapshotForSession(stored.token ?? '');

    if (stored.token && stored.testId === testId) {
      this.tryResumeSession(stored.token, testId, offlineSnapshot);
    } else {
      if (stored.token) {
        this.examSession.clearStorage();
        this.offline.clearAll();
      }
      this.startFreshSession(testId);
    }
  }

  private tryResumeSession(
    token:           string,
    testId:          string,
    offlineSnapshot: any
  ): void {
    this.examSession.validate(token)
      .pipe(
        takeUntil(this.destroy$),
        catchError(() => of({ success: false, valid: false } as any))
      )
      .subscribe((res) => {
        if (res.valid && res.session) {
          this.sessionToken     = token;
          this.sessionValidated = true;

          this.restoreAnswers(res.session, offlineSnapshot);

          this.examTab.claim(testId, token);
          this.examTab.takeover(testId, token);
          this.waitingForTakeoverAck = true;

          setTimeout(() => {
            if (this.waitingForTakeoverAck) {
              this.waitingForTakeoverAck = false;
            }
          }, 3_000);

          if (res.session.datasetId) {
            this.selectedDatasetId = res.session.datasetId;
          }

          const startTime = res.session.startTime;
          const endTime   = res.session.endTime;

  
          const duration  = res.session.duration ?? this.test?.duration ?? 0;

          if (startTime && endTime) {
            this.startTime     = new Date(startTime);
            this.examEndTime   = new Date(endTime);
            this.examDuration  = duration;
            this.timeRemaining = this.examSession.calculateRemainingSeconds(
              startTime,
              duration,
              endTime
            );
          }

          this.loadTestData(testId);

          if (offlineSnapshot) {
            this.flushPendingAnswers();
          }
          return;
        }

        this.examSession.clearStorage();
        this.offline.clearAll();
        this.startFreshSession(testId);
      });
  }

  private startFreshSession(testId: string): void {
    const testCode = this.pendingTestCode || undefined;

    this.examSession.start(testId, this.selectedDatasetId || undefined, testCode)
      .pipe(
        takeUntil(this.destroy$),
        catchError((err) => {
          this.handleStartSessionError(err);
          return of(null);
        })
      )
      .subscribe((res) => {
        if (!res?.success) {
          this.isLoading = false;
          this.cdr.markForCheck();
          return;
        }

        this.sessionToken     = res.sessionToken;
        this.sessionValidated = true;
        this.startTime        = new Date(res.startTime);
        this.examEndTime      = new Date(res.endTime);

    
        this.examDuration = res.duration ?? 0;

        if (res.datasetId) {
          this.selectedDatasetId = res.datasetId;
        }

        this.examSession.saveToStorage(
          this.sessionToken,
          testId,
          res.startTime,
          res.endTime,
          this.examDuration,
          this.selectedDatasetId || undefined,
          testCode
        );

        localStorage.removeItem('pendingTestCode');
        this.pendingTestCode = '';

        this.examTab.claim(testId, this.sessionToken);
        this.examTab.takeover(testId, this.sessionToken);
        this.waitingForTakeoverAck = true;

        setTimeout(() => {
          if (this.waitingForTakeoverAck) {
            this.waitingForTakeoverAck = false;
          }
        }, 3_000);

        const hasAnswersInResponse =
          (res.answers            && Object.keys(res.answers).length            > 0) ||
          (res.descriptiveAnswers && Object.keys(res.descriptiveAnswers).length > 0) ||
          (res.numericalAnswers   && Object.keys(res.numericalAnswers).length   > 0);

        if (hasAnswersInResponse) {
          this.restoreAnswers({
            answers:            res.answers,
            descriptiveAnswers: res.descriptiveAnswers,
            numericalAnswers:   res.numericalAnswers,
            flaggedQuestions:   res.flaggedQuestions,
            answersSnapshot:    res.answersSnapshot,
            startTime:          res.startTime,
            endTime:            res.endTime,
            datasetId:          res.datasetId,
          });

          this.saveOfflineSnapshot();
          this.examTab.requestSync(testId, this.sessionToken);
          this.loadTestData(testId, this.examEndTime!);
        } else {
          this.saveOfflineSnapshot();
          this.loadTestData(testId, this.examEndTime!);
        }
      });
  }

  private handleStartSessionError(err: any): void {
    this.isLoading  = false;
    const status    = err?.status;
    const serverMsg = err?.error?.message;
    let msg: string;

    if (status === 409) {
      msg = serverMsg || 'خطا در شروع آزمون. لطفاً دوباره تلاش کنید.';
    } else if (status === 403) {
      msg = serverMsg || 'شما مجاز به شرکت در این آزمون نیستید';
      localStorage.removeItem('pendingTestCode');
      this.pendingTestCode = '';
    } else {
      msg = serverMsg || 'خطا در شروع آزمون';
    }

    this.snackBar.open(msg, 'بستن', { duration: SNACKBAR_LONG });
    this.cdr.markForCheck();

    if (status !== 409) {
      setTimeout(() => this.navigateToDashboard(), 1500);
    }
  }

  // ══════════════════════════════════════════════════════
  // Test Data Loading
  // ══════════════════════════════════════════════════════

  private loadTestData(testId: string, endTime?: Date): void {
    this.testService.getPublicTest(testId)
      .pipe(
        takeUntil(this.destroy$),
        catchError(() => {
          this.snackBar.open('خطا در بارگذاری آزمون', 'بستن', { duration: SNACKBAR_SHORT });
          this.navigateToDashboard();
          return of(null);
        })
      )
      .subscribe((res) => {
        if (!res?.success || !res.test) {
          this.navigateToDashboard();
          return;
        }

        this.test = res.test;

      
        this.examDuration = res.test.duration ?? 0;

        const t = res.test as any;
        this.testDescription = t.description ?? '';

        const datasetObj = t.dataset ?? t.datasetId ?? null;
        this.datasetTitle =
          t.datasetTitle    ??
          datasetObj?.title ??
          datasetObj?.name  ??
          datasetObj?.label ?? '';

        this.datasetDescription  = t.datasetDescription  ?? datasetObj?.description ?? '';

        const testBankObj        = t.testBank ?? t.testBankId ?? null;
        this.testBankTitle       = t.testBankTitle        ?? testBankObj?.title       ?? '';
        this.testBankDescription = t.testBankDescription  ?? testBankObj?.description ?? '';

        const hardEnd = endTime ?? this.examEndTime;

        if (!hardEnd) {
          this.snackBar.open('خطا در محاسبه زمان آزمون', 'بستن', { duration: SNACKBAR_SHORT });
          this.navigateToDashboard();
          return;
        }

        const serverNow = this.examSession.getServerNow();
        if (serverNow > hardEnd) {
          this.snackBar.open('زمان آزمون به پایان رسیده است', 'بستن', { duration: SNACKBAR_SHORT });
          this.navigateToDashboard();
          return;
        }

        this.examEndTime = hardEnd;


        this.timeRemaining = this.examSession.calculateRemainingSeconds(
          this.startTime.toISOString(),
          res.test.duration ?? 0,
          hardEnd.toISOString()
        );

        this.allQuestions        = (res.test.questions ?? []) as Question[];
        const pagination         = t.questionsPagination as PaginationMeta | null;
        this.questionsPagination = pagination ?? null;

        if (pagination && pagination.totalPages > 1) {
          this.loadRemainingPages(testId, pagination.totalPages, hardEnd);
        } else {
          this.finalizeLoad(hardEnd);
        }
      });
  }

  private loadRemainingPages(testId: string, totalPages: number, endTime: Date): void {
    const requests = Array.from(
      { length: totalPages - 1 },
      (_, i) =>
        this.testService.getPublicTest(testId, { page: i + 2, limit: 50 })
          .pipe(catchError(() => of(null)))
    );

    forkJoin(requests)
      .pipe(takeUntil(this.destroy$))
      .subscribe((responses) => {
        responses.forEach((res) => {
          if (res?.success && res.test?.questions) {
            this.allQuestions.push(...(res.test.questions as Question[]));
          }
        });
        this.finalizeLoad(endTime);
      });
  }

  private finalizeLoad(endTime: Date): void {
  
    this.timeRemaining = this.examSession.calculateRemainingSeconds(
      this.startTime.toISOString(),
      this.examDuration || this.test?.duration || 0,
      endTime.toISOString()
    );

    this.isLoading = false;
    this.startTimer();
    this.startAutoSave();
    this.startReSync();
    this.saveOfflineSnapshot();
    this.cdr.markForCheck();
  }

  // ══════════════════════════════════════════════════════
  // Session Restore
  // ══════════════════════════════════════════════════════

  private restoreAnswers(session: SessionRestoreData, offlineSnapshot?: any): void {

    if (session.answers) {
      Object.entries(session.answers).forEach(([k, v]) => {
        if (v !== null && v !== undefined) {
          this.answerStore.multiple.set(k, v as number);
        }
      });
    }
    if (session.descriptiveAnswers) {
      Object.entries(session.descriptiveAnswers).forEach(([k, v]) => {
        if (v !== null && v !== undefined) {
          this.answerStore.descriptive.set(k, v as string);
        }
      });
    }
    if (session.numericalAnswers) {
      Object.entries(session.numericalAnswers).forEach(([k, v]) => {
        if (v !== null && v !== undefined) {
          this.answerStore.numerical.set(k, v as string | null);
        }
      });
    }

    if (session.answersSnapshot) {
      const snap = session.answersSnapshot as {
        answers?:            Record<string, number | null>;
        descriptiveAnswers?: Record<string, string>;
        numericalAnswers?:   Record<string, number | null>;
      };

      if (snap.answers) {
        Object.entries(snap.answers).forEach(([k, v]) => {
          if (!this.answerStore.multiple.has(k) && v !== null && v !== undefined) {
            this.answerStore.multiple.set(k, v as number);
          }
        });
      }
      if (snap.descriptiveAnswers) {
        Object.entries(snap.descriptiveAnswers).forEach(([k, v]) => {
          if (!this.answerStore.descriptive.has(k) && v !== null && v !== undefined) {
            this.answerStore.descriptive.set(k, v as string);
          }
        });
      }
      if (snap.numericalAnswers) {
        Object.entries(snap.numericalAnswers).forEach(([k, v]) => {
          if (!this.answerStore.numerical.has(k) && v !== null && v !== undefined) {
            this.answerStore.numerical.set(k, v as unknown as string | null);
          }
        });
      }
    }

    if (offlineSnapshot) {
      const pending = this.offline.loadPendingAnswers(this.sessionToken);
      const merged  = this.offline.mergePendingIntoSnapshot(offlineSnapshot, pending);

      if (merged.answers) {
        Object.entries(merged.answers).forEach(([k, v]) => {
          if (v !== null && v !== undefined) {
            this.answerStore.multiple.set(k, v as number);
          }
        });
      }
      if (merged.descriptiveAnswers) {
        Object.entries(merged.descriptiveAnswers).forEach(([k, v]) => {
          if (v !== null && v !== undefined) {
            this.answerStore.descriptive.set(k, v as string);
          }
        });
      }
      if (merged.numericalAnswers) {
        Object.entries(merged.numericalAnswers).forEach(([k, v]) => {
          if (v !== null && v !== undefined) {
            this.answerStore.numerical.set(k, v as string | null);
          }
        });
      }
    }

    if (session.flaggedQuestions?.length) {
      this.flaggedQuestions = new Set(session.flaggedQuestions.map(String));
    }

    if (session.startTime) {
      this.startTime = new Date(session.startTime);
    }

    if (session.datasetId) {
      this.selectedDatasetId = session.datasetId;
    }
  }

  private mergeServerAnswers(session: SessionRestoreData): void {
    if (session.answers) {
      Object.entries(session.answers).forEach(([k, v]) => {
        if (!this.answerStore.multiple.has(k) && v !== null && v !== undefined) {
          this.answerStore.multiple.set(k, v as number);
        }
      });
    }
    if (session.descriptiveAnswers) {
      Object.entries(session.descriptiveAnswers).forEach(([k, v]) => {
        if (!this.answerStore.descriptive.has(k) && v !== null && v !== undefined) {
          this.answerStore.descriptive.set(k, v as string);
        }
      });
    }
    if (session.numericalAnswers) {
      Object.entries(session.numericalAnswers).forEach(([k, v]) => {
        if (!this.answerStore.numerical.has(k) && v !== null && v !== undefined) {
          this.answerStore.numerical.set(k, v);
        }
      });
    }
  }

  // ══════════════════════════════════════════════════════
  // Timer
  // ══════════════════════════════════════════════════════

  private startTimer(): void {
    this.stopTimer();
    this.timerSub = interval(1_000)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        if (this.timeRemaining <= 0) {
          this.stopTimer();
          this.autoSubmit();
          return;
        }
        this.timeRemaining--;
        this.checkTimeWarnings();
        this.cdr.markForCheck();
      });
  }

  private stopTimer(): void {
    this.timerSub?.unsubscribe();
    this.timerSub = null;
  }

  private checkTimeWarnings(): void {
    if (!this.warned5Min && this.timeRemaining === WARN_5_MIN_SECS) {
      this.warned5Min = true;
      this.snackBar.open('⚠️ ۵ دقیقه تا پایان آزمون', 'متوجه شدم', { duration: SNACKBAR_LONG });
    }
    if (!this.warned1Min && this.timeRemaining === WARN_1_MIN_SECS) {
      this.warned1Min = true;
      this.snackBar.open('🔴 ۱ دقیقه تا پایان آزمون!', 'متوجه شدم', { duration: SNACKBAR_LONG });
    }
  }

  private autoSubmit(): void { this.triggerTimedOutSubmit(); }

  // ══════════════════════════════════════════════════════
  // Auto-save
  // ══════════════════════════════════════════════════════

  private startAutoSave(): void {
    this.stopAutoSave();

    this.autoSaveSub = interval(AUTOSAVE_INTERVAL_MS)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.saveProgress());

    this.answerChange$
      .pipe(debounceTime(AUTOSAVE_DEBOUNCE_MS), takeUntil(this.destroy$))
      .subscribe(() => this.saveProgress());
  }

  private stopAutoSave(): void {
    this.autoSaveSub?.unsubscribe();
    this.autoSaveSub = null;
  }

  private onAnswerChanged(
    questionId:   string,
    questionType: 'test' | 'descriptive' | 'numerical',
    value:        number | string | null
  ): void {
    this.offline.enqueuePendingAnswer(this.sessionToken, { questionId, questionType, value });
    this.saveOfflineSnapshot();

    this.examSession.saveAnswer(this.sessionToken, this.currentTestId, {
      questionId, questionType, value
    })
    .pipe(
      takeUntil(this.destroy$),
      catchError(() => of({ success: false, message: '' }))
    )
    .subscribe((res) => {
      if (res.success) {
        this.offline.removePendingAnswers(this.sessionToken, [questionId]);
      }
    });

    this.saveStatus = 'pending';
    this.answerChange$.next();
    this.cdr.markForCheck();
  }

  saveProgress(): void {
    if (!this.sessionToken || this.isSubmitting) return;

    this.saveStatus = this.isOffline ? 'offline' : 'saving';
    this.cdr.markForCheck();

    this.saveOfflineSnapshot();

    this.examSession.saveProgress(
      this.sessionToken,
      this.currentTestId,
      this.buildProgressPayload(),
      {
        startTime: this.startTime.toISOString(),
        endTime:   this.examEndTime?.toISOString() ?? '',
        duration:  this.examDuration,
        datasetId: this.selectedDatasetId || null,
      }
    )
    .pipe(
      takeUntil(this.destroy$),
      catchError(() => {
        this.saveStatus = this.isOffline ? 'offline' : 'error';
        this.cdr.markForCheck();
        return of(null);
      })
    )
    .subscribe((res) => {
      if (res) {
        this.saveStatus = this.isOffline ? 'offline' : 'saved';
        this.cdr.markForCheck();
      }
    });
  }

  private buildProgressPayload() {
    return {
      answers:            Object.fromEntries(this.answerStore.multiple),
      descriptiveAnswers: Object.fromEntries(this.answerStore.descriptive),
      numericalAnswers:   Object.fromEntries(this.answerStore.numerical),
      flaggedQuestions:   Array.from(this.flaggedQuestions),
    };
  }

  // ══════════════════════════════════════════════════════
  // Computed Properties
  // ══════════════════════════════════════════════════════

  get currentQuestion(): Question | null {
    return this.allQuestions[this.currentQuestionIndex] ?? null;
  }

  get totalQuestions(): number {
    return this.questionsPagination?.total ?? this.allQuestions.length;
  }

  get answeredCount(): number {
    return this.allQuestions.filter((_, i) => this.isAnswered(i)).length;
  }

  get unansweredCount(): number {
    return this.allQuestions.length - this.answeredCount;
  }

  get progress(): number {
    if (!this.allQuestions.length) return 0;
    return (this.answeredCount / this.allQuestions.length) * 100;
  }

  get timePercentage(): number {

    const totalSecs = (this.examDuration || this.test?.duration || 1) * 60;
    return Math.max(0, Math.min(100, (this.timeRemaining / totalSecs) * 100));
  }

  get timerClass(): TimerClass {
    if (this.timeRemaining <= WARN_1_MIN_SECS) return 'timer-danger';
    if (this.timeRemaining <= WARN_5_MIN_SECS) return 'timer-warning';
    return 'timer-normal';
  }

  get hasAnyAnswer(): boolean {
    return (
      this.answerStore.multiple.size    > 0 ||
      this.answerStore.descriptive.size > 0 ||
      this.answerStore.numerical.size   > 0
    );
  }

  get testQuestionsCount(): number {
    return this.allQuestions.filter(q => q.questionType === 'test').length;
  }

  get descriptiveQuestionsCount(): number {
    return this.allQuestions.filter(q => q.questionType === 'descriptive').length;
  }

  get numericalQuestionsCount(): number {
    return this.allQuestions.filter(q => (q.questionType as string) === 'numerical').length;
  }

  isCurrentTest():        boolean { return this.currentQuestion?.questionType === 'test'; }
  isCurrentDescriptive(): boolean { return this.currentQuestion?.questionType === 'descriptive'; }
  isCurrentNumerical():   boolean { return this.currentQuestion?.questionType === 'numerical'; }

  getQuestionType(index: number): QuestionType {
    return (this.allQuestions[index]?.questionType as QuestionType) ?? 'test';
  }

  private getQuestionKey(index: number): string {
    return this.allQuestions[index]?._id ?? String(index);
  }

  // ══════════════════════════════════════════════════════
  // Answer Methods
  // ══════════════════════════════════════════════════════

  selectOption(optionIndex: number): void {
    if (!this.currentQuestion || !this.isCurrentTest()) return;
    const key = this.getQuestionKey(this.currentQuestionIndex);
    this.answerStore.multiple.set(key, optionIndex);
    this.onAnswerChanged(key, 'test', optionIndex);
  }

  selectAnswer(optionIndex: number): void { this.selectOption(optionIndex); }

  getSelectedAnswer(questionIndex: number): number | undefined {
    return this.getSelectedOption(questionIndex);
  }

  getSelectedOption(questionIndex: number): number | undefined {
    return this.answerStore.multiple.get(this.getQuestionKey(questionIndex));
  }

  setDescriptiveAnswer(value: string): void {
    if (!this.currentQuestion) return;
    const key = this.getQuestionKey(this.currentQuestionIndex);
    this.answerStore.descriptive.set(key, value);
    this.onAnswerChanged(key, 'descriptive', value);
  }

  getDescriptiveAnswer(questionIndex: number): string {
    return this.answerStore.descriptive.get(this.getQuestionKey(questionIndex)) ?? '';
  }

  setNumericalAnswer(value: string): void {
    if (!this.currentQuestion) return;
    const trimmed = value.trim();
    const parsed  = trimmed === '' ? null : parseFloat(trimmed);
    const final   = parsed === null || isNaN(parsed) ? null : trimmed;
    const key     = this.getQuestionKey(this.currentQuestionIndex);
    this.answerStore.numerical.set(key, final);
    this.onAnswerChanged(key, 'numerical', final);
  }

  getNumericalAnswer(questionIndex: number): string {
    const val = this.answerStore.numerical.get(this.getQuestionKey(questionIndex));
    return val != null ? String(val) : '';
  }

  // ══════════════════════════════════════════════════════
  // Answer Status
  // ══════════════════════════════════════════════════════

  isAnswered(questionIndex: number): boolean {
    const key  = this.getQuestionKey(questionIndex);
    const type = this.getQuestionType(questionIndex);
    switch (type) {
      case 'descriptive':
        return (this.answerStore.descriptive.get(key) ?? '').trim().length > 0;
      case 'numerical': {
        const val = this.answerStore.numerical.get(key);
        return val !== null && val !== undefined;
      }
      default:
        return this.answerStore.multiple.has(key);
    }
  }

  getQuestionStatus(index: number): string {
    const isCurrent  = index === this.currentQuestionIndex;
    const key        = this.getQuestionKey(index);
    const isFlagged  = this.isFlagged(key);
    const isAnswered = this.isAnswered(index);
    if (isCurrent)               return 'current';
    if (isFlagged && isAnswered) return 'flagged-answered';
    if (isFlagged)               return 'flagged';
    if (isAnswered)              return 'answered';
    return 'unanswered';
  }

  // ══════════════════════════════════════════════════════
  // Flag & Navigation
  // ══════════════════════════════════════════════════════

  toggleFlag(key: string): void {
    if (this.flaggedQuestions.has(key)) {
      this.flaggedQuestions.delete(key);
    } else {
      this.flaggedQuestions.add(key);
    }
    this.cdr.markForCheck();
  }

  isFlagged(key: string):           boolean { return this.flaggedQuestions.has(key); }
  toggleFlagByIndex(index: number): void    { this.toggleFlag(this.getQuestionKey(index)); }
  isFlaggedByIndex(index: number):  boolean { return this.isFlagged(this.getQuestionKey(index)); }

  goToQuestion(index: number): void {
    if (index < 0 || index >= this.allQuestions.length) return;
    this.currentQuestionIndex = index;
    this.animationKey++;
    this.cdr.markForCheck();
  }

  nextQuestion():     void { this.goToQuestion(this.currentQuestionIndex + 1); }
  previousQuestion(): void { this.goToQuestion(this.currentQuestionIndex - 1); }
  toggleSidebar():    void { this.showSidebar = !this.showSidebar; }

  // ══════════════════════════════════════════════════════
  // Description Panel
  // ══════════════════════════════════════════════════════

  toggleDescriptionPanel(): void {
    this.showDescriptionPanel = !this.showDescriptionPanel;
    this.cdr.markForCheck();
  }

  closeDescriptionPanel(): void {
    this.showDescriptionPanel = false;
    this.cdr.markForCheck();
  }

  setDescriptionTab(tab: 'test' | 'dataset' | 'testbank'): void {
    this.activeDescriptionTab = tab;
    this.cdr.markForCheck();
  }

  get activeDescriptionContent(): string {
    switch (this.activeDescriptionTab) {
      case 'test':     return this.testDescription     || 'توضیحاتی برای این آزمون ثبت نشده است.';
      case 'dataset':  return this.datasetDescription  || 'توضیحاتی برای دیتاست ثبت نشده است.';
      case 'testbank': return this.testBankDescription || 'توضیحاتی برای بانک سوال ثبت نشده است.';
      default:         return '';
    }
  }

  get activeDescriptionTitle(): string {
    switch (this.activeDescriptionTab) {
      case 'test':     return this.test?.title  ?? 'آزمون';
      case 'dataset':  return this.datasetTitle  || 'دیتاست';
      case 'testbank': return this.testBankTitle || 'بانک سوال';
      default:         return '';
    }
  }

  get hasTestDescription():     boolean { return !!this.testDescription?.trim(); }
  get hasDatasetDescription():  boolean { return !!this.datasetDescription?.trim(); }
  get hasTestBankDescription(): boolean { return !!this.testBankDescription?.trim(); }

  get totalDescriptions(): number {
    let count = 0;
    if (this.hasTestDescription)     count++;
    if (this.hasDatasetDescription)  count++;
    if (this.hasTestBankDescription) count++;
    return count;
  }

  // ══════════════════════════════════════════════════════
  // Upload Dialog
  // ══════════════════════════════════════════════════════

  openUploadDialog(): void {
    const dialogRef = this.dialog.open(ExamUploadDialogComponent, {
      width:        '560px',
      maxWidth:     '95vw',
      maxHeight:    '90vh',
      panelClass:   'upload-dialog-panel',
      disableClose: false,
      autoFocus:    false,
      data: {
        sessionToken: this.sessionToken,
        testId:       this.currentTestId,
      } as import('../exam-upload-dialog/exam-upload-dialog.component').UploadDialogData
    });

    dialogRef.afterClosed().subscribe((result: UploadedFile[] | undefined) => {
      if (result) {
        this.uploadedFilesCount = result.filter(f => f.status === 'done').length;
        this.cdr.markForCheck();
      }
    });
  }

  // ══════════════════════════════════════════════════════
  // Submit
  // ══════════════════════════════════════════════════════

  confirmSubmit(): void {
    const msg = this.unansweredCount > 0
      ? `شما به ${this.unansweredCount} سوال پاسخ نداده‌اید.\n` +
        `آیا مطمئن هستید که می‌خواهید آزمون را ثبت کنید؟\n\n` +
        `⚠️ پس از ثبت نهایی، بازگشت فقط با تایید ادمین امکان‌پذیر است.`
      : `آیا از ثبت نهایی آزمون اطمینان دارید؟\n\n` +
        `⚠️ پس از ثبت، دیگر نمی‌توانید به آزمون بازگردید مگر با مجوز ادمین`;

    if (confirm(msg)) this.submitExam();
  }

  private submitExam(): void {
    if (!this.test || this.isSubmitting) return;

    const user = this.authService.getUser();
    if (!user?._id && !(user as any)?.id) {
      this.snackBar.open('خطا: اطلاعات کاربر یافت نشد', 'بستن', { duration: SNACKBAR_LONG });
      this.router.navigate(['/login']);
      return;
    }

    this.isSubmitting    = true;
    this.submitInitiated = true;
    this.stopTimer();
    this.stopAutoSave();
    this.stopReSync();
    this.cdr.markForCheck();

    this.saveOfflineSnapshot();

    this.examSession.submit(this.sessionToken, {
      ...this.buildProgressPayload(),
      datasetId: this.selectedDatasetId || undefined,
    })
    .pipe(
      takeUntil(this.destroy$),
      finalize(() => {
        this.isSubmitting    = false;
        this.submitInitiated = false;
        this.cdr.markForCheck();
      })
    )
    .subscribe({
      next:  (res) => { if (res.success) this.onSubmitSuccess(); },
      error: (err) => this.onSubmitError(err),
    });
  }

  private onSubmitSuccess(): void {
    this.examTab.release();
    this.examSession.clearStorage();
    this.offline.clearAll();
    localStorage.removeItem('pendingTestCode');
    this.snackBar.open('✅ آزمون با موفقیت ثبت شد', 'بستن', { duration: SNACKBAR_SHORT });
    this.navigateToDashboard();
  }

  private onSubmitError(err: any): void {
    const status = err?.status;

    if (status === 409) {
      this.examTab.release();
      this.examSession.clearStorage();
      this.offline.clearAll();
      localStorage.removeItem('pendingTestCode');
      this.snackBar.open(
        '✅ آزمون قبلاً ثبت شده بود (پاسخ‌ها حفظ شدند)',
        'بستن',
        { duration: SNACKBAR_SHORT }
      );
      this.navigateToDashboard();
      return;
    }

    const errorMap: Record<number, string> = {
      403: err?.error?.message ?? 'قبلاً شرکت کرده‌اید',
      400: err?.error?.message ?? 'اطلاعات ناقص است',
      500: 'خطای سرور. لطفاً دوباره تلاش کنید'
    };
    this.snackBar.open(
      errorMap[status] ?? 'خطا در ثبت آزمون',
      'بستن',
      { duration: SNACKBAR_LONG }
    );
  }

  // ══════════════════════════════════════════════════════
  // UI Helpers
  // ══════════════════════════════════════════════════════

  getTimerClass(): TimerClass { return this.timerClass; }

  formatTime(totalSeconds: number): string {
    const pad  = (n: number) => String(n).padStart(2, '0');
    const hrs  = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return hrs > 0
      ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
      : `${pad(mins)}:${pad(secs)}`;
  }

  getOptionLabel(index: number): string {
    return this.optionLabels[index] ?? String(index + 1);
  }

  getTypeLabel(questionIndex: number): string {
    const labels: Record<QuestionType, string> = {
      test:        '🔘 تستی',
      descriptive: '📝 تشریحی',
      numerical:   '🔢 عددی'
    };
    return labels[this.getQuestionType(questionIndex)] ?? '❓';
  }

  getQuestionUnit(questionIndex: number): string {
    return (this.allQuestions[questionIndex] as any)?.unit ?? '';
  }

  get saveStatusLabel(): string {
    switch (this.saveStatus) {
      case 'saved':   return '✅ ذخیره شد';
      case 'saving':  return '⏳ در حال ذخیره...';
      case 'pending': return '🕐 در انتظار ذخیره...';
      case 'offline': return '📵 آفلاین - ذخیره محلی';
      case 'error':   return '❌ خطا در ذخیره';
      default:        return '';
    }
  }

  private navigateToDashboard(): void {
    this.router.navigate(['/participant/dashboard']);
  }

  renderQuestionHtml(html: string | null | undefined): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(
      this.normalizeRichText(html ?? '')
    );
  }

  private normalizeRichText(html: string): string {
    if (!html || !html.trim()) return '';
    const container = document.createElement('div');
    container.innerHTML = html;

    const sizeMap: Record<string, string> = {
      '1': '12px', '2': '13px', '3': '15px', '4': '18px',
      '5': '24px', '6': '30px', '7': '36px'
    };

    container.querySelectorAll('font').forEach((node) => {
      const font  = node as HTMLElement;
      const span  = document.createElement('span');
      const color = font.getAttribute('color');
      const size  = font.getAttribute('size');
      if (color) span.style.color    = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];
      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    container.querySelectorAll('b').forEach((node) => {
      const strong     = document.createElement('strong');
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    container.querySelectorAll('i').forEach((node) => {
      const em     = document.createElement('em');
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }
}