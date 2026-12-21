// src/app/features/survey/components/survey-mtm-questions/survey-mtm-questions.component.ts

import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from "@angular/core";
import { Subject, takeUntil } from "rxjs";
import { SurveyStateService } from "../../services/survey-state.service";
import {
  SurveyTemplate,
  MTMQuestion,
  OptionItem,
} from "../../models/survey.model";

type Step = "moment" | "impact";

@Component({
  selector: "app-survey-mtm-questions",
  templateUrl: "./survey-mtm-questions.component.html",
  styleUrls: ["./survey-mtm-questions.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyMtmQuestionsComponent implements OnInit, OnDestroy {
  @Input() template!: SurveyTemplate;

  private destroy$ = new Subject<void>();

  currentIndex = 0;
  step: Step = "moment";
  selectedMoment: string | null = null;
  selectedImpact: number | null = null;

  readonly COMPACT_THRESHOLD = 5;

  get questions(): MTMQuestion[] {
    return this.template.mtmQuestions || [];
  }

  get currentQuestion(): MTMQuestion {
    return this.questions[this.currentIndex];
  }

  get progress(): number {
    return Math.round((this.currentIndex / this.questions.length) * 100);
  }

  get progressCompleted(): number {
    return Math.round(
      ((this.currentIndex + (this.step === "impact" ? 0.5 : 0)) /
        this.questions.length) *
        100,
    );
  }

  get notExpValue(): string {
    return this.currentQuestion?.notExperiencedValue || "not_experienced";
  }

  get notExpLabel(): string {
    return this.currentQuestion?.notExperiencedLabel || "تجربه نکرده‌ام";
  }

  get isCompactMode(): boolean {
    return (this.currentQuestion?.options?.length || 0) > this.COMPACT_THRESHOLD;
  }

  get momentOptions(): OptionItem[] {
    return (this.currentQuestion?.options || []).filter(
      (o) => o.value !== this.notExpValue,
    );
  }

  get hasNotExperienced(): boolean {
    return (this.currentQuestion?.options || []).some(
      (o) => o.value === this.notExpValue,
    );
  }

  get selectedMomentLabel(): string {
    if (!this.selectedMoment) return "";
    const opt = (this.currentQuestion?.options || []).find(
      (o) => o.value === this.selectedMoment,
    );
    return opt?.label || this.selectedMoment;
  }

  // ★ NEW: آیا سوال فعلی قبلاً جواب داده شده
  get isAlreadyAnswered(): boolean {
    return this.selectedMoment !== null;
  }

  constructor(
    private state: SurveyStateService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    // ★ FIXED: وقتی index عوض شد، پاسخ قبلی را لود کن
    this.state.currentMTMIndex$
      .pipe(takeUntil(this.destroy$))
      .subscribe((idx) => {
        this.currentIndex = idx;
        this.loadCurrentAnswer();
        this.cdr.markForCheck();
      });

    // ★ NEW: اگر response از سرور آپدیت شد، refresh کن
    this.state.currentResponse$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.loadCurrentAnswer();
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ★ NEW: بارگذاری پاسخ فعلی از state
  private loadCurrentAnswer(): void {
    const resp = this.state.currentResponse$.value;
    const code = this.questions[this.currentIndex]?.code;

    if (!code || !resp) {
      this.resetSelection();
      return;
    }

    const mtmResponses = resp.mtmResponses || [];
    const saved = mtmResponses.find((r) => r.questionCode === code);

    if (saved) {
      this.selectedMoment = saved.selectedMoment || null;
      this.selectedImpact = saved.impactLevel ?? null;

      // اگر قبلاً جواب داده → step را impact نشون بده
      // مگر اینکه "تجربه نکرده‌ام" باشه
      if (
        this.selectedMoment &&
        this.selectedMoment !== this.notExpValue &&
        this.selectedImpact !== null
      ) {
        // جواب کامل داده → moment نشون بده (read-only حالت)
        this.step = "moment";
      } else if (
        this.selectedMoment &&
        this.selectedMoment !== this.notExpValue &&
        this.selectedImpact === null
      ) {
        // moment انتخاب شده ولی impact نه → برو impact
        this.step = "impact";
      } else {
        // تجربه نکرده یا بدون جواب
        this.step = "moment";
      }
    } else {
      this.resetSelection();
    }
  }

  private resetSelection(): void {
    this.step = "moment";
    this.selectedMoment = null;
    this.selectedImpact = null;
  }

  @HostListener("document:keydown", ["$event"])
  onKey(e: KeyboardEvent): void {
    const n = parseInt(e.key, 10);

    if (this.step === "impact" && n >= 1 && n <= 5) {
      e.preventDefault();
      this.selectImpact(n);
      return;
    }

    if (this.step === "moment" && n >= 1 && n <= this.momentOptions.length) {
      e.preventDefault();
      this.selectMoment(this.momentOptions[n - 1]);
      return;
    }

    // 0 = تجربه نکرده‌ام
    if (this.step === "moment" && e.key === "0" && this.hasNotExperienced) {
      e.preventDefault();
      const notExp = (this.currentQuestion.options || []).find(
        (o) => o.value === this.notExpValue,
      );
      if (notExp) this.selectMoment(notExp);
    }
  }

  selectMoment(opt: OptionItem): void {
    // ★ اگر قبلاً جواب کامل داده شده، اجازه تغییر بده
    this.selectedMoment = opt.value;
    this.selectedImpact = null; // ★ reset impact وقتی moment عوض میشه
    this.cdr.markForCheck();

    if (opt.value === this.notExpValue) {
      setTimeout(() => {
        this.state.answerMTM(
          this.currentQuestion.code,
          this.notExpValue,
          null,
        );
        // ★ بعد از ذخیره، reset کن برای سوال بعدی
        this.resetSelection();
        this.cdr.markForCheck();
      }, 300);
    } else {
      setTimeout(() => {
        this.step = "impact";
        this.cdr.markForCheck();
      }, 300);
    }
  }

  selectImpact(value: number): void {
    this.selectedImpact = value;
    this.cdr.markForCheck();

    setTimeout(() => {
      this.state.answerMTM(
        this.currentQuestion.code,
        this.selectedMoment!,
        value,
      );
      // ★ بعد از ذخیره reset کن برای سوال بعدی
      this.resetSelection();
      this.cdr.markForCheck();
    }, 300);
  }

  // ★ NEW: برگشت به مرحله moment برای تغییر انتخاب
  goBackToMoment(): void {
    this.step = "moment";
    this.selectedImpact = null;
    this.cdr.markForCheck();
  }

  getImpactColor(value: number): string {
    const colors: Record<number, string> = {
      1: "#EF4444",
      2: "#F97316",
      3: "#EAB308",
      4: "#22C55E",
      5: "#10B981",
    };
    return colors[value] || "#64748B";
  }

  trackByOption(_: number, o: OptionItem): string {
    return o.value;
  }

  trackByScale(_: number, s: any): number {
    return s.value;
  }
}