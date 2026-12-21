import { Component, OnInit, OnDestroy, ChangeDetectorRef } from "@angular/core";
import { Router } from "@angular/router";
import { SurveyAdminService } from "../../../../services/survey-admin.service";
import { Subject } from "rxjs";
import { debounceTime, distinctUntilChanged, takeUntil } from "rxjs/operators";

type FilterType = "all" | "active" | "inactive" | "upcoming" | "ended";
type SortField = "createdAt" | "title" | "responseCount";
type SortOrder = "asc" | "desc";
type NotifType = "success" | "error";

@Component({
  selector: "app-survey-list",
  templateUrl: "./survey-list.component.html",
  styleUrls: ["./survey-list.component.scss"],
})
export class SurveyListComponent implements OnInit, OnDestroy {
  templates: any[] = [];
  isLoading = true;

  // Delete state
  deleteConfirmId: string | null = null;
  deleteConfirmTitle: string = "";

  // Filters & sort
  searchQuery = "";
  activeFilter: FilterType = "all";
  sortField: SortField = "createdAt";
  sortOrder: SortOrder = "desc";
  viewMode: "grid" | "list" = "grid";

  // Toast
  showToast = false;
  toastMessage = "";
  toastType: NotifType = "success";
  private toastTimeout: any;

  private searchSubject = new Subject<string>();
  private destroy$ = new Subject<void>();

  constructor(
    private adminService: SurveyAdminService,
    private router: Router,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => this.cdr.detectChanges());

