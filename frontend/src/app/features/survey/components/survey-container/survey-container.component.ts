// src/app/features/survey/components/survey-container/survey-container.component.ts

import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { SurveyStateService } from '../../services/survey-state.service';
import { SurveyService } from '../../services/survey.service';
import { SurveyMusicService } from '../../services/survey-music.service';
import {
  SurveyStep,
  SurveyTemplate,
  SurveyResponse,
} from '../../models/survey.model';

@Component({
  selector: 'app-survey-container',
  templateUrl: './survey-container.component.html',
  styleUrls: ['./survey-container.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyContainerComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();

  slug = '';
  currentStep: SurveyStep = 'landing';
  template: SurveyTemplate | null = null;
  isLoading = true;
  loadError: string | null = null;

  // ── Resume dialog ──────────────────────────────────────────────────────
  showResumeDialog = false;
  existingResponse: SurveyResponse | null = null;

  // ── Login dialog ───────────────────────────────────────────────────────
  showLoginDialog = false;
  loginError: string | null = null;
  loginLoading = false;
  loginPhone = '';
  loginCode = '';

  constructor(
    private route: ActivatedRoute,
    public stateService: SurveyStateService,
    private surveyService: SurveyService,
    private musicService: SurveyMusicService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.slug = this.route.snapshot.paramMap.get('slug') || '';

    if (!this.slug) {
      this.loadError = 'شناسه پرسشنامه ارائه نشده';
      this.isLoading = false;
      this.cdr.markForCheck();
      return;
    }

    this.stateService.loadDefinition(this.slug);

    this.stateService.template$
      .pipe(takeUntil(this.destroy$))
      .subscribe((t) => {
        this.template = t;
        if (t) {
          this.checkExistingSession();

          // ★ NEW: Initialize music
          if (t.musicConfig?.enabled) {
            this.musicService.init(t.musicConfig);
          }
        }
        this.cdr.markForCheck();
      });

    this.stateService.isLoading$
      .pipe(takeUntil(this.destroy$))
      .subscribe((l) => {
        this.isLoading = l;
        this.cdr.markForCheck();
      });

    this.stateService.loadError$
      .pipe(takeUntil(this.destroy$))
      .subscribe((e) => {
        this.loadError = e;
        this.cdr.markForCheck();
      });

    this.stateService.currentStep$
      .pipe(takeUntil(this.destroy$))
      .subscribe((s) => {
        this.currentStep = s;

        // ★ NEW: Stop music on submit
        if (s === 'submitted') {
          this.musicService.fadeOut(1500);
        }

        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    // ★ NEW: Cleanup music
    this.musicService.destroy();

    this.destroy$.next();
    this.destroy$.complete();
  }

  // ════════════════════════════════════════════════════════════════════════
  // ★ FIXED: بررسی session موجود — برای هر دو حالت public و restricted
  // ════════════════════════════════════════════════════════════════════════
  private checkExistingSession(): void {
    const token = this.stateService.getToken(this.slug);
    if (!token) {
      return;
    }

    this.surveyService
      .getByToken(token)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          const response = res.response;

          if (!response) {
            this.stateService.clearToken(this.slug);
            this.cdr.markForCheck();
            return;
          }

          if (response.status === 'completed') {
            this.stateService.clearToken(this.slug);
            this.showResumeDialog = false;
            this.existingResponse = null;
            this.cdr.markForCheck();
            return;
          }

          if (this.template?.accessMode === 'restricted') {
            this.stateService.resumeFromResponse(response);
            this.showResumeDialog = false;
            this.cdr.markForCheck();
            return;
          }

          if (this.shouldShowResumeDialog(response)) {
            this.existingResponse = response;
            this.showResumeDialog = true;
          } else {
            if (
              response.currentStep &&
              response.currentStep !== 'landing'
            ) {
              this.stateService.resumeFromResponse(response);
            } else {
              this.stateService.setResponse(response);
              this.goToFirstStep();
            }
          }

          this.cdr.markForCheck();
        },
        error: () => {
          this.stateService.clearToken(this.slug);
          this.showResumeDialog = false;
          this.existingResponse = null;
          this.cdr.markForCheck();
        },
      });
  }

  private shouldShowResumeDialog(response: SurveyResponse): boolean {
    if (!response.currentStep || response.currentStep === 'landing') {
      return false;
    }
    if (response.status === 'completed') return false;

    const firstStep = this.getFirstSurveyStep();
    if (response.currentStep === firstStep) return false;

    const hasAnswers =
      Object.keys(response.mainResponses || {}).length > 0 ||
      (response.mtmResponses || []).length > 0 ||
      Object.keys(response.demographics || {}).length > 0;

    return hasAnswers;
  }

  private getFirstSurveyStep(): SurveyStep {
    const t = this.template!;
    if ((t.demographics?.length ?? 0) > 0) return 'demographics';
    if ((t.questions?.length ?? 0) > 0) return 'main_questions';
    if (t.hasMTM && (t.mtmQuestions?.length ?? 0) > 0) return 'mtm_intro';
    return 'completion';
  }

  // ── Resume handlers ────────────────────────────────────────────────────
  onResume(): void {
    if (!this.existingResponse) return;
    this.showResumeDialog = false;
    this.stateService.resumeFromResponse(this.existingResponse);
    this.cdr.markForCheck();
  }

  onStartFresh(): void {
    this.showResumeDialog = false;
    this.stateService.clearToken(this.slug);
    this.existingResponse = null;
    this.stateService.goToStep('landing');
    this.cdr.markForCheck();
  }

  // ── Start از landing ───────────────────────────────────────────────────
  startNewSurvey(): void {
    if (!this.template) return;

    if (this.template.accessMode === 'restricted') {
      this.loginPhone = '';
      this.loginCode = '';
      this.loginError = null;
      this.showLoginDialog = true;
      this.cdr.markForCheck();
      return;
    }

    this.doStartPublicSurvey();
  }

  private doStartPublicSurvey(): void {
    this.isLoading = true;
    this.cdr.markForCheck();

    this.surveyService
      .startSurvey(
        this.slug,
        navigator.userAgent,
        `${window.screen.width}x${window.screen.height}`,
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.isLoading = false;
          this.stateService.saveToken(this.slug, res.sessionToken);
          this.stateService.setResponse(res.response);
          this.goToFirstStep();
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.isLoading = false;
          this.loadError = err?.error?.message || 'خطا در شروع پرسشنامه';
          this.cdr.markForCheck();
        },
      });
  }

  // ── Login submit ───────────────────────────────────────────────────────
  onLoginSubmit(): void {
    if (this.loginLoading) return;

    if (!this.loginPhone.trim() || !this.loginCode.trim()) {
      this.loginError = 'لطفاً تمام فیلدها را پر کنید';
      this.cdr.markForCheck();
      return;
    }

    this.loginLoading = true;
    this.loginError = null;
    this.cdr.markForCheck();

    this.surveyService
      .verifyAndStart(
        this.slug,
        this.loginPhone.trim(),
        this.loginCode.trim(),
        navigator.userAgent,
        `${window.screen.width}x${window.screen.height}`,
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.loginLoading = false;
          this.showLoginDialog = false;
          this.loginError = null;

          this.stateService.saveToken(this.slug, res.sessionToken);

          if (res.resumed) {
            this.stateService.resumeFromResponse(res.response);
          } else {
            this.stateService.setResponse(res.response);
            this.goToFirstStep();
          }

          this.cdr.markForCheck();
        },
        error: (err) => {
          this.loginLoading = false;
          this.loginError =
            err?.error?.message ||
            'شماره تلفن شما در لیست شرکت‌کنندگان یافت نشد';
          this.cdr.markForCheck();
        },
      });
  }

  onLoginCancel(): void {
    this.showLoginDialog = false;
    this.loginError = null;
    this.loginPhone = '';
    this.loginCode = '';
    this.cdr.markForCheck();
  }

  private goToFirstStep(): void {
    this.stateService.goToStep(this.getFirstSurveyStep());
  }

  // ── Getters ────────────────────────────────────────────────────────────
  get isRestricted(): boolean {
    return this.template?.accessMode === 'restricted';
  }

  get loginTitle(): string {
    return this.template?.loginConfig?.title || 'ورود به پرسشنامه';
  }

  get loginSubtitle(): string {
    return (
      this.template?.loginConfig?.subtitle ||
      'لطفاً شماره تلفن و کد ملی خود را وارد کنید'
    );
  }

  get loginButtonText(): string {
    return this.template?.loginConfig?.buttonText || 'ورود و شروع';
  }

  get resumeStepLabel(): string {
    const stepLabels: Record<string, string> = {
      demographics: 'اطلاعات فردی',
      main_questions: 'سوالات اصلی',
      mtm_intro: 'مقدمه MTM',
      mtm_questions: 'سوالات MTM',
      completion: 'صفحه پایانی',
    };
    return stepLabels[this.existingResponse?.currentStep ?? ''] || 'ادامه';
  }

  // ★ NEW: Music helpers
  get hasMusicEnabled(): boolean {
    return this.template?.musicConfig?.enabled ?? false;
  }
}