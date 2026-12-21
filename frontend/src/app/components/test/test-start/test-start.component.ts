// test-start.component.ts
import { Component, OnInit, OnDestroy } from "@angular/core";
import { Router, ActivatedRoute } from "@angular/router";
import { Subject } from "rxjs";
import { takeUntil } from "rxjs/operators";
import { MatSnackBar } from "@angular/material/snack-bar";
import { TestService } from "../../../services/test.service";
import { AuthService } from "../../../services/auth.service";
import { ExamSessionService } from "../../../services/exam-session.service";
import { Test, Dataset, DatasetFile } from "../../../models/test.model";
import {
  trigger,
  transition,
  style,
  animate,
  query,
  stagger,
} from "@angular/animations";

@Component({
  selector: "app-test-start",
  templateUrl: "./test-start.component.html",
  styleUrls: ["./test-start.component.scss"],
  animations: [
    trigger("fadeUp", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateY(40px)" }),
        animate(
          "600ms cubic-bezier(0.35, 0, 0.25, 1)",
          style({ opacity: 1, transform: "translateY(0)" })
        ),
      ]),
    ]),
    trigger("fadeIn", [
      transition(":enter", [
        style({ opacity: 0 }),
        animate("400ms ease-out", style({ opacity: 1 })),
      ]),
    ]),
    trigger("slideRight", [
      transition(":enter", [
        style({ opacity: 0, transform: "translateX(-30px)" }),
        animate(
          "500ms cubic-bezier(0.35, 0, 0.25, 1)",
          style({ opacity: 1, transform: "translateX(0)" })
        ),
      ]),
    ]),
    trigger("staggerItems", [
      transition(":enter", [
        query(
          ".anim-item",
          [
            style({ opacity: 0, transform: "translateY(25px)" }),
            stagger(80, [
              animate(
                "500ms cubic-bezier(0.35, 0, 0.25, 1)",
                style({ opacity: 1, transform: "translateY(0)" })
              ),
            ]),
          ],
          { optional: true }
        ),
      ]),
    ]),
    trigger("scaleIn", [
      transition(":enter", [
        style({ opacity: 0, transform: "scale(0.8)" }),
        animate(
          "400ms cubic-bezier(0.35, 0, 0.25, 1)",
          style({ opacity: 1, transform: "scale(1)" })
        ),
      ]),
    ]),
  ],
})
export class TestStartComponent implements OnInit, OnDestroy {
  test: Test | null = null;
  isLoading = true;
  isStarting = false;
  participant: any = null;
  testStatus: "upcoming" | "ongoing" | "finished" | null = null;

  datasets: Dataset[] = [];
  selectedDatasetId: string = "";
  isDatasetsLoading = false;

  assignedDatasetId: string = "";
  assignedDatasetTitle: string = "";

  delayMinutes: number = 0;
  actualStartTime: string = "";
  testGroupName: string = "";
  testGroupOrganization: string = "";


  pendingTestCode: string = "";

  testRequiresCode: boolean = false;

  // ── Files ─────────────────────────────────────────────
  datasetFiles: DatasetFile[] = [];
  isLoadingFiles = false;
  downloadingFileId: string | null = null;

  readonly instructions = [
    {
      icon: "timer_off",
      text: "پس از شروع آزمون، زمان شروع می‌شود و قابل توقف نیست",
      color: "#ef4444",
      bg: "#fef2f2",
    },
    {
      icon: "check_circle_outline",
      text: "هر سوال تستی فقط یک گزینه صحیح دارد",
      color: "#10b981",
      bg: "#ecfdf5",
    },
    {
      icon: "swap_horiz",
      text: "می‌توانید بین سوالات جابه‌جا شوید",
      color: "#3b82f6",
      bg: "#eff6ff",
    },
    {
      icon: "save",
      text: "پس از پاسخ دادن به تمام سوالات، آزمون را ثبت کنید",
      color: "#8b5cf6",
      bg: "#f5f3ff",
    },
    {
      icon: "alarm",
      text: "در صورت اتمام زمان، آزمون به صورت خودکار ثبت می‌شود",
      color: "#f59e0b",
      bg: "#fffbeb",
    },
    {
      icon: "refresh",
      text: "در صورت خروج از آزمون، تا زمانی که وقت تمام نشده می‌توانید مجدداً وارد شوید. پاسخ‌های ثبت‌شده حفظ می‌شود",
      color: "#06b6d4",
      bg: "#ecfeff",
    },
  ];

