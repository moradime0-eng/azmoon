import { Injectable, OnDestroy } from '@angular/core';
import { Observable, Subject, of } from 'rxjs';
import { catchError, takeUntil, tap, switchMap, map } from 'rxjs/operators';
import { HttpEvent } from '@angular/common/http';
import { ApiService } from './api.service';
import { TestResult, ExamSessionInfo, AnswersSnapshot } from '../models/test.model';
import { ExamOfflineStorageService, PendingAnswer, OfflineSnapshot } from './exam-offline-storage.service';
import { environment } from '../../environments/environment';

export interface ServerTimeResponse {
  success:    boolean;
  serverTime: string;
  timestamp:  number;
}

// ✅ FIXED: Added all answer fields returned by backend
export interface StartSessionResponse {
  success:            boolean;
  sessionToken:       string;
  startTime:          string;
  duration:           number;
  endTime:            string;
  delayMinutes:       number;
  actualStartTime:    string;
  datasetId?:         string | null;
  resumed?:           boolean;
  adminResumed?:      boolean;
  serverTime:         string;
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:  Record<string, string | null>; // Store as string to preserve formatting
  flaggedQuestions?:   string[];
  answersSnapshot?:    any;
}

export interface ExamStatusResponse {
  success:          boolean;
  serverTime:       string;
  startTime:        string;
  endTime:          string;
  duration:         number;
  remainingSeconds: number;
  expired:          boolean;
  isActive:         boolean;
  isSubmitted:      boolean;
  allowResume:      boolean;
  globalEndTime:    string;
  actualStartTime:  string;
}

export interface ValidateSessionResponse {
  success:     boolean;
  valid:       boolean;
  reason?:     'no_session' | 'invalid_session' | 'test_not_found' | 'time_expired';
  session?:    ExamSessionInfo;
  serverTime?: string;
}

export interface SaveAnswerPayload {
  questionId:   string;
  questionType: 'test' | 'descriptive' | 'numerical';
  value:        number | string | null;
}

export interface SaveProgressPayload {
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:  Record<string, string | null>; // Store as string to preserve formatting
  flaggedQuestions?:   string[];
}

export interface SubmitSessionPayload {
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:  Record<string, string | null>; // Store as string to preserve formatting
  datasetId?:          string;
}

export interface TimeSyncState {
  serverTimeMs:  number;
  perfCounterMs: number;
  offsetMs:      number;
  syncedAt:      number;
}

export interface ExamUploadResponse {
  success:  boolean;
  filePath: string;
  fileName: string;
  fileSize: number;
  message?: string;
}

export interface ExamDeleteFileResponse {
  success: boolean;
  message: string;
}

export const SESSION_STORAGE_KEYS = {
  TOKEN:      'examSessionToken',
  TEST_ID:    'examTestId',
  DATASET_ID: 'selectedDatasetId',
  START_TIME: 'examStartTime',
  END_TIME:   'examEndTime',
  DURATION:   'examDuration',
  TEST_CODE:  'examTestCode',
} as const;

@Injectable({ providedIn: 'root' })
export class ExamSessionService implements OnDestroy {

  private destroy$ = new Subject<void>();

  private _timeSyncState: TimeSyncState | null = null;
  private _syncHistory:   TimeSyncState[]       = [];
  private readonly MAX_SYNC_HISTORY = 5;

  constructor(
    private api:     ApiService,
    private offline: ExamOfflineStorageService
  ) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Server Time Sync
  // ══════════════════════════════════════════════════════

  syncServerTime(): Observable<TimeSyncState> {
    const perfBefore = performance.now();

    return this.api.get<ServerTimeResponse>('/server-time').pipe(
      map((res) => {
        const perfAfter    = performance.now();
        const rtt          = perfAfter - perfBefore;
        const serverTimeMs = new Date(res.serverTime).getTime() + rtt / 2;

        const state: TimeSyncState = {
          serverTimeMs,
          perfCounterMs: perfAfter,
          offsetMs:      serverTimeMs - Date.now(),
          syncedAt:      Date.now(),
        };

        this._applySync(state);
        return state;
      }),
      catchError(() => {
        const now      = performance.now();
        const fallback: TimeSyncState = {
          serverTimeMs:  Date.now(),
          perfCounterMs: now,
          offsetMs:      0,
          syncedAt:      Date.now(),
        };
        this._applySync(fallback);
        return of(fallback);
      })
    );
  }

