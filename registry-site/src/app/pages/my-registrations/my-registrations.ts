import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { RegistryService } from '../../core/services/registry';
import { ExamRegistration } from '../../core/models/registry.models';

import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRippleModule } from '@angular/material/core';

const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];
const JALALI_WEEKDAYS = [
  'شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه',
  'چهارشنبه', 'پنج‌شنبه', 'جمعه',
];
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

type SortBy = 'date_asc' | 'date_desc' | 'title';

@Component({
  selector: 'app-my-registrations',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatRippleModule,
  ],
  templateUrl: './my-registrations.html',
  styleUrl: './my-registrations.scss',
})
export class MyRegistrationsComponent implements OnInit, OnDestroy {
  allRegistrations: ExamRegistration[] = [];
  filteredRegistrations: ExamRegistration[] = [];
  isLoading = true;
  cancellingId: string | null = null;

  // Toast
  toasts: { id: number; type: 'success' | 'error' | 'info'; message: string }[] = [];
  private toastCounter = 0;

  // Confirm dialog
  showConfirm = false;
  pendingCancelId: string | null = null;
  pendingCancelTitle = '';

  // Filters
  activeFilter: 'all' | 'upcoming' | 'in_progress' | 'finished' = 'all';
  searchQuery = '';
  sortBy: SortBy = 'date_asc';

  // Custom sort dropdown
  isSortOpen = false;
  private sortClickListener: ((e: MouseEvent) => void) | null = null;

  sortOptions: { value: SortBy; label: string; icon: string }[] = [
    { value: 'date_asc', label: 'تاریخ (نزدیک‌ترین)', icon: 'arrow_upward' },
    { value: 'date_desc', label: 'تاریخ (دورترین)', icon: 'arrow_downward' },
    { value: 'title', label: 'عنوان (الفبایی)', icon: 'sort_by_alpha' },
  ];

  // Stats
  totalCount = 0;
  upcomingCount = 0;
  inProgressCount = 0;
  finishedCount = 0;

  constructor(private registry: RegistryService) {}

  ngOnInit(): void {
    this.loadRegistrations();
    this.initSortClickListener();
  }

  ngOnDestroy(): void {
    if (this.sortClickListener) {
      document.removeEventListener('click', this.sortClickListener);
    }
  }

  // ─── Sort Dropdown ──────────────────────────────
  get activeSortLabel(): string {
    return this.sortOptions.find((o) => o.value === this.sortBy)?.label ?? 'مرتب‌سازی';
  }

  toggleSort(event: Event): void {
    event.stopPropagation();
    this.isSortOpen = !this.isSortOpen;
  }

  selectSort(value: SortBy): void {
    this.sortBy = value;
    this.isSortOpen = false;
    this.applyFilters();
  }

