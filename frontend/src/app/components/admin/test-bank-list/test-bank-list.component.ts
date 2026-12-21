import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TestService, TestBankFilter } from '../../../services/test.service';
import { ExcelTemplateService } from '../../../services/excel-template.service';
import { PaginationMeta } from '../../../services/api.service';
import { TestBank } from '../../../models/test.model';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, takeUntil } from 'rxjs/operators';
import { QuestionMode } from '../test-bank-definition/test-bank-definition.component';

type ViewMode  = 'grid' | 'table';
type SortField = 'title' | 'createdAt' | 'questionCount';

interface StatCard {
  icon:       string;
  label:      string;
  value:      number;
  colorClass: string;
}

export interface ImportPreview {
  title:        string;
  testType:     string;
  questionMode: QuestionMode;
  description:  string;
  questions:    any[];
  warnings:     string[];
  errors:       string[];
}

@Component({
  selector:    'app-test-bank-list',
  templateUrl: './test-bank-list.component.html',
  styleUrls:   ['./test-bank-list.component.scss']
})
export class TestBankListComponent implements OnInit, OnDestroy {

  // ── Data ─────────────────────────────────────────────────
  testBanks: TestBank[] = [];

  currentPage  = 1;
  currentLimit = 12;
  totalItems   = 0;
  totalPages   = 0;
  hasNextPage  = false;
  hasPrevPage  = false;

  get pagination(): PaginationMeta {
    return {
      total:       this.totalItems,
      page:        this.currentPage,
      limit:       this.currentLimit,
      totalPages:  this.totalPages,
      hasNextPage: this.hasNextPage,
      hasPrevPage: this.hasPrevPage
    };
  }

  readonly limitOptions = [6, 12, 24, 48];

  // ── Server-side filters ───────────────────────────────────
  searchQuery  = '';
  selectedType = 'همه';
  sortField: SortField    = 'createdAt';
  sortOrder: 'asc'|'desc' = 'desc';

  // ── UI ────────────────────────────────────────────────────
  viewMode: ViewMode = 'grid';
  isLoading          = true;
  deleteConfirmBank: TestBank | null = null;

  // ── Import state ──────────────────────────────────────────
  isImporting          = false;
  showImportPreview    = false;
  importPreviewData:   ImportPreview | null = null;
  importSaving         = false;
  importFile:          File | null = null;

  // ── Summary stats ─────────────────────────────────────────
  statCards: StatCard[] = [];
  private summaryTotals = {
    totalBanks:     0,
    totalQuestions: 0,
    totalDatasets:  0,
    totalTypes:     0
  };

  // ── Toast ─────────────────────────────────────────────────
  toastMessage                    = '';
  toastType: 'success' | 'error'  = 'success';
  showToast                       = false;
  private toastTimeout: any;

  // ── Search debounce ───────────────────────────────────────
  private searchSubject = new Subject<string>();
  private destroy$      = new Subject<void>();

  // ── Constants ─────────────────────────────────────────────
  readonly testTypes = [
    'همه', 'تحلیل داده', 'برنامه‌نویسی',
    'طراحی', 'مدیریت', 'عمومی', 'سایر'
  ];

  readonly availableTestTypes = [
    'تحلیل داده', 'برنامه‌نویسی', 'طراحی', 'مدیریت', 'عمومی', 'سایر'
  ];

  readonly typeEmoji: Record<string, string> = {
    'تحلیل داده':   '📊',
    'برنامه‌نویسی': '💻',
    'طراحی':         '🎨',
    'مدیریت':        '📋',
    'عمومی':         '📚',
    'سایر':          '🔖'
  };

  readonly questionModeLabels: Record<string, string> = {
    test:        'فقط تستی',
    descriptive: 'فقط تشریحی',
    numerical:  'فقط عددی',
    mixed:       'ترکیبی'
  };

  readonly questionModeEmojis: Record<string, string> = {
    test:        '🔘',
    descriptive: '📝',
    numerical:  '🔢',
    mixed:       '🎯'
  };