  private _applySync(state: TimeSyncState): void {
    this._timeSyncState = state;
    this._syncHistory.push(state);
    if (this._syncHistory.length > this.MAX_SYNC_HISTORY) {
      this._syncHistory.shift();
    }
  }

  getServerNow(): Date {
    if (!this._timeSyncState) return new Date();
    const elapsedMs = performance.now() - this._timeSyncState.perfCounterMs;
    return new Date(this._timeSyncState.serverTimeMs + elapsedMs);
  }

  updateSyncFromResponse(serverTimeIso: string, requestStartPerf?: number): void {
    if (!serverTimeIso) return;

    const perfNow      = performance.now();
    const serverTimeMs = new Date(serverTimeIso).getTime();

    let correctedServerMs = serverTimeMs;
    if (requestStartPerf !== undefined) {
      const rtt         = perfNow - requestStartPerf;
      correctedServerMs = serverTimeMs + rtt / 2;
    }

    const state: TimeSyncState = {
      serverTimeMs:  correctedServerMs,
      perfCounterMs: perfNow,
      offsetMs:      correctedServerMs - Date.now(),
      syncedAt:      Date.now(),
    };

    this._applySync(state);
  }

  get isSynced(): boolean { return this._timeSyncState !== null; }
  get timeOffsetMs(): number { return this._timeSyncState?.offsetMs ?? 0; }

  // ══════════════════════════════════════════════════════
  // Time helpers
  // ══════════════════════════════════════════════════════

  calculateRemainingSeconds(startTime: string, duration: number, endTime: string): number {
    const serverNow      = this.getServerNow();
    const nowMs          = serverNow.getTime();
    const startMs        = new Date(startTime).getTime();
    const participantEnd = startMs + duration * 60 * 1000;
    const hardEnd        = new Date(endTime).getTime();
    const effectiveEnd   = Math.min(participantEnd, hardEnd);
    return Math.max(0, Math.floor((effectiveEnd - nowMs) / 1000));
  }

  getTestStatus(startTimeIso: string, durationMins: number): 'upcoming' | 'ongoing' | 'finished' {
    const serverNow = this.getServerNow();
    const start     = new Date(startTimeIso);
    const end       = new Date(start.getTime() + durationMins * 60_000);
    if (serverNow < start) return 'upcoming';
    if (serverNow <= end)  return 'ongoing';
    return 'finished';
  }

  getMsUntilStart(startTimeIso: string): number {
    return Math.max(0, new Date(startTimeIso).getTime() - this.getServerNow().getTime());
  }

  getRemainingMs(startTimeIso: string, durationMins: number): number {
    const start = new Date(startTimeIso);
    const end   = new Date(start.getTime() + durationMins * 60_000);
    return Math.max(0, end.getTime() - this.getServerNow().getTime());
  }

  getCountdownMs(targetIso: string): number {
    return Math.max(0, new Date(targetIso).getTime() - this.getServerNow().getTime());
  }

  isTestOngoing(startTimeIso: string, durationMins: number): boolean {
    return this.getTestStatus(startTimeIso, durationMins) === 'ongoing';
  }

  isTestUpcoming(startTimeIso: string): boolean {
    return this.getServerNow() < new Date(startTimeIso);
  }

  // ══════════════════════════════════════════════════════
  // API Calls
  // ══════════════════════════════════════════════════════