    this.loadTemplates();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
  }

  // ── Load ──────────────────────────────────────────────────

  loadTemplates(): void {
    this.isLoading = true;
    this.adminService.listTemplates().subscribe({
      next: (res) => {
        this.templates = res.templates || [];
        this.isLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.isLoading = false;
        this.notify("خطا در بارگذاری پرسشنامه‌ها", "error");
        this.cdr.detectChanges();
      },
    });
  }

  // ── Filtered & sorted list ───────────────────────────────

  filteredTemplates(): any[] {
    let list = [...this.templates];

    switch (this.activeFilter) {
      case "active":
        list = list.filter(
          (t) => t.isActive && this.getStatusLabel(t) === "فعال",
        );
        break;
      case "inactive":
        list = list.filter((t) => !t.isActive);
        break;
      case "upcoming":
        list = list.filter((t) => this.getStatusLabel(t) === "شروع نشده");
        break;
      case "ended":
        list = list.filter((t) => this.getStatusLabel(t) === "پایان یافته");
        break;
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title?.toLowerCase().includes(q) ||
          t.organization?.toLowerCase().includes(q),
      );
    }

    list.sort((a, b) => {
      let valA: any, valB: any;
      switch (this.sortField) {
        case "title":
          valA = a.title || "";
          valB = b.title || "";
          break;
        case "responseCount":
          valA = a.responseCount || 0;
          valB = b.responseCount || 0;
          break;
        default:
          valA = a.createdAt || "";
          valB = b.createdAt || "";
      }
      const cmp = valA < valB ? -1 : valA > valB ? 1 : 0;
      return this.sortOrder === "asc" ? cmp : -cmp;
    });

    return list;
  }

  // ── Counts ────────────────────────────────────────────────

  getActiveCount(): number {
    return this.templates.filter(
      (t) => t.isActive && this.getStatusLabel(t) === "فعال",
    ).length;
  }

  getInactiveCount(): number {
    return this.templates.filter((t) => !t.isActive).length;
  }

  getTotalResponses(): number {
    return this.templates.reduce((s, t) => s + (t.responseCount || 0), 0);
  }

  getTotalQuestions(): number {
    return this.templates.reduce((s, t) => s + (t.questionCount || 0), 0);
  }

  // ── Filters ───────────────────────────────────────────────

  setFilter(f: FilterType): void {
    this.activeFilter = f;
    this.cdr.detectChanges();
  }

  onSearchInput(val: string): void {
    this.searchQuery = val;
    this.searchSubject.next(val);
  }

  clearSearch(): void {
    this.searchQuery = "";
    this.cdr.detectChanges();
  }

  clearFilters(): void {
    this.searchQuery = "";
    this.activeFilter = "all";
    this.sortField = "createdAt";
    this.sortOrder = "desc";
    this.cdr.detectChanges();
  }

  get hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeFilter !== "all";
  }

  // ── Sort ──────────────────────────────────────────────────

  onSortChange(field: SortField): void {
    this.sortField = field;
    this.cdr.detectChanges();
  }

  toggleSortOrder(): void {
    this.sortOrder = this.sortOrder === "desc" ? "asc" : "desc";
    this.cdr.detectChanges();
  }

  // ── Navigation ────────────────────────────────────────────

  goToDashboard(): void {
    this.router.navigate(["/admin"]);
  }

  createNew(): void {
    this.router.navigate(["/admin/surveys/new"]);
  }

  editTemplate(id: string): void {
    this.router.navigate(["/admin/surveys/edit", id]);
  }

  viewResponses(id: string): void {
    this.router.navigate(["/admin/surveys/responses", id]);
  }

  viewAnalytics(id: string): void {
    this.router.navigate(["/admin/surveys/analytics", id]);
  }

  // ── Actions ───────────────────────────────────────────────

  duplicateTemplate(id: string): void {
    this.adminService.duplicateTemplate(id).subscribe({
      next: () => {
        this.notify("پرسشنامه با موفقیت کپی شد", "success");
        this.loadTemplates();
      },
      error: (err) => this.notify(err.error?.message || "خطا در کپی", "error"),
    });
  }

  toggleActive(t: any): void {
    this.adminService
      .updateTemplate(t._id, { isActive: !t.isActive })
      .subscribe({
        next: () => {
          this.notify(
            t.isActive ? "پرسشنامه غیرفعال شد" : "پرسشنامه فعال شد",
            "success",
          );
          this.loadTemplates();
        },
        error: () => this.notify("خطا در تغییر وضعیت", "error"),
      });
  }

  copyLink(slug: string): void {
    navigator.clipboard.writeText(`${window.location.origin}/survey/${slug}`);
    this.notify("لینک کپی شد", "success");
  }

  // ── Delete ────────────────────────────────────────────────

  openDeleteConfirm(id: string, title: string): void {
    this.deleteConfirmId = id;
    this.deleteConfirmTitle = title;
  }

  cancelDelete(): void {
    this.deleteConfirmId = null;
    this.deleteConfirmTitle = "";
  }

  confirmDelete(): void {
    if (!this.deleteConfirmId) return;
    this.adminService.deleteTemplate(this.deleteConfirmId).subscribe({
      next: () => {
        this.notify("پرسشنامه حذف شد", "success");
        this.cancelDelete();
        this.loadTemplates();
      },
      error: (err) => {
        this.notify(err.error?.message || "خطا در حذف", "error");
        this.cancelDelete();
      },
    });
  }

  // ── Helpers ───────────────────────────────────────────────

  getStatusLabel(t: any): string {
    if (!t.isActive) return "غیرفعال";
    const now = new Date();
    if (t.startDate && now < new Date(t.startDate)) return "شروع نشده";
    if (t.endDate && now > new Date(t.endDate)) return "پایان یافته";
    return "فعال";
  }

  // ── مشکل اینجا بود — برمی‌گرداند اسم کلاس بدون 'status-' ──
  getStatusClass(t: any): string {
    const label = this.getStatusLabel(t);
    const map: Record<string, string> = {
      فعال: "active",
      غیرفعال: "inactive",
      "شروع نشده": "upcoming",
      "پایان یافته": "ended",
    };
    return map[label] || "inactive";
  }

  formatDate(d: string): string {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("fa-IR");
  }

  trackById(_: number, item: any): string {
    return item._id;
  }

  // ── Toast ─────────────────────────────────────────────────

  notify(message: string, type: NotifType): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastMessage = message;
    this.toastType = type;
    this.showToast = true;
    this.cdr.detectChanges();
    this.toastTimeout = setTimeout(() => {
      this.showToast = false;
      this.cdr.detectChanges();
    }, 3000);
  }

  dismissToast(): void {
    this.showToast = false;
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.cdr.detectChanges();
  }
  getSurveyUrl(slug: string): string {
    return `${window.location.origin}/survey/${slug}`;
  }
}
