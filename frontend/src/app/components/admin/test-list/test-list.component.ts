import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject, forkJoin } from 'rxjs';
import { takeUntil, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { FormControl } from '@angular/forms';

import { TestService, TestFilter } from '../../../services/test.service';
import { ExamSessionService }      from '../../../services/exam-session.service';
import { PaginationMeta }          from '../../../services/api.service';
import { ConfirmDialogData, Test, TestGroup } from '../../../models/test.model';
import { ConfirmDialogComponent }  from '../../shared/confirm-dialog/confirm-dialog.component';

export type FilterStatus = 'all' | 'upcoming' | 'ongoing' | 'finished';

@Component({
  selector:        'app-test-list',
  templateUrl:     './test-list.component.html',
  styleUrls:       ['./test-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TestListComponent implements OnInit, OnDestroy {

  // ── Data ─────────────────────────────────────────────────
  tests:      Test[] = [];
  isLoading          = true;
  deletingId: string | null = null;

  // ── Server-side pagination ────────────────────────────────
  pagination: PaginationMeta = {
    total:       0,
    page:        1,
    limit:       10,
    totalPages:  0,
    hasNextPage: false,
    hasPrevPage: false
  };

  readonly limitOptions = [5, 10, 20, 50];

  // ── Server-side sort ──────────────────────────────────────
  sortBy:    TestFilter['sortBy'] = 'startTime';
  sortOrder: 'asc' | 'desc'      = 'asc';

  // ── Filters ───────────────────────────────────────────────
  searchCtrl       = new FormControl('');
  organizationCtrl = new FormControl('');
  activeFilter: FilterStatus = 'all';

  selectedGroupId: string     = '';
  testGroups:      TestGroup[] = [];
  isGroupsLoading              = false;

  readonly filterOptions: {
    value: FilterStatus; label: string; icon: string
  }[] = [
    { value: 'all',      label: 'همه',         icon: 'list'           },
    { value: 'upcoming', label: 'آینده',       icon: 'event_upcoming' },
    { value: 'ongoing',  label: 'در جریان',    icon: 'play_circle'    },
    { value: 'finished', label: 'پایان یافته', icon: 'check_circle'   }
  ];

  // ── Summary counts ────────────────────────────────────────
  statusCounts = {
    all:      0,
    upcoming: 0,
    ongoing:  0,
    finished: 0
  };

  // ── All tests cache ───────────────────────────────────────
  private allTestsCache:  Test[] = [];
  private allTestsLoaded         = false;

  private destroy$      = new Subject<void>();
  private searchSubject = new Subject<string>();

  // ── Re-sync interval ─────────────────────────────────────
  private reSyncTimer: any = null;

  constructor(
    private testService:  TestService,
    private examSession:  ExamSessionService,   // ← injected
    private router:       Router,
    private dialog:       MatDialog,
    private snackBar:     MatSnackBar,
    private cdr:          ChangeDetectorRef     // ← injected
  ) {}

  // ════════════════════════════════════════════
  // Lifecycle
  // ════════════════════════════════════════════

  ngOnInit(): void {
    this.searchSubject
      .pipe(
        debounceTime(350),
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        this.pagination.page = 1;
        this.loadTests();
      });

    this.searchCtrl.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((val) => this.searchSubject.next(val ?? ''));

    this.organizationCtrl.valueChanges
      .pipe(debounceTime(350), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => {
        this.pagination.page = 1;
        this.loadTests();
      });

    // ── Sync server time FIRST, then load data ────────────
    this.examSession.syncServerTime()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.loadTestGroups();
        this.loadTests();
        this.loadAllTestsForCounting();
        this.cdr.markForCheck();
      });

    // ── Re-sync every 5 minutes ───────────────────────────
    this.reSyncTimer = setInterval(() => {
      this.examSession.syncServerTime()
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => {
          // Recalculate counts with corrected server time
          this.recalculateStatusCounts();
          this.cdr.markForCheck();
        });
    }, 5 * 60 * 1000);
  }

  ngOnDestroy(): void {
    if (this.reSyncTimer) clearInterval(this.reSyncTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ════════════════════════════════════════════
  // Test Groups
  // ════════════════════════════════════════════

  private loadTestGroups(): void {
    this.isGroupsLoading = true;
    this.testService
      .getTestGroups({ page: 1, limit: 100, isActive: true })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ success, testGroups }) => {
          if (success) this.testGroups = testGroups;
          this.isGroupsLoading = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.testGroups      = [];
          this.isGroupsLoading = false;
          this.cdr.markForCheck();
        }
      });
  }

  onGroupFilterChange(groupId: string): void {
    this.selectedGroupId = groupId;
    this.pagination.page = 1;
    this.recalculateStatusCounts();
    this.loadTests();
  }

  getGroupName(groupId: string): string {
    if (!groupId) return '';
    const g = this.testGroups.find((g) => g._id === groupId);
    return g?.name ?? '';
  }

  // ════════════════════════════════════════════
  // Load all tests for counting
  // ════════════════════════════════════════════

  private loadAllTestsForCounting(): void {
    this.allTestsLoaded = false;
    const limit = 100;

    this.testService
      .getAllTests({
        page: 1, limit,
        sortBy: 'createdAt', sortOrder: 'desc'
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (firstResponse) => {
          if (!firstResponse.success) {
            this.allTestsLoaded = true;
            this.recalculateStatusCounts();
            this.cdr.markForCheck();
            return;
          }

          const firstPageTests = firstResponse.tests ?? [];
          const totalPages     = firstResponse.pagination?.totalPages ?? 1;

          if (totalPages <= 1) {
            this.allTestsCache  = firstPageTests;
            this.allTestsLoaded = true;
            this.recalculateStatusCounts();
            this.cdr.markForCheck();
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

          forkJoin(requests)
            .pipe(takeUntil(this.destroy$))
            .subscribe({
              next: (responses) => {
                const otherTests = responses.reduce(
                  (acc: Test[], res: any) => {
                    if (res?.success && Array.isArray(res.tests)) {
                      acc.push(...res.tests);
                    }
                    return acc;
                  },
                  []
                );

                this.allTestsCache  = [...firstPageTests, ...otherTests];
                this.allTestsLoaded = true;
                this.recalculateStatusCounts();
                this.cdr.markForCheck();
              },
              error: () => {
                this.allTestsCache  = firstPageTests;
                this.allTestsLoaded = true;
                this.recalculateStatusCounts();
                this.cdr.markForCheck();
              }
            });
        },
        error: () => {
          this.allTestsCache  = [];
          this.allTestsLoaded = true;
          this.recalculateStatusCounts();
          this.cdr.markForCheck();
        }
      });
  }

  // ════════════════════════════════════════════
  // Status counting  (uses server-synced time)
  // ════════════════════════════════════════════

  private recalculateStatusCounts(): void {
    let upcoming = 0;
    let ongoing  = 0;
    let finished = 0;

    const testsToCount = this.selectedGroupId
      ? this.allTestsCache.filter((t) => {
          const gId =
            typeof t.testGroupId === 'object'
              ? (t.testGroupId as any)?._id
              : t.testGroupId;
          return String(gId) === String(this.selectedGroupId);
        })
      : this.allTestsCache;

    for (const test of testsToCount) {
      switch (this.getStatus(test)) {
        case 'upcoming': upcoming++; break;
        case 'ongoing':  ongoing++;  break;
        case 'finished': finished++; break;
      }
    }

    this.statusCounts = {
      all: testsToCount.length,
      upcoming,
      ongoing,
      finished
    };

    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════
  // Build filter  (uses server-synced time)
  // ════════════════════════════════════════════

  private buildFilter(): TestFilter {
    const filter: TestFilter = {
      page:      this.pagination.page,
      limit:     this.pagination.limit,
      sortBy:    this.sortBy,
      sortOrder: this.sortOrder
    };

    const query = (this.searchCtrl.value ?? '').trim();
    if (query) filter.search = query;

    const organization = (this.organizationCtrl.value ?? '').trim();
    if (organization) filter.organization = organization;

    if (this.selectedGroupId) filter.testGroupId = this.selectedGroupId;

    // Use server-synced time instead of new Date()
    const nowIso = this.examSession.getServerNow().toISOString();

    if (this.activeFilter === 'upcoming') {
      filter.startFrom = nowIso;
    } else if (this.activeFilter === 'finished') {
      filter.startTo = nowIso;
    }

    return filter;
  }

  // ════════════════════════════════════════════
  // Load tests
  // ════════════════════════════════════════════

  loadTests(): void {
    this.isLoading = true;
    this.cdr.markForCheck();

    if (this.activeFilter === 'ongoing') {
      this.loadOngoingTests();
      return;
    }

    this.testService
      .getAllTests(this.buildFilter())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (response.success) {
            this.tests      = response.tests;
            this.pagination = response.pagination;

            if (this.activeFilter === 'finished') {
              // Extra client-side filter using server-synced time
              this.tests = this.tests.filter(
                (t) => this.getStatus(t) === 'finished'
              );
            }
          }
          this.isLoading = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.notify('خطا در بارگذاری آزمون‌ها', 'error');
          this.isLoading = false;
          this.cdr.markForCheck();
        }
      });
  }

  // ════════════════════════════════════════════
  // Ongoing loader
  // ════════════════════════════════════════════

  private loadOngoingTests(): void {
    if (!this.allTestsLoaded) {
      const checkInterval = setInterval(() => {
        if (this.allTestsLoaded) {
          clearInterval(checkInterval);
          this.filterOngoingFromCache();
        }
      }, 100);
      return;
    }
    this.filterOngoingFromCache();
  }

  private filterOngoingFromCache(): void {
    // getStatus() uses server-synced time internally
    let ongoingTests = this.allTestsCache.filter(
      (t) => this.getStatus(t) === 'ongoing'
    );

    if (this.selectedGroupId) {
      ongoingTests = ongoingTests.filter((t) => {
        const gId =
          typeof t.testGroupId === 'object'
            ? (t.testGroupId as any)?._id
            : t.testGroupId;
        return String(gId) === String(this.selectedGroupId);
      });
    }

    const query = (this.searchCtrl.value ?? '').trim().toLowerCase();
    if (query) {
      ongoingTests = ongoingTests.filter(
        (t) =>
          (t.title       ?? '').toLowerCase().includes(query) ||
          (t.description ?? '').toLowerCase().includes(query)
      );
    }

    const orgFilter = (this.organizationCtrl.value ?? '').trim().toLowerCase();
    if (orgFilter) {
      ongoingTests = ongoingTests.filter((t) =>
        (t.organization ?? '').toLowerCase().includes(orgFilter)
      );
    }

    const total      = ongoingTests.length;
    const limit      = this.pagination.limit;
    const page       = this.pagination.page;
    const totalPages = Math.ceil(total / limit) || 1;
    const safePage   = Math.min(page, totalPages);
    const startIndex = (safePage - 1) * limit;

    this.tests      = ongoingTests.slice(startIndex, startIndex + limit);
    this.pagination = {
      total,
      page:        safePage,
      limit,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1
    };

    this.isLoading = false;
    this.cdr.markForCheck();
  }

  // ════════════════════════════════════════════
  // Pagination
  // ════════════════════════════════════════════

  get ongoingCount(): number { return this.statusCounts.ongoing; }

  goToPage(page: number): void {
    if (page < 1 || page > this.pagination.totalPages) return;
    this.pagination.page = page;
    this.loadTests();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onLimitChange(newLimit: number): void {
    this.pagination.limit = newLimit;
    this.pagination.page  = 1;
    this.loadTests();
  }

  get pageNumbers(): number[] {
    const total   = this.pagination.totalPages;
    const current = this.pagination.page;
    const pages:  number[] = [];

    let start = Math.max(1, current - 2);
    let end   = Math.min(total, start + 4);
    if (end - start < 4) start = Math.max(1, end - 4);

    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  // ════════════════════════════════════════════
  // Filter controls
  // ════════════════════════════════════════════

  setFilter(filter: FilterStatus): void {
    this.activeFilter    = filter;
    this.pagination.page = 1;
    this.loadTests();
  }

  onSortChange(
    field: TestFilter['sortBy'],
    order?: 'asc' | 'desc'
  ): void {
    if (this.sortBy === field && !order) {
      this.sortOrder = this.sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortBy    = field;
      this.sortOrder = order ?? 'asc';
    }
    this.pagination.page = 1;
    this.loadTests();
  }

  resetFilters(): void {
    this.searchCtrl.setValue('');
    this.organizationCtrl.setValue('');
    this.selectedGroupId = '';
    this.activeFilter    = 'all';
    this.sortBy          = 'startTime';
    this.sortOrder       = 'asc';
    this.pagination.page = 1;
    this.recalculateStatusCounts();
    this.loadTests();
  }

  get hasActiveFilters(): boolean {
    return (
      !!(this.searchCtrl.value       ?? '').trim() ||
      !!(this.organizationCtrl.value ?? '').trim() ||
      !!this.selectedGroupId                        ||
      this.activeFilter !== 'all'
    );
  }

  // ════════════════════════════════════════════
  // Status helpers  (server-synced via performance.now())
  // ════════════════════════════════════════════


  getStatus(test: Test): FilterStatus {
    const tAny     = test as any;
    // Prefer actualStartTime (includes delayMinutes)
    const startStr = tAny.actualStartTime || test.startTime;

    if (!startStr) return 'upcoming';

    // Use server-synced monotonic time
    const serverNow = this.examSession.getServerNow();
    const start     = new Date(startStr);
    const end       = new Date(
      start.getTime() + (test.duration || 0) * 60_000
    );

    if (serverNow < start)  return 'upcoming';
    if (serverNow <= end)   return 'ongoing';
    return 'finished';
  }

  getStatusLabel(test: Test): string {
    const map: Record<FilterStatus, string> = {
      all:      'همه',
      upcoming: 'آینده',
      ongoing:  'در جریان',
      finished: 'پایان یافته'
    };
    return map[this.getStatus(test)];
  }

  getStatusIcon(test: Test): string {
    const map: Record<FilterStatus, string> = {
      all:      'list',
      upcoming: 'event_upcoming',
      ongoing:  'play_circle',
      finished: 'check_circle'
    };
    return map[this.getStatus(test)];
  }

  getTestGroupName(test: Test): string {
    if (!test.testGroupId) return '';
    if (typeof test.testGroupId === 'object') {
      return (test.testGroupId as any).name ?? '';
    }
    return this.getGroupName(test.testGroupId as string);
  }

  isDeleting(id: string): boolean { return this.deletingId === id; }

  formatDate(dateStr?: string | null): string {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('fa-IR');
  }

  formatTime(timeStr?: string | null): string {
    if (!timeStr) return '—';
    const d   = new Date(timeStr);
    if (isNaN(d.getTime())) return '—';
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ════════════════════════════════════════════
  // Actions
  // ════════════════════════════════════════════

  createNewTest(): void { this.router.navigate(['/admin/tests/new']); }

  editTest(id: string): void {
    this.router.navigate([`/admin/tests/edit/${id}`]);
  }

  viewResults(test: Test): void {
    this.router.navigate(['/admin/results'], {
      queryParams: { testId: test._id }
    });
  }

  viewTestDetails(test: Test): void {
    if (test._id) this.router.navigate([`/admin/tests/${test._id}`]);
  }

  deleteTest(test: Test): void {
    const data: ConfirmDialogData = {
      title:       'حذف آزمون',
      message:     `آیا از حذف آزمون «${test.title}» اطمینان دارید؟ این عملیات قابل بازگشت نیست.`,
      confirmText: 'بله، حذف شود',
      cancelText:  'انصراف',
      type:        'danger'
    };

    this.dialog
      .open(ConfirmDialogComponent, {
        width:      '420px',
        maxWidth:   '95vw',
        data,
        panelClass: 'confirm-dialog-panel'
      })
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((confirmed: boolean) => {
        if (confirmed) this.executeDelete(test);
      });
  }

  private executeDelete(test: Test): void {
    this.deletingId = test._id!;
    this.cdr.markForCheck();

    this.testService.deleteTest(test._id!).subscribe({
      next: ({ success }) => {
        if (success) {
          this.notify('آزمون با موفقیت حذف شد', 'success');

          // Remove from cache and recalculate
          this.allTestsCache = this.allTestsCache.filter(
            (t) => t._id !== test._id
          );
          this.recalculateStatusCounts();

          if (this.tests.length === 1 && this.pagination.page > 1) {
            this.pagination.page--;
          }

          this.loadTests();
        }
        this.deletingId = null;
        this.cdr.markForCheck();
      },
      error: () => {
        this.notify('خطا در حذف آزمون', 'error');
        this.deletingId = null;
        this.cdr.markForCheck();
      }
    });
  }

  goBack(): void { this.router.navigate(['/admin/dashboard']); }

  trackByTestId(_: number, test: Test): string {
    return test._id || String(_);
  }

  private notify(
    message: string,
    type: 'success' | 'error' | 'warning' | 'info'
  ): void {
    const icons: Record<string, string> = {
      success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️'
    };
    this.snackBar.open(`${icons[type]} ${message}`, 'بستن', {
      duration:           3500,
      horizontalPosition: 'center',
      verticalPosition:   'top',
      panelClass:         [`snack-${type}`]
    });
  }
}