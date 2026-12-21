import { Component, OnInit, OnDestroy, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { HeaderComponent } from '../../shared/header/header';
import { RegistryService } from '../../core/services/registry';
import { AuthService } from '../../core/services/auth';
import { AvailableTest, TestGroupWithTests } from '../../core/models/registry.models';

const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

const JALALI_WEEKDAYS_FULL = [
  'شنبه',
  'یک‌شنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
];

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

type TabOption = 'all' | 'available' | 'registered' | 'groups';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatIconModule,
    MatProgressSpinnerModule,
    HeaderComponent,
  ],
  templateUrl: './landing.html',
  styleUrls: ['./landing.scss'],
})
export class LandingComponent implements OnInit, OnDestroy {
  private registry = inject(RegistryService);
  private auth = inject(AuthService);
  private router = inject(Router);

  isLoggedIn = false;
  currentUser = this.auth.getUser();

  // ✅ فقط در /home هدر نمایش داده می‌شود
  showHeader = false;

  allTests: AvailableTest[] = [];
  filteredTests: AvailableTest[] = [];
  testGroups: TestGroupWithTests[] = [];
  categories: string[] = [];

  isLoadingTests = true;
  isLoadingGroups = false;
  registeringId: string | null = null;
  cancellingId: string | null = null;

  searchQuery = '';
  selectedCategory = 'all';
  activeTab: TabOption = 'all';
  showOnlyAvailable = false;

  selectedTest: AvailableTest | null = null;
  isModalOpen = false;

  toasts: ToastMessage[] = [];

  // ── Computed ──
  get registeredTests(): AvailableTest[] {
    return this.allTests.filter((t) => t.isRegistered);
  }

  get availableTests(): AvailableTest[] {
    return this.allTests.filter((t) => t.canRegister);
  }

  get upcomingCount(): number {
    const now = new Date();
    return this.allTests.filter((t) => new Date(t.startTime) > now).length;
  }

  get capacityPercent(): number {
    if (!this.selectedTest) return 0;
    const max = this.selectedTest.maxCapacity;
    if (!max) return 0;
    const used = max - (this.selectedTest.remainingCapacity ?? 0);
    return Math.min(100, Math.round((used / max) * 100));
  }

  getCardCapacityPercent(test: AvailableTest): number {
    if (!test.maxCapacity) return 0;
    const used = test.maxCapacity - (test.remainingCapacity ?? 0);
    return Math.min(100, Math.round((used / test.maxCapacity) * 100));
  }

