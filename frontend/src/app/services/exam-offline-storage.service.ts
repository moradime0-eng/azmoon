import { Injectable, OnDestroy } from '@angular/core';
import { Subject, fromEvent, merge } from 'rxjs';
import { takeUntil, filter } from 'rxjs/operators';

// ── Offline answer queue item ─────────────────────────────
export interface PendingAnswer {
  questionId:   string;
  questionType: 'test' | 'descriptive' | 'numerical';
  value:        number | string | null;
  savedAt:      number; // timestamp
}

// ── Full offline snapshot ─────────────────────────────────
export interface OfflineSnapshot {
  sessionToken:       string;
  testId:             string;
  answers:            Record<string, number | null>;
  descriptiveAnswers: Record<string, string>;
  numericalAnswers:  Record<string, string | null>;
  flaggedQuestions:   string[];
  pendingAnswers:     PendingAnswer[];  // answers not yet sent to server
  lastSavedAt:        number;           // timestamp
  startTime:          string;           // participant's own start time
  endTime:            string;           // hard deadline
  duration:           number;
  datasetId:          string | null;
}

@Injectable({
  providedIn: 'root'
})
export class ExamOfflineStorageService implements OnDestroy {

  // ── Storage keys ──────────────────────────────────────
  private readonly SNAPSHOT_KEY    = 'exam_offline_snapshot';
  private readonly PENDING_KEY     = 'exam_pending_answers';
  private readonly IS_ONLINE_KEY   = 'exam_is_online';

  // ── Online/offline state ──────────────────────────────
  private _isOnline = navigator.onLine;
  private destroy$  = new Subject<void>();

  // ── Emits when connection is restored ─────────────────
  readonly online$  = new Subject<void>();
  readonly offline$ = new Subject<void>();