  private initSortClickListener(): void {
    this.sortClickListener = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.sort-wrap')) {
        this.isSortOpen = false;
      }
    };
    document.addEventListener('click', this.sortClickListener);
  }

  // ─── Data Loading ───────────────────────────────
  private loadRegistrations(): void {
    this.isLoading = true;
    this.registry.getMyRegistrations().subscribe({
      next: (res) => {
        if (res.success) {
          this.allRegistrations = res.registrations;
          this.computeStats();
          this.applyFilters();
        }
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.showToast('error', 'خطا در دریافت اطلاعات');
      },
    });
  }

  private computeStats(): void {
    this.totalCount = this.allRegistrations.length;
    this.upcomingCount = this.allRegistrations.filter((r) => r.examStatus === 'upcoming').length;
    this.inProgressCount = this.allRegistrations.filter(
      (r) => r.examStatus === 'in_progress'
    ).length;
    this.finishedCount = this.allRegistrations.filter((r) => r.examStatus === 'finished').length;
  }

  // ─── Filters & Search ──────────────────────────
  setFilter(f: typeof this.activeFilter): void {
    this.activeFilter = f;
    this.applyFilters();
  }

  onSearch(): void {
    this.applyFilters();
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.applyFilters();
  }

  private applyFilters(): void {
    let list = [...this.allRegistrations];

    if (this.activeFilter !== 'all') {
      list = list.filter((r) => r.examStatus === this.activeFilter);
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.test.title.toLowerCase().includes(q) ||
          r.test.category?.toLowerCase().includes(q) ||
          r.test.organization?.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (this.sortBy === 'date_asc')
        return new Date(a.test.testDate).getTime() - new Date(b.test.testDate).getTime();
      if (this.sortBy === 'date_desc')
        return new Date(b.test.testDate).getTime() - new Date(a.test.testDate).getTime();
      return a.test.title.localeCompare(b.test.title, 'fa');
    });

    this.filteredRegistrations = list;
  }

  // ─── Cancel Registration ───────────────────────
  requestCancel(reg: ExamRegistration): void {
    this.pendingCancelId = reg.test._id;
    this.pendingCancelTitle = reg.test.title;
    this.showConfirm = true;
  }

  confirmCancel(): void {
    if (!this.pendingCancelId) return;
    this.showConfirm = false;
    const id = this.pendingCancelId;
    this.pendingCancelId = null;
    this.cancellingId = id;

    this.registry.cancelRegistration(id).subscribe({
      next: (res) => {
        this.cancellingId = null;
        if (res.success) {
          this.showToast('success', 'ثبت‌نام با موفقیت لغو شد');
          this.loadRegistrations();
        }
      },
      error: (err) => {
        this.cancellingId = null;
        this.showToast('error', err?.error?.message || 'خطا در لغو ثبت‌نام');
      },
    });
  }

  dismissConfirm(): void {
    this.showConfirm = false;
    this.pendingCancelId = null;
  }

  // ─── Toast System ──────────────────────────────
  showToast(type: 'success' | 'error' | 'info', message: string): void {
    const id = ++this.toastCounter;
    this.toasts.push({ id, type, message });
    setTimeout(() => this.removeToast(id), 4000);
  }

  removeToast(id: number): void {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  // ─── Status Helpers ────────────────────────────
  getStatusLabel(status: string): string {
    return (
      { upcoming: 'پیش‌رو', in_progress: 'در حال برگزاری', finished: 'پایان یافته' }[status] ??
      status
    );
  }

  getStatusKey(status: string): string {
    return (
      { upcoming: 'upcoming', in_progress: 'in-progress', finished: 'finished' }[status] ??
      'upcoming'
    );
  }

  // ─── Days Helpers ──────────────────────────────
  getDaysUntil(dateStr: string): number {
    return Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  }

  getDaysLabel(dateStr: string): string {
    const d = this.getDaysUntil(dateStr);
    if (d < 0) return 'گذشته';
    if (d === 0) return 'امروز';
    if (d === 1) return 'فردا';
    return `${this.toPersian(d)} روز دیگر`;
  }

  getUrgencyClass(reg: ExamRegistration): string {
    if (reg.examStatus !== 'upcoming') return '';
    const d = this.getDaysUntil(reg.test.testDate);
    if (d <= 1) return 'urgent';
    if (d <= 7) return 'soon';
    return '';
  }

  // ─── Jalali Converter ─────────────────────────
  toPersian(n: number | string): string {
    return String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[+d]);
  }

  private toJalali(date: Date): { year: number; month: number; day: number } {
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
    for (let i = 0; i < gm - 1; i++) days += gdm[i];
    let jy = -1595 + 33 * Math.floor(days / 12053);
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) {
      jy += Math.floor((days - 1) / 365);
      days = (days - 1) % 365;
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

  // ─── Date Formatting ──────────────────────────
  formatDate(dateStr: string): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      const j = this.toJalali(d);
      const wd = JALALI_WEEKDAYS[(d.getDay() + 1) % 7];
      return `${wd} ${this.toPersian(j.day)} ${JALALI_MONTHS[j.month]} ${this.toPersian(j.year)}`;
    } catch {
      return '—';
    }
  }

  formatShortDate(dateStr: string): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      const j = this.toJalali(d);
      return `${this.toPersian(j.day)} ${JALALI_MONTHS[j.month]} ${this.toPersian(j.year)}`;
    } catch {
      return '—';
    }
  }

  formatTime(dateStr: string): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      const hh = d.getHours().toString().padStart(2, '0');
      const mm = d.getMinutes().toString().padStart(2, '0');
      return this.toPersian(`${hh}:${mm}`);
    } catch {
      return '—';
    }
  }

  // ─── Track By ─────────────────────────────────
  trackByReg(_: number, r: ExamRegistration): string {
    return r._id ?? r.test._id;
  }
}