  // ── Lifecycle ──
  ngOnInit(): void {
    this.isLoggedIn = this.auth.isLoggedIn();
    this.currentUser = this.auth.getUser();
    this.showHeader = this.router.url.startsWith('/home');

    this.loadTests();
    this.loadCategories();

    if (this.isLoggedIn) {
      this.loadTestGroups();
    }
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.isModalOpen) {
      this.closeModal();
    }
  }

  // ── Data loading ──
  private loadTests(): void {
    this.isLoadingTests = true;

    this.registry.getAvailableTests().subscribe({
      next: (res) => {
        if (res.success) {
          this.allTests = res.tests;
          this.applyFilters();
        }
        this.isLoadingTests = false;
      },
      error: () => {
        this.isLoadingTests = false;
        this.addToast('error', 'خطا در دریافت لیست آزمون‌ها');
      },
    });
  }

  private loadCategories(): void {
    this.registry.getCategories().subscribe({
      next: (res) => {
        if (res.success) {
          this.categories = res.categories;
        }
      },
    });
  }

  private loadTestGroups(): void {
    this.isLoadingGroups = true;

    this.registry.getTestGroups().subscribe({
      next: (res) => {
        if (res.success) {
          this.testGroups = res.testGroups;
        }
        this.isLoadingGroups = false;
      },
      error: () => {
        this.isLoadingGroups = false;
      },
    });
  }

  // ── Filters ──
  applyFilters(): void {
    let result = [...this.allTests];

    if (this.activeTab === 'available') {
      result = result.filter((t) => t.canRegister);
    }

    if (this.activeTab === 'registered') {
      result = result.filter((t) => t.isRegistered);
    }

    if (this.selectedCategory !== 'all') {
      result = result.filter((t) => t.category === this.selectedCategory);
    }

    if (this.showOnlyAvailable) {
      result = result.filter((t) => t.canRegister && !t.isFull);
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (q.length >= 2) {
      result = result.filter(
        (t) =>
          t.title?.toLowerCase().includes(q) ||
          t.category?.toLowerCase().includes(q) ||
          t.organization?.toLowerCase().includes(q) ||
          t.publicDescription?.toLowerCase().includes(q) ||
          t.description?.toLowerCase().includes(q),
      );
    }

    this.filteredTests = result;
  }

  onSearchInput(): void {
    this.applyFilters();
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.applyFilters();
  }

  setCategory(c: string): void {
    this.selectedCategory = c;
    this.applyFilters();
  }

  setTab(t: TabOption): void {
    this.activeTab = t;
    this.applyFilters();
  }

  // ── Modal ──
  openModal(test: AvailableTest, event?: Event): void {
    event?.stopPropagation();
    this.selectedTest = { ...test };
    this.isModalOpen = true;
    document.body.style.overflow = 'hidden';
  }

  closeModal(): void {
    this.isModalOpen = false;
    this.selectedTest = null;
    document.body.style.overflow = '';
  }

  // ── Registration ──
  registerForTest(testId: string): void {
    if (!this.isLoggedIn) {
      this.router.navigate(['/login']);
      return;
    }

    if (this.registeringId) return;
    this.registeringId = testId;

    this.registry.registerForTest(testId).subscribe({
      next: (res) => {
        this.registeringId = null;

        if (res.success) {
          this.updateTestInList(testId, {
            isRegistered: true,
            canRegister: false,
            remainingCapacity:
              this.findTest(testId)?.remainingCapacity != null
                ? this.findTest(testId)!.remainingCapacity! - 1
                : null,
          });

          if (this.selectedTest?._id === testId) {
            this.selectedTest = {
              ...this.selectedTest,
              isRegistered: true,
              canRegister: false,
              remainingCapacity:
                this.selectedTest.remainingCapacity != null
                  ? this.selectedTest.remainingCapacity - 1
                  : null,
            };
          }

          this.applyFilters();

          if (this.isLoggedIn) {
            this.loadTestGroups();
          }

          this.addToast('success', res.message || 'ثبت‌نام با موفقیت انجام شد!');
        }
      },
      error: (err) => {
        this.registeringId = null;
        this.addToast('error', err?.error?.message ?? 'خطا در ثبت‌نام');
      },
    });
  }

  cancelRegistration(testId: string): void {
    if (!this.isLoggedIn || this.cancellingId) return;

    this.cancellingId = testId;

    this.registry.cancelRegistration(testId).subscribe({
      next: (res) => {
        this.cancellingId = null;

        if (res.success) {
          this.updateTestInList(testId, {
            isRegistered: false,
            canRegister: true,
            remainingCapacity:
              this.findTest(testId)?.remainingCapacity != null
                ? this.findTest(testId)!.remainingCapacity! + 1
                : null,
          });

          if (this.selectedTest?._id === testId) {
            this.selectedTest = {
              ...this.selectedTest,
              isRegistered: false,
              canRegister: true,
              remainingCapacity:
                this.selectedTest.remainingCapacity != null
                  ? this.selectedTest.remainingCapacity + 1
                  : null,
            };
          }

          this.applyFilters();

          if (this.isLoggedIn) {
            this.loadTestGroups();
          }

          this.addToast('success', 'ثبت‌نام با موفقیت لغو شد');
        }
      },
      error: (err) => {
        this.cancellingId = null;
        this.addToast('error', err?.error?.message ?? 'خطا در لغو ثبت‌نام');
      },
    });
  }

  // ── Navigation ──
  goToLogin(): void {
    this.router.navigate(['/login']);
  }

  goToRegister(): void {
    this.router.navigate(['/register']);
  }

  // ── Toast ──
  addToast(type: 'success' | 'error' | 'info' | 'warning', message: string): void {
    const id = Math.random().toString(36).slice(2);
    this.toasts.push({ id, type, message });
    setTimeout(() => this.removeToast(id), 4500);
  }

  removeToast(id: string): void {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  // ── Helpers ──
  private findTest(id: string): AvailableTest | undefined {
    return this.allTests.find((t) => t._id === id);
  }

  private updateTestInList(id: string, changes: Partial<AvailableTest>): void {
    const idx = this.allTests.findIndex((t) => t._id === id);
    if (idx > -1) {
      this.allTests[idx] = { ...this.allTests[idx], ...changes };
    }
  }

  getStatusLabel(test: AvailableTest): string {
    if (test.isRegistered) return 'ثبت‌نام شده';
    if (test.isFull) return 'تکمیل ظرفیت';
    if (test.blockedByGroup) return 'مسدود توسط گروه';
    if (test.canRegister) return 'قابل ثبت‌نام';
    return 'در انتظار';
  }

  getStatusClass(test: AvailableTest): string {
    if (test.isRegistered) return 'status-registered';
    if (test.isFull) return 'status-full';
    if (test.blockedByGroup) return 'status-blocked';
    if (test.canRegister) return 'status-available';
    return 'status-pending';
  }

  getExamStatusLabel(status?: string): string {
    return (
      {
        upcoming: 'در انتظار',
        in_progress: 'در حال برگزاری',
        finished: 'پایان یافته',
      }[status ?? ''] ?? ''
    );
  }

  getCapacityColorClass(): string {
    if (this.capacityPercent >= 90) return 'cap-high';
    if (this.capacityPercent >= 60) return 'cap-medium';
    return 'cap-low';
  }

  groupHasRegisteredTest(g: TestGroupWithTests): boolean {
    return g.tests.some((t) => t.isRegistered);
  }

  getRegisteredTestInGroup(g: TestGroupWithTests): AvailableTest | undefined {
    return g.tests.find((t) => t.isRegistered);
  }

  trackByTestId(_: number, t: AvailableTest): string {
    return t._id;
  }

  trackByGroupId(_: number, g: TestGroupWithTests): string {
    return g._id;
  }

  trackByToastId(_: number, t: ToastMessage): string {
    return t.id;
  }

  // ── Date formatting ──
  toPersianDigits(v: string | number): string {
    return String(v).replace(/\d/g, (d) => PERSIAN_DIGITS[+d]);
  }

  formatFullDate(value: string | Date | null | undefined): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const j = this.toJalali(d);

    return `${JALALI_WEEKDAYS_FULL[(d.getDay() + 1) % 7]} ${this.toPersianDigits(j.day)} ${JALALI_MONTHS[j.month]} ${this.toPersianDigits(j.year)}`;
  }

  formatShortDate(value: string | Date | null | undefined): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const j = this.toJalali(d);

    return `${this.toPersianDigits(j.day)} ${JALALI_MONTHS[j.month]} ${this.toPersianDigits(j.year)}`;
  }

  formatTime(dateStr: string | null | undefined): string {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';

    return this.toPersianDigits(
      `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`,
    );
  }

  formatDuration(m: number): string {
    if (m < 60) return `${this.toPersianDigits(m)} دقیقه`;

    const h = Math.floor(m / 60);
    const r = m % 60;

    return r > 0
      ? `${this.toPersianDigits(h)} ساعت و ${this.toPersianDigits(r)} دقیقه`
      : `${this.toPersianDigits(h)} ساعت`;
  }

