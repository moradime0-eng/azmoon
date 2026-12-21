import { Component, OnInit, OnDestroy } from "@angular/core";
import {
  FormBuilder,
  FormGroup,
  FormArray,
  FormControl,
  Validators,
} from "@angular/forms";
import { Router, ActivatedRoute } from "@angular/router";
import { MatDialog } from "@angular/material/dialog";
import { MatSnackBar } from "@angular/material/snack-bar";
import { Subject } from "rxjs";
import { takeUntil } from "rxjs/operators";
import { TestGroupDialogComponent } from "../../../dialog/test-group-dialog.component";
import { TestService } from "../../../services/test.service";
import { PaginationMeta } from "../../../services/api.service";
import { ExcelTemplateService } from "../../../services/excel-template.service";
import {
  TestBank,
  Dataset,
  TestGroup,
  ConfirmDialogData,
} from "../../../models/test.model";
import { ConfirmDialogComponent } from "../../shared/confirm-dialog/confirm-dialog.component";
import { QuestionDialogComponent } from "../dialogs/question-dialog/question-dialog.component";
import { ParticipantDialogComponent } from "../dialogs/participant-dialog/participant-dialog.component";
import { faIR } from "date-fns/locale";
import { provideDateFnsAdapter } from "ngx-material-date-fns-adapter";
import { MAT_DATE_LOCALE } from "@angular/material/core";

export type QuestionType = "test" | "descriptive" | "numerical";
export type NotificationType = "success" | "error" | "warning" | "info";

export interface ParticipantRow {
  control: FormGroup;
  realIndex: number;
}

@Component({
  selector: "app-test-definition",
  templateUrl: "./test-definition.component.html",
  styleUrls: ["./test-definition.component.scss"],
  providers: [
    provideDateFnsAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: faIR },
  ],
})
export class TestDefinitionComponent implements OnInit, OnDestroy {
  testForm!: FormGroup;
  isEditMode = false;
  testId: string | null = null;
  isLoading = false;
  activeTab = 0;

  readonly stepLabels = [
    { label: "اطلاعات پایه", sub: (c: any) => "مشخصات اصلی" },
    { label: "سوالات", sub: (c: any) => `${c.questions?.length || 0} سوال` },
    {
      label: "شرکت‌کنندگان",
      sub: (c: any) => `${c.participants?.length || 0} نفر`,
    },
  ];

  testBanks: TestBank[] = [];
  testBankPage = 1;
  testBankLimit = 50;
  testBankPagination: PaginationMeta | null = null;
  isTestBanksLoading = false;

  testGroups: TestGroup[] = [];
  isTestGroupsLoading = false;
  deletingGroupId: string | null = null;

  availableDatasets: Dataset[] = [];
  isDatasetsLoading = false;

  participantsDataSource: ParticipantRow[] = [];
  filteredParticipantItems: ParticipantRow[] = [];
  participantSearch = "";
  participantPage = 1;
  participantPageSize = 10;
  readonly participantSizes = [5, 10, 20, 50];

  questionsDataSource: any[] = [];
  questionPage = 1;
  questionPageSize = 10;
  readonly questionSizes = [5, 10, 20, 50];

  importQuestionsPagination: PaginationMeta | null = null;
  importParticipantsPagination: PaginationMeta | null = null;

  selectedParticipantIndices: Set<number> = new Set();
  bulkDatasetId = "";

  showDatasetPicker = false;
  pickerTargetIndex = -1;
  pickerDatasetId = "";

