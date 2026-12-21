// src/app/features/survey/services/survey-state.service.ts

import { Injectable, OnDestroy } from "@angular/core";
import { BehaviorSubject, Subject, debounceTime, takeUntil } from "rxjs";
import { environment } from "../../../../environments/environment";
import { SurveyService } from "./survey.service";
import {
  SurveyTemplate,
  SurveyResponse,
  SurveyStep,
  MTMResponse,
} from "../models/survey.model";

// ─── ثابت‌های تنظیم ────────────────────────────────────────────────────────
const AUTOSAVE_DEBOUNCE  = 800;   // ms — debounce برای صف عادی
const SAVE_RETRY_DELAY   = 2000;  // ms — تأخیر retry بعد از خطا
const PENDING_SAVE_DELAY = 100;   // ms — تأخیر اجرای pending save

const VALID_STEPS: SurveyStep[] = [
  "landing",
  "demographics",
  "main_questions",
  "mtm_intro",
  "mtm_questions",
  "completion",
  "submitted",
];

// ─── نوع داخلی برای payload ذخیره ──────────────────────────────────────────
interface SavePayload {
  status: string;
  currentStep: string;
  currentQuestionIndex: number;
  currentMTMIndex: number;
  demographics: Record<string, any>;
  mainResponses: Record<string, any>;
  mtmResponses: MTMResponse[];
}

@Injectable({ providedIn: "root" })
export class SurveyStateService implements OnDestroy {

  private readonly destroy$   = new Subject<void>();
  private readonly saveQueue$ = new Subject<void>();

  // ── وضعیت داخلی save ──────────────────────────────────────────────────
  private saveInFlight = false;
  private pendingSave  = false;

  // ══════════════════════════════════════════════════════════════════════
  // Streams عمومی
  // ══════════════════════════════════════════════════════════════════════

  readonly template$             = new BehaviorSubject<SurveyTemplate | null>(null);
  readonly currentResponse$      = new BehaviorSubject<SurveyResponse | null>(null);
  readonly currentStep$          = new BehaviorSubject<SurveyStep>("landing");
  readonly currentQuestionIndex$ = new BehaviorSubject<number>(0);
  readonly currentMTMIndex$      = new BehaviorSubject<number>(0);
  readonly isSaving$             = new BehaviorSubject<boolean>(false);
  readonly isLoading$            = new BehaviorSubject<boolean>(false);
  readonly loadError$            = new BehaviorSubject<string | null>(null);
  readonly isVerifying$          = new BehaviorSubject<boolean>(false);
  readonly verifyError$          = new BehaviorSubject<string | null>(null);

