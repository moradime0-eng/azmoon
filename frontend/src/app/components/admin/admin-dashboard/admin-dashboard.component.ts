import {
  Component,
  OnInit,
  OnDestroy,
  HostListener,
  ChangeDetectorRef
} from '@angular/core';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { TestService } from '../../../services/test.service';
import { ExamSessionService } from '../../../services/exam-session.service';
import { PaginationMeta } from '../../../services/api.service';
import {
  trigger, transition, style,
  animate, stagger, query
} from '@angular/animations';

interface NavNode {
  type: 'link' | 'group';
  icon?: string;
  label: string;
  path?: string;
  children?: NavNode[];
}

@Component({
  selector: 'app-admin-dashboard',
  templateUrl: './admin-dashboard.component.html',
  styleUrls: ['./admin-dashboard.component.scss'],
  animations: [
    trigger('fadeInUp', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(30px)' }),
        animate('500ms cubic-bezier(0.35, 0, 0.25, 1)',
          style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ]),
    trigger('staggerIn', [
      transition(':enter', [
        query(':enter', [
          style({ opacity: 0, transform: 'translateY(20px)' }),
          stagger('80ms', [
            animate('400ms cubic-bezier(0.35, 0, 0.25, 1)',
              style({ opacity: 1, transform: 'translateY(0)' }))
          ])
        ], { optional: true })
      ])
    ]),
    trigger('slideInRight', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateX(-20px)' }),
        animate('400ms 200ms cubic-bezier(0.35, 0, 0.25, 1)',
          style({ opacity: 1, transform: 'translateX(0)' }))
      ])
    ]),
    trigger('scaleIn', [
      transition(':enter', [
        style({ opacity: 0, transform: 'scale(0.9)' }),
        animate('400ms cubic-bezier(0.35, 0, 0.25, 1)',
          style({ opacity: 1, transform: 'scale(1)' }))
      ])
    ])
  ]
})
export class AdminDashboardComponent implements OnInit, OnDestroy {

  // ── Stats ─────────────────────────────────
  stats = {
    totalTests:        0,
    totalParticipants: 0,
    completedTests:    0,
    activeTests:       0,
    scoreDistribution: [] as any[]
  };

  // ── Recent tests ──────────────────────────
  recentTests:           any[]             = [];
  recentTestsPagination: PaginationMeta | null = null;

  // ── Pagination ────────────────────────────
  currentPage  = 1;
  currentLimit = 5;
  readonly limitOptions = [5, 10, 20, 50];

  // ── UI state ──────────────────────────────
  isLoading      = true;
  isStatsLoading = true;
  isSyncingTime  = true;      // true until server time is synced

  sidebarCollapsed = false;
  isMobile         = false;
  currentTime      = '';
  currentDate      = '';

  private timeInterval:         any;
  private reSyncInterval:       any;
  private statsSummaryLoaded  = false;
  private testCountsLoaded    = false;

  private readonly MOBILE_BP = 768;
  private readonly TABLET_BP = 1024;

  // ── Nav ───────────────────────────────────
  activePath = 'dashboard';

  // Tracks which group is currently open (only ONE at a time)
  private openGroupLabel: string | null = null;

navGroups: NavNode[] = [
  {
    type: 'link',
    icon: 'dashboard',
    label: 'داشبورد',
    path: 'dashboard'
  },
  {
    type: 'group',
    icon: 'quiz',
    label: 'مدیریت آزمون‌ها',
    children: [
      {
        type: 'link',
        icon: 'format_list_bulleted',
        label: 'همه آزمون‌ها',
        path: 'tests'
      },
      {
        type: 'link',
        icon: 'add_circle',
        label: 'ایجاد آزمون جدید',
        path: 'tests/new'
      }
    ]
  },
  {
    type: 'group',
    icon: 'folder_open',
    label: 'بانک سوالات',
    children: [
      {
        type: 'link',
        icon: 'list',
        label: 'لیست بانک سوالات',
        path: 'testbanks'
      },
      {
        type: 'link',
        icon: 'create_new_folder',
        label: 'ایجاد بانک سوال',
        path: 'testbanks/new'
      }
    ]
  },
  {
    type: 'group',
    icon: 'poll',
    label: 'پرسشنامه‌ها',
    children: [
      {
        type: 'link',
        icon: 'list_alt',
        label: 'لیست پرسشنامه‌ها',
        path: 'surveys'
      },
      {
        type: 'link',
        icon: 'add_circle',
        label: 'ساخت جدید',
        path: 'surveys/new'
      }
    ]
  },
  {
    type: 'link',
    icon: 'smart_toy',
    label: 'هوش مصنوعی',
    path: 'ai'
  },
  {
    type: 'link',
    icon: 'assessment',
    label: 'نتایج و گزارش‌ها',
    path: 'results'
  }
];
  constructor(
    public  authService:  AuthService,
    private testService:  TestService,
    private examSession:  ExamSessionService,   // ← injected for server time
    private router:       Router,
    private cdr:          ChangeDetectorRef
  ) {}