  private destroy$ = new Subject<void>();

  constructor(
    private testService: TestService,
    private authService: AuthService,
    private examSession: ExamSessionService,
    private router: Router,
    private route: ActivatedRoute,
    private snackBar: MatSnackBar
  ) {}

  ngOnInit(): void {
    if (
      !this.authService.isAuthenticated() ||
      !this.authService.isParticipant()
    ) {
      this.router.navigate(["/login"]);
      return;
    }

    this.participant = this.authService.getUser();


    const storedCode = localStorage.getItem("pendingTestCode");
    if (storedCode) {
      this.pendingTestCode = storedCode.trim().toUpperCase();
    }

    const testId = this.route.snapshot.paramMap.get("id");
    if (testId) {
      this.loadTest(testId);
    } else {
      this.router.navigate(["/participant/dashboard"]);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Load test data
  // ══════════════════════════════════════════════════════

  private loadTest(testId: string): void {
    this.isLoading = true;

    this.testService
      .getPublicTest(testId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          if (!response?.success || !response.test) {
            this.router.navigate(["/participant/dashboard"]);
            return;
          }

          this.test = response.test;
          const testAny = response.test as any;

          // ── Check if this test requires a code ────────
          const requiredCode: string | null = testAny.testCode ?? null;
          this.testRequiresCode = !!requiredCode;

          // ── Validate the pending code if test requires one ──
          if (this.testRequiresCode) {
            if (!this.pendingTestCode) {
              // No code provided at all — redirect back with message
              this.snackBar.open(
                "این آزمون نیاز به کد ورود دارد. لطفاً از داشبورد کد آزمون را وارد کنید.",
                "بستن",
                { duration: 5000 }
              );
              localStorage.removeItem("pendingTestCode");
              this.router.navigate(["/participant/dashboard"]);
              return;
            }

            // Compare codes (both already uppercase)
            const normalizedRequired = requiredCode!.trim().toUpperCase();
            const normalizedProvided = this.pendingTestCode.trim().toUpperCase();

            if (normalizedProvided !== normalizedRequired) {
              // Wrong code — redirect back with message
              this.snackBar.open(
                "کد آزمون اشتباه است. لطفاً دوباره از داشبورد وارد شوید.",
                "بستن",
                { duration: 5000 }
              );
              localStorage.removeItem("pendingTestCode");
              this.router.navigate(["/participant/dashboard"]);
              return;
            }

            // ✅ Code is correct — keep it in localStorage so
            // the /take component can also read and use it
          }

          // ── Compute status ───────────────────────────
          this.testStatus = this.computeStatus(response.test);

          if (this.testStatus === "finished") {
            localStorage.removeItem("pendingTestCode");
            this.router.navigate(["/participant/dashboard"]);
            return;
          }

          // ── Extract metadata ─────────────────────────
          this.delayMinutes = testAny.delayMinutes ?? 0;
          this.actualStartTime = testAny.actualStartTime ?? "";

          this.extractGroupInfo(testAny.testGroupId);

          this.assignedDatasetId = this.extractId(testAny.assignedDatasetId);
          this.assignedDatasetTitle = testAny.assignedDatasetTitle || "";

          if (this.assignedDatasetId) {
            this.selectedDatasetId = this.assignedDatasetId;
            this.loadDatasetFiles(this.assignedDatasetId);
          }

          if (!this.assignedDatasetId && this.test.testBankId) {
            const bankId = this.extractId(this.test.testBankId);
            if (bankId) {
              this.loadDatasets(bankId);
            }
          }

          // ── Check if already completed ────────────────
          this.testService.hasTakenTest(testId).subscribe({
            next: ({ hasTaken, resumeAllowed }) => {
              if (hasTaken && !resumeAllowed) {
                this.snackBar.open(
                  "شما قبلاً در این آزمون شرکت کرده‌اید.",
                  "بستن",
                  { duration: 5000 }
                );
                localStorage.removeItem("pendingTestCode");
                this.router.navigate(["/participant/dashboard"]);
                return;
              }
              this.isLoading = false;
            },
            error: () => {
              this.isLoading = false;
            },
          });
        },
        error: (err) => {
          if (err?.status === 401) {
            this.authService.logout();
            this.router.navigate(["/login"]);
          } else {
            this.router.navigate(["/participant/dashboard"]);
          }
          this.isLoading = false;
        },
      });
  }

