// src/app/features/survey/components/survey-completion/survey-completion.component.ts

import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from '@angular/core';
import { Subject, takeUntil, timer } from 'rxjs';
import { SurveyStateService } from '../../services/survey-state.service';
import { SurveyService } from '../../services/survey.service';
import { SurveyTemplate } from '../../models/survey.model';

@Component({
  selector: 'app-survey-completion',
  templateUrl: './survey-completion.component.html',
  styleUrls: ['./survey-completion.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyCompletionComponent implements OnInit, OnDestroy {
  @Input() template!: SurveyTemplate;

  private destroy$ = new Subject<void>();

  isSubmitting = false;
  isSubmitted = false;
  submitError = '';

  mainAnswered = 0;
  mtmAnswered = 0;
  totalMain = 0;
  totalMTM = 0;
  timeMin = 0;

  redirectCountdown = 5;
  private countdownStarted = false;
  private hasRedirected = false;

  constructor(
    private state: SurveyStateService,
    private surveyService: SurveyService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.totalMain = this.template.questions?.length || 0;
    this.totalMTM = this.template.hasMTM
      ? this.template.mtmQuestions?.length || 0
      : 0;

    this.redirectCountdown =
      this.template.completionConfig?.redirectSeconds || 5;

    this.state.currentResponse$
      .pipe(takeUntil(this.destroy$))
      .subscribe((r) => {
        if (r) {
          this.mainAnswered = Object.keys(r.mainResponses || {}).length;
          this.mtmAnswered = (r.mtmResponses || []).length;
          this.timeMin = this.state.getTotalTimeMinutes();
          if (r.status === 'completed') {
            this.isSubmitted = true;
          }
        }
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get title(): string {
    return this.template.completionConfig?.title || 'پرسشنامه تکمیل شد';
  }

  get message(): string {
    return this.template.completionConfig?.message || '';
  }

  get submitText(): string {
    return this.template.completionConfig?.submitButtonText || 'ثبت نهایی';
  }

  get saveForLaterText(): string {
    return (
      this.template.completionConfig?.saveForLaterText || 'ذخیره و ادامه بعداً'
    );
  }

  get successMessage(): string {
    return (
      this.template.completionConfig?.successMessage || 'پاسخ‌های شما ثبت شد'
    );
  }

  get totalSeconds(): number {
    return this.template.completionConfig?.redirectSeconds || 5;
  }

  submit(): void {
    const token = this.state.getToken(this.template.slug);
    if (!token || this.isSubmitting || this.isSubmitted) return;

    this.isSubmitting = true;
    this.submitError = '';
    this.cdr.markForCheck();

    this.surveyService
      .updateSurvey(token, {
        status: 'in_progress',
        currentStep: 'completion',
        currentQuestionIndex: this.state.currentQuestionIndex$.value,
        currentMTMIndex: this.state.currentMTMIndex$.value,
        demographics: this.state.currentResponse$.value?.demographics || {},
        mainResponses: this.state.currentResponse$.value?.mainResponses || {},
        mtmResponses: this.state.currentResponse$.value?.mtmResponses || [],
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.finalSubmit(token),
        error: () => this.finalSubmit(token),
      });
  }

  private finalSubmit(token: string): void {
    this.surveyService
      .submitSurvey(token)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.isSubmitting = false;
          this.isSubmitted = true;

          this.state.clearToken(this.template.slug);

          // ★ دیگر goToStep('submitted') نمی‌زنیم
          // تا کامپوننت destroy نشود و countdown کار کند
          this.cdr.markForCheck();

          // ★ countdown بعد از تغییر view شروع می‌شود
          setTimeout(() => this.startCountdown(), 100);
        },
        error: () => {
          this.isSubmitting = false;
          this.submitError = 'خطا در ثبت نهایی. لطفاً دوباره تلاش کنید.';
          this.cdr.markForCheck();
        },
      });
  }

  saveForLater(): void {
    this.state.triggerSave(true);
    alert('پاسخ‌های شما ذخیره شد. با همان لینک می‌توانید بعداً ادامه دهید.');
  }

  private startCountdown(): void {
    if (this.countdownStarted) return;
    this.countdownStarted = true;

    this.redirectCountdown = this.totalSeconds;
    this.cdr.markForCheck();

    timer(1000, 1000)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.redirectCountdown--;
        this.cdr.markForCheck();

        if (this.redirectCountdown <= 0 && !this.hasRedirected) {
          this.redirectNow();
        }
      });
  }

redirectNow(): void {
  if (this.hasRedirected) return;
  this.hasRedirected = true;

  const redirectUrl = this.template.completionConfig?.redirectUrl;

  if (redirectUrl && redirectUrl.trim()) {
    const url = redirectUrl.startsWith('http://') || redirectUrl.startsWith('https://')
      ? redirectUrl
      : 'https://' + redirectUrl;

    window.location.href = url;
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    this.state.goToStep('landing');
    this.cdr.markForCheck();
  }
}
}