  // ══════════════════════════════════════════
  // Lifecycle
  // ══════════════════════════════════════════

  ngOnInit(): void {
    this.checkScreenSize();

    // ── Sync server time FIRST, then load data ──────────
    this.examSession.syncServerTime().subscribe(() => {
      this.isSyncingTime = false;
      this.loadStats();
      this.loadAllTestsStats();
      this.loadRecentTests();
      this.cdr.detectChanges();
    });

    // ── Clock: uses server-synced time ──────────────────
    this.updateTime();
    this.timeInterval = setInterval(() => {
      this.updateTime();
      this.cdr.detectChanges();
    }, 1000);

    // ── Re-sync server time every 5 minutes ─────────────
    this.reSyncInterval = setInterval(() => {
      this.examSession.syncServerTime().subscribe();
    }, 5 * 60 * 1000);
  }

  ngOnDestroy(): void {
    if (this.timeInterval)   clearInterval(this.timeInterval);
    if (this.reSyncInterval) clearInterval(this.reSyncInterval);
  }

  // ══════════════════════════════════════════
  // Screen size
  // ══════════════════════════════════════════

  @HostListener('window:resize')
  onResize(): void {
    this.checkScreenSize();
  }

  private checkScreenSize(): void {
    const w = window.innerWidth;

    if (w <= this.MOBILE_BP) {
      this.isMobile        = true;
      this.sidebarCollapsed = true;
    } else if (w <= this.TABLET_BP) {
      this.isMobile        = false;
      this.sidebarCollapsed = true;
    } else {
      this.isMobile        = false;
      this.sidebarCollapsed = false;
    }

    this.cdr.detectChanges();
  }

  // ══════════════════════════════════════════
  // Sidebar controls
  // ══════════════════════════════════════════

  toggleSidebar(): void {
    this.sidebarCollapsed = !this.sidebarCollapsed;
    if (this.sidebarCollapsed) this.openGroupLabel = null;
    this.cdr.detectChanges();
  }

  closeOverlay(): void {
    if (this.isMobile) {
      this.sidebarCollapsed = true;
      this.openGroupLabel   = null;
      this.cdr.detectChanges();
    }
  }

  onMainContentClick(): void {
    if (this.isMobile && !this.sidebarCollapsed) {
      this.sidebarCollapsed = true;
      this.openGroupLabel   = null;
      this.cdr.detectChanges();
    }
  }

  // ══════════════════════════════════════════
  // Clock  (server-synced via getServerNow())
  // ══════════════════════════════════════════

  updateTime(): void {
    const now = this.examSession.getServerNow();

    this.currentTime = now.toLocaleTimeString('fa-IR', {
      hour: '2-digit', minute: '2-digit'
    });
    this.currentDate = now.toLocaleDateString('fa-IR', {
      weekday: 'long', year: 'numeric',
      month: 'long',   day: 'numeric'
    });
  }

  // ══════════════════════════════════════════
  // Nav group toggle
  // ══════════════════════════════════════════

  toggleGroup(node: NavNode): void {
    if (!this.isMobile && this.sidebarCollapsed) {
      this.sidebarCollapsed = false;
      this.openGroupLabel   = node.label;
      this.cdr.detectChanges();
      return;
    }

    this.openGroupLabel =
      this.openGroupLabel === node.label ? null : node.label;

    this.cdr.detectChanges();
  }

isGroupExpanded(node: NavNode): boolean {
  if (!this.isMobile && this.sidebarCollapsed) return false;

  if (this.openGroupLabel === node.label) return true;

  if (this.openGroupLabel !== null) return false;

  return !!node.children?.some((child) => {
    if (!child.path) return false;

    // مسیرهای خارجی را در isActive حساب نکن
    if (child.path.startsWith('__external__:')) return false;

    return this.activePath.startsWith(child.path.split('/')[0]);
  });
}

  // ── Label & tooltip helpers ───────────────

