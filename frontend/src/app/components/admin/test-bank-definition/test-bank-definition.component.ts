import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import {
  FormBuilder, FormGroup, FormArray,
  FormControl, Validators
} from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import {
  trigger, transition, style, animate,
  query, stagger
} from '@angular/animations';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { TestService } from '../../../services/test.service';
import { ExcelTemplateService } from '../../../services/excel-template.service';
import { PaginationMeta } from '../../../services/api.service';

export type QuestionType     = 'test' | 'descriptive' | 'numerical';
export type QuestionMode     = 'test' | 'descriptive' | 'numerical' | 'mixed';
export type NotificationType = 'success' | 'error' | 'warning' | 'info';

export interface TestTypeOption {
  value: string;
  emoji: string;
  color: string;
  bg:    string;
}

export interface QuestionModeOption {
  value:       QuestionMode;
  label:       string;
  emoji:       string;
  description: string;
  color:       string;
  bg:          string;
  border:      string;
  types:       QuestionType[];
}

interface DisplayQuestionItem {
  control: FormGroup;
  globalIndex: number;
}

export interface EditorState {
  bold:      boolean;
  italic:    boolean;
  underline: boolean;
  fontSize:  string;
  color:     string;
}

@Component({
  selector:    'app-test-bank-definition',
  templateUrl: './test-bank-definition.component.html',
  styleUrls:   ['./test-bank-definition.component.scss'],
  animations: [
    trigger('fadeInUp', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(20px)' }),
        animate('400ms cubic-bezier(0.4,0,0.2,1)',
          style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ]),
    trigger('fadeIn', [
      transition(':enter', [
        style({ opacity: 0 }),
        animate('300ms ease-out', style({ opacity: 1 }))
      ])
    ]),
    trigger('slideDown', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-8px)' }),
        animate('250ms ease-out',
          style({ opacity: 1, transform: 'translateY(0)' }))
      ]),
      transition(':leave', [
        animate('200ms ease-in',
          style({ opacity: 0, transform: 'translateY(-8px)' }))
      ])
    ]),
    trigger('listAnim', [
      transition('* => *', [
        query(':enter', [
          style({ opacity: 0, transform: 'translateY(12px)' }),
          stagger(50, [
            animate('300ms cubic-bezier(0.4,0,0.2,1)',
              style({ opacity: 1, transform: 'translateY(0)' }))
          ])
        ], { optional: true })
      ])
    ]),
    trigger('fabSlideUp', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(20px) scale(0.9)' }),
        animate('300ms cubic-bezier(0.4,0,0.2,1)',
          style({ opacity: 1, transform: 'translateY(0) scale(1)' }))
      ]),
      transition(':leave', [
        animate('200ms cubic-bezier(0.4,0,0.2,1)',
          style({ opacity: 0, transform: 'translateY(20px) scale(0.9)' }))
      ])
    ])
  ]
})
export class TestBankDefinitionComponent implements OnInit, OnDestroy {

  // ── Form ─────────────────────────────────────────────────
  testBankForm!: FormGroup;
  isEditMode    = false;
  testBankId:   string | null = null;
  isLoading     = false;
  isSaving      = false;
  activeStep    = 0;
  expandedIdx:  number | null = null;
  titleFocused  = false;
  descFocused   = false;

  // ── Question mode ─────────────────────────────────────────
  selectedQuestionMode: QuestionMode | null = null;
  showAddMenu = false;

  // ── Floating add button ───────────────────────────────────
  showFab     = false;
  showFabMenu = false;

  // ── Question display pagination (LOCAL) ──────────────────
  questionDisplayPage  = 1;
  questionDisplayLimit = 10;
  readonly questionLimitOptions = [5, 10, 20, 50];
  displayedQuestions: DisplayQuestionItem[] = [];

  // ── Question pagination from server (edit mode) ──────────
  questionPage:       number                = 1;
  questionLimit:      number                = 20;
  questionPagination: PaginationMeta | null = null;

  // ── Import pagination ─────────────────────────────────────
  importPagination: PaginationMeta | null = null;
  importPage  = 1;
  importLimit = 50;

