import {
  Component, OnInit, Inject, ViewChild,
  ElementRef, NgZone, ChangeDetectorRef
} from "@angular/core";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { MatSnackBar } from "@angular/material/snack-bar";
import { DomSanitizer, SafeHtml } from "@angular/platform-browser";
import { take } from "rxjs";
import { TestService } from "../../../services/test.service";
import { TestResult } from "../../../models/test.model";

export interface ResultDetailData {
  resultId: string;
}

@Component({
  selector: "app-result-detail",
  templateUrl: "./result-detail.component.html",
  styleUrls: ["./result-detail.component.scss"],
})
export class ResultDetailComponent implements OnInit {
  result:    TestResult | null = null;
  testData:  any               = null;
  isLoading  = true;
  isSaving   = false;
  error:     string | null = null;
  expandedQuestion: string | null = null;

  @ViewChild("dialogBody") private dialogBody?: ElementRef<HTMLElement>;

  descriptiveGrades: Map<string, number> = new Map();

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: ResultDetailData,
    private dialogRef:  MatDialogRef<ResultDetailComponent>,
    private testService: TestService,
    private snackBar:   MatSnackBar,
    private ngZone:     NgZone,
    private cdr:        ChangeDetectorRef,
    private sanitizer:  DomSanitizer,
  ) {}

  ngOnInit(): void {
    this.loadResult();
  }

  get r(): TestResult {
    return this.result!;
  }

  // ══════════════════════════════════════════════════════
  // زمان پایان آزمون
  // ══════════════════════════════════════════════════════

  get examEndTime(): Date | null {
    const test = this.testData;
    if (!test || !test.startTime) return null;

    const base = new Date(test.startTime);
    if (isNaN(base.getTime())) return null;

    const delayMs = (Number(test.delayMinutes) || 0) * 60_000;
    const start   = new Date(base.getTime() + delayMs);
    const end     = new Date(start.getTime() + (Number(test.duration) || 0) * 60_000);
    return end;
  }

  get examStillRunning(): boolean {
    const end = this.examEndTime;
    if (!end) return false;
    return new Date() < end;
  }

  get examStillRunningMessage(): string {
    const end = this.examEndTime;
    if (!end) return "آزمون هنوز در حال برگزاری است.";
    const fmt = end.toLocaleString("fa-IR", {
      year: "numeric", month: "long", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    return `آزمون هنوز در حال برگزاری است. نتایج بعد از ${fmt} قابل مشاهده خواهند بود.`;
  }

  // ══════════════════════════════════════════════════════
  // Rich Text Rendering
  // ══════════════════════════════════════════════════════

  stripHtml(html: string): string {
    if (!html) return "";
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || "").trim();
  }

  renderQuestionHtml(html: string | null | undefined): SafeHtml {
    const normalized = this.normalizeRichText(html ?? "");
    return this.sanitizer.bypassSecurityTrustHtml(normalized);
  }
 
  private normalizeRichText(html: string): string {
    if (!html || !html.trim()) return "";

    const container = document.createElement("div");
    container.innerHTML = html;

    const sizeMap: Record<string, string> = {
      "1": "12px", "2": "13px", "3": "15px",
      "4": "18px", "5": "24px", "6": "30px", "7": "36px",
    };

    container.querySelectorAll("font").forEach((node) => {
      const font  = node as HTMLElement;
      const span  = document.createElement("span");
      const color = font.getAttribute("color");
      const size  = font.getAttribute("size");
      if (color)                 span.style.color    = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];
      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    container.querySelectorAll("b").forEach((node) => {
      const strong     = document.createElement("strong");
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    container.querySelectorAll("i").forEach((node) => {
      const em     = document.createElement("em");
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }

  // ══════════════════════════════════════════════════════
  // بارگذاری داده
  // ══════════════════════════════════════════════════════

  loadResult(): void {
    this.isLoading = true;
    this.error     = null;

    this.testService.getResult(this.data.resultId).subscribe({
      next: (response) => {
        if (response.success) {
          this.result   = response.result;
          this.testData = (response.result as any).testId;
          this.loadExistingGrades();
        }
        this.isLoading = false;
      },
      error: (err) => {
        console.error("Error loading result:", err);
        this.error     = "خطا در بارگذاری اطلاعات";
        this.isLoading = false;
      },
    });
  }

  private loadExistingGrades(): void {
    this.descriptiveGrades.clear();
    if (!this.result?.answers) return;

    this.result.answers.forEach((answer) => {
      if (
        answer.questionType === "descriptive" &&
        answer.isGraded &&
        answer.descriptiveScore !== null &&
        answer.descriptiveScore !== undefined
      ) {
        this.descriptiveGrades.set(answer.questionId, answer.descriptiveScore);
      }
    });
  }

  close(): void {
    this.dialogRef.close(this.result);
  }

  toggleQuestion(questionId: string): void {
    this.expandedQuestion =
      this.expandedQuestion === questionId ? null : questionId;
  }

  isExpanded(questionId: string): boolean {
    return this.expandedQuestion === questionId;
  }

  getAnswerForQuestion(questionId: string): any {
    if (!this.result?.answers) return null;
    return (
      this.result.answers.find(
        (a) => String(a.questionId) === String(questionId),
      ) ?? null
    );
  }


  isOptionCorrect(questionId: string, optionIndex: number): boolean {
    const answer = this.getAnswerForQuestion(questionId);
    if (!answer || answer.questionType !== 'test') return false;

    if (answer.correctOptionIndex !== undefined && answer.correctOptionIndex !== null) {
      return Number(answer.correctOptionIndex) === optionIndex;
    }

    const question = this.testData?.questions?.find(
      (q: any) => String(q._id) === String(questionId)
    );
    return question?.options?.[optionIndex]?.isCorrect === true;
  }

  // ══════════════════════════════════════════════════════
  // نمره‌دهی تشریحی
  // ══════════════════════════════════════════════════════

  getDescriptiveScore(questionId: string): number | null {
    return this.descriptiveGrades.has(questionId)
      ? this.descriptiveGrades.get(questionId)!
      : null;
  }

  setDescriptiveScore(
    questionId: string,
    value:      string | number,
    maxScore:   number,
  ): void {
    const num = parseFloat(String(value));
    if (isNaN(num)) {
      this.descriptiveGrades.delete(questionId);
    } else {
      const clamped = Math.max(0, Math.min(num, maxScore));
      this.descriptiveGrades.set(questionId, Math.round(clamped * 100) / 100);
    }
  }

  isQuestionGraded(questionId: string): boolean {
    return this.descriptiveGrades.has(questionId);
  }

  getQuestionWeight(questionId: string): number {
    if (!this.testData?.questions) return 1;
    const q = this.testData.questions.find(
      (q: any) => String(q._id) === String(questionId),
    );
    return q?.weight || 1;
  }

  get descriptiveAnsweredCount(): number {
    if (!this.result?.answers) return 0;
    return this.result.answers.filter(
      (a) => a.questionType === "descriptive" && a.descriptiveAnswer?.trim(),
    ).length;
  }

  get gradedDescriptiveCount(): number {
    return this.descriptiveGrades.size;
  }

  get totalDescriptiveCount(): number {
    if (!this.testData?.questions) return 0;
    return this.testData.questions.filter(
      (q: any) => q.questionType === "descriptive",
    ).length;
  }

  get allDescriptiveGraded(): boolean {
    return this.gradedDescriptiveCount >= this.descriptiveAnsweredCount;
  }

  get totalDescriptiveScore(): number {
    let total = 0;
    this.descriptiveGrades.forEach((score) => (total += score));
    return Math.round(total * 100) / 100;
  }

  get maxDescriptiveScore(): number {
    if (!this.testData?.questions) return 0;
    return this.testData.questions
      .filter((q: any) => q.questionType === "descriptive")
      .reduce((sum: number, q: any) => sum + (q.weight || 1), 0);
  }

  // ══════════════════════════════════════════════════════
  // محاسبه نمره
  // ══════════════════════════════════════════════════════

  get calculatedTotalScore(): number {
    let total = 0;
    if (!this.testData?.questions || !this.result?.answers) return total;

    this.result.answers.forEach((answer) => {
      const question = this.testData.questions.find(
        (q: any) => String(q._id) === String(answer.questionId),
      );
      const weight = question?.weight || 1;

      if (answer.questionType === "test") {
        if (answer.isCorrect === true) total += weight;
      } else if (answer.questionType === "numerical") {
        if (answer.isCorrect === true || (answer as any).numericalIsCorrect === true) {
          total += weight;
        }
      } else if (answer.questionType === "descriptive") {
        const grade = this.descriptiveGrades.get(answer.questionId);
        if (grade !== undefined) total += grade;
      }
    });

    return Math.round(total * 100) / 100;
  }

  get maxTotalScore(): number {
    if (!this.testData?.questions) return 0;
    return this.testData.questions.reduce(
      (sum: number, q: any) => sum + (q.weight || 1), 0,
    );
  }

  get calculatedPercentage(): number {
    const max = this.maxTotalScore;
    if (max === 0) return 0;
    return Math.round((this.calculatedTotalScore / max) * 100 * 10) / 10;
  }

  // ══════════════════════════════════════════════════════
  // ذخیره نمرات
  // ══════════════════════════════════════════════════════

  saveGrades(): void {
    if (this.isSaving) return;

    const grades: { questionId: string; descriptiveScore: number }[] = [];
    this.descriptiveGrades.forEach((score, questionId) => {
      grades.push({ questionId, descriptiveScore: score });
    });

    if (grades.length === 0) {
      this.snackBar.open("⚠️ هیچ نمره‌ای ثبت نشده", "بستن", {
        duration: 3000,
        horizontalPosition: "center",
        verticalPosition: "top",
      });
      return;
    }

    this.isSaving = true;

    this.testService.gradeResult(this.data.resultId, grades).subscribe({
      next: (response) => {
        if (response.success) {
          this.result   = response.result;
          this.testData = (response.result as any).testId;
          this.loadExistingGrades();
          this.snackBar.open("✅ نمرات با موفقیت ذخیره شد", "بستن", {
            duration: 3000,
            horizontalPosition: "center",
            verticalPosition: "top",
            panelClass: ["snack-success"],
          });
          this.scrollSummaryToTop();
        }
        this.isSaving = false;
      },
      error: (err) => {
        console.error("Grade error:", err);
        const msg = err?.error?.message || "❌ خطا در ذخیره نمرات";
        this.snackBar.open(msg, "بستن", {
          duration: 4000,
          horizontalPosition: "center",
          verticalPosition: "top",
          panelClass: ["snack-error"],
        });
        this.isSaving = false;
      },
    });
  }

  private scrollSummaryToTop(): void {
    this.ngZone.onStable.pipe(take(1)).subscribe(() => {
      this.dialogBody?.nativeElement.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // ══════════════════════════════════════════════════════
  // Helpers
  // ══════════════════════════════════════════════════════

  getQuestionStatus(
    questionId:   string,
    questionType: string,
  ): { label: string; cssClass: string; icon: string } {
    const answer = this.getAnswerForQuestion(questionId);

    if (questionType === "descriptive") {
      if (!answer?.descriptiveAnswer?.trim()) {
        return { label: "بدون پاسخ",       cssClass: "status-unanswered",  icon: "remove_circle" };
      }
      if (this.descriptiveGrades.has(questionId)) {
        const score = this.descriptiveGrades.get(questionId);
        return { label: `نمره: ${score}`,   cssClass: "status-graded",      icon: "grading" };
      }
      if (answer?.isGraded) {
        return { label: `تصحیح شده (${answer.descriptiveScore})`, cssClass: "status-graded", icon: "grading" };
      }
      return { label: "نیاز به تصحیح",     cssClass: "status-descriptive", icon: "edit_note" };
    }

    if (!answer) {
      return { label: "بدون پاسخ", cssClass: "status-unanswered", icon: "remove_circle" };
    }

    if (questionType === "numerical") {
      if (answer.numericalAnswer === null || answer.numericalAnswer === undefined) {
        return { label: "بدون پاسخ", cssClass: "status-unanswered", icon: "remove_circle" };
      }
      const isCorrect = answer.isCorrect === true || answer.numericalIsCorrect === true;
      return isCorrect
        ? { label: "صحیح", cssClass: "status-correct", icon: "check_circle" }
        : { label: "غلط",  cssClass: "status-wrong",   icon: "cancel" };
    }

    if (answer.selectedOptionIndex === null || answer.selectedOptionIndex === undefined) {
      return { label: "بدون پاسخ", cssClass: "status-unanswered", icon: "remove_circle" };
    }

    const isCorrect = answer.isCorrect === true;
    return isCorrect
      ? { label: "صحیح", cssClass: "status-correct", icon: "check_circle" }
      : { label: "غلط",  cssClass: "status-wrong",   icon: "cancel" };
  }

  getScoreColor(percentage: number): string {
    if (percentage >= 80) return "#4caf50";
    if (percentage >= 60) return "#ff9800";
    return "#f44336";
  }

  getScoreBgColor(percentage: number): string {
    if (percentage >= 80) return "#e8f5e9";
    if (percentage >= 60) return "#fff3e0";
    return "#ffebee";
  }

  formatDuration(seconds?: number | null): string {
    if (seconds === null || seconds === undefined || isNaN(seconds)) return '—';
    const s = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    if (mins > 0) return `${mins} دقیقه و ${secs} ثانیه`;
    return `${secs} ثانیه`;
  }

  get testQuestionStats(): {
    correct: number;
    wrong: number;
    unanswered: number;
    descriptive: number;
    numerical: number;
    gradedDescriptive: number;
  } {
    const summary = (this.result as any)?.answerSummary;
    if (summary) {
      return {
        correct:           summary.correct ?? 0,
        wrong:             summary.incorrect ?? 0,
        unanswered:        summary.unanswered ?? 0,
        descriptive:       summary.descriptive ?? 0,
        numerical:         this.testData?.questions?.filter((q: any) => q.questionType === 'numerical').length ?? 0,
        gradedDescriptive: this.gradedDescriptiveCount
      };
    }

    // مکانیزم فال‌بک لوکال فرانت
    if (!this.testData?.questions) {
      return { correct: 0, wrong: 0, unanswered: 0, descriptive: 0, numerical: 0, gradedDescriptive: 0 };
    }

    let correct = 0, wrong = 0, unanswered = 0;
    let descriptive = 0, numerical = 0, gradedDescriptive = 0;

    for (const q of this.testData.questions) {
      const answer = this.getAnswerForQuestion(q._id);

      if (q.questionType === "descriptive") {
        descriptive++;
        if (this.descriptiveGrades.has(q._id) || answer?.isGraded) {
          gradedDescriptive++;
        }
        continue;
      }

      if (q.questionType === "numerical") {
        numerical++;
        if (!answer || answer.numericalAnswer === null || answer.numericalAnswer === undefined) {
          unanswered++;
        } else if (answer.isCorrect === true || answer.numericalIsCorrect === true) {
          correct++;
        } else {
          wrong++;
        }
        continue;
      }

      if (!answer || answer.selectedOptionIndex == null) {
        unanswered++;
      } else if (answer.isCorrect === true) {
        correct++;
      } else {
        wrong++;
      }
    }

    return { correct, wrong, unanswered, descriptive, numerical, gradedDescriptive };
  }

  getOptionLabel(index: number): string {
    const labels = ["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"];
    return labels[index] || (index + 1).toString();
  }

  get datasetTitle(): string {
    const ds = this.result?.datasetId as any;
    if (!ds) return "بدون دیتاست";
    if (typeof ds === "string") return ds;
    return ds.title || ds._id || "بدون دیتاست";
  }

  get datasetObjectId(): string | null {
    const ds = this.result?.datasetId as any;
    if (!ds) return null;
    if (typeof ds === "string") return ds;
    return ds._id || null;
  }
}