  get showLabels(): boolean {
    return !this.sidebarCollapsed;
  }

  getTooltip(label: string): string {
    return !this.isMobile && this.sidebarCollapsed ? label : '';
  }

  // ══════════════════════════════════════════
  // Navigation
  // ══════════════════════════════════════════
navigateTo(path: string): void {
  this.activePath = path;

  const parentGroup = this.navGroups.find(
    (g) =>
      g.type === 'group' &&
      g.children?.some((c) => c.path === path)
  );
  this.openGroupLabel = parentGroup ? parentGroup.label : null;

  this.cdr.detectChanges();

  if (this.isMobile) this.sidebarCollapsed = true;

  // ── مسیرهای خارج از پنل ادمین ──────────────────────
  if (path.startsWith('__external__:')) {
    const externalPath = path.replace('__external__:', '');
    this.router.navigate([externalPath]);
    return;
  }

  // ── مسیرهای داخل پنل ادمین ─────────────────────────
  this.router.navigate([`/admin/${path}`]);
}
  navigateToTestDetails(testId: string): void {
    if (!testId) return;

    this.activePath = 'tests';

    const parentGroup = this.navGroups.find(
      (g) =>
        g.type === 'group' &&
        g.children?.some((c) => c.path === 'tests')
    );
    this.openGroupLabel = parentGroup ? parentGroup.label : null;

    this.cdr.detectChanges();

    if (this.isMobile) this.sidebarCollapsed = true;

    this.router.navigate([`/admin/tests/${testId}`]);
  }

  navigateToResults(testId: string): void {
    this.activePath     = 'results';
    this.openGroupLabel = null;
    this.cdr.detectChanges();

    if (this.isMobile) this.sidebarCollapsed = true;

    this.router.navigate(['/admin/results'], { queryParams: { testId } });
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/admin/login']);
  }

  // ══════════════════════════════════════════
  // Stats
  // ══════════════════════════════════════════

  loadStats(): void {
    this.statsSummaryLoaded = false;
    this.updateStatsLoadingState();

    this.testService.getStats().subscribe({
      next: (response) => {
        if (response.success) {
          this.stats = {
            ...this.stats,
            totalParticipants: response.stats.totalParticipants ?? 0,
            scoreDistribution: response.stats.scoreDistribution ?? []
          };
        }
        this.statsSummaryLoaded = true;
        this.updateStatsLoadingState();
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error loading stats:', err);
        this.statsSummaryLoaded = true;
        this.updateStatsLoadingState();
        this.cdr.detectChanges();
      }
    });
  }

  private loadAllTestsStats(): void {
    this.testCountsLoaded = false;
    this.updateStatsLoadingState();

    const limit = 100;

    this.testService
      .getAllTests({
        page: 1, limit,
        sortBy: 'createdAt', sortOrder: 'desc'
      })
      .subscribe({
        next: (firstResponse) => {
          if (!firstResponse.success) {
            this.stats.totalTests    = 0;
            this.stats.completedTests = 0;
            this.stats.activeTests    = 0;
            this.testCountsLoaded     = true;
            this.updateStatsLoadingState();
            this.cdr.detectChanges();
            return;
          }

          const firstPageTests = firstResponse.tests ?? [];
          const totalPages     = firstResponse.pagination?.totalPages ?? 1;
          const total          = firstResponse.pagination?.total ?? firstPageTests.length;

          if (totalPages <= 1) {
            this.applyAllTestsStats(firstPageTests, total);
            this.testCountsLoaded = true;
            this.updateStatsLoadingState();
            this.cdr.detectChanges();
            return;
          }

          const requests = [];
          for (let page = 2; page <= totalPages; page++) {
            requests.push(
              this.testService.getAllTests({
                page, limit,
                sortBy: 'createdAt', sortOrder: 'desc'
              })
            );
          }

          forkJoin(requests).subscribe({
            next: (responses) => {
              const otherTests = responses.reduce((acc: any[], res: any) => {
                if (res?.success && Array.isArray(res.tests)) {
                  acc.push(...res.tests);
                }
                return acc;
              }, []);

              this.applyAllTestsStats(
                [...firstPageTests, ...otherTests],
                total
              );
              this.testCountsLoaded = true;
              this.updateStatsLoadingState();
              this.cdr.detectChanges();
            },
            error: (err) => {
              console.error('Error loading all tests stats:', err);
              this.applyAllTestsStats(firstPageTests, total);
              this.testCountsLoaded = true;
              this.updateStatsLoadingState();
              this.cdr.detectChanges();
            }
          });
        },
        error: (err) => {
          console.error('Error loading tests stats:', err);
          this.stats.totalTests    = 0;
          this.stats.completedTests = 0;
          this.stats.activeTests    = 0;
          this.testCountsLoaded     = true;
          this.updateStatsLoadingState();
          this.cdr.detectChanges();
        }
      });
  }