  readonly difficultyConfig: Record<string, { bg: string; text: string; dot: string }> = {
    آسان:  { bg: 'diff-easy-bg',   text: 'diff-easy-text',   dot: 'diff-easy-dot'   },
    متوسط: { bg: 'diff-medium-bg', text: 'diff-medium-text', dot: 'diff-medium-dot' },
    سخت:   { bg: 'diff-hard-bg',   text: 'diff-hard-text',   dot: 'diff-hard-dot'   }
  };

  constructor(
    private testService:          TestService,
    private router:               Router,
    private excelTemplateService: ExcelTemplateService,
    private sanitizer:            DomSanitizer,
  ) {}

  // ════════════════════════════════════════════
  // Lifecycle
  // ════════════════════════════════════════════
  ngOnInit(): void {
    this.searchSubject.pipe(
      debounceTime(350),
      distinctUntilChanged(),
      takeUntil(this.destroy$)
    ).subscribe(() => {
      this.currentPage = 1;
      this.loadTestBanks();
    });
    this.loadTestBanks();
    this.loadSummaryStats();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
  }

  // ════════════════════════════════════════════
  // ✅ Rich Text Helpers
  // ════════════════════════════════════════════
  stripHtml(html: string): string {
    if (!html) return '';
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || '').trim();
  }

  renderQuestionHtml(html: string | null | undefined): SafeHtml {
    const normalized = this.normalizeRichText(html ?? '');
    return this.sanitizer.bypassSecurityTrustHtml(normalized);
  }

  private normalizeRichText(html: string): string {
    if (!html || !html.trim()) return '';

    const container = document.createElement('div');
    container.innerHTML = html;

    const sizeMap: Record<string, string> = {
      '1': '12px',
      '2': '13px',
      '3': '15px',
      '4': '18px',
      '5': '24px',
      '6': '30px',
      '7': '36px',
    };

    container.querySelectorAll('font').forEach((node) => {
      const font  = node as HTMLElement;
      const span  = document.createElement('span');
      const color = font.getAttribute('color');
      const size  = font.getAttribute('size');

      if (color)                 span.style.color = color;
      if (size && sizeMap[size]) span.style.fontSize = sizeMap[size];

      span.innerHTML = font.innerHTML;
      font.replaceWith(span);
    });

    container.querySelectorAll('b').forEach((node) => {
      const strong = document.createElement('strong');
      strong.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(strong);
    });

    container.querySelectorAll('i').forEach((node) => {
      const em = document.createElement('em');
      em.innerHTML = (node as HTMLElement).innerHTML;
      node.replaceWith(em);
    });

    return container.innerHTML;
  }

  // ════════════════════════════════════════════
  // Build API filter
  // ════════════════════════════════════════════
  private buildFilter(): TestBankFilter {
    const filter: TestBankFilter = {
      page:      this.currentPage,
      limit:     this.currentLimit,
      sortBy:    this.mapSortField(),
      sortOrder: this.sortOrder
    };
    if (this.searchQuery.trim()) filter.search = this.searchQuery.trim();
    if (this.selectedType !== 'همه') filter.testType = this.selectedType;
    return filter;
  }

  private mapSortField(): TestBankFilter['sortBy'] {
    const map: Record<SortField, TestBankFilter['sortBy']> = {
      title:         'title',
      createdAt:     'createdAt',
      questionCount: 'createdAt'
    };
    return map[this.sortField];
  }

  // ════════════════════════════════════════════
  // Load paginated test banks
  // ════════════════════════════════════════════
  loadTestBanks(): void {
    this.isLoading = true;
    this.testService.getTestBanks(this.buildFilter()).subscribe({
      next: (response) => {
        if (response.success) {
          this.testBanks    = response.testBanks;
          const p           = response.pagination;
          this.totalItems   = p.total;
          this.totalPages   = p.totalPages;
          this.hasNextPage  = p.hasNextPage;
          this.hasPrevPage  = p.hasPrevPage;
          this.currentPage  = p.page;
          this.currentLimit = p.limit;
          if (this.sortField === 'questionCount') {
            this.testBanks.sort((a, b) => (b.questionCount || 0) - (a.questionCount || 0));
          }
          this.buildStatCards();
        }
        this.isLoading = false;
      },
      error: () => {
        this.displayToast('خطا در بارگذاری بانک‌های سوال', 'error');
        this.isLoading = false;
      }
    });
  }

  // ════════════════════════════════════════════
  // Load summary stats
  // ════════════════════════════════════════════
  private loadSummaryStats(): void {
    this.testService.getTestBanks({ page: 1, limit: 1 }).subscribe({
      next: (response) => {
        if (response.success) {
          this.summaryTotals.totalBanks = response.pagination.total;
          this.buildStatCards();
        }
      },
      error: () => {}
    });
  }

  private buildStatCards(): void {
    const totalQ  = this.testBanks.reduce((s, b) => s + (b.questionCount || 0), 0);
    const totalDS = this.testBanks.reduce((s, b) => s + (b.datasetCount  || 0), 0);
    const types   = new Set(this.testBanks.map(b => b.testType)).size;
    this.statCards = [
      { icon: '📦', label: 'کل بانک‌ها',            value: this.summaryTotals.totalBanks || this.totalItems, colorClass: 'stat-primary' },
      { icon: '❓', label: 'سوالات (این صفحه)',      value: totalQ,  colorClass: 'stat-emerald' },
      { icon: '📋', label: 'دیتاست‌ها (این صفحه)',  value: totalDS, colorClass: 'stat-amber'   },
      { icon: '📂', label: 'دسته‌بندی (این صفحه)', value: types,   colorClass: 'stat-rose'    }
    ];
  }

  // ════════════════════════════════════════════
  // Pagination
  // ════════════════════════════════════════════
  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) return;
    this.currentPage = page;
    this.loadTestBanks();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onLimitChange(newLimit: number): void {
    this.currentLimit = newLimit;
    this.currentPage  = 1;
    this.loadTestBanks();
  }

  get pageNumbers(): number[] {
    const total   = this.totalPages;
    const current = this.currentPage;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages: number[] = [1];
    if (current > 4) pages.push(-1);
    const start = Math.max(2, current - 2);
    const end   = Math.min(total - 1, current + 2);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current < total - 3) pages.push(-1);
    pages.push(total);
    return pages;
  }

  // ════════════════════════════════════════════
  // Filter controls
  // ════════════════════════════════════════════
  onSearchInput(value: string): void {
    this.searchQuery = value;
    this.searchSubject.next(value);
  }

  selectType(type: string): void {
    this.selectedType = type;
    this.currentPage  = 1;
    this.loadTestBanks();
  }

  onSortChange(field: SortField): void {
    if (this.sortField === field) {
      this.sortOrder = this.sortOrder === 'desc' ? 'asc' : 'desc';
    } else {
      this.sortField = field;
      this.sortOrder = 'desc';
    }
    this.currentPage = 1;
    this.loadTestBanks();
  }

  clearFilters(): void {
    this.searchQuery  = '';
    this.selectedType = 'همه';
    this.sortField    = 'createdAt';
    this.sortOrder    = 'desc';
    this.currentPage  = 1;
    this.loadTestBanks();
  }

  get hasActiveFilters(): boolean {
    return !!this.searchQuery || this.selectedType !== 'همه';
  }

  // ════════════════════════════════════════════
  // View mode
  // ════════════════════════════════════════════
  setViewMode(mode: ViewMode): void { this.viewMode = mode; }

  // ════════════════════════════════════════════
  // Navigation
  // ════════════════════════════════════════════
  goBack():        void { this.router.navigate(['/admin']); }
  createNewBank(): void { this.router.navigate(['/admin/testbanks/new']); }

  editBankPage(bank: TestBank): void {
    this.router.navigate(['/admin/testbanks/edit', bank._id]);
  }

  goToDatasets(bank: TestBank): void {
    this.router.navigate(['/admin/testbanks', bank._id, 'datasets']);
  }

  // ════════════════════════════════════════════
  // Delete
  // ════════════════════════════════════════════
  openDeleteConfirm(bank: TestBank): void { this.deleteConfirmBank = bank; }
  closeDeleteConfirm():               void { this.deleteConfirmBank = null; }

  confirmDelete(): void {
    if (!this.deleteConfirmBank) return;
    const bank = this.deleteConfirmBank;
    this.testService.deleteTestBank(bank._id!).subscribe({
      next: () => {
        this.displayToast(`«${bank.title}» با موفقیت حذف شد`, 'success');
        this.closeDeleteConfirm();
        if (this.testBanks.length === 1 && this.currentPage > 1) this.currentPage--;
        this.loadTestBanks();
        this.loadSummaryStats();
      },
      error: () => {
        this.displayToast('خطا در حذف بانک سوال', 'error');
        this.closeDeleteConfirm();
      }
    });
  }

  // ════════════════════════════════════════════
  // Export single bank
  // ════════════════════════════════════════════
  exportBankToExcel(bank: TestBank): void {
    this.isLoading = true;
    this.testService
      .getTestBankById(bank._id!, { page: 1, limit: 50 })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, testBank }) => {
          if (!success) {
            this.displayToast('خطا در دریافت سوالات', 'error');
            this.isLoading = false;
            return;
          }
          const bankAny    = testBank as any;
          const pagination = bankAny.questionsPagination;
          const firstPage  = testBank.questions ?? [];

          if (!pagination || pagination.totalPages <= 1) {
            this.doExportBank(bank, firstPage);
            this.isLoading = false;
            return;
          }

          const allQuestions = [...firstPage];
          let loaded = 1;
          const total = pagination.totalPages;

          for (let page = 2; page <= total; page++) {
            this.testService
              .getTestBankById(bank._id!, { page, limit: 50 })
              .pipe(takeUntil(this.destroy$))
              .subscribe({
                next: ({ success: s, testBank: tb }) => {
                  if (s) allQuestions.push(...(tb.questions ?? []));
                  if (++loaded === total) {
                    this.doExportBank(bank, allQuestions);
                    this.isLoading = false;
                  }
                },
                error: () => {
                  if (++loaded === total) {
                    this.doExportBank(bank, allQuestions);
                    this.isLoading = false;
                  }
                }
              });
          }
        },
        error: () => {
          this.displayToast('خطا در دریافت سوالات برای خروجی', 'error');
          this.isLoading = false;
        }
      });
  }

  private doExportBank(bank: TestBank, questions: any[]): void {
    try {
      this.excelTemplateService.exportTestBankToExcel(bank.title, bank.testType, questions);
      this.displayToast('خروجی اکسل با موفقیت دانلود شد', 'success');
    } catch {
      this.displayToast('خطا در ایجاد خروجی اکسل', 'error');
    }
  }

  // ════════════════════════════════════════════
  // Import test bank from Excel
  // ════════════════════════════════════════════
  onImportFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file  = input.files?.[0];
    input.value = '';

    if (!file) return;

    if (!file.name.match(/\.xlsx?$/i)) {
      this.displayToast('فقط فایل‌های Excel (.xlsx) پشتیبانی می‌شوند', 'error');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      this.displayToast('حجم فایل نباید بیشتر از ۲۰ مگابایت باشد', 'error');
      return;
    }

    this.isImporting = true;
    this.importFile  = file;

    this.excelTemplateService
      .importTestBankFromExcel(file)
      .then((data) => {
        this.isImporting       = false;
        this.importPreviewData = data;
        this.showImportPreview = true;
      })
      .catch((err: Error) => {
        this.isImporting = false;
        this.importFile  = null;
        this.displayToast(err.message || 'خطا در خواندن فایل', 'error');
      });
  }

  closeImportPreview(): void {
    this.showImportPreview = false;
    this.importPreviewData = null;
    this.importFile        = null;
  }

  confirmImport(): void {
    if (!this.importPreviewData) return;
    this.importSaving = true;

    const payload = {
      title:        this.importPreviewData.title,
      testType:     this.importPreviewData.testType,
      questionMode: this.importPreviewData.questionMode as QuestionMode,
      description:  this.importPreviewData.description,
      questions:    this.importPreviewData.questions.map((q: any) => {
        const cleaned: any = {
          questionText: q.questionText,
          questionType: q.questionType,
          weight:       q.weight ?? 1,
          order:        q.order  ?? 0,
        };
        if (q.questionType === 'test') {
          cleaned.options = (q.options || []).map((o: any) => ({ text: o.text }));
        }
        if (q.questionType === 'numerical' && q.unit) {
          cleaned.unit = q.unit;
        }
        return cleaned;
      })
    };

    this.testService
      .createTestBank(payload)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          this.importSaving = false;
          if (response.success) {
            this.displayToast(
              `بانک سوال «${this.importPreviewData!.title}» با ${this.importPreviewData!.questions.length} سوال با موفقیت وارد شد`,
              'success'
            );
            this.closeImportPreview();
            this.loadTestBanks();
            this.loadSummaryStats();
          } else {
            this.displayToast('خطا در ایجاد بانک سوال', 'error');
          }
        },
        error: (err: any) => {
          this.importSaving = false;
          this.displayToast(
            err?.error?.message || 'خطا در ذخیره بانک سوال وارد شده',
            'error'
          );
        }
      });
  }

  updateImportTitle(value: string): void {
    if (this.importPreviewData) this.importPreviewData.title = value;
  }

  updateImportTestType(value: string): void {
    if (this.importPreviewData) this.importPreviewData.testType = value;
  }

  updateImportDescription(value: string): void {
    if (this.importPreviewData) this.importPreviewData.description = value;
  }

  getImportQuestionCountByType(type: string): number {
    return this.importPreviewData?.questions.filter(q => q.questionType === type).length ?? 0;
  }

  downloadTemplate(): void {
    try {
      this.excelTemplateService.downloadTestBankQuestionsTemplate();
      this.displayToast('قالب با موفقیت دانلود شد', 'success');
    } catch {
      this.displayToast('خطا در دانلود قالب', 'error');
    }
  }

  // ════════════════════════════════════════════
  // Helpers
  // ════════════════════════════════════════════
  getEmoji(testType: string): string {
    return this.typeEmoji[testType] || '📋';
  }

  getDiffConfig(difficulty: string | undefined): { bg: string; text: string; dot: string } {
    return this.difficultyConfig[difficulty ?? ''] || this.difficultyConfig['متوسط'];
  }

  getQuestionCount(b: TestBank): number { return b.questionCount || b.questions?.length || 0; }
  getDatasetCount(b: TestBank):  number { return b.datasetCount  || 0; }

  getVisibleTags(tags: string[]):       string[] { return tags ? tags.slice(0, 3) : []; }
  getRemainingTagCount(tags: string[]): number   { return tags?.length > 3 ? tags.length - 3 : 0; }

  getAnimationDelay(i: number):      string { return `${i * 0.05}s`; }
  getTableAnimationDelay(i: number): string { return `${i * 0.03}s`; }

  trackByBankId(_: number, bank: TestBank): string { return bank._id!; }

  // ════════════════════════════════════════════
  // Toast
  // ════════════════════════════════════════════
  displayToast(message: string, type: 'success' | 'error'): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastMessage = message;
    this.toastType    = type;
    this.showToast    = true;
    this.toastTimeout = setTimeout(() => (this.showToast = false), 3000);
  }

  dismissToast(): void {
    this.showToast = false;
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
  }
}