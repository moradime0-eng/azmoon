'use strict';

import { Injectable, OnDestroy } from '@angular/core';
import { Subject, interval, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

export type TabMessageType =
  | 'EXAM_CLAIM'
  | 'EXAM_HEARTBEAT'
  | 'EXAM_RELEASE'
  | 'EXAM_PING'
  | 'EXAM_PONG'
  | 'EXAM_SYNC_REQUEST'
  | 'EXAM_SYNC_RESPONSE'
  | 'EXAM_TAKEOVER'
  | 'EXAM_TAKEOVER_ACK';   

export interface TabMessage {
  type:         TabMessageType;
  testId:       string;
  tabId:        string;
  sessionToken: string;
  timestamp:    number;
  answers?:            Record<string, number | null>;
  descriptiveAnswers?: Record<string, string>;
  numericalAnswers?:  Record<string, string | null>;
  flaggedQuestions?:   string[];
}

@Injectable({ providedIn: 'root' })
export class ExamTabService implements OnDestroy {

  readonly tabId = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

  readonly conflictDetected$ = new Subject<TabMessage>();

  readonly shouldClose$ = new Subject<TabMessage>();

  readonly syncReceived$ = new Subject<TabMessage>();

  readonly takeoverAck$ = new Subject<TabMessage>();

  private channel:             BroadcastChannel | null = null;
  private heartbeatSub:        Subscription | null     = null;
  private destroy$             = new Subject<void>();
  private currentTestId:       string                  = '';
  private currentSessionToken: string                  = '';
  private claimTimestamp:      number                  = 0;

  private readonly HEARTBEAT_INTERVAL = 5_000;
  private readonly LS_KEY             = 'exam_tab_owner';

  ngOnDestroy(): void {
    this.release();
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ─────────────────────────────────────────────────────
  // Public API
  // ─────────────────────────────────────────────────────

  claim(testId: string, sessionToken: string): void {
    this.currentTestId       = testId;
    this.currentSessionToken = sessionToken;
    this.claimTimestamp      = Date.now();

    this.setupChannel();
    this.broadcast({ type: 'EXAM_CLAIM', testId, sessionToken });
    this.startHeartbeat();
    this.setLsFallback(testId, sessionToken);
  }

  release(): void {
    this.heartbeatSub?.unsubscribe();
    this.heartbeatSub = null;

    if (this.currentTestId) {
      this.broadcast({
        type:         'EXAM_RELEASE',
        testId:       this.currentTestId,
        sessionToken: this.currentSessionToken,
      });
      this.clearLsFallback();
    }

    this.channel?.close();
    this.channel             = null;
    this.currentTestId       = '';
    this.currentSessionToken = '';
    this.claimTimestamp      = 0;
  }

  requestSync(testId: string, sessionToken: string): void {
    this.broadcast({ type: 'EXAM_SYNC_REQUEST', testId, sessionToken });
  }

  sendSync(
    testId:             string,
    sessionToken:       string,
    answers:            Record<string, number | null>,
    descriptiveAnswers: Record<string, string>,
    numericalAnswers:  Record<string, string | null>,
    flaggedQuestions:   string[]
  ): void {
    this.broadcast({
      type: 'EXAM_SYNC_RESPONSE',
      testId,
      sessionToken,
      answers,
      descriptiveAnswers,
      numericalAnswers,
      flaggedQuestions,
    });
  }

  takeover(testId: string, sessionToken: string): void {
    this.broadcast({ type: 'EXAM_TAKEOVER', testId, sessionToken });
  }

  sendTakeoverAck(testId: string, sessionToken: string): void {
    this.broadcast({ type: 'EXAM_TAKEOVER_ACK', testId, sessionToken });
  }

  // ─────────────────────────────────────────────────────
  // Private
  // ─────────────────────────────────────────────────────

  private setupChannel(): void {
    this.channel?.close();

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('exam_session');
      this.channel.onmessage = (event) => this.handleMessage(event.data);
    } else {
      window.addEventListener('storage', this.handleStorageEvent);
    }
  }

  private handleMessage(msg: TabMessage): void {
    if (msg.tabId === this.tabId)           return;
    if (msg.testId !== this.currentTestId)  return;

    switch (msg.type) {

      case 'EXAM_CLAIM':
      case 'EXAM_HEARTBEAT': {
        if (msg.sessionToken === this.currentSessionToken) {
          if (msg.timestamp > this.claimTimestamp) {
            this.shouldClose$.next(msg);
          } else {
            this.broadcast({
              type:         'EXAM_TAKEOVER',
              testId:       this.currentTestId,
              sessionToken: this.currentSessionToken,
            });
          }
        } else {
          // session متفاوت = کاربر دیگه
          this.conflictDetected$.next(msg);
        }
        break;
      }

      case 'EXAM_TAKEOVER': {
        if (msg.sessionToken === this.currentSessionToken) {
          this.shouldClose$.next(msg);
        }
        break;
      }

      case 'EXAM_TAKEOVER_ACK': {
        if (msg.sessionToken === this.currentSessionToken) {
          this.takeoverAck$.next(msg);
        }
        break;
      }

      case 'EXAM_PING':
        this.broadcast({
          type:         'EXAM_PONG',
          testId:       this.currentTestId,
          sessionToken: this.currentSessionToken,
        });
        break;

      case 'EXAM_SYNC_REQUEST':
        this.syncReceived$.next(msg);
        break;

      case 'EXAM_SYNC_RESPONSE':
        if (msg.sessionToken === this.currentSessionToken) {
          this.syncReceived$.next(msg);
        }
        break;

      case 'EXAM_RELEASE':
        break;
    }
  }

  private handleStorageEvent = (event: StorageEvent): void => {
    if (event.key !== this.LS_KEY || !event.newValue) return;
    try {
      const msg: TabMessage = JSON.parse(event.newValue);
      this.handleMessage(msg);
    } catch { /* ignore */ }
  };

  private startHeartbeat(): void {
    this.heartbeatSub?.unsubscribe();
    this.heartbeatSub = interval(this.HEARTBEAT_INTERVAL)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() =>
        this.broadcast({
          type:         'EXAM_HEARTBEAT',
          testId:       this.currentTestId,
          sessionToken: this.currentSessionToken,
        })
      );
  }

  private broadcast(partial: Omit<TabMessage, 'tabId' | 'timestamp'>): void {
    const msg: TabMessage = {
      ...partial,
      tabId:     this.tabId,
      timestamp: this.claimTimestamp || Date.now(),
    };

    if (this.channel) {
      this.channel.postMessage(msg);
    } else {
      this.setLsFallback(msg.testId, msg.sessionToken, msg);
    }
  }

  private setLsFallback(testId: string, token: string, msg?: TabMessage): void {
    const data = msg ?? {
      type:         'EXAM_CLAIM' as TabMessageType,
      testId,
      tabId:        this.tabId,
      sessionToken: token,
      timestamp:    this.claimTimestamp || Date.now(),
    };
    localStorage.setItem(this.LS_KEY, JSON.stringify(data));
  }

  private clearLsFallback(): void {
    localStorage.removeItem(this.LS_KEY);
    window.removeEventListener('storage', this.handleStorageEvent);
  }
}