  // ══════════════════════════════════════════════════════
  // Group + Dataset helpers
  // ══════════════════════════════════════════════════════

  private extractGroupInfo(testGroupId: any): void {
    if (!testGroupId) {
      this.testGroupName = "";
      this.testGroupOrganization = "";
      return;
    }
    if (typeof testGroupId === "object") {
      this.testGroupName = testGroupId.name ?? "";
      this.testGroupOrganization = testGroupId.organization ?? "";
    } else {
      this.testGroupName = "";
      this.testGroupOrganization = "";
    }
  }

  private loadDatasets(testBankId: string): void {
    this.isDatasetsLoading = true;
    this.testService.getDatasets(testBankId).subscribe({
      next: ({ success, datasets }) => {
        this.datasets = success ? datasets : [];
        this.isDatasetsLoading = false;

        if (this.datasets.length === 1 && !this.selectedDatasetId) {
          this.selectedDatasetId = this.datasets[0]._id!;
          this.loadDatasetFiles(this.selectedDatasetId);
        }
      },
      error: () => {
        this.datasets = [];
        this.isDatasetsLoading = false;
      },
    });
  }

  private loadDatasetFiles(datasetId: string): void {
    if (!this.test?.testBankId) return;

    const testBankId = this.extractId(this.test.testBankId);
    if (!testBankId || !datasetId) return;

    this.isLoadingFiles = true;
    this.testService
      .getDatasetFiles(testBankId, datasetId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          this.datasetFiles = response.success ? response.files : [];
          this.isLoadingFiles = false;
        },
        error: () => {
          this.datasetFiles = [];
          this.isLoadingFiles = false;
        },
      });
  }

  // ══════════════════════════════════════════════════════
  // Getters
  // ══════════════════════════════════════════════════════

  get hasAssignedDataset(): boolean {
    return !!this.assignedDatasetId;
  }

  get hasSelectableDatasets(): boolean {
    return !this.hasAssignedDataset && this.datasets.length > 0;
  }

  get selectedDataset(): Dataset | null {
    if (!this.selectedDatasetId) return null;
    return this.datasets.find((d) => d._id === this.selectedDatasetId) || null;
  }

  get canStartTest(): boolean {
    if (this.testStatus !== "ongoing") return false;
    if (this.hasAssignedDataset) return true;
    if (this.hasSelectableDatasets && !this.selectedDatasetId) return false;
    return true;
  }

  get resolvedDatasetId(): string {
    return this.assignedDatasetId || this.selectedDatasetId || "";
  }

  get hasDelay(): boolean {
    return this.delayMinutes > 0;
  }

  get hasTestGroup(): boolean {
    return !!this.testGroupName;
  }

  get formattedActualStartTime(): string {
    if (!this.actualStartTime) return "";
    return this.formatTime(this.actualStartTime);
  }

  get hasDatasetFiles(): boolean {
    return this.datasetFiles.length > 0;
  }

  get totalQuestions(): number {
    return this.test?.questions?.length ?? 0;
  }

  get testQuestionCount(): number {
    return (
      this.test?.questions?.filter((q) => q.questionType === "test").length ?? 0
    );
  }

  get descriptiveQuestionCount(): number {
    return (
      this.test?.questions?.filter((q) => q.questionType === "descriptive")
        .length ?? 0
    );
  }

  get numericalQuestionCount(): number {
    return (
      this.test?.questions?.filter(
        (q) => (q.questionType as string) === "numerical"
      ).length ?? 0
    );
  }

  get participantInitial(): string {
    return (this.participant as any)?.fullName?.charAt(0) ?? "؟";
  }

  get statusLabel(): string {
    switch (this.testStatus) {
      case "upcoming": return "هنوز شروع نشده";
      case "ongoing":  return "در حال برگزاری";
      case "finished": return "پایان یافته";
      default:         return "";
    }
  }

  get statusColor(): string {
    switch (this.testStatus) {
      case "upcoming": return "#f59e0b";
      case "ongoing":  return "#10b981";
      case "finished": return "#ef4444";
      default:         return "#6b7280";
    }
  }

  // ══════════════════════════════════════════════════════
  // Dataset selection
  // ══════════════════════════════════════════════════════

  selectDataset(datasetId: string): void {
    if (!this.hasAssignedDataset) {
      this.selectedDatasetId = datasetId;
      this.loadDatasetFiles(datasetId);
    }
  }

  // ══════════════════════════════════════════════════════
  // Compute status using server-synced time
  // ══════════════════════════════════════════════════════