  readonly PERSIAN_LETTERS = ["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"];
  readonly participantColumns = [
    "index",
    "fullName",
    "phoneNumber",
    "nationalCode",
    "actions",
  ];

  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private testService: TestService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private excelTemplateService: ExcelTemplateService,
  ) {}

  ngOnInit(): void {
    this.testForm = this.buildForm();
    this.bindSelfRegistrationBehavior();
    this.bindTestGroupBehavior();
    this.loadTestBanks();
    this.loadTestGroups();

    this.testId = this.route.snapshot.paramMap.get("id");
    if (this.testId) {
      this.isEditMode = true;
      this.loadTest(this.testId);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    document.body.style.overflow = "";
  }

  private buildForm(): FormGroup {
    return this.fb.group({
      title: ["", [Validators.required, Validators.minLength(3)]],
      description: ["", Validators.required],
      publicDescription: ["", Validators.required],
      organization: [""],
      testCode: [""],
      testBankId: [""],
      testGroupId: [null],
      delayMinutes: [0, [Validators.min(0), Validators.max(120)]],
      startTime: ["", Validators.required],
      testDate: ["", Validators.required],
      duration: ["", [Validators.required, Validators.min(1)]],
      questions: this.fb.array([]),
      participants: this.fb.array([]),
      isPublic: [false],
      allowSelfRegistration: [false],
      maxCapacity: [null],
      registrationStartDate: [null],
      registrationEndDate: [null],
      category: ["عمومی"],
    });
  }

  private bindSelfRegistrationBehavior(): void {
    this.testForm
      .get("allowSelfRegistration")
      ?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe((enabled: boolean) => {
        if (enabled) {
          this.testForm.patchValue({ isPublic: true }, { emitEvent: false });
        }
      });
  }

  private bindTestGroupBehavior(): void {
    this.testForm
      .get("testGroupId")
      ?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe((groupId: string | null) => {
        this.onTestGroupChange(groupId);
      });
  }

  buildQuestionGroup(question?: any): FormGroup {
    const type = (question?.questionType ?? "test") as QuestionType;

    let correctAnswer = question?.correctAnswer ?? null;
    if (
      correctAnswer !== null &&
      correctAnswer !== undefined &&
      correctAnswer !== ""
    ) {
      const parsed = parseFloat(String(correctAnswer));
      correctAnswer = isNaN(parsed) ? null : parsed;
    } else {
      correctAnswer = null;
    }

    let numericalTolerance = question?.numericalTolerance ?? 0;
    if (numericalTolerance !== null && numericalTolerance !== undefined) {
      const parsed = parseFloat(String(numericalTolerance));
      numericalTolerance = isNaN(parsed) ? 0 : parsed;
    } else {
      numericalTolerance = 0;
    }

    return this.fb.group({
      _id: [question?._id ?? ""],
      questionText: [question?.questionText ?? "", Validators.required],
      questionType: [type],
      options: this.fb.array(this.buildOptions(question, type)),
      weight: [question?.weight ?? 1, [Validators.required, Validators.min(0)]],
      order: [question?.order ?? this.questions.length],
      answerGuide: [question?.answerGuide ?? ""],
      unit: [question?.unit ?? ""],
      correctAnswer: [correctAnswer],
      numericalTolerance: [numericalTolerance],
    });
  }

  private buildOptions(question: any, type: QuestionType): FormGroup[] {
    if (type === "descriptive" || type === "numerical") return [];
    if (question?.options?.length) {
      return question.options.map((opt: any) => this.buildOptionGroup(opt));
    }
    return Array.from({ length: 4 }, () => this.buildOptionGroup());
  }

  buildOptionGroup(option?: any): FormGroup {
    return this.fb.group({
      text: [option?.text ?? "", Validators.required],
      isCorrect: [option?.isCorrect ?? false],
    });
  }

  buildParticipantGroup(participant?: any): FormGroup {
    return this.fb.group({
      _id: [participant?._id ?? ""],
      fullName: [participant?.fullName ?? "", Validators.required],
      phoneNumber: [
        participant?.phoneNumber ?? "",
        [Validators.required, Validators.pattern(/^09\d{9}$/)],
      ],
      nationalCode: [
        participant?.nationalCode ?? "",
        [Validators.required, Validators.pattern(/^\d{10}$/)],
      ],
      datasetId: [this.extractId(participant?.datasetId) || ""],
    });
  }

  get questions(): FormArray {
    return this.testForm.get("questions") as FormArray;
  }

  get participants(): FormArray {
    return this.testForm.get("participants") as FormArray;
  }

  get isSelfRegistrationEnabled(): boolean {
    return this.testForm.get("allowSelfRegistration")?.value === true;
  }

  get hasDatasets(): boolean {
    return this.availableDatasets.length > 0;
  }

  get selectedCount(): number {
    return this.selectedParticipantIndices.size;
  }

  get isAllOnPageSelected(): boolean {
    if (this.participantsDataSource.length === 0) return false;
    return this.participantsDataSource.every((_: ParticipantRow, i: number) =>
      this.selectedParticipantIndices.has(this.getParticipantRealIndex(i)),
    );
  }

  get assignedCount(): number {
    return this.participants.controls.filter((c) => !!c.get("datasetId")?.value)
      .length;
  }

  get participantTotalPages(): number {
    return (
      Math.ceil(this.filteredParticipantItems.length / this.participantPageSize) ||
      1
    );
  }

  get questionTotalPages(): number {
    return Math.ceil(this.questions.length / this.questionPageSize) || 1;
  }

  get participantPageNumbers(): number[] {
    return this.buildPageNumbers(
      this.participantPage,
      this.participantTotalPages,
    );
  }

  get questionPageNumbers(): number[] {
    return this.buildPageNumbers(this.questionPage, this.questionTotalPages);
  }

  get selectedTestGroupId(): string | null {
    return this.testForm.get("testGroupId")?.value || null;
  }

  get selectedTestGroupLabel(): string {
    if (!this.selectedTestGroupId) return "";
    return this.getTestGroupName(this.selectedTestGroupId);
  }

  private loadTestGroups(): void {
    this.isTestGroupsLoading = true;
    this.testService
      .getTestGroups({ page: 1, limit: 100, isActive: true })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          if (res?.success) {
            this.testGroups = Array.isArray(res.testGroups)
              ? res.testGroups
              : [];
          } else {
            this.testGroups = [];
          }

          if (this.selectedTestGroupId) {
            this.onTestGroupChange(this.selectedTestGroupId);
          }

          this.isTestGroupsLoading = false;
        },
        error: () => {
          this.testGroups = [];
          this.isTestGroupsLoading = false;
        },
      });
  }

  getTestGroupName(groupId: string | null): string {
    if (!groupId) return "—";
    const group = this.testGroups.find(
      (g) => String(g._id) === String(groupId),
    );
    return group ? `${group.name} (${group.organization})` : "—";
  }

  onTestGroupChange(groupId: string | null): void {
    const selectedId = this.extractId(groupId);

    if (!selectedId) {
      this.testForm.patchValue({ organization: "" }, { emitEvent: false });
      return;
    }

    const group = this.testGroups.find(
      (g) => String(g._id) === String(selectedId),
    );

    if (group) {
      this.testForm.patchValue(
        { organization: group.organization || "" },
        { emitEvent: false },
      );
    }
  }

  openDeleteTestGroupDialog(group: TestGroup): void {
    if (!group?._id) return;

    const groupName = group.name || "این گروه";
    const testCount = Array.isArray((group as any).testIds) ? (group as any).testIds.length : 0;

    const data: ConfirmDialogData = {
      title: "حذف گروه آزمون",
      message:
        testCount > 0
          ? `گروه «${groupName}» همراه با ${testCount} آزمون به آن متصل است. با حذف این گروه، آزمون‌ها از گروه خارج می‌شوند (حذف نمی‌شوند). آیا مطمئن هستید؟`
          : `آیا از حذف گروه «${groupName}» مطمئن هستید؟`,
      confirmText: "حذف",
      cancelText: "انصراف",
      type: "danger",
    };

    const ref = this.dialog.open(ConfirmDialogComponent, {
      width: "420px",
      maxWidth: "95vw",
      data,
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((confirmed: boolean) => {
        if (confirmed) this.confirmDeleteTestGroup(group);
      });
  }

  private confirmDeleteTestGroup(group: TestGroup): void {
    const groupId = group._id;
    if (!groupId) return;

    this.deletingGroupId = groupId;

    this.testService
      .deleteTestGroup(groupId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          this.deletingGroupId = null;

          if (response?.success) {
            this.testGroups = this.testGroups.filter(
              (g) => String(g._id) !== String(groupId),
            );

            if (this.selectedTestGroupId === String(groupId)) {
              this.testForm.patchValue(
                {
                  testGroupId: null,
                  organization: "",
                },
                { emitEvent: false },
              );
            }

            this.notify(`گروه «${group.name}» با موفقیت حذف شد`, "success");
          }
        },
        error: (err: any) => {
          this.deletingGroupId = null;
          const msg = err?.error?.message || "خطا در حذف گروه آزمون";
          this.notify(msg, "error");
        },
      });
  }

  private loadDatasetsForTestBank(testBankId: string): void {
    if (!testBankId) {
      this.availableDatasets = [];
      return;
    }

    this.isDatasetsLoading = true;
    this.testService
      .getDatasets(testBankId, { page: 1, limit: 100 })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          if (res?.success) {
            this.availableDatasets = Array.isArray(res.datasets)
              ? res.datasets
              : [];

            const validIds = new Set(
              this.availableDatasets.map((d: Dataset) => String(d._id)),
            );

            this.participants.controls.forEach((control) => {
              const current = this.extractId(control.get("datasetId")?.value);
              if (current && !validIds.has(current)) {
                control.patchValue({ datasetId: "" }, { emitEvent: false });
              }
            });

            this.refreshParticipantsTable();
          }

          this.isDatasetsLoading = false;
        },
        error: () => {
          this.availableDatasets = [];
          this.isDatasetsLoading = false;
        },
      });
  }

  getDatasetTitle(datasetId: string): string {
    if (!datasetId) return "—";
    const ds = this.availableDatasets.find(
      (d: Dataset) => String(d._id) === String(datasetId),
    );
    return ds?.title ?? "—";
  }

  assignDatasetToParticipant(displayIndex: number, datasetId: string): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    this.participants.at(realIndex).patchValue({ datasetId: datasetId || "" });
    this.refreshParticipantsTable();
  }

  clearParticipantDataset(displayIndex: number): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    this.participants.at(realIndex).patchValue({ datasetId: "" });
    this.refreshParticipantsTable();
  }

  openDatasetPicker(displayIndex: number): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    this.pickerTargetIndex = realIndex;
    this.pickerDatasetId =
      this.participants.at(realIndex).get("datasetId")?.value || "";
    this.showDatasetPicker = true;
    document.body.style.overflow = "hidden";
  }

  closeDatasetPicker(): void {
    this.showDatasetPicker = false;
    this.pickerTargetIndex = -1;
    this.pickerDatasetId = "";
    document.body.style.overflow = "";
  }

  confirmDatasetPicker(): void {
    if (this.pickerTargetIndex >= 0) {
      this.participants.at(this.pickerTargetIndex).patchValue({
        datasetId: this.pickerDatasetId || "",
      });
      this.refreshParticipantsTable();
    }
    this.closeDatasetPicker();
  }

  onDatasetPickerChange(displayIndex: number, event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.assignDatasetToParticipant(displayIndex, val);
  }

  assignDatasetToSelected(): void {
    if (!this.bulkDatasetId || this.selectedParticipantIndices.size === 0) {
      this.notify("لطفاً دیتاست و شرکت‌کنندگان را انتخاب کنید", "warning");
      return;
    }

    const count = this.selectedParticipantIndices.size;

    for (const realIndex of this.selectedParticipantIndices) {
      this.participants
        .at(realIndex)
        .patchValue({ datasetId: this.bulkDatasetId });
    }

    this.refreshParticipantsTable();
    this.selectedParticipantIndices.clear();
    this.notify(`دیتاست به ${count} نفر اختصاص یافت`, "success");
  }

  clearSelection(): void {
    this.selectedParticipantIndices.clear();
    this.bulkDatasetId = "";
  }

  toggleParticipantSelection(displayIndex: number): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    if (this.selectedParticipantIndices.has(realIndex)) {
      this.selectedParticipantIndices.delete(realIndex);
    } else {
      this.selectedParticipantIndices.add(realIndex);
    }
  }

  isParticipantSelected(displayIndex: number): boolean {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    return this.selectedParticipantIndices.has(realIndex);
  }

  toggleSelectAll(): void {
    const allOnPage = this.participantsDataSource.map(
      (_: ParticipantRow, i: number) => this.getParticipantRealIndex(i),
    );

    const allSelected = allOnPage.every((idx: number) =>
      this.selectedParticipantIndices.has(idx),
    );

    if (allSelected) {
      allOnPage.forEach((idx: number) =>
        this.selectedParticipantIndices.delete(idx),
      );
    } else {
      allOnPage.forEach((idx: number) =>
        this.selectedParticipantIndices.add(idx),
      );
    }
  }

  private applyParticipantFilter(): void {
    const term = this.normalizeSearch(this.participantSearch);
    const controls = this.participants.controls as FormGroup[];

    if (!term) {
      this.filteredParticipantItems = controls.map((control, realIndex) => ({
        control,
        realIndex,
      }));
    } else {
      const matched: ParticipantRow[] = [];
      for (let realIndex = 0; realIndex < controls.length; realIndex++) {
        const c = controls[realIndex];
        const fullName = this.normalizeSearch(c.get("fullName")?.value);
        const phone = this.normalizeSearch(c.get("phoneNumber")?.value);
        const code = this.normalizeSearch(c.get("nationalCode")?.value);
        if (
          fullName.includes(term) ||
          phone.includes(term) ||
          code.includes(term)
        ) {
          matched.push({ control: c, realIndex });
        }
      }
      this.filteredParticipantItems = matched;
    }

    const totalPages = this.participantTotalPages;
    if (this.participantPage > totalPages) {
      this.participantPage = totalPages;
    }

    this.refreshParticipantsTable();
  }

  onParticipantSearchChange(term: string): void {
    this.participantSearch = term ?? "";
    this.participantPage = 1;
    this.applyParticipantFilter();
  }

  clearParticipantSearch(): void {
    this.participantSearch = "";
    this.participantPage = 1;
    this.applyParticipantFilter();
  }

  private normalizeSearch(value: any): string {
    return String(value ?? "").trim().toLowerCase();
  }

  private refreshParticipantsTable(): void {
    const start = (this.participantPage - 1) * this.participantPageSize;
    this.participantsDataSource = this.filteredParticipantItems.slice(
      start,
      start + this.participantPageSize,
    );
  }

  private refreshQuestionsTable(): void {
    const all = this.questions.controls;
    const start = (this.questionPage - 1) * this.questionPageSize;
    this.questionsDataSource = [
      ...all.slice(start, start + this.questionPageSize),
    ];
  }

  goToParticipantPage(page: number): void {
    if (page < 1 || page > this.participantTotalPages) return;
    this.participantPage = page;
    this.refreshParticipantsTable();
  }

  onParticipantPageSizeChange(size: number): void {
    this.participantPageSize = size;
    this.participantPage = 1;
    this.refreshParticipantsTable();
  }

  goToQuestionPage(page: number): void {
    if (page < 1 || page > this.questionTotalPages) return;
    this.questionPage = page;
    this.refreshQuestionsTable();
  }

  onQuestionPageSizeChange(size: number): void {
    this.questionPageSize = size;
    this.questionPage = 1;
    this.refreshQuestionsTable();
  }

  private buildPageNumbers(current: number, total: number): number[] {
    const pages: number[] = [];
    let start = Math.max(1, current - 2);
    const end = Math.min(total, start + 4);
    if (end - start < 4) start = Math.max(1, end - 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  getQuestionRealIndex(displayIndex: number): number {
    return (this.questionPage - 1) * this.questionPageSize + displayIndex;
  }

  getParticipantRealIndex(displayIndex: number): number {
    const row = this.participantsDataSource[displayIndex];
    if (row) return row.realIndex;
    return (
      (this.participantPage - 1) * this.participantPageSize + displayIndex
    );
  }

  getQuestionControl(qi: number, name: string): FormControl {
    return this.questions.at(qi).get(name) as FormControl;
  }

  getOptions(qi: number): FormArray {
    return this.questions.at(qi).get("options") as FormArray;
  }

  stripHtml(html: string): string {
    if (!html) return "";
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || "").trim();
  }

  getQuestionText(i: number): string {
    const raw = this.questions.at(i)?.get("questionText")?.value ?? "";
    return this.stripHtml(raw);
  }

  getQuestionHtml(i: number): string {
    return this.questions.at(i)?.get("questionText")?.value ?? "";
  }

  isDescriptive(i: number): boolean {
    return this.getQuestionControl(i, "questionType").value === "descriptive";
  }

  isNumerical(i: number): boolean {
    return this.getQuestionControl(i, "questionType").value === "numerical";
  }

  isTest(i: number): boolean {
    return this.getQuestionControl(i, "questionType").value === "test";
  }

  isStepDone(step: number): boolean {
    switch (step) {
      case 0:
        return !!(
          this.testForm.get("title")?.valid &&
          this.testForm.get("description")?.valid &&
          this.testForm.get("publicDescription")?.valid &&
          this.testForm.get("testDate")?.valid &&
          this.testForm.get("startTime")?.valid &&
          this.testForm.get("duration")?.valid
        );
      case 1:
        return this.questions.length > 0;
      case 2:
        return this.participants.length > 0 || this.isSelfRegistrationEnabled;
      default:
        return false;
    }
  }

  private loadTestBanks(): void {
    this.isTestBanksLoading = true;

    this.testService
      .getTestBanks({ page: 1, limit: this.testBankLimit })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          if (res?.success) {
            this.testBanks = Array.isArray(res.testBanks) ? res.testBanks : [];
            this.testBankPagination = res.pagination ?? null;
            if (res.pagination?.totalPages > 1) {
              this.loadRemainingTestBankPages(res.pagination.totalPages);
            }
          }
          this.isTestBanksLoading = false;
        },
        error: () => {
          this.notify("خطا در بارگذاری بانک‌های سوال", "error");
          this.isTestBanksLoading = false;
        },
      });
  }

  private loadRemainingTestBankPages(totalPages: number): void {
    for (let page = 2; page <= totalPages; page++) {
      this.testService
        .getTestBanks({ page, limit: this.testBankLimit })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res: any) => {
            if (res?.success && Array.isArray(res.testBanks)) {
              this.testBanks.push(...res.testBanks);
            }
          },
          error: () => {},
        });
    }
  }

  private loadTest(id: string): void {
    this.isLoading = true;

    this.testService
      .getTest(id, {
        questionPage: 1,
        questionLimit: 1000,
        participantPage: 1,
        participantLimit: 1000,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          if (res?.success) {
            const test = res.test;
            const testAny = test as any;
            const bankId = this.extractId(testAny.testBankId);
            const groupId = this.extractId(testAny.testGroupId);

            this.testForm.patchValue(
              {
                title: test.title,
                description: test.description,
                publicDescription: testAny.publicDescription ?? "",
                organization: test.organization ?? "",
                testCode: testAny.testCode ?? "",
                testBankId: bankId,
                testGroupId: groupId || null,
                delayMinutes: testAny.delayMinutes ?? 0,
                startTime: this.formatTime(test.startTime),
                testDate: this.parseLocalDate(test.testDate),
                duration: test.duration,
                isPublic: testAny.isPublic ?? false,
                allowSelfRegistration: testAny.allowSelfRegistration ?? false,
                maxCapacity: testAny.maxCapacity ?? null,
                registrationStartDate: testAny.registrationStartDate
                  ? this.parseLocalDate(testAny.registrationStartDate)
                  : null,
                registrationEndDate: testAny.registrationEndDate
                  ? this.parseLocalDate(testAny.registrationEndDate)
                  : null,
                category: testAny.category ?? "عمومی",
              },
              { emitEvent: false },
            );

            if (groupId) {
              this.onTestGroupChange(groupId);
            }

            if (bankId) {
              this.loadDatasetsForTestBank(bankId);
            }

            (test.questions ?? []).forEach((q: any) =>
              this.questions.push(this.buildQuestionGroup(q)),
            );

            (test.participants ?? []).forEach((p: any) =>
              this.participants.push(this.buildParticipantGroup(p)),
            );

            this.refreshQuestionsTable();
            this.applyParticipantFilter();
          }
          this.isLoading = false;
        },
        error: () => {
          this.notify("خطا در بارگذاری آزمون", "error");
          this.isLoading = false;
        },
      });
  }

  onTestBankChange(testBankId: string): void {
    while (this.questions.length) this.questions.removeAt(0);

    const bankId = this.extractId(testBankId);

    this.participants.controls.forEach((control) => {
      control.patchValue({ datasetId: "" }, { emitEvent: false });
    });
    this.selectedParticipantIndices.clear();
    this.bulkDatasetId = "";

    if (!bankId) {
      this.questionPage = 1;
      this.availableDatasets = [];
      this.refreshQuestionsTable();
      this.applyParticipantFilter();
      return;
    }

    const bank = this.testBanks.find((b) => b._id === bankId);
    if (!bank) return;

    bank.questions?.forEach((q: any) =>
      this.questions.push(this.buildQuestionGroup(q)),
    );

    this.loadDatasetsForTestBank(bankId);

    this.questionPage = 1;
    this.refreshQuestionsTable();
    this.applyParticipantFilter();

    this.notify(
      `${bank.questions?.length ?? 0} سوال از بانک "${bank.title}" بارگذاری شد`,
      "success",
    );
  }

  addQuestion(): void {
    const ref = this.dialog.open(QuestionDialogComponent, {
      width: "680px",
      maxWidth: "95vw",
      maxHeight: "90vh",
      data: { question: null },
      panelClass: "modern-dialog",
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((result: any) => {
        if (result) {
          this.questions.push(this.buildQuestionGroup(result));
          this.questionPage = this.questionTotalPages;
          this.refreshQuestionsTable();
          this.notify("سوال اضافه شد", "success");
        }
      });
  }

  editQuestion(displayIndex: number): void {
    const realIndex = this.getQuestionRealIndex(displayIndex);

    const ref = this.dialog.open(QuestionDialogComponent, {
      width: "680px",
      maxWidth: "95vw",
      maxHeight: "90vh",
      data: { question: this.questions.at(realIndex).value },
      panelClass: "modern-dialog",
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((result: any) => {
        if (!result) return;

        const q = this.questions.at(realIndex);
        const newType = (result.questionType ?? "test") as QuestionType;
        const opts = q.get("options") as FormArray;

        let correctAnswer = result.correctAnswer ?? null;
        if (
          correctAnswer !== null &&
          correctAnswer !== undefined &&
          correctAnswer !== ""
        ) {
          const parsed = parseFloat(String(correctAnswer));
          correctAnswer = isNaN(parsed) ? null : parsed;
        } else {
          correctAnswer = null;
        }

        let numericalTolerance = result.numericalTolerance ?? 0;
        if (numericalTolerance !== null && numericalTolerance !== undefined) {
          const parsed = parseFloat(String(numericalTolerance));
          numericalTolerance = isNaN(parsed) ? 0 : parsed;
        } else {
          numericalTolerance = 0;
        }

        q.patchValue({
          questionText: result.questionText,
          questionType: newType,
          weight: result.weight,
          order: result.order,
          answerGuide: result.answerGuide ?? "",
          unit: result.unit ?? "",
          correctAnswer: correctAnswer,
          numericalTolerance: numericalTolerance,
        });

        while (opts.length) opts.removeAt(0);

        if (newType === "test") {
          const rawOpts = result.options?.length
            ? result.options
            : Array.from({ length: 4 }, () => ({}));
          rawOpts.forEach((o: any) => opts.push(this.buildOptionGroup(o)));
        }

        this.refreshQuestionsTable();
        this.notify("سوال ویرایش شد", "success");
      });
  }

  deleteQuestion(displayIndex: number): void {
    const realIndex = this.getQuestionRealIndex(displayIndex);
    this.questions.removeAt(realIndex);

    if (
      this.questionPage > 1 &&
      (this.questionPage - 1) * this.questionPageSize >= this.questions.length
    ) {
      this.questionPage--;
    }

    this.refreshQuestionsTable();
    this.notify("سوال حذف شد", "info");
  }

  addParticipant(): void {
    const ref = this.dialog.open(ParticipantDialogComponent, {
      width: "560px",
      maxWidth: "95vw",
      maxHeight: "90vh",
      data: { participant: null },
      panelClass: "participant-dialog-panel",
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((result: any) => {
        if (!result) return;
        if (this.isDuplicateParticipant(result)) {
          this.notify("این شرکت‌کننده قبلاً اضافه شده", "warning");
          return;
        }
        this.participants.push(this.buildParticipantGroup(result));
        this.selectedParticipantIndices.clear();
        this.participantPage = this.participantTotalPages;
        this.applyParticipantFilter();
        this.notify("شرکت‌کننده اضافه شد", "success");
      });
  }

  editParticipant(displayIndex: number): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);

    const ref = this.dialog.open(ParticipantDialogComponent, {
      width: "520px",
      maxWidth: "95vw",
      maxHeight: "90vh",
      data: { participant: this.participants.at(realIndex).value },
      panelClass: "participant-dialog-panel",
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((result: any) => {
        if (!result) return;
        if (this.isDuplicateParticipant(result, realIndex)) {
          this.notify("شرکت‌کننده دیگری با این مشخصات وجود دارد", "warning");
          return;
        }
        const currentDatasetId =
          this.participants.at(realIndex).get("datasetId")?.value || "";
        this.participants.at(realIndex).patchValue({
          fullName: result.fullName,
          phoneNumber: result.phoneNumber,
          nationalCode: result.nationalCode,
          datasetId: currentDatasetId,
        });
        this.refreshParticipantsTable();
        this.notify("شرکت‌کننده ویرایش شد", "success");
      });
  }

  deleteParticipant(displayIndex: number): void {
    const realIndex = this.getParticipantRealIndex(displayIndex);
    this.participants.removeAt(realIndex);
    this.selectedParticipantIndices.clear();

    if (
      this.participantPage > 1 &&
      (this.participantPage - 1) * this.participantPageSize >=
        this.participants.length
    ) {
      this.participantPage--;
    }

    this.applyParticipantFilter();
    this.notify("شرکت‌کننده حذف شد", "info");
  }

  private isDuplicateParticipant(p: any, excludeIdx: number = -1): boolean {
    return this.participants.controls.some((c, i) => {
      if (i === excludeIdx) return false;
      return (
        c.get("phoneNumber")?.value === p.phoneNumber ||
        c.get("nationalCode")?.value === p.nationalCode
      );
    });
  }

  importParticipants(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.testService
      .importParticipants(file, 1, 10000)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          if (response?.success) {
            const allParticipants = Array.isArray(response.participants)
              ? response.participants
              : [];

            if (response.pagination) {
              this.importParticipantsPagination = response.pagination;
            }

            let added = 0,
              skipped = 0;

            allParticipants.forEach((p: any) => {
              if (this.isDuplicateParticipant(p)) {
                skipped++;
              } else {
                this.participants.push(this.buildParticipantGroup(p));
                added++;
              }
            });

            this.selectedParticipantIndices.clear();
            this.participantPage = this.participantTotalPages;
            this.applyParticipantFilter();

            let msg = `${added} شرکت‌کننده وارد شد`;
            if (skipped > 0) msg += ` (${skipped} تکراری نادیده گرفته شد)`;
            this.notify(msg, "success");
          }
        },
        error: (err: any) => {
          const msg = err?.error?.message || "خطا در وارد کردن فایل";
          this.notify(msg, "error");
        },
      });

    input.value = "";
  }

  importQuestions(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.testService
      .importQuestions(file, 1, 10000)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          if (response?.success) {
            const importedQuestions = Array.isArray(response.questions)
              ? response.questions
              : [];

            if (response.pagination) {
              this.importQuestionsPagination = response.pagination;
            }

            importedQuestions.forEach((q: any) =>
              this.questions.push(this.buildQuestionGroup(q)),
            );

            this.questionPage = this.questionTotalPages;
            this.refreshQuestionsTable();
            this.notify(`${importedQuestions.length} سوال وارد شد`, "success");
          }
        },
        error: () => this.notify("خطا در وارد کردن فایل", "error"),
      });

    input.value = "";
  }

  onSubmit(): void {
    const basicControls = [
      "title",
      "description",
      "publicDescription",
      "testDate",
      "startTime",
      "duration",
    ];
    let basicInvalid = false;

    for (const name of basicControls) {
      const ctrl = this.testForm.get(name);
      if (ctrl?.invalid) {
        ctrl.markAsTouched();
        basicInvalid = true;
      }
    }

    if (basicInvalid) {
      this.notify("لطفاً تمام فیلدهای الزامی را پر کنید", "warning");
      this.activeTab = 0;
      return;
    }

    if (this.questions.length === 0) {
      this.notify("حداقل یک سوال باید اضافه شود", "warning");
      this.activeTab = 1;
      return;
    }

    if (!this.isSelfRegistrationEnabled && this.participants.length === 0) {
      this.notify(
        "حداقل یک شرکت‌کننده باید اضافه شود یا ثبت‌نام آزاد را فعال کنید",
        "warning",
      );
      this.activeTab = 2;
      return;
    }

    if (this.isSelfRegistrationEnabled) {
      this.testForm.patchValue({ isPublic: true }, { emitEvent: false });

      const regStart = this.testForm.get("registrationStartDate")?.value;
      const regEnd = this.testForm.get("registrationEndDate")?.value;

      if (!regEnd) {
        this.notify("تاریخ پایان ثبت‌نام الزامی است", "warning");
        this.activeTab = 0;
        return;
      }

      if (regStart && regEnd && new Date(regStart) > new Date(regEnd)) {
        this.notify(
          "تاریخ شروع ثبت‌نام نمی‌تواند بعد از تاریخ پایان ثبت‌نام باشد",
          "warning",
        );
        this.activeTab = 0;
        return;
      }
    }

    const delay = this.testForm.get("delayMinutes")?.value;
    if (delay !== null && delay !== undefined && (isNaN(delay) || delay < 0)) {
      this.notify("مقدار تاخیر شروع نامعتبر است", "warning");
      this.activeTab = 0;
      return;
    }

    this.isLoading = true;
    const payload = this.buildPayload();

    const req$ =
      this.isEditMode && this.testId
        ? this.testService.updateTest(this.testId, payload)
        : this.testService.createTest(payload);

    req$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (response: any) => {
        this.isLoading = false;
        if (response?.success) {
          this.notify(
            this.isEditMode ? "آزمون به‌روزرسانی شد" : "آزمون ایجاد شد",
            "success",
          );
          this.router.navigate(["/admin/tests"]);
        }
      },
      error: (err: any) => {
        this.isLoading = false;
        const msg =
          err?.error?.message ||
          (this.isEditMode ? "خطا در به‌روزرسانی آزمون" : "خطا در ایجاد آزمون");
        this.notify(msg, "error");
      },
    });
  }

  private buildPayload(): any {
    const rawValue = this.testForm.getRawValue();
    const isPublic = rawValue.isPublic === true;
    const allowSelfReg = rawValue.allowSelfRegistration === true;

    const value = JSON.parse(JSON.stringify(rawValue));

    if (value.testDate && value.startTime) {
      const dateOnly = this.extractLocalDate(rawValue.testDate);

      if (
        typeof value.startTime === "string" &&
        value.startTime.includes(":")
      ) {
        const [hours, minutes] = value.startTime.split(":").map(Number);
        const [year, month, day] = dateOnly.split("-").map(Number);
        const localDate = new Date(year, month - 1, day, hours, minutes, 0, 0);
        value.startTime = this.toLocalISOString(localDate);
      }

      value.testDate = dateOnly;
    }

    if (value.registrationStartDate) {
      value.registrationStartDate = this.extractLocalDate(
        rawValue.registrationStartDate,
      );
    } else {
      value.registrationStartDate = null;
    }

    if (value.registrationEndDate) {
      value.registrationEndDate = this.extractLocalDate(
        rawValue.registrationEndDate,
      );
    } else {
      value.registrationEndDate = null;
    }

    if (
      value.maxCapacity === "" ||
      value.maxCapacity === null ||
      value.maxCapacity === undefined ||
      value.maxCapacity === "null" ||
      Number(value.maxCapacity) === 0
    ) {
      value.maxCapacity = null;
    } else {
      const parsed = Number(value.maxCapacity);
      value.maxCapacity =
        Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : null;
    }

    value.testGroupId = this.extractId(value.testGroupId) || null;

    const delayRaw = value.delayMinutes;
    if (
      delayRaw === null ||
      delayRaw === undefined ||
      delayRaw === "" ||
      isNaN(Number(delayRaw))
    ) {
      value.delayMinutes = 0;
    } else {
      value.delayMinutes = Math.max(0, Math.floor(Number(delayRaw)));
    }

    value.testBankId = this.extractId(value.testBankId);
    if (!value.testBankId) delete value.testBankId;

    const rawCode = (value.testCode ?? "").toString().trim().toUpperCase();
    if (rawCode) {
      value.testCode = rawCode;
    } else {
      delete value.testCode;
    }

    value.allowSelfRegistration = allowSelfReg;
    value.isPublic = allowSelfReg ? true : isPublic;
    value.category = (value.category || "عمومی").trim();
    value.publicDescription = value.publicDescription?.trim() || "";

    value.questions = (value.questions || []).map((q: any) => {
      const clean = { ...q };

      if (!clean._id || !String(clean._id).trim()) delete clean._id;

      if (clean.questionType === "descriptive") {
        delete clean.options;
        delete clean.correctAnswer;
        delete clean.numericalTolerance;
        delete clean.unit;
      } else if (clean.questionType === "numerical") {
        delete clean.options;

        if (
          clean.correctAnswer !== null &&
          clean.correctAnswer !== undefined &&
          clean.correctAnswer !== ""
        ) {
          const parsed = parseFloat(String(clean.correctAnswer));
          clean.correctAnswer = isNaN(parsed) ? null : parsed;
        } else {
          clean.correctAnswer = null;
        }

        if (
          clean.numericalTolerance !== null &&
          clean.numericalTolerance !== undefined &&
          clean.numericalTolerance !== ""
        ) {
          const parsed = parseFloat(String(clean.numericalTolerance));
          clean.numericalTolerance = isNaN(parsed) ? 0 : parsed;
        } else {
          clean.numericalTolerance = 0;
        }
      } else {
        delete clean.correctAnswer;
        delete clean.numericalTolerance;
        delete clean.unit;

        clean.options = (clean.options || []).map((opt: any) => {
          const o = { ...opt };
          if (!o._id || !String(o._id).trim()) delete o._id;
          return o;
        });
      }

      delete clean.answerGuide;
      return clean;
    });

    value.participants = (value.participants || []).map((p: any) => ({
      fullName: p.fullName,
      phoneNumber: p.phoneNumber,
      nationalCode: p.nationalCode,
      datasetId: this.extractId(p.datasetId) || null,
    }));

    return value;
  }

  goBack(): void {
    this.router.navigate(["/admin/tests"]);
  }

  getAvatarColor(name: string): string {
    const colors = [
      "linear-gradient(135deg,#6366f1,#818cf8)",
      "linear-gradient(135deg,#10b981,#34d399)",
      "linear-gradient(135deg,#f59e0b,#fbbf24)",
      "linear-gradient(135deg,#ef4444,#f87171)",
      "linear-gradient(135deg,#8b5cf6,#a78bfa)",
      "linear-gradient(135deg,#ec4899,#f472b6)",
      "linear-gradient(135deg,#06b6d4,#22d3ee)",
      "linear-gradient(135deg,#f97316,#fb923c)",
    ];
    if (!name) return colors[0];
    return colors[name.charCodeAt(0) % colors.length];
  }

  downloadParticipantsTemplate(): void {
    try {
      this.excelTemplateService.downloadParticipantsTemplate();
      this.notify("قالب شرکت‌کنندگان دانلود شد", "success");
    } catch {
      this.notify("خطا در دانلود قالب", "error");
    }
  }

  downloadQuestionsTemplate(): void {
    try {
      this.excelTemplateService.downloadQuestionsTemplate();
      this.notify("قالب سوالات دانلود شد", "success");
    } catch {
      this.notify("خطا در دانلود قالب", "error");
    }
  }

  openCreateTestGroupDialog(): void {
    const ref = this.dialog.open(TestGroupDialogComponent, {
      width: "560px",
      maxWidth: "95vw",
      maxHeight: "90vh",
      data: { testGroup: null },
      panelClass: "modern-dialog",
      autoFocus: false,
      restoreFocus: false,
    });

    ref
      .afterClosed()
      .pipe(takeUntil(this.destroy$))
      .subscribe((result: any) => {
        if (!result) return;

        const payload = { ...result };
        delete payload._id;

        this.testService
          .createTestGroup(payload)
          .pipe(takeUntil(this.destroy$))
          .subscribe({
            next: (response: any) => {
              if (response?.success) {
                this.testGroups.push(response.testGroup);

                this.testForm.patchValue(
                  { testGroupId: response.testGroup._id },
                  { emitEvent: false },
                );

                this.onTestGroupChange(response.testGroup._id);

                this.notify("گروه آزمون ساخته شد", "success");
              }
            },
            error: (err: any) => {
              const msg = err?.error?.message || "خطا در ساخت گروه آزمون";
              this.notify(msg, "error");
            },
          });
      });
  }

  private extractId(value: any): string {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (typeof value === "object" && value._id) return String(value._id);
    return "";
  }

  private toLocalISOString(date: Date): string {
    const pad = (n: number) => n.toString().padStart(2, "0");
    const offset = -date.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const absOffset = Math.abs(offset);
    const offHours = Math.floor(absOffset / 60);
    const offMins = absOffset % 60;

    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
      `T${pad(date.getHours())}:${pad(date.getMinutes())}:00.000` +
      `${sign}${pad(offHours)}:${pad(offMins)}`
    );
  }

  private extractLocalDate(dateValue: any): string {
    if (!dateValue) return "";
    if (typeof dateValue === "string") {
      return dateValue.includes("T") ? dateValue.split("T")[0] : dateValue;
    }
    if (dateValue instanceof Date) {
      const y = dateValue.getFullYear();
      const m = dateValue.getMonth() + 1;
      const d = dateValue.getDate();
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  private formatTime(rawTime: string | Date | undefined): string {
    if (!rawTime) return "";
    if (typeof rawTime === "string" && /^\d{2}:\d{2}$/.test(rawTime)) {
      return rawTime;
    }
    const d = rawTime instanceof Date ? rawTime : new Date(rawTime as string);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private parseLocalDate(dateStr: string | Date | undefined): Date | null {
    if (!dateStr) return null;
    if (dateStr instanceof Date) return dateStr;
    if (typeof dateStr === "string") {
      const datePart = dateStr.includes("T") ? dateStr.split("T")[0] : dateStr;
      const [year, month, day] = datePart.split("-").map(Number);
      if (year && month && day) {
        return new Date(year, month - 1, day, 12, 0, 0, 0);
      }
    }
    return null;
  }

  private notify(message: string, type: NotificationType): void {
    const icons: Record<NotificationType, string> = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️",
    };

    this.snackBar.open(`${icons[type]} ${message}`, "بستن", {
      duration: 3500,
      horizontalPosition: "center",
      verticalPosition: "top",
      panelClass: [`snack-${type}`],
    });
  }
}
