import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth';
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

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatRippleModule,
  ],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.scss'],
})
export class DashboardComponent implements OnInit, OnDestroy {
  userName = '';
  userInitials = '';
  greeting = '';
  currentDate = '';
  currentTime = '';

  upcomingExams: ExamRegistration[] = [];
  pastExams: ExamRegistration[] = [];
  allRegistrations: ExamRegistration[] = [];

  totalRegistrations = 0;
  upcomingCount = 0;
  passedCount = 0;
  completionRate = 0;

  isLoading = true;
  activeTab: 'upcoming' | 'past' = 'upcoming';

  recentActivity: { icon: string; color: string; title: string; time: string }[] = [];

  Math = Math;
  private timeInterval: any;

  constructor(
    private auth: AuthService,
    private registry: RegistryService,
  ) {}

  ngOnInit(): void {
    this.initUserInfo();
    this.initDateTime();
    this.loadData();
  }

  ngOnDestroy(): void {
    if (this.timeInterval) clearInterval(this.timeInterval);
  }

  // ── User Info ──────────────────────────────────────
  private initUserInfo(): void {
    const user = this.auth.getUser();
    if (user) {
      this.userName = `${user.firstName} ${user.lastName}`;
      this.userInitials =
        `${user.firstName?.charAt(0) ?? ''}${user.lastName?.charAt(0) ?? ''}`.toUpperCase();
    }
    this.greeting = this.getGreeting();
  }

  // ── Date Time ─────────────────────────────────────
  private initDateTime(): void {
    this.updateDateTime();
    this.timeInterval = setInterval(() => this.updateDateTime(), 60000);
  }

  private updateDateTime(): void {
    const now = new Date();
    this.currentTime = now.toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    this.currentDate = now.toLocaleDateString('fa-IR', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  private getGreeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'صبح بخیر';
    if (h < 17) return 'ظهر بخیر';
    if (h < 20) return 'عصر بخیر';
    return 'شب بخیر';
  }

  // ── Load Data ─────────────────────────────────────
  private loadData(): void {
    this.registry.getMyRegistrations().subscribe({
      next: (res) => {
        if (res.success) {
          this.allRegistrations = res.registrations;
          this.totalRegistrations = res.total;

          this.upcomingExams = res.registrations
            .filter((r) => r.examStatus === 'upcoming')
            .sort(
              (a, b) =>
                new Date(a.test.testDate).getTime() - new Date(b.test.testDate).getTime(),
            );

          this.pastExams = res.registrations.filter((r) => r.examStatus !== 'upcoming');
          this.upcomingCount = this.upcomingExams.length;
          this.passedCount = this.pastExams.length;
          this.completionRate =
            this.totalRegistrations > 0
              ? Math.round((this.passedCount / this.totalRegistrations) * 100)
              : 0;
          this.buildRecentActivity();
        }
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
      },
    });
  }

  private buildRecentActivity(): void {
    const icons = ['how_to_reg', 'event_available', 'quiz', 'school'];
    const colors = ['indigo', 'emerald', 'amber', 'sky'];
    this.recentActivity = this.allRegistrations.slice(0, 5).map((r, i) => ({
      icon: icons[i % icons.length],
      color: colors[i % colors.length],
      title: `ثبت‌نام در آزمون ${r.test.title}`,
      time: this.formatDate(r.test.testDate),
    }));
  }

  // ── Tabs ──────────────────────────────────────────
  setTab(tab: 'upcoming' | 'past'): void {
    this.activeTab = tab;
  }

  get displayedExams(): ExamRegistration[] {
    return this.activeTab === 'upcoming' ? this.upcomingExams : this.pastExams;
  }

  // ── Jalali Converter ──────────────────────────────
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

  // ── Format Date (شمسی) ────────────────────────────
  formatDate(dateStr: string): string {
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

  // ── Format Full Date (شمسی با روز هفته) ───────────
  formatFullDate(dateStr: string): string {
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

  // ── Format Time (ساعت:دقیقه شمسی) ────────────────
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

  // ── Days Helpers ──────────────────────────────────
  getDaysUntil(dateStr: string): number {
    return Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  }

  getDaysLabel(dateStr: string): string {
    const days = this.getDaysUntil(dateStr);
    if (days < 0) return 'گذشته';
    if (days === 0) return 'امروز';
    if (days === 1) return 'فردا';
    return `${this.toPersian(days)} روز دیگر`;
  }

  getDaysClass(dateStr: string): string {
    const days = this.getDaysUntil(dateStr);
    if (days <= 0) return 'past';
    if (days <= 3) return 'urgent';
    if (days <= 7) return 'soon';
    return 'normal';
  }

  // ── Persian Digits ────────────────────────────────
  toPersian(n: number | string): string {
    return String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[+d]);
  }

  // ── Track By ──────────────────────────────────────
  trackByExam(_: number, item: ExamRegistration): string {
    return item._id ?? item.test?.title;
  }
}