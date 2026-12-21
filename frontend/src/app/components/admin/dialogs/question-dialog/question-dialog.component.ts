import {
  Component,
  Inject,
  OnInit,
  AfterViewInit,
  ViewChild,
  ElementRef,
  HostListener,
} from "@angular/core";
import {
  FormBuilder,
  FormGroup,
  FormArray,
  Validators,
  AbstractControl,
  ValidationErrors,
  ValidatorFn,
} from "@angular/forms";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { trigger, transition, style, animate } from "@angular/animations";

export type QuestionType = "test" | "descriptive" | "numerical";

export interface QuestionDialogData {
  question?: any;
}

interface EditorState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSize: string;
  color: string;
}

function htmlToPlainText(value: any): string {
  const html = String(value ?? "");
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  return (tmp.textContent || tmp.innerText || "").replace(/\s+/g, " ").trim();
}

function richTextRequiredValidator(
  control: AbstractControl,
): ValidationErrors | null {
  const text = htmlToPlainText(control.value);
  return text.length ? null : { required: true };
}

function richTextMinLengthValidator(min: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const text = htmlToPlainText(control.value);
    if (!text.length) return null;
    return text.length < min
      ? { minlength: { requiredLength: min, actualLength: text.length } }
      : null;
  };
}

function richTextMaxLengthValidator(max: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const text = htmlToPlainText(control.value);
    return text.length > max
      ? { maxlength: { requiredLength: max, actualLength: text.length } }
      : null;
  };
}

@Component({
  selector: "app-question-dialog",
  templateUrl: "./question-dialog.component.html",
  styleUrls: ["./question-dialog.component.scss"],
  animations: [
    trigger("optionAnim", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(-8px) scale(.97)" }),
        animate(
          "250ms cubic-bezier(.4,0,.2,1)",
          style({ opacity: 1, transform: "translateY(0) scale(1)" }),
        ),
      ]),
      transition(":leave", [
        animate(
          "200ms cubic-bezier(.4,0,.2,1)",
          style({ opacity: 0, transform: "translateX(20px) scale(.95)" }),
        ),
      ]),
    ]),
    trigger("sectionAnim", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(12px)" }),
        animate(
          "300ms ease-out",
          style({ opacity: 1, transform: "translateY(0)" }),
        ),
      ]),
    ]),
  ],
})
export class QuestionDialogComponent implements OnInit, AfterViewInit {
  questionForm!: FormGroup;
  submitAttempted = false;

  @ViewChild("questionEditor")
  questionEditorRef?: ElementRef<HTMLElement>;

  showColorPicker = false;
  savedSelection: Range | null = null;

  editorState: EditorState = {
    bold: false,
    italic: false,
    underline: false,
    fontSize: "3",
    color: "#1e1e1e",
  };

  readonly fontSizeOptions = [
    { label: "خیلی کوچک", value: "1" },
    { label: "کوچک", value: "2" },
    { label: "نرمال", value: "3" },
    { label: "متوسط", value: "4" },
    { label: "بزرگ", value: "5" },
    { label: "خیلی بزرگ", value: "6" },
    { label: "عنوان", value: "7" },
  ];

  readonly colorOptions = [
    "#1e1e1e",
    "#374151",
    "#6b7280",
    "#ef4444",
    "#f97316",
    "#eab308",
    "#22c55e",
    "#3b82f6",
    "#8b5cf6",
    "#ec4899",
    "#06b6d4",
    "#10b981",
  ];

  private readonly optionLabels = ["الف", "ب", "ج", "د", "هـ", "و", "ز", "ح"];

  constructor(
    private fb: FormBuilder,
    public dialogRef: MatDialogRef<QuestionDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: QuestionDialogData,
  ) {
    this.data = this.data || { question: null };
  }