  start(testId: string, datasetId?: string, testCode?: string): Observable<StartSessionResponse> {
    const perfStart = performance.now();
    const body: any = { testId };
    if (datasetId) body.datasetId = datasetId;
    if (testCode)  body.testCode  = testCode;

    return this.api.post<StartSessionResponse>('/exam-sessions/start', body).pipe(
      tap((res) => {
        if (res.serverTime) {
          this.updateSyncFromResponse(res.serverTime, perfStart);
        }
      })
    );
  }

  validate(sessionToken: string): Observable<ValidateSessionResponse> {
    const perfStart = performance.now();
    return this.api.post<ValidateSessionResponse>('/exam-sessions/validate', { sessionToken }).pipe(
      tap((res) => {
        if (res.serverTime) {
          this.updateSyncFromResponse(res.serverTime, perfStart);
        }
      })
    );
  }

  saveAnswer(
    sessionToken: string,
    testId:       string,
    payload:      SaveAnswerPayload
  ): Observable<{ success: boolean; message: string }> {

    this.offline.enqueuePendingAnswer(sessionToken, {
      questionId:   payload.questionId,
      questionType: payload.questionType,
      value:        payload.value,
    });

    if (!this.offline.isOnline) {
      return of({ success: true, message: 'پاسخ به‌صورت آفلاین ذخیره شد' });
    }

    return this.api.put<{ success: boolean; message: string }>(
      '/exam-sessions/save-answer',
      {
        sessionToken,
        questionId:   payload.questionId,
        questionType: payload.questionType,
        value:        payload.value,
      }
    ).pipe(
      tap(() => {
        this.offline.removePendingAnswers(sessionToken, [payload.questionId]);
      }),
      catchError((err) => {
        console.warn('saveAnswer failed, kept in pending queue', err.message);
        return of({ success: true, message: 'پاسخ به‌صورت آفلاین ذخیره شد' });
      })
    );
  }

  saveProgress(
    sessionToken:   string,
    testId:         string,
    data:           SaveProgressPayload,
    extraSnapshot?: Partial<OfflineSnapshot>
  ): Observable<{ success: boolean; message: string }> {

    const existingSnapshot = this.offline.loadSnapshotForSession(sessionToken);
    const snapshot: OfflineSnapshot = {
      sessionToken,
      testId,
      answers:            data.answers            ?? existingSnapshot?.answers            ?? {},
      descriptiveAnswers: data.descriptiveAnswers ?? existingSnapshot?.descriptiveAnswers ?? {},
      numericalAnswers:  (data.numericalAnswers  ?? existingSnapshot?.numericalAnswers  ?? {}) as Record<string, string | null>,
      flaggedQuestions:   data.flaggedQuestions   ?? existingSnapshot?.flaggedQuestions   ?? [],
      pendingAnswers:     existingSnapshot?.pendingAnswers ?? [],
      lastSavedAt:        Date.now(),
      startTime:          existingSnapshot?.startTime ?? extraSnapshot?.startTime ?? '',
      endTime:            existingSnapshot?.endTime   ?? extraSnapshot?.endTime   ?? '',
      duration:           existingSnapshot?.duration  ?? extraSnapshot?.duration  ?? 0,
      datasetId:          existingSnapshot?.datasetId ?? extraSnapshot?.datasetId ?? null,
      ...extraSnapshot,
    };

    this.offline.saveSnapshot(snapshot);

    if (!this.offline.isOnline) {
      return of({ success: true, message: 'پیشرفت به‌صورت آفلاین ذخیره شد' });
    }

    const payload: any = { sessionToken };

    if (data.answers && Object.keys(data.answers).length > 0) {
      payload.answers = data.answers;
    }
    if (data.descriptiveAnswers && Object.keys(data.descriptiveAnswers).length > 0) {
      payload.descriptiveAnswers = data.descriptiveAnswers;
    }
    if (data.numericalAnswers && Object.keys(data.numericalAnswers).length > 0) {
      payload.numericalAnswers = data.numericalAnswers;
    }
    if (data.flaggedQuestions) {
      payload.flaggedQuestions = data.flaggedQuestions;
    }

    return this.api.put<{ success: boolean; message: string }>(
      '/exam-sessions/save-progress',
      payload
    ).pipe(
      catchError((err) => {
        console.warn('saveProgress failed', err.message);
        return of({ success: true, message: 'پیشرفت به‌صورت آفلاین ذخیره شد' });
      })
    );
  }