  private applyAllTestsStats(tests: any[], total: number): void {
    this.stats.totalTests     = total;
    this.stats.completedTests = tests.filter(
      (t) => this.getTestStatus(t).class === 'status-ended'
    ).length;
    this.stats.activeTests    = tests.filter(
      (t) => this.getTestStatus(t).class === 'status-active'
    ).length;
  }

  private updateStatsLoadingState(): void {
    this.isStatsLoading =
      !(this.statsSummaryLoaded && this.testCountsLoaded);
  }

  loadRecentTests(): void {
    this.isLoading = true;

    this.testService
      .getAllTests({
        page:      this.currentPage,
        limit:     this.currentLimit,
        sortBy:    'createdAt',
        sortOrder: 'desc'
      })
      .subscribe({
        next: (response) => {
          if (response.success) {
            this.recentTests          = response.tests;
            this.recentTestsPagination = response.pagination;
          }
          this.isLoading = false;
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('Error loading recent tests:', err);
          this.isLoading = false;
          this.cdr.detectChanges();
        }
      });
  }

  // ══════════════════════════════════════════
  // Pagination
  // ══════════════════════════════════════════

  goToPage(page: number): void {
    if (!this.recentTestsPagination) return;
    if (page < 1 || page > this.recentTestsPagination.totalPages) return;
    if (page === this.currentPage) return;

    this.currentPage = page;
    this.loadRecentTests();

    setTimeout(() => {
      document
        .querySelector('.recent-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }

  onLimitChange(limit: number): void {
    this.currentLimit = limit;
    this.currentPage  = 1;
    this.loadRecentTests();
  }

  getPageNumbers(): number[] {
    if (!this.recentTestsPagination) return [];

    const total   = this.recentTestsPagination.totalPages;
    const current = this.recentTestsPagination.page;
    const pages:  number[] = [];

    if (total <= 7) {
      for (let i = 1; i <= total; i++) pages.push(i);
      return pages;
    }

    pages.push(1);
    if (current > 3) pages.push(-1);

    const start = Math.max(2, current - 1);
    const end   = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i++) pages.push(i);

    if (current < total - 2) pages.push(-1);
    pages.push(total);

    return pages;
  }

  // ══════════════════════════════════════════
  // UI Helpers  (all time via server-synced now)
  // ══════════════════════════════════════════

  getTestStatus(test: any): { label: string; class: string } {
    if (!test.isActive) {
      return { label: 'غیرفعال', class: 'status-inactive' };
    }

    // Use server-synced time instead of new Date()
    const now   = this.examSession.getServerNow();
    const start = new Date(test.actualStartTime || test.startTime);
    const delay = Number(test.delayMinutes || 0);

    const effectiveStart = test.actualStartTime
      ? start
      : new Date(start.getTime() + delay * 60_000);

    const end = new Date(
      effectiveStart.getTime() + (test.duration || 0) * 60_000
    );

    if (now < effectiveStart) {
      return { label: 'آینده',             class: 'status-upcoming' };
    }
    if (now <= end) {
      return { label: 'در حال برگزاری',    class: 'status-active'   };
    }
    return   { label: 'پایان یافته',       class: 'status-ended'    };
  }

  getCompletionRate(): number {
    if (this.stats.totalTests === 0) return 0;
    return Math.round(
      (this.stats.completedTests / this.stats.totalTests) * 100
    );
  }

  getDistributionLabel(boundary: number): string {
    const labels: Record<number, string> = {
      0:   '۰ - ۲۰٪',
      20:  '۲۰ - ۴۰٪',
      40:  '۴۰ - ۶۰٪',
      60:  '۶۰ - ۸۰٪',
      80:  '۸۰ - ۱۰۰٪',
      101: 'سایر'
    };
    return labels[boundary] ?? String(boundary);
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('fa-IR');
  }

  formatTime(dateStr: string): string {
    if (!dateStr) return '—';
    const d   = new Date(dateStr);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  trackByTestId(_index: number, test: any): string {
    return test._id || String(_index);
  }
}