  constructor(private readonly surveyService: SurveyService) {
    this.setupAutoSave();
    this.setupBeforeUnload();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════════════════════
  // Token helpers
  // ══════════════════════════════════════════════════════════════════════

  private tokenKey(slug: string): string {
    return `survey_token_${slug}`;
  }

  saveToken(slug: string, token: string): void {
    try {
      localStorage.setItem(this.tokenKey(slug), token);
    } catch {
      console.warn("[SurveyState] localStorage write failed");
    }
  }

  getToken(slug: string): string | null {
    try {
      return localStorage.getItem(this.tokenKey(slug));
    } catch {
      return null;
    }
  }

  clearToken(slug: string): void {
    try {
      localStorage.removeItem(this.tokenKey(slug));
    } catch { /* noop */ }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Load definition
  // ══════════════════════════════════════════════════════════════════════

  loadDefinition(slug: string): void {
    this.isLoading$.next(true);
    this.loadError$.next(null);

    this.surveyService
      .getDefinition(slug)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.template$.next(res.template ?? null);
          this.isLoading$.next(false);
        },
        error: (err) => {
          this.isLoading$.next(false);
          this.loadError$.next(
            err?.error?.message || "خطا در بارگذاری پرسشنامه"
          );
        },
      });
  }

  // ══════════════════════════════════════════════════════════════════════
  // Response management
  // ══════════════════════════════════════════════════════════════════════

  setResponse(response: SurveyResponse): void {
    const normalized = this.normalizeResponse(response);
    this.currentResponse$.next(normalized);
    this.currentQuestionIndex$.next(normalized.currentQuestionIndex ?? 0);
    this.currentMTMIndex$.next(normalized.currentMTMIndex ?? 0);
  }

  resumeFromResponse(response: SurveyResponse): void {
    const normalized = this.normalizeResponse(response);
    this.currentResponse$.next(normalized);
    this.currentQuestionIndex$.next(normalized.currentQuestionIndex ?? 0);
    this.currentMTMIndex$.next(normalized.currentMTMIndex ?? 0);

    const step = normalized.currentStep as SurveyStep;

    if (
      step &&
      VALID_STEPS.includes(step) &&
      step !== "landing" &&
      step !== "submitted"
    ) {
      this.currentStep$.next(step);
    } else {
      this.currentStep$.next(this.resolveFirstStep());
    }
  }

  // ── normalize: اطمینان از فرمت صحیح همه فیلدها ────────────────────────
  private normalizeResponse(response: SurveyResponse): SurveyResponse {
    const normalized = { ...response };

    // mainResponses باید plain object باشد
    if (!normalized.mainResponses) {
      normalized.mainResponses = {};
    } else if (normalized.mainResponses instanceof Map) {
      normalized.mainResponses = Object.fromEntries(
        normalized.mainResponses as unknown as Map<string, any>
      );
    } else if (typeof normalized.mainResponses !== "object") {
      normalized.mainResponses = {};
    } else {
      // یک shallow clone تمیز بساز تا reference از سرور قطع شود
      normalized.mainResponses = { ...normalized.mainResponses };
    }

    // demographics باید plain object باشد
    if (!normalized.demographics || typeof normalized.demographics !== "object") {
      normalized.demographics = {};
    } else {
      normalized.demographics = { ...normalized.demographics };
    }

    // mtmResponses باید Array باشد
    if (!Array.isArray(normalized.mtmResponses)) {
      normalized.mtmResponses = [];
    } else {
      normalized.mtmResponses = [...normalized.mtmResponses];
    }

    // ایمن‌سازی ایندکس‌ها
    normalized.currentQuestionIndex = Math.max(
      0,
      normalized.currentQuestionIndex ?? 0
    );
    normalized.currentMTMIndex = Math.max(
      0,
      normalized.currentMTMIndex ?? 0
    );

    return normalized;
  }

  goToStep(step: SurveyStep): void {
    this.currentStep$.next(step);
    const response = this.currentResponse$.value;
    if (response) {
      this.currentResponse$.next({ ...response, currentStep: step });
      this.triggerSave(true);
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Verify participant
  // ══════════════════════════════════════════════════════════════════════

  verifyParticipant(
    slug: string,
    phoneNumber: string,
    nationalCode: string
  ): void {
    this.isVerifying$.next(true);
    this.verifyError$.next(null);

    const userAgent  = navigator.userAgent;
    const screenSize = `${window.innerWidth}x${window.innerHeight}`;

    this.surveyService
      .verifyAndStart(slug, phoneNumber, nationalCode, userAgent, screenSize)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.isVerifying$.next(false);

          if (res.success) {
            this.saveToken(slug, res.sessionToken);

            if (res.resumed) {
              this.resumeFromResponse(res.response);
            } else {
              this.setResponse(res.response);
              this.currentStep$.next(this.resolveFirstStep());
            }
          }
        },
        error: (err) => {
          this.isVerifying$.next(false);
          this.verifyError$.next(
            err?.error?.message ||
            "شماره تلفن شما در لیست شرکت‌کنندگان یافت نشد"
          );
        },
      });
  }

  // ══════════════════════════════════════════════════════════════════════
  // Demographics
  // ══════════════════════════════════════════════════════════════════════

  saveDemographics(demographics: Record<string, any>): void {
    const response = this.currentResponse$.value;
    const template = this.template$.value;
    if (!response || !template) return;

    const nextStep: SurveyStep = this.resolveStepAfterDemographics(template);

    const updated: SurveyResponse = {
      ...response,
      demographics: {
        ...(response.demographics || {}),
        ...demographics,
      },
      currentStep: nextStep,
    };

    this.currentResponse$.next(updated);
    this.currentStep$.next(nextStep);
    this.triggerSave(true);
  }

  private resolveStepAfterDemographics(template: SurveyTemplate): SurveyStep {
    if ((template.questions?.length ?? 0) > 0) return "main_questions";
    if (template.hasMTM && (template.mtmQuestions?.length ?? 0) > 0) return "mtm_intro";
    return "completion";
  }

  // ══════════════════════════════════════════════════════════════════════
  // Main questions
  // ══════════════════════════════════════════════════════════════════════

  answerQuestion(questionCode: string, value: any): void {
    const response = this.currentResponse$.value;
    const template = this.template$.value;
    if (!response || !template) return;

    const total   = template.questions?.length ?? 0;
    const currIdx = this.currentQuestionIndex$.value;
    const nextIdx = currIdx + 1;
    const isLast  = nextIdx >= total;

    // ── ثبت پاسخ با merge کامل ───────────────────────────────────────
    const mainResponses: Record<string, any> = {
      ...(response.mainResponses || {}),
      [questionCode]: value,
    };

    const nextStep: SurveyStep = isLast
      ? template.hasMTM && (template.mtmQuestions?.length ?? 0) > 0
        ? "mtm_intro"
        : "completion"
      : "main_questions";

    const newQuestionIndex = isLast ? currIdx : nextIdx;

    const updated: SurveyResponse = {
      ...response,
      mainResponses,
      currentQuestionIndex: newQuestionIndex,
      currentStep: nextStep,
    };

    this.currentResponse$.next(updated);
    this.currentQuestionIndex$.next(newQuestionIndex);

    // فوری ذخیره کن
    this.triggerSave(true);

    // اگر آخرین سؤال بود، بعد از انیمیشن step را عوض کن
    if (isLast) {
      setTimeout(() => this.currentStep$.next(nextStep), 400);
    }
  }

  goToPreviousQuestion(): void {
    const idx = this.currentQuestionIndex$.value;
    if (idx <= 0) return;

    const newIdx   = idx - 1;
    const response = this.currentResponse$.value;

    this.currentQuestionIndex$.next(newIdx);

    if (response) {
      this.currentResponse$.next({
        ...response,
        currentQuestionIndex: newIdx,
      });
      // ذخیره index — debounced کافی است
      this.triggerSave(false);
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // MTM
  // ══════════════════════════════════════════════════════════════════════

  answerMTM(
    questionCode: string,
    selectedMoment: string,
    impactLevel: number | null
  ): void {
    const response = this.currentResponse$.value;
    const template = this.template$.value;
    if (!response || !template) return;

    const total   = template.mtmQuestions?.length ?? 0;
    const currIdx = this.currentMTMIndex$.value;
    const nextIdx = currIdx + 1;
    const isLast  = nextIdx >= total;

    // replace یا add پاسخ این سؤال
    const mtmResponses: MTMResponse[] = [
      ...(response.mtmResponses || []).filter(
        (r) => r.questionCode !== questionCode
      ),
      { questionCode, selectedMoment, impactLevel },
    ];

    const nextStep: SurveyStep = isLast ? "completion" : "mtm_questions";
    const newMTMIndex = isLast ? currIdx : nextIdx;

    const updated: SurveyResponse = {
      ...response,
      mtmResponses,
      currentMTMIndex: newMTMIndex,
      currentStep: nextStep,
    };

    this.currentResponse$.next(updated);
    this.currentMTMIndex$.next(newMTMIndex);
    this.triggerSave(true);

    if (isLast) {
      setTimeout(() => this.currentStep$.next("completion"), 400);
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Helpers
  // ══════════════════════════════════════════════════════════════════════

  getTotalTimeMinutes(): number {
    const response = this.currentResponse$.value;
    if (!response?.startedAt) return 0;
    const elapsed = Date.now() - new Date(response.startedAt).getTime();
    return Math.max(0, Math.round(elapsed / 60_000));
  }

  getOverallProgress(): number {
    const template = this.template$.value;
    const response = this.currentResponse$.value;
    if (!template || !response) return 0;

    const totalQ  = template.questions?.length ?? 0;
    const totalM  = template.hasMTM ? (template.mtmQuestions?.length ?? 0) : 0;
    const total   = totalQ + totalM;
    if (total === 0) return 0;

    const answered    = Object.keys(response.mainResponses || {}).length;
    const mtmAnswered = (response.mtmResponses || []).length;
    return Math.round(((answered + mtmAnswered) / total) * 100);
  }

  requiresLogin(): boolean {
    return this.template$.value?.accessMode === "restricted";
  }

  isVerified(slug: string): boolean {
    return !!this.getToken(slug);
  }

  resolveFirstStep(): SurveyStep {
    const t = this.template$.value;
    if (!t) return "landing";

    if ((t.demographics?.length ?? 0) > 0)               return "demographics";
    if ((t.questions?.length ?? 0) > 0)                   return "main_questions";
    if (t.hasMTM && (t.mtmQuestions?.length ?? 0) > 0)   return "mtm_intro";
    return "completion";
  }

  // ══════════════════════════════════════════════════════════════════════
  // Auto-save با مدیریت race condition
  // ══════════════════════════════════════════════════════════════════════

  private setupAutoSave(): void {
    this.saveQueue$
      .pipe(
        debounceTime(AUTOSAVE_DEBOUNCE),
        takeUntil(this.destroy$)
      )
      .subscribe(() => this.performSave());
  }

  triggerSave(immediate = false): void {
    if (immediate) {
      if (this.saveInFlight) {
        // در حین save هستیم — بعد از اتمام دوباره اجرا کن
        this.pendingSave = true;
      } else {
        this.performSave();
      }
    } else {
      // debounced — برای عملیات‌های کم‌اهمیت‌تر
      this.saveQueue$.next();
    }
  }

  private performSave(): void {
    const response = this.currentResponse$.value;
    const template = this.template$.value;
    if (!response || !template) return;

    const token = this.getToken(template.slug);
    if (!token) return;

    // پاسخ‌های completed را ذخیره نکن
    if (response.status === "completed") return;

    this.saveInFlight = true;
    this.isSaving$.next(true);

    const payload = this.buildSavePayload(response);

    this.surveyService
      .updateSurvey(token, payload)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.isSaving$.next(false);
          this.saveInFlight = false;

          // فقط metadata را از سرور به‌روز کن، پاسخ‌های local را حفظ کن
          if (res?.response) {
            const current = this.currentResponse$.value;
            if (current) {
              this.currentResponse$.next({
                ...current,
                _id:           res.response._id           ?? current._id,
                lastUpdatedAt: res.response.lastUpdatedAt ?? current.lastUpdatedAt,
              });
            }
          }

          this.flushPendingSave();
        },
        error: (err) => {
          console.error("[AutoSave] خطا در ذخیره:", err);
          this.isSaving$.next(false);
          this.saveInFlight = false;

          // retry با تأخیر بیشتر
          if (this.pendingSave) {
            this.pendingSave = false;
            setTimeout(() => this.performSave(), SAVE_RETRY_DELAY);
          }
        },
      });
  }

  private flushPendingSave(): void {
    if (this.pendingSave) {
      this.pendingSave = false;
      setTimeout(() => this.performSave(), PENDING_SAVE_DELAY);
    }
  }

  // ── ساخت payload با تمیزکاری مقادیر undefined/null ─────────────────────
  private buildSavePayload(response: SurveyResponse): SavePayload {
    const rawMain = response.mainResponses || {};
    const mainResponses: Record<string, any> = {};

    Object.entries(rawMain).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        mainResponses[k] = v;
      }
    });

    return {
      status: response.status === "not_started" ? "in_progress" : (response.status ?? "in_progress"),
      currentStep:          response.currentStep          ?? "main_questions",
      currentQuestionIndex: response.currentQuestionIndex ?? 0,
      currentMTMIndex:      response.currentMTMIndex      ?? 0,
      demographics:         response.demographics         || {},
      mainResponses,
      mtmResponses:         response.mtmResponses         || [],
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  // Before unload — sendBeacon برای ذخیره sync در لحظه بستن tab
  // ══════════════════════════════════════════════════════════════════════

  private setupBeforeUnload(): void {
    window.addEventListener("beforeunload", () => {
      const response = this.currentResponse$.value;
      const template = this.template$.value;
      if (!response || !template) return;
      if (response.status === "completed") return;

      const token = this.getToken(template.slug);
      if (!token) return;

      const payload = JSON.stringify(this.buildSavePayload(response));
      const apiUrl  = (environment as any).apiUrl ?? "";

      // sendBeacon — حتی بعد از بستن tab هم ارسال می‌شود
      navigator.sendBeacon(
        `${apiUrl}/survey/${token}`,
        new Blob([payload], { type: "application/json" })
      );
    });
  }
}