  flushPendingAnswers(sessionToken: string, testId: string): Observable<{ success: boolean; flushed: number }> {
    const pending = this.offline.loadPendingAnswers(sessionToken);
    if (!pending.length) return of({ success: true, flushed: 0 });

    const answers:            Record<string, number | null> = {};
    const descriptiveAnswers: Record<string, string>        = {};
    const numericalAnswers:  Record<string, string | null> = {};

    for (const pa of pending) {
      if (pa.questionType === 'descriptive') {
        descriptiveAnswers[pa.questionId] = pa.value as string;
      } else if (pa.questionType === 'numerical') {
        // Store numerical answers as strings to preserve formatting
        numericalAnswers[pa.questionId]  = pa.value as string | null;
      } else {
        answers[pa.questionId] = pa.value as number | null;
      }
    }

    const payload: any = { sessionToken };
    if (Object.keys(answers).length > 0)            payload.answers            = answers;
    if (Object.keys(descriptiveAnswers).length > 0) payload.descriptiveAnswers = descriptiveAnswers;
    if (Object.keys(numericalAnswers).length > 0)  payload.numericalAnswers  = numericalAnswers;

    return this.api.put<{ success: boolean; message: string }>(
      '/exam-sessions/save-progress',
      payload
    ).pipe(
      tap(() => {
        this.offline.clearPendingAnswers();
        console.log(`✅ Flushed ${pending.length} pending answers to server`);
      }),
      switchMap(() => of({ success: true, flushed: pending.length })),
      catchError((err) => {
        console.warn('flushPendingAnswers failed:', err.message);
        return of({ success: false, flushed: 0 });
      })
    );
  }

  submit(sessionToken: string, data: SubmitSessionPayload): Observable<{ success: boolean; testResult: TestResult }> {
    const snapshot = this.offline.loadSnapshotForSession(sessionToken);
    const pending  = this.offline.loadPendingAnswers(sessionToken);

    const mergedSnapshot = snapshot
      ? this.offline.mergePendingIntoSnapshot(snapshot, pending)
      : null;

    const mergedData: SubmitSessionPayload = {
      datasetId: data.datasetId ?? mergedSnapshot?.datasetId ?? undefined,
      answers: {
        ...(mergedSnapshot?.answers            ?? {}),
        ...(data.answers                       ?? {}),
      },
      descriptiveAnswers: {
        ...(mergedSnapshot?.descriptiveAnswers ?? {}),
        ...(data.descriptiveAnswers            ?? {}),
      },
      numericalAnswers: {
        ...(mergedSnapshot?.numericalAnswers  ?? {}),
        ...(data.numericalAnswers             ?? {}),
      },
    };

    return this.api.post<{ success: boolean; testResult: TestResult }>(
      '/exam-sessions/submit',
      { sessionToken, ...mergedData }
    ).pipe(
      tap(() => {
        this.offline.clearAll();
        localStorage.removeItem(SESSION_STORAGE_KEYS.TEST_CODE);
      })
    );
  }

  adminAllowResume(testId: string, participantId: string): Observable<{ success: boolean; message: string; sessionToken: string }> {
    return this.api.post<{ success: boolean; message: string; sessionToken: string }>(
      '/exam-sessions/admin-allow-resume',
      { testId, participantId }
    );
  }

  getEntryLog(testId: string): Observable<{ success: boolean; total: number; sessions: any[] }> {
    return this.api.get<{ success: boolean; total: number; sessions: any[] }>(
      `/exam-sessions/entry-log/${testId}`
    );
  }