  constructor() {
    this.watchNetworkStatus();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ── Network status ────────────────────────────────────

  get isOnline(): boolean {
    return this._isOnline;
  }

  private watchNetworkStatus(): void {
    merge(
      fromEvent(window, 'online'),
      fromEvent(window, 'offline')
    )
    .pipe(takeUntil(this.destroy$))
    .subscribe((event) => {
      if (event.type === 'online') {
        this._isOnline = true;
        localStorage.setItem(this.IS_ONLINE_KEY, 'true');
        this.online$.next();
      } else {
        this._isOnline = false;
        localStorage.setItem(this.IS_ONLINE_KEY, 'false');
        this.offline$.next();
      }
    });
  }

  // ── Snapshot (full state) ─────────────────────────────

  /**
   * Save the full current exam state to localStorage.
   * Call this on every answer change and every auto-save.
   */
  saveSnapshot(snapshot: OfflineSnapshot): void {
    try {
      localStorage.setItem(
        this.SNAPSHOT_KEY,
        JSON.stringify({ ...snapshot, lastSavedAt: Date.now() })
      );
    } catch (err) {
      // localStorage might be full — try to clear old data
      console.warn('ExamOfflineStorage: could not save snapshot', err);
      this.tryFreeSpace();
      try {
        localStorage.setItem(
          this.SNAPSHOT_KEY,
          JSON.stringify({ ...snapshot, lastSavedAt: Date.now() })
        );
      } catch {
        // ignore — can't do anything more
      }
    }
  }

  /**
   * Load the saved snapshot from localStorage.
   * Returns null if nothing is saved or parse fails.
   */
  loadSnapshot(): OfflineSnapshot | null {
    try {
      const raw = localStorage.getItem(this.SNAPSHOT_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as OfflineSnapshot;
    } catch {
      return null;
    }
  }

  /**
   * Load snapshot only if it matches the given sessionToken.
   */
  loadSnapshotForSession(sessionToken: string): OfflineSnapshot | null {
    const snapshot = this.loadSnapshot();
    if (!snapshot) return null;
    if (snapshot.sessionToken !== sessionToken) return null;
    return snapshot;
  }

  clearSnapshot(): void {
    localStorage.removeItem(this.SNAPSHOT_KEY);
  }

  // ── Pending answers queue ─────────────────────────────
  // These are answers that were saved locally but NOT yet
  // sent to the server (because internet was down).

  /**
   * Add one answer to the pending queue.
   * If the same questionId already exists, replace it.
   */
  enqueuePendingAnswer(
    sessionToken: string,
    answer: Omit<PendingAnswer, 'savedAt'>
  ): void {
    const queue = this.loadPendingAnswers(sessionToken);

    // Replace existing answer for the same question
    const existingIndex = queue.findIndex(
      (a) => a.questionId === answer.questionId
    );

    const newEntry: PendingAnswer = {
      ...answer,
      savedAt: Date.now()
    };

    if (existingIndex >= 0) {
      queue[existingIndex] = newEntry;
    } else {
      queue.push(newEntry);
    }

    this.savePendingAnswers(sessionToken, queue);
  }

  /**
   * Get all pending answers for a session.
   */
  loadPendingAnswers(sessionToken: string): PendingAnswer[] {
    try {
      const raw = localStorage.getItem(this.PENDING_KEY);
      if (!raw) return [];
      const stored = JSON.parse(raw) as {
        sessionToken: string;
        answers: PendingAnswer[];
      };
      if (stored.sessionToken !== sessionToken) return [];
      return stored.answers || [];
    } catch {
      return [];
    }
  }

  /**
   * Remove specific answers from the pending queue
   * (after they have been successfully sent to server).
   */
  removePendingAnswers(sessionToken: string, questionIds: string[]): void {
    const queue = this.loadPendingAnswers(sessionToken);
    const filtered = queue.filter(
      (a) => !questionIds.includes(a.questionId)
    );
    this.savePendingAnswers(sessionToken, filtered);
  }

  /**
   * Clear all pending answers for a session.
   */
  clearPendingAnswers(): void {
    localStorage.removeItem(this.PENDING_KEY);
  }

  private savePendingAnswers(
    sessionToken: string,
    answers: PendingAnswer[]
  ): void {
    try {
      localStorage.setItem(
        this.PENDING_KEY,
        JSON.stringify({ sessionToken, answers })
      );
    } catch (err) {
      console.warn('ExamOfflineStorage: could not save pending answers', err);
    }
  }

  // ── Merge helpers ─────────────────────────────────────

  /**
   * Merge pending answers back into the main answer maps.
   * Call this when internet is restored before sending to server.
   */
  mergePendingIntoSnapshot(
    snapshot: OfflineSnapshot,
    pending: PendingAnswer[]
  ): OfflineSnapshot {
    const merged = { ...snapshot };

    for (const pa of pending) {
      if (pa.questionType === 'descriptive') {
        merged.descriptiveAnswers = {
          ...merged.descriptiveAnswers,
          [pa.questionId]: pa.value as string
        };
      } else if (pa.questionType === 'numerical') {
        merged.numericalAnswers = {
          ...merged.numericalAnswers,
          [pa.questionId]: pa.value as string | null
        };
      } else {
        merged.answers = {
          ...merged.answers,
          [pa.questionId]: pa.value as number | null
        };
      }
    }

    return merged;
  }

  // ── Utility ───────────────────────────────────────────

  /**
   * Check if a snapshot exists and is for a specific test.
   */
  hasSnapshotForTest(testId: string): boolean {
    const snapshot = this.loadSnapshot();
    return !!snapshot && snapshot.testId === testId;
  }

  /**
   * Get age of snapshot in seconds.
   */
  getSnapshotAge(): number | null {
    const snapshot = this.loadSnapshot();
    if (!snapshot?.lastSavedAt) return null;
    return Math.floor((Date.now() - snapshot.lastSavedAt) / 1000);
  }

  /**
   * Clear all exam-related offline data.
   */
  clearAll(): void {
    this.clearSnapshot();
    this.clearPendingAnswers();
    localStorage.removeItem(this.IS_ONLINE_KEY);
  }

  /**
   * Try to free up localStorage space by removing
   * non-critical items.
   */
  private tryFreeSpace(): void {
    // Remove old/stale items that are safe to delete
    const keysToTry = ['exam_tab_owner'];
    keysToTry.forEach((key) => {
      try { localStorage.removeItem(key); } catch { }
    });
  }
}