  @HostListener("document:click", ["$event"])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest(".rte-color-wrap")) {
      this.showColorPicker = false;
    }
  }

  get isEditMode(): boolean {
    return !!this.data?.question;
  }

  ngOnInit(): void {
    this.initForm();
    if (this.data?.question) this.patchForm(this.data.question);
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.initEditorContent(), 0);
  }

  private initForm(): void {
    this.questionForm = this.fb.group({
      questionText: [
        "",
        [
          richTextRequiredValidator,
          richTextMinLengthValidator(5),
          richTextMaxLengthValidator(500),
        ],
      ],
      questionType: ["test" as QuestionType],
      weight: [1, [Validators.required, Validators.min(0)]],
      order: [0],
      options: this.fb.array([]),
      answerGuide: [""],
      unit: [""],
      correctAnswer: [null],
      numericalTolerance: [0, [Validators.min(0)]],
    });

    for (let i = 0; i < 4; i++) this.addOption();
  }

  private patchForm(question: any): void {
    const qType: QuestionType = question.questionType || "test";

    this.questionForm.patchValue({
      questionText: question.questionText || "",
      questionType: qType,
      weight: question.weight ?? 1,
      order: question.order ?? 0,
      answerGuide: question.answerGuide || "",
      unit: question.unit || "",
      correctAnswer: question.correctAnswer ?? null,
      numericalTolerance: question.numericalTolerance ?? 0,
    });

    this.optionsArray.clear();

    if (qType === "test") {
      const options = question.options?.length
        ? question.options
        : Array.from({ length: 4 }, () => ({ text: "", isCorrect: false }));

      options.forEach((opt: any) => {
        this.optionsArray.push(
          this.fb.group({
            text: [opt.text || "", Validators.required],
            isCorrect: [opt.isCorrect || false],
          }),
        );
      });
    }

    this.questionForm.updateValueAndValidity();

    setTimeout(() => this.initEditorContent(), 0);
  }

  // ── Accessors ─────────────────────────────────────────
  get optionsArray(): FormArray {
    return this.questionForm.get("options") as FormArray;
  }

  get isTestType(): boolean {
    return this.questionForm.get("questionType")?.value === "test";
  }

  get isDescriptive(): boolean {
    return this.questionForm.get("questionType")?.value === "descriptive";
  }

  get isNumerical(): boolean {
    return this.questionForm.get("questionType")?.value === "numerical";
  }

  get questionTextCtrl() {
    return this.questionForm.get("questionText")!;
  }

  get weightCtrl() {
    return this.questionForm.get("weight")!;
  }

  get unitCtrl() {
    return this.questionForm.get("unit")!;
  }

  get correctAnswerCtrl() {
    return this.questionForm.get("correctAnswer")!;
  }

  get numericalToleranceCtrl() {
    return this.questionForm.get("numericalTolerance")!;
  }

  get questionTextPlainLength(): number {
    return htmlToPlainText(this.questionTextCtrl.value).length;
  }

  get hasNumericalAnswer(): boolean {
    const val = this.correctAnswerCtrl?.value;
    return val !== null && val !== undefined && val !== "";
  }

  getOptionLabel(index: number): string {
    return this.optionLabels[index] || String(index + 1);
  }

  getOptionGroup(index: number): FormGroup {
    return this.optionsArray.at(index) as FormGroup;
  }

  isOptionCorrect(index: number): boolean {
    return this.getOptionGroup(index).get("isCorrect")?.value === true;
  }

  isAnyOptionCorrect(): boolean {
    return this.optionsArray.controls.some(
      (c) => c.get("isCorrect")?.value === true,
    );
  }

  setCorrectOption(index: number): void {
    this.optionsArray.controls.forEach((ctrl, i) => {
      ctrl.get("isCorrect")?.setValue(i === index);
    });
  }

  addOption(): void {
    if (this.optionsArray.length >= 8) return;
    this.optionsArray.push(
      this.fb.group({
        text: ["", Validators.required],
        isCorrect: [false],
      }),
    );
  }

  removeOption(index: number): void {
    if (this.optionsArray.length <= 2) return;
    this.optionsArray.removeAt(index);
  }

  // ── Switch Type ───────────────────────────────────────
  switchType(type: QuestionType): void {
    const current = this.questionForm.get("questionType")?.value;
    if (current === type) return;

    this.questionForm.get("questionType")?.setValue(type);

    if (type === "test") {
      if (this.optionsArray.length === 0) {
        for (let i = 0; i < 4; i++) this.addOption();
      }
      this.questionForm.patchValue({
        unit: "",
        correctAnswer: null,
        numericalTolerance: 0,
        answerGuide: "",
      });
    } else if (type === "descriptive") {
      this.optionsArray.clear();
      this.questionForm.patchValue({
        unit: "",
        correctAnswer: null,
        numericalTolerance: 0,
      });
    } else if (type === "numerical") {
      this.optionsArray.clear();
      this.questionForm.patchValue({ answerGuide: "" });
    }

    this.questionForm.updateValueAndValidity();
  }

  clearNumericalAnswer(): void {
    this.questionForm.patchValue({
      correctAnswer: null,
      numericalTolerance: 0,
    });
  }

  // ═══════════════════════════════════════════════════════
  // Rich Text Editor
  // ═══════════════════════════════════════════════════════

  private initEditorContent(): void {
    const el = this.questionEditorRef?.nativeElement;
    if (!el) return;
    const value = this.questionTextCtrl.value || "";
    if (el.innerHTML !== value) {
      el.innerHTML = value;
    }
  }

  private focusEditor(): void {
    this.questionEditorRef?.nativeElement?.focus();
  }

  saveSelection(): void {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      this.savedSelection = sel.getRangeAt(0).cloneRange();
    }
  }

  private restoreSelection(): void {
    if (!this.savedSelection) return;
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(this.savedSelection);
  }

  onEditorFocus(): void {
    this.updateEditorState();
  }

  onEditorSelectionChange(): void {
    this.updateEditorState();
  }

  onEditorPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") || "";
    document.execCommand("insertText", false, text);
  }

  onEditorInput(event: Event): void {
    const el = event.target as HTMLElement;
    this.questionTextCtrl.setValue(el.innerHTML, { emitEvent: false });
    this.questionTextCtrl.markAsDirty();
    this.questionTextCtrl.markAsTouched();
  }

  syncEditorToForm(): void {
    const el = this.questionEditorRef?.nativeElement;
    if (!el) return;

    const normalized = this.normalizeEditorHtml(el.innerHTML);
    if (el.innerHTML !== normalized) {
      el.innerHTML = normalized;
    }

    this.questionTextCtrl.setValue(normalized, { emitEvent: false });
    this.questionTextCtrl.markAsTouched();
    this.questionTextCtrl.updateValueAndValidity({ emitEvent: false });
  }

  private execFormat(command: string, value?: string): void {
    this.focusEditor();
    this.restoreSelection();
    document.execCommand(command, false, value ?? "");
    this.syncEditorToForm();
    this.updateEditorState();
  }

  toggleBold(): void {
    this.execFormat("bold");
  }

  toggleItalic(): void {
    this.execFormat("italic");
  }

  toggleUnderline(): void {
    this.execFormat("underline");
  }

  changeFontSize(size: string): void {
    this.editorState.fontSize = size;
    this.execFormat("fontSize", size);
  }

  changeColor(color: string): void {
    this.editorState.color = color;
    this.execFormat("foreColor", color);
    this.showColorPicker = false;
  }

  removeFormat(): void {
    this.focusEditor();
    this.restoreSelection();
    document.execCommand("removeFormat", false, "");
    this.syncEditorToForm();
    this.updateEditorState();
  }

  toggleColorPicker(event: MouseEvent): void {
    event.stopPropagation();
    this.saveSelection();
    this.showColorPicker = !this.showColorPicker;
  }

  private updateEditorState(): void {
    this.editorState.bold = document.queryCommandState("bold");
    this.editorState.italic = document.queryCommandState("italic");
    this.editorState.underline = document.queryCommandState("underline");

    const colorVal = document.queryCommandValue("foreColor");
    if (colorVal) this.editorState.color = this.rgbToHex(colorVal);

    const sizeVal = document.queryCommandValue("fontSize");
    if (sizeVal) this.editorState.fontSize = sizeVal;
  }

  private rgbToHex(rgb: string): string {
    const match = rgb.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    if (!match) return rgb;
    const hex = (n: string) => parseInt(n, 10).toString(16).padStart(2, "0");
    return `#${hex(match[1])}${hex(match[2])}${hex(match[3])}`;
  }

  private normalizeEditorHtml(html: string): string {
    const container = document.createElement("div");
    container.innerHTML = html || "";

    const sizeMap: Record<string, string> = {
      "1": "12px",
      "2": "13px",
      "3": "15px",
      "4": "18px",
      "5": "24px",
      "6": "30px",
      "7": "36px",
    };

    container.querySelectorAll("font").forEach((node) => {
      const font = node as HTMLElement;
      const span = document.createElement("span");
      const color = font.getAttribute("color");
      const size = font.getAttribute("size");

      if (color) span.style.color = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];

      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    container.querySelectorAll("b").forEach((node) => {
      const strong = document.createElement("strong");
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    container.querySelectorAll("i").forEach((node) => {
      const em = document.createElement("em");
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }

  // ── Submit ────────────────────────────────────────────
  onSubmit(): void {
    this.syncEditorToForm();

    this.submitAttempted = true;
    this.questionForm.markAllAsTouched();
    this.optionsArray.controls.forEach((c) =>
      (c as FormGroup).markAllAsTouched(),
    );

    if (this.isTestType) {
      if (this.questionForm.invalid) return;
      if (!this.isAnyOptionCorrect()) return;
    } else {
      if (!this.questionTextCtrl?.valid || !this.weightCtrl?.valid) return;
    }

    const v = this.questionForm.getRawValue();

    const result: any = {
      questionText: v.questionText,
      questionType: v.questionType,
      weight: v.weight,
      order: v.order,
    };

    if (v.questionType === "test") {
      result.options = v.options;
      result.answerGuide = "";
      result.unit = "";
      result.correctAnswer = null;
      result.numericalTolerance = 0;
    } else if (v.questionType === "numerical") {
      result.options = [];
      result.answerGuide = "";
      result.unit = v.unit || "";
      result.correctAnswer =
        v.correctAnswer !== "" && v.correctAnswer !== null
          ? Number(v.correctAnswer)
          : null;
      result.numericalTolerance =
        v.numericalTolerance !== "" && v.numericalTolerance !== null
          ? Number(v.numericalTolerance)
          : 0;
    } else {
      result.options = [];
      result.answerGuide = v.answerGuide || "";
      result.unit = "";
      result.correctAnswer = null;
      result.numericalTolerance = 0;
    }

    this.dialogRef.close(result);
  }

  onCancel(): void {
    this.dialogRef.close();
  }
}