// src/app/features/survey/components/survey-questions/survey-questions.component.ts

import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { SurveyStateService } from '../../services/survey-state.service';
import {
  SurveyTemplate,
  MainQuestion,
  StageConfig,
  ScaleItem,
} from '../../models/survey.model';

@Component({
  selector: 'app-survey-questions',
  templateUrl: './survey-questions.component.html',
  styleUrls: ['./survey-questions.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyQuestionsComponent implements OnInit, OnDestroy {
  @Input() template!: SurveyTemplate;

  private destroy$ = new Subject<void>();

  currentIndex = 0;
  selectedValue: any = null;
  textAnswer = '';

  isAnimating = false;
  animationDir: 'forward' | 'backward' = 'forward';

  // جلوگیری از دوبار انتخاب سریع روی موبایل
  private isSubmitting = false;

  private submitTimer: ReturnType<typeof setTimeout> | null = null;
  private animationTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private state: SurveyStateService,
    private cdr: ChangeDetectorRef
  ) {}

  get questions(): MainQuestion[] {
    return this.template?.questions || [];
  }

  get currentQuestion(): MainQuestion | null {
    return this.questions?.[this.currentIndex] || null;
  }

  get currentStage(): StageConfig | undefined {
    const q = this.currentQuestion;
    if (!q) return undefined;

    return (this.template?.stages || []).find((s) => s.key === q.stageKey);
  }

  get progress(): number {
    if (!this.questions.length) return 0;
    return Math.round(((this.currentIndex + 1) / this.questions.length) * 100);
  }

  get isFirst(): boolean {
    return this.currentIndex === 0;
  }

  get isLast(): boolean {
    return this.questions.length > 0 && this.currentIndex === this.questions.length - 1;
  }

  get likertOptions(): { value: number; label: string; color: string }[] {
    const q = this.currentQuestion;
    const scale = q?.customScale?.length
      ? q.customScale
      : this.template?.defaultScale;

    const colors = this.template?.scaleColors || [];

    return (scale || []).map((s: ScaleItem, i: number) => ({
      value: s.value,
      label: s.label,
      color: colors[i] || '#6366F1',
    }));
  }

  get ratingValues(): number[] {
    const q = this.currentQuestion;
    const max = Math.max(1, Math.min(q?.maxValue || 5, 10));
    return Array.from({ length: max }, (_, i) => i + 1);
  }

  get showNotExperienced(): boolean {
    const q = this.currentQuestion;
    return !!(
      this.template?.hasNotExperienced &&
      q?.responseType === 'likert'
    );
  }

  get notExperiencedOption() {
    return {
      value: this.template?.notExperiencedValue,
      label: this.template?.notExperiencedLabel,
      color: this.template?.notExperiencedColor,
    };
  }

  ngOnInit(): void {
    this.state.currentQuestionIndex$
      .pipe(takeUntil(this.destroy$))
      .subscribe((idx) => {
        this.currentIndex = idx ?? 0;

        // با هر تغییر سؤال، state محلی sync شود
        this.resetLocalAnswerState();
        this.loadCurrentAnswer();

        // برای جلوگیری از stuck focus / hover در موبایل
        this.blurActiveElementSoon();

        this.cdr.markForCheck();
      });

    this.state.currentResponse$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.loadCurrentAnswer();
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.clearPendingTimers();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private resetLocalAnswerState(): void {
    this.selectedValue = null;
    this.textAnswer = '';
  }

  private loadCurrentAnswer(): void {
    const q = this.currentQuestion;
    const resp = this.state.currentResponse$.value;
    const code = q?.code;

    if (!q || !code) {
      this.resetLocalAnswerState();
      return;
    }

    const mainResponses = resp?.mainResponses || {};
    const saved = mainResponses[code];

    if (saved === undefined || saved === null || saved === '') {
      this.resetLocalAnswerState();
      return;
    }

    this.selectedValue = Array.isArray(saved) ? [...saved] : saved;

    if (q.responseType === 'text' || q.responseType === 'number') {
      this.textAnswer = String(saved);
    } else {
      this.textAnswer = '';
    }
  }

  private clearPendingTimers(): void {
    if (this.submitTimer) {
      clearTimeout(this.submitTimer);
      this.submitTimer = null;
    }

    if (this.animationTimer) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
  }

  private blurActiveElement(): void {
    const active = document.activeElement as HTMLElement | null;
    active?.blur?.();
  }

  private blurActiveElementSoon(): void {
    requestAnimationFrame(() => this.blurActiveElement());
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    const q = this.currentQuestion;
    if (!q || this.isAnimating || this.isSubmitting) return;

    if (q.responseType === 'likert') {
      const num = parseInt(event.key, 10);

      if (num >= 1 && num <= 5) {
        event.preventDefault();
        this.selectAnswer(num);
        return;
      }

      if (event.key === '6' && this.showNotExperienced) {
        event.preventDefault();
        this.selectAnswer(this.template.notExperiencedValue);
        return;
      }
    }

    if (event.key === 'ArrowRight' && !this.isFirst) {
      event.preventDefault();
      this.goBack();
    }
  }

  selectAnswer(value: any): void {
    const q = this.currentQuestion;
    if (!q || this.isAnimating || this.isSubmitting) return;

    this.isSubmitting = true;
    this.selectedValue = value;
    this.blurActiveElement();
    this.cdr.markForCheck();

    const questionCode = q.code;
    const wasLast = this.isLast;

    if (this.submitTimer) {
      clearTimeout(this.submitTimer);
    }

    this.submitTimer = setTimeout(() => {
      this.state.answerQuestion(questionCode, value);

      if (!wasLast) {
        this.animateForward();
      } else {
        this.isSubmitting = false;
        this.cdr.markForCheck();
      }

      this.submitTimer = null;
    }, 350);
  }

  submitTextAnswer(): void {
    const q = this.currentQuestion;
    if (!q || this.isAnimating || this.isSubmitting) return;

    const answerStr =
      this.textAnswer !== null && this.textAnswer !== undefined
        ? String(this.textAnswer).trim()
        : '';

    if (!answerStr && q.required) return;

    let finalValue: any = answerStr;

    if (q.responseType === 'number') {
      const num = parseFloat(answerStr);
      finalValue = isNaN(num) ? '' : num;

      if (finalValue === '' && q.required) return;
    }

    this.isSubmitting = true;
    this.blurActiveElement();

    this.state.answerQuestion(q.code, finalValue);

    if (!this.isLast) {
      this.animateForward();
    } else {
      this.isSubmitting = false;
      this.cdr.markForCheck();
    }
  }

  toggleMulti(value: string): void {
    if (this.isAnimating || this.isSubmitting) return;

    const arr = Array.isArray(this.selectedValue) ? [...this.selectedValue] : [];
    const idx = arr.indexOf(value);

    if (idx >= 0) {
      arr.splice(idx, 1);
    } else {
      arr.push(value);
    }

    this.selectedValue = arr;
    this.blurActiveElement();
    this.cdr.markForCheck();
  }

  isMultiSelected(value: string): boolean {
    return Array.isArray(this.selectedValue) && this.selectedValue.includes(value);
  }

  submitMultiSelect(): void {
    const q = this.currentQuestion;
    if (!q || this.isAnimating || this.isSubmitting) return;

    if (
      (!Array.isArray(this.selectedValue) || this.selectedValue.length === 0) &&
      q.required
    ) {
      return;
    }

    this.isSubmitting = true;
    this.blurActiveElement();

    this.state.answerQuestion(q.code, this.selectedValue || []);

    if (!this.isLast) {
      this.animateForward();
    } else {
      this.isSubmitting = false;
      this.cdr.markForCheck();
    }
  }

  private animateForward(): void {
    if (this.animationTimer) {
      clearTimeout(this.animationTimer);
    }

    this.animationDir = 'forward';
    this.isAnimating = true;
    this.cdr.markForCheck();

    this.animationTimer = setTimeout(() => {
      this.isAnimating = false;
      this.isSubmitting = false;
      this.blurActiveElement();
      this.cdr.markForCheck();
      this.animationTimer = null;
    }, 300);
  }

  goBack(): void {
    if (this.isFirst || this.isAnimating || this.isSubmitting) return;

    if (this.animationTimer) {
      clearTimeout(this.animationTimer);
    }

    this.animationDir = 'backward';
    this.isAnimating = true;
    this.blurActiveElement();

    this.state.goToPreviousQuestion();
    this.cdr.markForCheck();

    this.animationTimer = setTimeout(() => {
      this.isAnimating = false;
      this.blurActiveElement();
      this.cdr.markForCheck();
      this.animationTimer = null;
    }, 220);
  }

  pauseSurvey(): void {
    this.state.triggerSave(true);
    alert('پاسخ‌های شما ذخیره شد. با همان لینک می‌توانید بعداً ادامه دهید.');
  }

  trackByOption(_: number, o: any): any {
    const rawValue =
      o && typeof o === 'object' && 'value' in o ? o.value : o;

    return `${this.currentQuestion?.code ?? 'q'}__${String(rawValue)}`;
  }
}