  // ── Toast ─────────────────────────────────────────────────
  toastMsg                    = '';
  toastKind: NotificationType = 'success';
  showToast                   = false;
  private toastTimer: any;

  // ── Rich text editor ──────────────────────────────────────
  editorStates: Map<number, EditorState> = new Map();
  activeEditorIdx: number | null         = null;
  showColorPicker: number | null         = null;
  savedSelection:  Range | null          = null;

  readonly fontSizeOptions = [
    { label: 'خیلی کوچک', value: '1' },
    { label: 'کوچک',      value: '2' },
    { label: 'نرمال',     value: '3' },
    { label: 'متوسط',     value: '4' },
    { label: 'بزرگ',      value: '5' },
    { label: 'خیلی بزرگ', value: '6' },
    { label: 'عنوان',     value: '7' }
  ];

  readonly colorOptions = [
    '#1e1e1e', '#374151', '#6b7280', '#ef4444',
    '#f97316', '#eab308', '#22c55e', '#3b82f6',
    '#8b5cf6', '#ec4899', '#06b6d4', '#10b981'
  ];

  private destroy$ = new Subject<void>();

  // ── Constants ─────────────────────────────────────────────
  readonly PERSIAN = ['الف', 'ب', 'ج', 'د', 'ه', 'و', 'ز', 'ح'];

  readonly testTypeOptions: TestTypeOption[] = [
    { value: 'تحلیل داده',   emoji: '📊', color: '#6366f1', bg: '#eef2ff' },
    { value: 'برنامه‌نویسی', emoji: '💻', color: '#8b5cf6', bg: '#f5f3ff' },
    { value: 'طراحی',         emoji: '🎨', color: '#ec4899', bg: '#fdf2f8' },
    { value: 'مدیریت',        emoji: '📋', color: '#f59e0b', bg: '#fffbeb' },
    { value: 'عمومی',         emoji: '📚', color: '#10b981', bg: '#ecfdf5' },
    { value: 'سایر',          emoji: '🔖', color: '#64748b', bg: '#f8fafc' }
  ];

  readonly questionModeOptions: QuestionModeOption[] = [
    {
      value: 'test', label: 'فقط تستی', emoji: '🔘',
      description: 'سوالات چند گزینه‌ای با انتخاب پاسخ صحیح',
      color: '#6366f1', bg: '#eef2ff', border: '#c7d2fe',
      types: ['test']
    },
    {
      value: 'descriptive', label: 'فقط تشریحی', emoji: '📝',
      description: 'سوالات باز با پاسخ نوشتاری و راهنمای تصحیح',
      color: '#8b5cf6', bg: '#f5f3ff', border: '#ddd6fe',
      types: ['descriptive']
    },
    {
      value: 'numerical', label: 'فقط عددی', emoji: '🔢',
      description: 'سوالات با پاسخ عددی دقیق و واحد اندازه‌گیری',
      color: '#f97316', bg: '#fff7ed', border: '#fed7aa',
      types: ['numerical']
    },
    {
      value: 'mixed', label: 'ترکیبی', emoji: '🎯',
      description: 'ترکیب هر سه نوع سوال در یک آزمون',
      color: '#10b981', bg: '#ecfdf5', border: '#a7f3d0',
      types: ['test', 'descriptive', 'numerical']
    }
  ];

