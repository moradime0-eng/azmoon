import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RegistryService } from '../../core/services/registry';
import { AvailableTest, TestGroup } from '../../core/models/registry.models';

export interface ExtendedTest extends AvailableTest {
  difficulty?: 'easy' | 'medium' | 'hard';
  location?:   string;
  instructor?: string;
  tags?:       string[];
  totalCapacity?: number;

}

export type ViewMode = 'month' | 'week' | 'day';

interface ToastMessage {
  id:      string;
  type:    'success' | 'error' | 'info';
  message: string;
}

const JALALI_MONTHS = [
  'فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور',
  'مهر','آبان','آذر','دی','بهمن','اسفند',
];

const JALALI_WEEKDAYS_SHORT = ['ش','ی','د','س','چ','پ','ج'];
const JALALI_WEEKDAYS_FULL  = [
  'شنبه','یک‌شنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنج‌شنبه','جمعه',
];
const PERSIAN_DIGITS = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹'];

@Component({
  selector:    'app-calendar',
  standalone:  true,
  imports:     [CommonModule, FormsModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './calendar.html',
  styleUrls:   ['./calendar.scss'],
})
export class CalendarComponent implements OnInit, OnDestroy {

  tests:         ExtendedTest[] = [];
  filteredTests: ExtendedTest[] = [];
  categories:    string[]       = [];

  currentDate:  Date      = new Date();
  selectedDate: Date|null = new Date();
  viewMode:     ViewMode  = 'month';
  calendarDays: Date[]    = [];
  weekDays = JALALI_WEEKDAYS_SHORT;
  hours: number[] = Array.from({ length: 15 }, (_, i) => i + 7);

  selectedCategory = 'all';
  searchQuery      = '';
  searchResults:   ExtendedTest[] = [];
  isSearchFocused  = false;

  isLoading     = true;
  registeringId: string|null      = null;
  selectedTest:  ExtendedTest|null = null;
  isModalOpen  = false;
  sidebarOpen  = false;

  toasts: ToastMessage[] = [];

  // ════════════════════════════════════════════
  // Getters
  // ════════════════════════════════════════════

  get totalTests(): number { return this.tests.length; }

  get registeredTests(): ExtendedTest[] {
    return this.tests.filter(t => t.isRegistered);
  }

  get upcomingTests(): number {
    const now = new Date();
    return this.tests.filter(
      t => new Date(t.startTime) > now && !t.isRegistered
    ).length;
  }

  get totalCapacity(): number {
    return this.tests.reduce((a, t) => a + (t.totalCapacity ?? t.maxCapacity ?? 0), 0);
  }

  get selectedDateTests(): ExtendedTest[] {
    if (!this.selectedDate) return [];
    return this.filteredTests.filter(t =>
      this.isSameDay(new Date(t.startTime), this.selectedDate!)
    );
  }

  get capacityPercent(): number {
    if (!this.selectedTest) return 0;
    const total = this.selectedTest.totalCapacity ?? this.selectedTest.maxCapacity;
    if (!total) return 0;
    const used = total - (this.selectedTest.remainingCapacity ?? 0);
    return Math.min(100, Math.round((used / total) * 100));
  }

  constructor(private registry: RegistryService) {}

  ngOnInit(): void {
    this.loadTests();
    this.loadCategories();
    this.generateCalendarDays();
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
  }

  @HostListener('document:keydown.escape')
  onEscKey(): void {
    if (this.isModalOpen) this.closeModal();
    if (this.sidebarOpen) this.closeSidebar();
  }

  // ════════════════════════════════════════════
  // Data
  // ════════════════════════════════════════════

  private loadTests(): void {
    this.isLoading = true;
    const params: Record<string, string> = {};
    if (this.selectedCategory !== 'all')
      params['category'] = this.selectedCategory;

    this.registry.getAvailableTests(params).subscribe({
      next: (res) => {
        if (res.success) {
          this.tests = res.tests as ExtendedTest[];
          this.applyFilters();
        }
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.addToast('error', 'خطا در دریافت اطلاعات');
      },
    });
  }

  private loadCategories(): void {
    this.registry.getCategories().subscribe({
      next: (res) => {
        if (res.success) this.categories = res.categories;
      },
    });
  }

  private applyFilters(): void {
    this.filteredTests =
      this.selectedCategory === 'all'
        ? [...this.tests]
        : this.tests.filter(t => t.category === this.selectedCategory);
  }

  // ════════════════════════════════════════════
  // Calendar Generation
  // ════════════════════════════════════════════

  generateCalendarDays(): void {
    if (this.viewMode === 'month') {
      this.calendarDays = this.getMonthDays(this.currentDate);
    } else if (this.viewMode === 'week') {
      this.calendarDays = this.getWeekDays(this.currentDate);
    } else {
      this.calendarDays = [new Date(this.currentDate)];
    }
  }

  private persianDayOfWeek(date: Date): number {
    return (date.getDay() + 1) % 7;
  }

  private getMonthDays(date: Date): Date[] {
    const firstDay    = new Date(date.getFullYear(), date.getMonth(), 1);
    const startOffset = this.persianDayOfWeek(firstDay);
    const start       = new Date(firstDay);
    start.setDate(start.getDate() - startOffset);

    const days: Date[] = [];
    const cur = new Date(start);
    for (let i = 0; i < 42; i++) {
      days.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return days;
  }

  private getWeekDays(date: Date): Date[] {
    const dow   = this.persianDayOfWeek(date);
    const start = new Date(date);
    start.setDate(start.getDate() - dow);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      return d;
    });
  }

  // ════════════════════════════════════════════
  // Navigation
  // ════════════════════════════════════════════

  navigateBack(): void {
    const d = new Date(this.currentDate);
    if (this.viewMode === 'month')     d.setMonth(d.getMonth() - 1);
    else if (this.viewMode === 'week') d.setDate(d.getDate() - 7);
    else                               d.setDate(d.getDate() - 1);
    this.currentDate = d;
    this.generateCalendarDays();
  }

  navigateForward(): void {
    const d = new Date(this.currentDate);
    if (this.viewMode === 'month')     d.setMonth(d.getMonth() + 1);
    else if (this.viewMode === 'week') d.setDate(d.getDate() + 7);
    else                               d.setDate(d.getDate() + 1);
    this.currentDate = d;
    this.generateCalendarDays();
  }

  goToToday(): void {
    this.currentDate  = new Date();
    this.selectedDate = new Date();
    this.generateCalendarDays();
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.generateCalendarDays();
  }

  selectDate(date: Date): void {
    this.selectedDate = date;
    if (this.viewMode === 'month' && !this.isSameMonth(date, this.currentDate)) {
      this.currentDate = new Date(date.getFullYear(), date.getMonth(), 1);
      this.generateCalendarDays();
    }
  }

  // ════════════════════════════════════════════
  // Tests
  // ════════════════════════════════════════════

  getTestsForDay(day: Date): ExtendedTest[] {
    return this.filteredTests.filter(t =>
      this.isSameDay(new Date(t.startTime), day)
    );
  }

  getTestsForHour(hour: number): ExtendedTest[] {
    return this.filteredTests.filter(t => {
      const d = new Date(t.startTime);
      return this.isSameDay(d, this.currentDate) && d.getHours() === hour;
    });
  }

  openTestModal(test: ExtendedTest, event?: Event): void {
    if (event) event.stopPropagation();
    this.selectedTest = { ...test };
    this.isModalOpen  = true;
    document.body.style.overflow = 'hidden';
  }

  closeModal(): void {
    this.isModalOpen  = false;
    this.selectedTest = null;
    document.body.style.overflow = '';
  }

  registerForTest(testId: string): void {
    if (this.registeringId) return;
    this.registeringId = testId;

    this.registry.registerForTest(testId).subscribe({
      next: (res) => {
        this.registeringId = null;
        if (res.success) {
          const update = (t: ExtendedTest): ExtendedTest => ({
            ...t,
            isRegistered:      true,
            canRegister:       false,
            remainingCapacity:
              t.remainingCapacity != null ? t.remainingCapacity - 1 : null,
          });
          const idx = this.tests.findIndex(t => t._id === testId);
          if (idx > -1) this.tests[idx] = update(this.tests[idx]);
          if (this.selectedTest?._id === testId)
            this.selectedTest = update(this.selectedTest);
          this.applyFilters();
          this.addToast('success', 'ثبت‌نام با موفقیت انجام شد!');
        }
      },
      error: (err) => {
        this.registeringId = null;
        this.addToast('error', err?.error?.message ?? 'خطا در ثبت‌نام');
      },
    });
  }

  // ════════════════════════════════════════════
  // Search & Filter
  // ════════════════════════════════════════════

  filterByCategory(category: string): void {
    this.selectedCategory = category;
    this.applyFilters();
  }

  onSearchInput(): void {
    const q = this.searchQuery.trim().toLowerCase();
    this.searchResults =
      q.length >= 2
        ? this.tests.filter(
            t =>
              t.title?.toLowerCase().includes(q)             ||
              t.category?.toLowerCase().includes(q)          ||
              t.publicDescription?.toLowerCase().includes(q) ||
              t.organization?.toLowerCase().includes(q)      ||
              this.getTestGroupName(t).toLowerCase().includes(q)
          )
        : [];
  }

  selectSearchResult(test: ExtendedTest): void {
    this.openTestModal(test);
    this.isSearchFocused = false;
    this.searchQuery     = '';
    this.searchResults   = [];
  }

  clearSearch(): void {
    this.searchQuery   = '';
    this.searchResults = [];
  }

  onSearchBlur(): void {
    setTimeout(() => { this.isSearchFocused = false; }, 200);
  }

  // ════════════════════════════════════════════
  // UI
  // ════════════════════════════════════════════

  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }
  closeSidebar():  void { this.sidebarOpen = false; }

  // ════════════════════════════════════════════
  // Toast
  // ════════════════════════════════════════════

  addToast(type: 'success'|'error'|'info', message: string): void {
    const id = Math.random().toString(36).slice(2);
    this.toasts.push({ id, type, message });
    setTimeout(() => this.removeToast(id), 4000);
  }

  removeToast(id: string): void {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }

  // ════════════════════════════════════════════
  // Date Utils
  // ════════════════════════════════════════════

  isSameDay(a: Date, b: Date): boolean {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth()    === b.getMonth()    &&
      a.getDate()     === b.getDate()
    );
  }

  isSameMonth(a: Date, b: Date): boolean {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth()    === b.getMonth()
    );
  }

  isToday(date: Date):     boolean { return this.isSameDay(date, new Date()); }
  isSelected(date: Date):  boolean { return !!this.selectedDate && this.isSameDay(date, this.selectedDate); }
  isFriday(index: number): boolean { return index % 7 === 6; }


  hasDelay(test: ExtendedTest): boolean {
    return (test.delayMinutes ?? 0) > 0;
  }

  getDelayMinutes(test: ExtendedTest): number {
    return test.delayMinutes ?? 0;
  }

  getActualStartTime(test: ExtendedTest): string {
    return test.actualStartTime ?? '';
  }

  formatActualStartTime(test: ExtendedTest): string {
    const str = test.actualStartTime;
    if (!str) return '';
    return this.formatTime(str);
  }

  getEffectiveStartTime(test: ExtendedTest): string {
    return test.actualStartTime || test.startTime;
  }

  getTestStatus(test: ExtendedTest): 'upcoming' | 'ongoing' | 'finished' {
    if (test.examStatus) {
      if (test.examStatus === 'in_progress') return 'ongoing';
      return test.examStatus as 'upcoming' | 'finished';
    }

    const now   = new Date();
    const start = new Date(this.getEffectiveStartTime(test));
    const end   = new Date(start.getTime() + test.duration * 60_000);

    if (now < start) return 'upcoming';
    if (now <= end)  return 'ongoing';
    return 'finished';
  }

 
  getTestGroupName(test: ExtendedTest): string {
    if (test.testGroup) return test.testGroup.name;
    return '';
  }

  getTestGroupOrganization(test: ExtendedTest): string {
    if (test.testGroup) return test.testGroup.organization;
    return '';
  }

  getTestGroup(test: ExtendedTest): TestGroup | null {
    return test.testGroup ?? null;
  }

  isBlockedByGroup(test: ExtendedTest): boolean {
    return test.blockedByGroup === true;
  }

  getBlockedGroupTestTitle(test: ExtendedTest): string {
    return (test as any).blockedGroupTestTitle ?? '';
  }

  // ════════════════════════════════════════════
  // Formatting
  // ════════════════════════════════════════════

  toPersianDigits(value: string|number): string {
    return String(value).replace(/\d/g, d => PERSIAN_DIGITS[+d]);
  }

  formatMonthYear(date: Date): string {
    const j = this.toJalali(date);
    return `${JALALI_MONTHS[j.month]} ${this.toPersianDigits(j.year)}`;
  }

  formatDay(date: Date): string {
    return this.toPersianDigits(this.toJalali(date).day);
  }

  formatFullDate(value: string|Date|null|undefined): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const j  = this.toJalali(d);
    const wd = JALALI_WEEKDAYS_FULL[(d.getDay() + 1) % 7];
    return `${wd} ${this.toPersianDigits(j.day)} ${JALALI_MONTHS[j.month]} ${this.toPersianDigits(j.year)}`;
  }

  formatShortDate(value: string|Date|null|undefined): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const j = this.toJalali(d);
    return `${this.toPersianDigits(j.day)} ${JALALI_MONTHS[j.month]}`;
  }

  formatTime(dateStr: string|null|undefined): string {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const hh = d.getHours().toString().padStart(2, '0');
    const mm  = d.getMinutes().toString().padStart(2, '0');
    return this.toPersianDigits(`${hh}:${mm}`);
  }

  formatHour(hour: number): string {
    return this.toPersianDigits(`${hour.toString().padStart(2, '0')}:00`);
  }

  // ════════════════════════════════════════════
  // Jalali
  // ════════════════════════════════════════════

  toJalali(date: Date): { year: number; month: number; day: number } {
    const gy = date.getFullYear();
    const gm = date.getMonth() + 1;
    const gd = date.getDate();
    const g_days_in_month = [31,28,31,30,31,30,31,31,30,31,30,31];
    let gy2  = gm > 2 ? gy + 1 : gy;
    let days =
      355666 +
      365 * gy +
      Math.floor((gy2 + 3)   / 4) -
      Math.floor((gy2 + 99)  / 100) +
      Math.floor((gy2 + 399) / 400) +
      gd;
    for (let i = 0; i < gm - 1; i++) days += g_days_in_month[i];
    let jy  = -1595 + 33 * Math.floor(days / 12053);
    days   %= 12053;
    jy     += 4 * Math.floor(days / 1461);
    days   %= 1461;
    if (days > 365) {
      jy   += Math.floor((days - 1) / 365);
      days  = (days - 1) % 365;
    }
    let jm: number, jd: number;
    if (days < 186) {
      jm = 1 + Math.floor(days / 31);
      jd = 1 + (days % 31);
    } else {
      jm = 7 + Math.floor((days - 186) / 30);
      jd = 1 + ((days - 186) % 30);
    }
    return { year: jy, month: jm - 1, day: jd };
  }

  // ════════════════════════════════════════════
  // Helpers
  // ════════════════════════════════════════════

  getDifficultyConfig(difficulty?: string): { label: string; colorClass: string } {
    const map: Record<string, { label: string; colorClass: string }> = {
      easy:   { label: 'آسان',   colorClass: 'difficulty-easy'   },
      medium: { label: 'متوسط', colorClass: 'difficulty-medium' },
      hard:   { label: 'سخت',   colorClass: 'difficulty-hard'   },
    };
    return map[difficulty ?? ''] ?? { label: '', colorClass: '' };
  }

  getCapacityColorClass(): string {
    if (this.capacityPercent >= 90) return 'capacity-high';
    if (this.capacityPercent >= 60) return 'capacity-medium';
    return 'capacity-low';
  }

  trackByTestId(_: number, test: ExtendedTest):   string { return test._id; }
  trackByToastId(_: number, toast: ToastMessage): string { return toast.id; }

  truncateTitle(title: string, maxLength = 18): string {
    return title?.length > maxLength
      ? title.slice(0, maxLength) + '…'
      : (title ?? '');
  }

  getMaxVisibleChips(): number {
    if (typeof window === 'undefined') return 2;
    const w = window.innerWidth;
    if (w <= 360) return 1;
    if (w <= 480) return 1;
    if (w <= 768) return 2;
    return 2;
  }

  openDayView(day: Date, event: Event): void {
    event.stopPropagation();
    this.currentDate  = new Date(day);
    this.selectedDate = new Date(day);
    this.setViewMode('day');
  }
}