computeStatus(test: Test): "upcoming" | "ongoing" | "finished" {
  const now     = this.examSession.getServerNow();
  const testAny = test as any;
  const startStr = testAny.actualStartTime || test.startTime;
  if (!startStr) return "upcoming";

  const start    = new Date(startStr);
  const duration = test.duration ?? 0;  
  const end      = new Date(start.getTime() + duration * 60_000);

  if (now < start) return "upcoming";
  if (now <= end)  return "ongoing";
  return "finished";
}


formatDate(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fa-IR");
}

formatTime(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("fa-IR", {
    hour:   "2-digit",
    minute: "2-digit",
  });
}
  // ══════════════════════════════════════════════════════
  // START TEST — main action
  // ══════════════════════════════════════════════════════

  startTest(): void {
    if (!this.test || this.isStarting) return;

    if (!this.authService.isAuthenticated()) {
      this.authService.logout();
      this.router.navigate(["/login"]);
      return;
    }

    const currentStatus = this.computeStatus(this.test);
    if (currentStatus !== "ongoing") {
      this.snackBar.open(
        currentStatus === "upcoming"
          ? "این آزمون هنوز شروع نشده است."
          : "این آزمون به پایان رسیده است.",
        "بستن",
        { duration: 4000 }
      );
      return;
    }

    if (this.hasSelectableDatasets && !this.selectedDatasetId) {
      this.snackBar.open("لطفاً یک دیتاست انتخاب کنید", "بستن", {
        duration: 3000,
      });
      return;
    }

    // ── Double-check code before starting ────────────────
    const testAny = this.test as any;
    const requiredCode: string | null = testAny.testCode ?? null;

    if (requiredCode) {
      const normalizedRequired = requiredCode.trim().toUpperCase();
      const normalizedProvided  = this.pendingTestCode.trim().toUpperCase();

      if (!normalizedProvided || normalizedProvided !== normalizedRequired) {
        this.snackBar.open(
          "کد آزمون معتبر نیست. لطفاً از داشبورد دوباره وارد شوید.",
          "بستن",
          { duration: 5000 }
        );
        localStorage.removeItem("pendingTestCode");
        this.router.navigate(["/participant/dashboard"]);
        return;
      }
    }

    this.testService.hasTakenTest(this.test._id!).subscribe({
      next: ({ hasTaken, resumeAllowed }) => {
        if (hasTaken && !resumeAllowed) {
          this.snackBar.open(
            "شما قبلاً در این آزمون شرکت کرده‌اید.",
            "بستن",
            { duration: 5000 }
          );
          localStorage.removeItem("pendingTestCode");
          this.router.navigate(["/participant/dashboard"]);
          return;
        }
        this.proceedToTest();
      },
      error: () => {
        this.proceedToTest();
      },
    });
  }

  private proceedToTest(): void {
    // Check for existing active session for this test
    const existingToken  = localStorage.getItem("examSessionToken");
    const existingTestId = localStorage.getItem("examTestId");

    this.isStarting = true;

    // ── Store dataset ID for the take component ───────────
    const finalDatasetId = this.resolvedDatasetId;
    if (finalDatasetId) {
      localStorage.setItem("selectedDatasetId", finalDatasetId);
    } else {
      localStorage.removeItem("selectedDatasetId");
    }


    setTimeout(() => {
      this.router.navigate(["/test", this.test!._id, "take"]);
    }, 600);
  }

  // ══════════════════════════════════════════════════════
  // Navigation
  // ══════════════════════════════════════════════════════

  goBack(): void {
    localStorage.removeItem("pendingTestCode");
    this.router.navigate(["/participant/dashboard"]);
  }

  // ══════════════════════════════════════════════════════
  // Format helpers
  // ══════════════════════════════════════════════════════


  // ══════════════════════════════════════════════════════
  // File helpers
  // ══════════════════════════════════════════════════════

  downloadFile(file: DatasetFile): void {
    if (this.downloadingFileId) return;

    if (!this.test?.testBankId) {
      this.snackBar.open("اطلاعات بانک سوال یافت نشد", "بستن", {
        duration: 3000,
      });
      return;
    }

    const testBankId = this.extractId(this.test.testBankId);
    const datasetId  = this.resolvedDatasetId;

    if (!testBankId || !datasetId || !file._id) {
      this.snackBar.open("اطلاعات ناقص است", "بستن", { duration: 3000 });
      return;
    }

    this.downloadingFileId = file._id;

    this.testService
      .downloadDatasetFile(testBankId, datasetId, file._id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (blob: Blob) => {
          this.downloadingFileId = null;
          this.saveBlobAsFile(blob, file.originalName);
          this.snackBar.open("فایل با موفقیت دانلود شد", "بستن", {
            duration: 3000,
          });
        },
        error: (err) => {
          this.downloadingFileId = null;
          const msg = err?.error?.message || "خطا در دانلود فایل";
          this.snackBar.open(msg, "بستن", { duration: 4000 });
        },
      });
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return "0 B";
    const k     = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i     = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  getFileIcon(mimeType: string): string {
    if (mimeType.startsWith("image/"))                                  return "image";
    if (mimeType === "application/pdf")                                 return "picture_as_pdf";
    if (mimeType.includes("spreadsheet") || mimeType.includes("excel")) return "table_chart";
    if (mimeType.includes("document")    || mimeType.includes("word"))  return "description";
    if (mimeType.startsWith("video/"))                                  return "videocam";
    if (mimeType.startsWith("audio/"))                                  return "audiotrack";
    if (mimeType.includes("zip") || mimeType.includes("rar") ||
        mimeType.includes("archive"))                                   return "folder_zip";
    return "attach_file";
  }

  private saveBlobAsFile(blob: Blob, fileName: string): void {
    const url  = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href     = url;
    link.download = fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }

  private extractId(value: any): string {
    if (!value)                               return "";
    if (typeof value === "string")            return value;
    if (typeof value === "object" && value._id) return String(value._id);
    return "";
  }
}