  readonly steps = [
    { label: 'اطلاعات پایه', sub: 'عنوان، نوع و ساختار آزمون', emoji: '📝' },
    { label: 'سوالات',       sub: '',                            emoji: '❓' },
    { label: 'بازبینی نهایی', sub: 'بررسی و ذخیره',             emoji: '✅' }
  ];

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private testService: TestService,
    private excelTemplateService: ExcelTemplateService
  ) {}

  // ── Scroll → FAB ──────────────────────────────────────────
  @HostListener('window:scroll')
  onScroll(): void {
    if (this.activeStep !== 1) { this.showFab = false; return; }
    const toolbar = document.querySelector('.q-toolbar-card');
    if (!toolbar)              { this.showFab = false; return; }
    this.showFab = toolbar.getBoundingClientRect().bottom < 0;
  }

  // ── Lifecycle ─────────────────────────────────────────────
  ngOnInit(): void {
    this.testBankForm = this.buildForm();
    this.testBankId   = this.route.snapshot.paramMap.get('id');
    if (this.testBankId) {
      this.isEditMode = true;
      this.loadTestBank(this.testBankId);
    } else {
      this.refreshDisplayedQuestions();
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  // ── Form builder ──────────────────────────────────────────
  private buildForm(): FormGroup {
    return this.fb.group({
      title:        ['', [Validators.required, Validators.minLength(3)]],
      testType:     ['', Validators.required],
      questionMode: ['', Validators.required],
      description:  [''],
      questions:    this.fb.array([])
    });
  }

  buildQuestionGroup(q?: any): FormGroup {
    const type: QuestionType = q?.questionType ?? this.getDefaultQuestionType();
    return this.fb.group({
      _id:          [q?._id          ?? ''],
      questionText: [q?.questionText ?? '', Validators.required],
      questionType: [type],
      options:      this.fb.array(this.buildOptions(q, type)),
      weight:       [q?.weight ?? 1, [Validators.required, Validators.min(0)]],
      order:        [q?.order  ?? this.questions.length],
      unit:         [q?.unit   ?? ''],
      numericalTolerance: [q?.numericalTolerance ?? 0, [Validators.min(0)]]
    });
  }

  private buildOptions(q: any, type: QuestionType): FormGroup[] {
    if (type === 'descriptive' || type === 'numerical') return [];
    if (q?.options?.length) return q.options.map((o: any) => this.buildOptionGroup(o));
    return Array.from({ length: 4 }, () => this.buildOptionGroup());
  }

  buildOptionGroup(o?: any): FormGroup {
    return this.fb.group({ text: [o?.text ?? '', Validators.required] });
  }

  // ── Load (edit mode) ──────────────────────────────────────
  private loadTestBank(id: string): void {
    this.isLoading = true;
    this.testService
      .getTestBankById(id, { page: 1, limit: this.questionLimit })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, testBank: bank }) => {
          if (success) {
            const bankData = bank as any;
            this.testBankForm.patchValue({
              title:        bank.title,
              testType:     bank.testType,
              description:  bank.description,
              questionMode: bankData.questionMode ?? 'mixed'
            });
            this.selectedQuestionMode = (bankData.questionMode as QuestionMode) ?? 'mixed';
            this.questionPagination   = bankData.questionsPagination ?? null;
            this.populateQuestionsFromArray(bank.questions ?? []);
            if (this.questionPagination && this.questionPagination.totalPages > 1) {
              this.loadRemainingQuestionPages(id, this.questionPagination.totalPages);
            } else {
              this.refreshDisplayedQuestions();
            }
          }
          this.isLoading = false;
        },
        error: () => {
          this.toast('خطا در بارگذاری بانک سوال', 'error');
          this.isLoading = false;
        }
      });
  }

  private loadRemainingQuestionPages(id: string, totalPages: number): void {
    let loaded = 1;
    for (let page = 2; page <= totalPages; page++) {
      this.testService
        .getTestBankById(id, { page, limit: this.questionLimit })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: ({ success, testBank: bank }) => {
            if (success) this.populateQuestionsFromArray(bank.questions ?? []);
            if (++loaded === totalPages) this.refreshDisplayedQuestions();
          },
          error: () => {
            if (++loaded === totalPages) this.refreshDisplayedQuestions();
          }
        });
    }
  }

  private populateQuestionsFromArray(questions: any[]): void {
    questions.forEach(q => this.questions.push(this.buildQuestionGroup(q)));
    this.refreshDisplayedQuestions();
  }

  // ── Local pagination ──────────────────────────────────────
  refreshDisplayedQuestions(): void {
    const start = (this.questionDisplayPage - 1) * this.questionDisplayLimit;
    const end   = start + this.questionDisplayLimit;
    const items: DisplayQuestionItem[] = [];
    for (let i = start; i < end && i < this.questions.length; i++) {
      items.push({ control: this.questions.at(i) as FormGroup, globalIndex: i });
    }
    this.displayedQuestions = items;
  }

  get totalDisplayPages(): number {
    return Math.max(1, Math.ceil(this.questions.length / this.questionDisplayLimit));
  }

  get needsPagination(): boolean {
    return this.questions.length > this.questionDisplayLimit;
  }

  get displayPageNumbers(): number[] {
    const total = this.totalDisplayPages, current = this.questionDisplayPage;
    let start = Math.max(1, current - 2);
    let end   = Math.min(total, start + 4);
    if (end - start < 4) start = Math.max(1, end - 4);
    const pages: number[] = [];
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  get displayRangeStart(): number {
    return this.questions.length === 0
      ? 0
      : (this.questionDisplayPage - 1) * this.questionDisplayLimit + 1;
  }

  get displayRangeEnd(): number {
    return Math.min(this.questionDisplayPage * this.questionDisplayLimit, this.questions.length);
  }

  goToDisplayPage(page: number): void {
    if (page < 1 || page > this.totalDisplayPages) return;
    this.questionDisplayPage = page;
    this.expandedIdx         = null;
    this.refreshDisplayedQuestions();
    setTimeout(() => {
      document.querySelector('.q-toolbar-card')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }

  onDisplayLimitChange(newLimit: number): void {
    this.questionDisplayLimit = newLimit;
    this.questionDisplayPage  = 1;
    this.expandedIdx          = null;
    this.refreshDisplayedQuestions();
  }

  private adjustPageAfterChange(): void {
    if (this.questionDisplayPage > this.totalDisplayPages) {
      this.questionDisplayPage = this.totalDisplayPages;
    }
    this.refreshDisplayedQuestions();
  }

  // ── Helpers ───────────────────────────────────────────────
  getDefaultQuestionType(): QuestionType {
    if (!this.selectedQuestionMode || this.selectedQuestionMode === 'mixed') return 'test';
    return this.selectedQuestionMode as QuestionType;
  }

  get allowedTypes(): QuestionType[] {
    if (!this.selectedQuestionMode) return [];
    return this.questionModeOptions.find(m => m.value === this.selectedQuestionMode)?.types ?? [];
  }

  get isMixedMode():  boolean { return this.selectedQuestionMode === 'mixed'; }
  get isSingleMode(): boolean {
    return this.selectedQuestionMode !== null && this.selectedQuestionMode !== 'mixed';
  }

  canSwitchType(): boolean { return this.selectedQuestionMode === 'mixed'; }

  getSelectedModeOption(): QuestionModeOption | undefined {
    return this.questionModeOptions.find(m => m.value === this.selectedQuestionMode);
  }

  selectQuestionMode(mode: QuestionMode): void {
    const prev = this.selectedQuestionMode;
    this.selectedQuestionMode = mode;
    this.testBankForm.get('questionMode')?.setValue(mode);
    if (prev && prev !== mode && this.questions.length > 0) {
      this.clearAllQuestions();
      this.toast('نوع سوالات تغییر کرد — سوالات قبلی پاک شدند', 'warning');
    }
  }

  private clearAllQuestions(): void {
    while (this.questions.length) this.questions.removeAt(0);
    this.expandedIdx         = null;
    this.questionDisplayPage = 1;
    this.editorStates.clear();
    this.refreshDisplayedQuestions();
  }

  getQuestionCountByType(type: QuestionType): number {
    return this.questions.controls.filter(q => q.get('questionType')?.value === type).length;
  }

  get questions(): FormArray {
    return this.testBankForm.get('questions') as FormArray;
  }

  get basicInfoValid(): boolean {
    return !!(
      this.testBankForm.get('title')?.valid &&
      this.testBankForm.get('testType')?.valid &&
      this.selectedQuestionMode
    );
  }

  get completedCount(): number {
    return this.questions.controls.filter((_, i) => this.isQuestionComplete(i)).length;
  }

  getOptions(i: number): FormArray {
    return this.questions.at(i).get('options') as FormArray;
  }

  getQCtrl(i: number, name: string): FormControl {
    return this.questions.at(i).get(name) as FormControl;
  }

  getOptCtrl(qi: number, oi: number, name: string): FormControl {
    return this.getOptions(qi).at(oi).get(name) as FormControl;
  }

  isDescriptive(i: number): boolean { return this.getQCtrl(i, 'questionType').value === 'descriptive'; }
  isNumerical(i: number):  boolean { return this.getQCtrl(i, 'questionType').value === 'numerical'; }
  isTest(i: number):        boolean { return this.getQCtrl(i, 'questionType').value === 'test'; }

  getOptionLabel(i: number): string { return this.PERSIAN[i] ?? String(i + 1); }

  getTypeLabel(i: number): string {
    const map: Record<QuestionType, string> = {
      test: '🔘 تستی', descriptive: '📝 تشریحی', numerical: '🔢 عددی'
    };
    return map[this.getQCtrl(i, 'questionType').value as QuestionType] ?? '❓';
  }

  getTypeBadgeClass(i: number): string {
    const map: Record<QuestionType, string> = {
      test: 'qb-test', descriptive: 'qb-desc', numerical: 'qb-numerical'
    };
    return map[this.getQCtrl(i, 'questionType').value as QuestionType] ?? 'qb-test';
  }

  // ── HTML helpers ──────────────────────────────────────────
  /** Strip HTML tags → plain text */
  stripHtml(html: string): string {
    if (!html) return '';
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || '').trim();
  }

  /** Plain-text preview for collapsed card header */
  getQuestionPreview(idx: number): string {
    return this.stripHtml(this.getQCtrl(idx, 'questionText').value) || 'سوال بدون متن';
  }

  /** Whether the question has actual text content */
  hasQuestionText(idx: number): boolean {
    return !!this.stripHtml(this.getQCtrl(idx, 'questionText').value);
  }

  // ── Add / menu ────────────────────────────────────────────
  toggleAddMenu(): void { this.showAddMenu = !this.showAddMenu; }
  closeAddMenu():  void { this.showAddMenu = false; }

  addFromMenu(type: QuestionType): void {
    this.addQuestion(type);
    this.showAddMenu = false;
    this.showFabMenu = false;
  }

  toggleFabMenu(): void { this.showFabMenu = !this.showFabMenu; }
  closeFabMenu():  void { this.showFabMenu = false; }

  fabAddQuestion(type?: QuestionType): void {
    this.addQuestion(type);
    this.showFabMenu = false;
  }

  addQuestion(type?: QuestionType): void {
    const qType = type ?? this.getDefaultQuestionType();
    this.questions.push(this.buildQuestionGroup({ questionType: qType }));
    this.questionDisplayPage = this.totalDisplayPages;
    this.expandedIdx         = this.questions.length - 1;
    this.refreshDisplayedQuestions();
    setTimeout(() => {
      document.querySelector('.q-card:last-child')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      this.initEditorForIdx(this.questions.length - 1);
    }, 120);
  }

  scrollToToolbar(): void {
    document.querySelector('.q-toolbar-card')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  duplicateQuestion(globalIndex: number): void {
    const copy = { ...this.questions.at(globalIndex).value, _id: '', order: this.questions.length };
    this.questions.push(this.buildQuestionGroup(copy));
    this.questionDisplayPage = this.totalDisplayPages;
    this.refreshDisplayedQuestions();
    this.toast('سوال با موفقیت کپی شد', 'success');
  }

  deleteQuestion(globalIndex: number): void {
    this.questions.removeAt(globalIndex);
    this.editorStates.delete(globalIndex);

    if (this.expandedIdx === globalIndex) {
      this.expandedIdx = null;
    } else if (this.expandedIdx !== null && this.expandedIdx > globalIndex) {
      this.expandedIdx--;
    }

    this.adjustPageAfterChange();
    this.toast('سوال حذف شد', 'info');
  }

  toggleQ(globalIndex: number): void {
    if (this.expandedIdx === globalIndex) {
      this.expandedIdx = null;
      return;
    }
    this.expandedIdx     = globalIndex;
    this.activeEditorIdx = globalIndex;
    setTimeout(() => this.initEditorForIdx(globalIndex), 60);
  }

  private initEditorForIdx(idx: number): void {
    const el = document.querySelector(`[data-editor-idx="${idx}"]`) as HTMLElement | null;
    if (!el) return;
    const stored = this.getQCtrl(idx, 'questionText').value ?? '';
    if (el.innerHTML !== stored) {
      el.innerHTML = stored;
    }
  }

  onDrop(event: CdkDragDrop<any[]>): void {
    const offset     = (this.questionDisplayPage - 1) * this.questionDisplayLimit;
    const prevGlobal = offset + event.previousIndex;
    const currGlobal = offset + event.currentIndex;
    moveItemInArray(this.questions.controls, prevGlobal, currGlobal);
    this.questions.controls.forEach((q, idx) => q.get('order')?.setValue(idx, { emitEvent: false }));
    this.refreshDisplayedQuestions();
  }

  switchType(i: number, t: QuestionType): void {
    if (!this.canSwitchType()) return;
    const q = this.questions.at(i);
    if (q.get('questionType')?.value === t) return;
    q.get('questionType')?.setValue(t);
    const opts = q.get('options') as FormArray;
    if (t === 'descriptive' || t === 'numerical') {
      while (opts.length) opts.removeAt(0);
    } else if (t === 'test' && !opts.length) {
      Array.from({ length: 4 }, () => this.buildOptionGroup()).forEach(g => opts.push(g));
    }
    if (t !== 'numerical') q.get('unit')?.setValue('');
  }

  addOption(qi: number):                  void { this.getOptions(qi).push(this.buildOptionGroup()); }
  removeOption(qi: number, oi: number):   void {
    if (this.getOptions(qi).length > 2) this.getOptions(qi).removeAt(oi);
    else this.toast('حداقل دو گزینه لازم است', 'warning');
  }

  // ── Completeness (uses stripHtml) ─────────────────────────
  getCompleteness(i: number): number {
    const q    = this.questions.at(i);
    const type = q.get('questionType')?.value as QuestionType;
    let score  = 0;
    if (this.stripHtml(q.get('questionText')?.value)) score += 60;
    if (type === 'test') {
      const opts = this.getOptions(i);
      score += (opts.controls.filter(o => o.get('text')?.value?.trim()).length / (opts.length || 1)) * 40;
    } else if (type === 'numerical') {
      score += 30;
      if (q.get('unit')?.value?.trim()) score += 10;
    } else {
      score += 40;
    }
    return Math.round(score);
  }

  isQuestionComplete(i: number): boolean {
    const hasText = !!this.stripHtml(this.getQCtrl(i, 'questionText').value);
    const type    = this.getQCtrl(i, 'questionType').value as QuestionType;
    if (type === 'descriptive' || type === 'numerical') return hasText;
    if (type === 'test') {
      return hasText && this.getOptions(i).controls.every(o => o.get('text')?.value?.trim());
    }
    return hasText;
  }

  selectType(v: string): void { this.testBankForm.get('testType')?.setValue(v); }

  getSelectedType(): TestTypeOption | undefined {
    return this.testTypeOptions.find(t => t.value === this.testBankForm.get('testType')?.value);
  }

  goBack():   void { this.router.navigate(['/admin/testbanks']); }
  nextStep(): void { if (this.activeStep < 2) this.activeStep++; }
  prevStep(): void { if (this.activeStep > 0) this.activeStep--; }

  onSubmit(): void {
    if (this.testBankForm.invalid) {
      this.toast('لطفاً تمام فیلدهای الزامی را پر کنید', 'warning');
      return;
    }
    this.isSaving    = true;
    const payload    = this.buildPayload();
    const req$       = this.isEditMode && this.testBankId
      ? this.testService.updateTestBank(this.testBankId, payload)
      : this.testService.createTestBank(payload);

    req$.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.toast(this.isEditMode ? 'بانک سوال ویرایش شد' : 'بانک سوال ایجاد شد', 'success');
        setTimeout(() => this.router.navigate(['/admin/testbanks']), 1200);
      },
      error: () => {
        this.toast('خطا در ذخیره اطلاعات', 'error');
        this.isSaving = false;
      }
    });
  }

  private buildPayload(): any {
    const v = JSON.parse(JSON.stringify(this.testBankForm.value));
    v.questionMode = this.selectedQuestionMode;
    v.questions = (v.questions ?? []).map((q: any) => {
      const c = { ...q };
      if (!c._id?.trim()) delete c._id;
      if (c.questionType === 'descriptive') {
        delete c.options; delete c.unit;
      } else if (c.questionType === 'numerical') {
        delete c.options;
      } else {
        delete c.unit;
        c.options = (c.options ?? []).map((o: any) => {
          const oc = { ...o };
          if (!oc._id?.trim()) delete oc._id;
          return oc;
        });
      }
      return c;
    });
    delete v.participants;
    return v;
  }

  downloadQuestionsTemplate(): void {
    try {
      this.excelTemplateService.downloadTestBankQuestionsTemplate();
      this.toast('قالب سوالات بانک با موفقیت دانلود شد', 'success');
    } catch {
      this.toast('خطا در دانلود قالب سوالات بانک', 'error');
    }
  }

  importQuestions(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file  = input.files?.[0];
    if (!file) return;
    if (!this.selectedQuestionMode) {
      this.toast('ابتدا ساختار سوالات را در مرحله اول انتخاب کنید', 'warning');
      input.value = '';
      return;
    }
    this.testService
      .importTestBankQuestions(file, this.importPage, this.importLimit)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (!response.success) return;
          this.importPagination = response.pagination;
          this.processImportedQuestions(response.questions, file, input);
        },
        error: (err) => {
          this.toast(err?.error?.message ?? 'خطا در وارد کردن فایل سوالات', 'error');
          input.value = '';
        }
      });
  }

  private processImportedQuestions(firstPage: any[], file: File, input: HTMLInputElement): void {
    const pagination = this.importPagination;
    if (!pagination || pagination.totalPages <= 1) {
      this.applyImportedQuestions(firstPage);
      input.value = '';
      return;
    }
    const all   = [...firstPage];
    let loaded  = 1;
    const total = pagination.totalPages;
    for (let page = 2; page <= total; page++) {
      this.testService
        .importTestBankQuestions(file, page, this.importLimit)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res) => {
            if (res.success) all.push(...res.questions);
            if (++loaded === total) { this.applyImportedQuestions(all); input.value = ''; }
          },
          error: () => {
            if (++loaded === total) { this.applyImportedQuestions(all); input.value = ''; }
          }
        });
    }
  }

  private applyImportedQuestions(questions: any[]): void {
    const filtered = questions.filter(q => this.allowedTypes.includes(q.questionType as QuestionType));
    const skipped  = questions.length - filtered.length;
    if (filtered.length === 0) {
      const label = this.getSelectedModeOption()?.label ?? '';
      this.toast(
        skipped > 0
          ? `هیچ سوالی با ساختار «${label}» در فایل یافت نشد (${skipped} سوال ناسازگار)`
          : 'هیچ سوال معتبری در فایل یافت نشد',
        'warning'
      );
      return;
    }
    filtered.forEach(q => this.questions.push(this.buildQuestionGroup(q)));
    this.questionDisplayPage = this.totalDisplayPages;
    this.expandedIdx         = this.questions.length - 1;
    this.refreshDisplayedQuestions();
    this.toast(
      `${filtered.length} سوال با موفقیت وارد شد` + (skipped > 0 ? ` · ${skipped} سوال ناسازگار حذف شد` : ''),
      'success'
    );
  }

  // ── Toast ─────────────────────────────────────────────────
  toast(message: string, kind: NotificationType): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastMsg  = message;
    this.toastKind = kind;
    this.showToast = true;
    this.toastTimer = setTimeout(() => (this.showToast = false), 3200);
  }

  dismissToast(): void {
    this.showToast = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  getToastEmoji(k: NotificationType): string {
    return { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' }[k];
  }

  trackByDisplayedQuestion(_: number, item: DisplayQuestionItem): number {
    return item.globalIndex;
  }

  // ══════════════════════════════════════════════════════════
  // RICH TEXT EDITOR
  // ══════════════════════════════════════════════════════════

  getEditorState(idx: number): EditorState {
    if (!this.editorStates.has(idx)) {
      this.editorStates.set(idx, {
        bold: false, italic: false, underline: false,
        fontSize: '3', color: '#1e1e1e'
      });
    }
    return this.editorStates.get(idx)!;
  }

  onEditorFocus(idx: number): void {
    this.activeEditorIdx = idx;
    this.updateEditorState(idx);
  }

  onEditorSelectionChange(idx: number): void {
    this.updateEditorState(idx);
  }

  private updateEditorState(idx: number): void {
    const state     = this.getEditorState(idx);
    state.bold      = document.queryCommandState('bold');
    state.italic    = document.queryCommandState('italic');
    state.underline = document.queryCommandState('underline');
    const cv = document.queryCommandValue('foreColor');
    if (cv) state.color = this.rgbToHex(cv);
    const sv = document.queryCommandValue('fontSize');
    if (sv) state.fontSize = sv;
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
    if (sel) { sel.removeAllRanges(); sel.addRange(this.savedSelection); }
  }

  private execFormat(command: string, value?: string): void {
    this.restoreSelection();
    document.execCommand(command, false, value ?? '');
    if (this.activeEditorIdx !== null) {
      this.syncEditorToForm(this.activeEditorIdx);
      this.updateEditorState(this.activeEditorIdx);
    }
  }

  toggleBold(idx: number):      void { this.activeEditorIdx = idx; this.execFormat('bold'); }
  toggleItalic(idx: number):    void { this.activeEditorIdx = idx; this.execFormat('italic'); }
  toggleUnderline(idx: number): void { this.activeEditorIdx = idx; this.execFormat('underline'); }

  changeFontSize(idx: number, size: string): void {
    this.activeEditorIdx        = idx;
    this.getEditorState(idx).fontSize = size;
    this.execFormat('fontSize', size);
  }

  changeColor(idx: number, color: string): void {
    this.activeEditorIdx             = idx;
    this.getEditorState(idx).color   = color;
    this.execFormat('foreColor', color);
    this.showColorPicker = null;
  }

  removeFormat(idx: number): void {
    this.activeEditorIdx = idx;
    this.restoreSelection();
    document.execCommand('removeFormat', false, '');
    this.syncEditorToForm(idx);
    this.updateEditorState(idx);
  }

  /** Called on every keystroke — syncs innerHTML → FormControl */
  onEditorInput(event: Event, idx: number): void {
    const el   = event.target as HTMLElement;
    const ctrl = this.getQCtrl(idx, 'questionText');
    ctrl.setValue(el.innerHTML, { emitEvent: false });
    ctrl.markAsDirty();
    ctrl.markAsTouched();
  }

  /** Sync on blur */
  syncEditorToForm(idx: number): void {
    const el = document.querySelector(`[data-editor-idx="${idx}"]`) as HTMLElement | null;
    if (!el) return;
    const ctrl = this.getQCtrl(idx, 'questionText');
    ctrl.setValue(el.innerHTML, { emitEvent: false });
    ctrl.markAsTouched();
  }

  toggleColorPicker(idx: number, event: MouseEvent): void {
    event.stopPropagation();
    this.saveSelection();
    this.showColorPicker = this.showColorPicker === idx ? null : idx;
  }

  closeColorPicker(): void { this.showColorPicker = null; }

  private rgbToHex(rgb: string): string {
    const m = rgb.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    if (!m) return rgb;
    const h = (n: string) => parseInt(n).toString(16).padStart(2, '0');
    return `#${h(m[1])}${h(m[2])}${h(m[3])}`;
  }

  getFontSizeLabel(value: string): string {
    return this.fontSizeOptions.find(f => f.value === value)?.label ?? 'نرمال';
  }
  // ── Export ────────────────────────────────────────────────
exportTestBank(): void {
  if (this.questions.length === 0) {
    this.toast('هیچ سوالی برای خروجی وجود ندارد', 'warning');
    return;
  }
  try {
    const title = this.testBankForm.get('title')?.value || 'بانک سوال';
    const type  = this.testBankForm.get('testType')?.value || '';
    const allQuestions = this.questions.controls.map(c => c.value);
    this.excelTemplateService.exportTestBankToExcel(title, type, allQuestions);
    this.toast('خروجی اکسل با موفقیت دانلود شد', 'success');
  } catch {
    this.toast('خطا در ایجاد خروجی اکسل', 'error');
  }
}
}