  getExamStatus(sessionToken: string): Observable<ExamStatusResponse> {
    const perfStart = performance.now();
    return this.api.get<ExamStatusResponse>(`/exam-sessions/status/${sessionToken}`).pipe(
      tap((res) => {
        if (res.serverTime) {
          this.updateSyncFromResponse(res.serverTime, perfStart);
        }
      })
    );
  }

  // ══════════════════════════════════════════════════════
  // File Upload API
  // ══════════════════════════════════════════════════════

  uploadExamFile(file: File, sessionToken: string, testId: string): Observable<HttpEvent<ExamUploadResponse>> {
    const formData = new FormData();
    formData.append('file',         file);
    formData.append('sessionToken', sessionToken);
    formData.append('testId',       testId);
    return this.api.uploadWithProgress<ExamUploadResponse>('/exam/upload', formData);
  }

  deleteExamFile(sessionToken: string, filePath: string): Observable<ExamDeleteFileResponse> {
    return this.api.deleteWithBody<ExamDeleteFileResponse>(
      '/exam/upload',
      { sessionToken, filePath }
    ).pipe(
      catchError((err) => {
        console.warn('deleteExamFile failed:', err.message);
        return of({ success: false, message: 'خطا در حذف فایل' });
      })
    );
  }

  // ══════════════════════════════════════════════════════
  // Storage helpers
  // ══════════════════════════════════════════════════════

  saveToStorage(
    token:      string,
    testId:     string,
    startTime:  string,
    endTime:    string,
    duration:   number,
    datasetId?: string,
    testCode?:  string
  ): void {
    localStorage.setItem(SESSION_STORAGE_KEYS.TOKEN,      token);
    localStorage.setItem(SESSION_STORAGE_KEYS.TEST_ID,    testId);
    localStorage.setItem(SESSION_STORAGE_KEYS.START_TIME, startTime);
    localStorage.setItem(SESSION_STORAGE_KEYS.END_TIME,   endTime);
    localStorage.setItem(SESSION_STORAGE_KEYS.DURATION,   String(duration));
    if (datasetId) {
      localStorage.setItem(SESSION_STORAGE_KEYS.DATASET_ID, datasetId);
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEYS.DATASET_ID);
    }
    if (testCode) {
      localStorage.setItem(SESSION_STORAGE_KEYS.TEST_CODE, testCode);
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEYS.TEST_CODE);
    }
  }

  loadFromStorage(): {
    token:     string | null;
    testId:    string | null;
    datasetId: string | null;
    startTime: string | null;
    endTime:   string | null;
    duration:  number | null;
    testCode:  string | null;
  } {
    const durationStr = localStorage.getItem(SESSION_STORAGE_KEYS.DURATION);
    return {
      token:     localStorage.getItem(SESSION_STORAGE_KEYS.TOKEN),
      testId:    localStorage.getItem(SESSION_STORAGE_KEYS.TEST_ID),
      datasetId: localStorage.getItem(SESSION_STORAGE_KEYS.DATASET_ID),
      startTime: localStorage.getItem(SESSION_STORAGE_KEYS.START_TIME),
      endTime:   localStorage.getItem(SESSION_STORAGE_KEYS.END_TIME),
      duration:  durationStr ? Number(durationStr) : null,
      testCode:  localStorage.getItem(SESSION_STORAGE_KEYS.TEST_CODE),
    };
  }

  clearStorage(): void {
    Object.values(SESSION_STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
  }

  sendBeacon(
    sessionToken:       string,
    answers:            Record<string, number | null>,
    descriptiveAnswers: Record<string, string>,
    numericalAnswers:  Record<string, string | null>, // Store as string to preserve formatting
    flaggedQuestions?:  string[]
  ): boolean {
    const url     = `${environment.apiUrl}/exam-sessions/save-progress`;
    const payload = JSON.stringify({
      sessionToken,
      answers,
      descriptiveAnswers,
      numericalAnswers,
      flaggedQuestions: flaggedQuestions ?? [],
    });

    try {
      const blob = new Blob([payload], { type: 'application/json' });
      return navigator.sendBeacon(url, blob);
    } catch {
      return false;
    }
  }
}