formatDelay(m?: number): string {
  if (!m || m === 0) return '';
  return `با ${this.toPersianDigits(m)} دقیقه تأخیر`;
}
  toJalali(date: Date): { year: number; month: number; day: number } {
    const gy = date.getFullYear();
    const gm = date.getMonth() + 1;
    const gd = date.getDate();

    const gdm = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

    let gy2 = gm > 2 ? gy + 1 : gy;
    let days =
      355666 +
      365 * gy +
      Math.floor((gy2 + 3) / 4) -
      Math.floor((gy2 + 99) / 100) +
      Math.floor((gy2 + 399) / 400) +
      gd;

    for (let i = 0; i < gm - 1; i++) {
      days += gdm[i];
    }

    let jy = -1595 + 33 * Math.floor(days / 12053);
    days %= 12053;

    jy += 4 * Math.floor(days / 1461);
    days %= 1461;

    if (days > 365) {
      jy += Math.floor((days - 1) / 365);
      days = (days - 1) % 365;
    }

    let jm: number;
    let jd: number;

    if (days < 186) {
      jm = 1 + Math.floor(days / 31);
      jd = 1 + (days % 31);
    } else {
      jm = 7 + Math.floor((days - 186) / 30);
      jd = 1 + ((days - 186) % 30);
    }

    return { year: jy, month: jm - 1, day: jd };
  }

  scrollToTests(): void {
    const el = document.getElementById('tests-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}