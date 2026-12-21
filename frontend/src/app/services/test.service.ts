import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { ApiService, PaginationMeta, PaginationParams } from "./api.service";
import {
  Test,
  TestResult,
  TestBank,
  Dataset,
  DatasetFile,
  TestGroup,
  ExamEntryLogItem,
  DatasetQuestion,
  DatasetQuestionsResponse,
  DatasetStatsResponse,
  CreateDatasetInput,
  UpdateDatasetInput,
  UpdateDatasetQuestionInput,
  DatasetConfig,
  DatasetStats,
  GenerationMetadata,
  DatasetVersion,
  AnswerFormat,
  GenerationSource,
  LegacyDataset,
} from "../models/test.model";

// ── Paginated response wrappers ───────────────────────────
export interface PaginatedTests {
  success: boolean;
  tests: Test[];
  pagination: PaginationMeta;
}

export interface PaginatedResults {
  success: boolean;
  results: TestResult[];
  pagination: PaginationMeta;
}

export interface PaginatedTestBanks {
  success: boolean;
  testBanks: TestBank[];
  pagination: PaginationMeta;
}

export interface PaginatedDatasets {
  success: boolean;
  datasets: Dataset[];
  pagination: PaginationMeta;
}

export interface PaginatedParticipants {
  success: boolean;
  participants: any[];
  pagination: PaginationMeta;
}

export interface PaginatedTestGroups {
  success: boolean;
  testGroups: TestGroup[];
  pagination: PaginationMeta;
}

// ── Filter interfaces ─────────────────────────────────────
export interface TestFilter extends PaginationParams {
  search?: string;
  isActive?: boolean | string;
  testDate?: string;
  startFrom?: string;
  startTo?: string;
  organization?: string;
  excludeFinished?: boolean | string;
  testGroupId?: string;
  sortBy?: "startTime" | "createdAt" | "title" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

export interface ResultFilter extends PaginationParams {
  search?: string;
  testId?: string;
  participantId?: string;
  datasetId?: string;
  isCompleted?: boolean | string;
  isFullyGraded?: boolean | string;
  minPercentage?: number;
  maxPercentage?: number;
  dateFrom?: string;
  dateTo?: string;
  sortBy?:
    | "createdAt"
    | "percentage"
    | "score"
    | "correctAnswers"
    | "duration";
  sortOrder?: "asc" | "desc";
}

export interface TestBankFilter extends PaginationParams {
  search?: string;
  testType?: string;
  questionMode?: string;
  sortBy?: "createdAt" | "title" | "testType" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

export interface DatasetFilter extends PaginationParams {
  search?: string;
  isActive?: boolean | string;
  testType?: string;
  tag?: string;
  version?: DatasetVersion;
  isComplete?: boolean | string;
  sortBy?: "createdAt" | "name" | "label" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

export interface TestGroupFilter extends PaginationParams {
  search?: string;
  organization?: string;
  isActive?: boolean | string;
  sortBy?: "createdAt" | "name" | "organization" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

export interface TestResultStats {
  avgPercentage: number;
  maxPercentage: number;
  minPercentage: number;
  avgDuration: number;
  totalCompleted: number;
}

export interface TestResultsWithStats {
  success: boolean;
  results: TestResult[];
  stats: TestResultStats;
  pagination: PaginationMeta;
}

export interface SingleResultResponse {
  success: boolean;
  result: TestResult & {
    answersPagination?: PaginationMeta;
  };
}

export interface SingleTestResponse {
  success: boolean;
  test: Test & {
    questionsPagination?: PaginationMeta;
    participantsPagination?: PaginationMeta;
  };
}

export interface TestDetailsParticipant {
  _id?: string;
  fullName: string;
  phoneNumber: string;
  nationalCode: string;
  datasetId?: string | null;
  datasetTitle?: string | null;
  participationStatus:
    | "not_taken"
    | "in_progress"
    | "completed"
    | "timed_out"
    | "force_submitted";
  score: number | null;
  percentage: number | null;
  hasActiveSession?: boolean;
  lastActivity?: string | null;
}

export interface TestDetailsStatistics {
  totalQuestions: number;
  multipleChoiceQuestions: number;
  descriptiveQuestions: number;
  numericalQuestions: number;
  totalParticipants: number;
  completedParticipants: number;
  inProgressParticipants: number;
  notTakenParticipants: number;
  timedOutParticipants?: number;
  forceSubmittedParticipants?: number;
}

export interface TestDetailsResults {
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  passedParticipants: number;
  failedParticipants: number;
  passThreshold: number;
  totalCompleted: number;
}

export interface TestDetailsResponse {
  success: boolean;
  test: Test;
  questions: any[];
  participants: TestDetailsParticipant[];
  results: TestDetailsResults;
  statistics: TestDetailsStatistics;
}

export interface DatasetFilesResponse {
  success: boolean;
  files: DatasetFile[];
}

export interface ExamEntryLogResponse {
  success: boolean;
  total: number;
  sessions: ExamEntryLogItem[];
}

@Injectable({
  providedIn: "root",
})
export class TestService {
  constructor(private apiService: ApiService) {}

  // ════════════════════════════════════════════
  // TESTS
  // ════════════════════════════════════════════

  getAllTests(filter?: TestFilter): Observable<PaginatedTests> {
    return this.apiService.get<PaginatedTests>("/tests", filter);
  }

  getTest(
    id: string,
    params?: {
      questionPage?: number;
      questionLimit?: number;
      participantPage?: number;
      participantLimit?: number;
    }
  ): Observable<SingleTestResponse> {
    return this.apiService.get<SingleTestResponse>(`/tests/${id}`, params);
  }

  getPublicTest(
    id: string,
    params?: { page?: number; limit?: number }
  ): Observable<{ success: boolean; test: Test }> {
    return this.apiService.get<{ success: boolean; test: Test }>(
      `/tests/public/${id}`,
      params
    );
  }

  getTestByCode(
    code: string
  ): Observable<{ success: boolean; test: Test }> {
    return this.apiService.get<{ success: boolean; test: Test }>(
      `/tests/by-code/${encodeURIComponent(String(code).trim())}`
    );
  }

  getTestDetails(id: string): Observable<TestDetailsResponse> {
    return this.apiService.get<TestDetailsResponse>(`/tests/${id}/details`);
  }

  createTest(
    test: Partial<Test>
  ): Observable<{ success: boolean; test: Test }> {
    return this.apiService.post<{ success: boolean; test: Test }>(
      "/tests",
      test
    );
  }

  updateTest(
    id: string,
    test: Partial<Test>
  ): Observable<{ success: boolean; test: Test }> {
    return this.apiService.put<{ success: boolean; test: Test }>(
      `/tests/${id}`,
      test
    );
  }

  deleteTest(id: string): Observable<{ success: boolean; message: string }> {
    return this.apiService.delete<{ success: boolean; message: string }>(
      `/tests/${id}`
    );
  }

  // ════════════════════════════════════════════
  // RESULTS
  // ════════════════════════════════════════════

  submitResult(
    result: Partial<TestResult>
  ): Observable<{ success: boolean; testResult: TestResult }> {
    return this.apiService.post<{ success: boolean; testResult: TestResult }>(
      "/results",
      result
    );
  }

  hasTakenTest(testId: string): Observable<{
    success: boolean;
    hasTaken: boolean;
    hasActiveSession: boolean;
    resumeAllowed: boolean;
  }> {
    return this.apiService.get<{
      success: boolean;
      hasTaken: boolean;
      hasActiveSession: boolean;
      resumeAllowed: boolean;
    }>(`/results/check/${testId}`);
  }

  getResults(filter?: ResultFilter): Observable<PaginatedResults> {
    return this.apiService.get<PaginatedResults>("/results", filter);
  }

  getTestResults(
    testId: string,
    filter?: ResultFilter
  ): Observable<TestResultsWithStats> {
    return this.apiService.get<TestResultsWithStats>(
      `/results/test/${testId}`,
      filter
    );
  }

  getResult(
    id: string,
    params?: { answerPage?: number; answerLimit?: number }
  ): Observable<SingleResultResponse> {
    return this.apiService.get<SingleResultResponse>(`/results/${id}`, params);
  }

  gradeResult(
    resultId: string,
    grades: { questionId: string; descriptiveScore: number }[]
  ): Observable<{ success: boolean; result: TestResult }> {
    return this.apiService.put<{ success: boolean; result: TestResult }>(
      `/results/${resultId}/grade`,
      { grades }
    );
  }

  getStats(
    testId?: string
  ): Observable<{ success: boolean; stats: any }> {
    return this.apiService.get<{ success: boolean; stats: any }>(
      "/results/stats/summary",
      testId ? { testId } : undefined
    );
  }

  // ════════════════════════════════════════════
  // EXAM SESSIONS
  // ════════════════════════════════════════════

  startExamSession(
    testId: string,
    datasetId?: string,
    testCode?: string
  ): Observable<any> {
    return this.apiService.post<any>("/exam-sessions/start", {
      testId,
      datasetId,
      testCode,
    });
  }

  validateExamSession(sessionToken: string): Observable<any> {
    return this.apiService.post<any>("/exam-sessions/validate", {
      sessionToken,
    });
  }

  saveExamProgress(
    sessionToken: string,
    data: {
      answers?: Record<string, number | null>;
      descriptiveAnswers?: Record<string, string>;
      numericalAnswers?: Record<string, number | null>;
      flaggedQuestions?: string[];
    }
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.put<{ success: boolean; message: string }>(
      "/exam-sessions/save-progress",
      { sessionToken, ...data }
    );
  }

  saveExamAnswer(
    sessionToken: string,
    questionId: string,
    questionType: "test" | "descriptive" | "numerical",
    value: number | string | null
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.put<{ success: boolean; message: string }>(
      "/exam-sessions/save-answer",
      { sessionToken, questionId, questionType, value }
    );
  }

  submitExamSession(
    sessionToken: string,
    data: {
      answers?: Record<string, number | null>;
      descriptiveAnswers?: Record<string, string>;
      numericalAnswers?: Record<string, number | null>;
      datasetId?: string;
    }
  ): Observable<{ success: boolean; testResult: TestResult }> {
    return this.apiService.post<{ success: boolean; testResult: TestResult }>(
      "/exam-sessions/submit",
      { sessionToken, ...data }
    );
  }

  adminAllowResume(
    testId: string,
    participantId: string
  ): Observable<{
    success: boolean;
    message: string;
    sessionToken: string;
  }> {
    return this.apiService.post<{
      success: boolean;
      message: string;
      sessionToken: string;
    }>("/exam-sessions/admin-allow-resume", { testId, participantId });
  }

  getExamEntryLog(testId: string): Observable<ExamEntryLogResponse> {
    return this.apiService.get<ExamEntryLogResponse>(
      `/exam-sessions/entry-log/${testId}`
    );
  }

  // ════════════════════════════════════════════
  // EXCEL
  // ════════════════════════════════════════════

  importQuestions(
    file: File,
    page = 1,
    limit = 10000
  ): Observable<{
    success: boolean;
    questions: any[];
    pagination: PaginationMeta;
  }> {
    return this.apiService.uploadFile<{
      success: boolean;
      questions: any[];
      pagination: PaginationMeta;
    }>("/excel/import/questions", file, { page, limit });
  }

  importParticipants(
    file: File,
    page = 1,
    limit = 10000
  ): Observable<{
    success: boolean;
    participants: any[];
    pagination: PaginationMeta;
  }> {
    return this.apiService.uploadFile<{
      success: boolean;
      participants: any[];
      pagination: PaginationMeta;
    }>("/excel/import/participants", file, { page, limit });
  }

  importTestBankQuestions(
    file: File,
    page = 1,
    limit = 100
  ): Observable<{
    success: boolean;
    questions: any[];
    pagination: PaginationMeta;
  }> {
    return this.apiService.uploadFile<{
      success: boolean;
      questions: any[];
      pagination: PaginationMeta;
    }>("/excel/import/testbank-questions", file, { page, limit });
  }

  exportResults(testId: string): Observable<Blob> {
    return this.apiService.getBlob(`/excel/export/results/${testId}`);
  }

  previewResults(
    testId: string,
    filter?: ResultFilter
  ): Observable<PaginatedResults> {
    return this.apiService.get<PaginatedResults>(
      `/excel/export/results/${testId}`,
      { ...filter, preview: true }
    );
  }

  // ════════════════════════════════════════════
  // TEST BANKS
  // ════════════════════════════════════════════

  getTestBanks(filter?: TestBankFilter): Observable<PaginatedTestBanks> {
    return this.apiService.get<PaginatedTestBanks>("/testbanks", filter);
  }

  getTestBankById(
    id: string,
    params?: { page?: number; limit?: number }
  ): Observable<{ success: boolean; testBank: TestBank }> {
    return this.apiService.get<{ success: boolean; testBank: TestBank }>(
      `/testbanks/${id}`,
      params
    );
  }

  createTestBank(
    testBank: Partial<TestBank>
  ): Observable<{ success: boolean; testBank: TestBank }> {
    return this.apiService.post<{ success: boolean; testBank: TestBank }>(
      "/testbanks",
      testBank
    );
  }

  updateTestBank(
    id: string,
    testBank: Partial<TestBank>
  ): Observable<{ success: boolean; testBank: TestBank }> {
    return this.apiService.put<{ success: boolean; testBank: TestBank }>(
      `/testbanks/${id}`,
      testBank
    );
  }

  deleteTestBank(
    id: string
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.delete<{ success: boolean; message: string }>(
      `/testbanks/${id}`
    );
  }

  // ════════════════════════════════════════════
  // DATASETS
  // ════════════════════════════════════════════

  getDatasets(
    testBankId: string,
    filter?: DatasetFilter
  ): Observable<PaginatedDatasets> {
    return this.apiService.get<PaginatedDatasets>(
      `/testbanks/${testBankId}/datasets`,
      filter
    );
  }

  getDatasetsByTestBank(
    testBankId: string,
    filter?: DatasetFilter
  ): Observable<PaginatedDatasets> {
    return this.getDatasets(testBankId, filter);
  }

  getDatasetById(
    testBankId: string,
    datasetId: string,
    params?: { page?: number; limit?: number }
  ): Observable<{ success: boolean; dataset: Dataset }> {
    return this.apiService.get<{ success: boolean; dataset: Dataset }>(
      `/testbanks/${testBankId}/datasets/${datasetId}`,
      params
    );
  }

  /**
   * Create dataset — Legacy (answers array)
   */
  createDataset(
    testBankId: string,
    dataset: Partial<LegacyDataset>,
    files?: File[]
  ): Observable<{ success: boolean; dataset: Dataset }> {
    const formData = new FormData();
    formData.append("title", dataset.title || "");
    formData.append("description", dataset.description || "");
    formData.append("answers", JSON.stringify(dataset.answers || []));

    if (files && files.length > 0) {
      files.forEach((file) => formData.append("files", file, file.name));
    }

    return this.apiService.postFormData<{
      success: boolean;
      dataset: Dataset;
    }>(`/testbanks/${testBankId}/datasets`, formData);
  }

  /**
   * Create dataset — New (با config parameters)
   */
  createDatasetV2(
    testBankId: string,
    data: CreateDatasetInput,
    files?: File[]
  ): Observable<{ success: boolean; dataset: Dataset }> {
    const formData = new FormData();
    formData.append("title", data.title);
    if (data.description !== undefined)
      formData.append("description", data.description || "");
    if (data.version)
      formData.append("version", data.version);
    if (data.defaultPrecision !== undefined && data.defaultPrecision !== null)
      formData.append("defaultPrecision", String(data.defaultPrecision));
    if (data.defaultTolerance !== undefined)
      formData.append("defaultTolerance", String(data.defaultTolerance));
    if (data.defaultAnswerFormat)
      formData.append("defaultAnswerFormat", data.defaultAnswerFormat);
    if (data.generationInstructions)
      formData.append("generationInstructions", data.generationInstructions);

    if (files && files.length > 0) {
      files.forEach((file) => formData.append("files", file, file.name));
    }

    return this.apiService.postFormData<{
      success: boolean;
      dataset: Dataset;
    }>(`/testbanks/${testBankId}/datasets`, formData);
  }

  /**
   * Update dataset — Legacy
   */
  updateDataset(
    testBankId: string,
    datasetId: string,
    dataset: Partial<LegacyDataset>,
    files?: File[],
    existingFileIds?: string[]
  ): Observable<{ success: boolean; dataset: Dataset }> {
    const formData = new FormData();
    formData.append("title", dataset.title || "");
    formData.append("description", dataset.description || "");
    formData.append("answers", JSON.stringify(dataset.answers || []));
    formData.append("existingFileIds", JSON.stringify(existingFileIds || []));

    if (files && files.length > 0) {
      files.forEach((file) => formData.append("files", file, file.name));
    }

    return this.apiService.putFormData<{
      success: boolean;
      dataset: Dataset;
    }>(`/testbanks/${testBankId}/datasets/${datasetId}`, formData);
  }

  /**
   * Update dataset — New (با config parameters)
   */
  updateDatasetV2(
    testBankId: string,
    datasetId: string,
    data: UpdateDatasetInput,
    files?: File[],
    existingFileIds?: string[]
  ): Observable<{ success: boolean; dataset: Dataset }> {
    const formData = new FormData();

    if (data.title !== undefined)
      formData.append("title", data.title);
    if (data.description !== undefined)
      formData.append("description", data.description || "");
    if (data.version !== undefined)
      formData.append("version", data.version);
    if (data.defaultPrecision !== undefined && data.defaultPrecision !== null)
      formData.append("defaultPrecision", String(data.defaultPrecision));
    if (data.defaultTolerance !== undefined)
      formData.append("defaultTolerance", String(data.defaultTolerance));
    if (data.defaultAnswerFormat !== undefined)
      formData.append("defaultAnswerFormat", data.defaultAnswerFormat);
    if (data.generationInstructions !== undefined)
      formData.append("generationInstructions", data.generationInstructions || "");

    formData.append("existingFileIds", JSON.stringify(existingFileIds || []));

    if (files && files.length > 0) {
      files.forEach((file) => formData.append("files", file, file.name));
    }

    return this.apiService.putFormData<{
      success: boolean;
      dataset: Dataset;
    }>(`/testbanks/${testBankId}/datasets/${datasetId}`, formData);
  }

  deleteDataset(
    testBankId: string,
    datasetId: string
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.delete<{ success: boolean; message: string }>(
      `/testbanks/${testBankId}/datasets/${datasetId}`
    );
  }

  // ── Dataset Questions ──────────────────────────────────

  getDatasetQuestions(
    datasetId: string,
    params?: { page?: number; limit?: number }
  ): Observable<DatasetQuestionsResponse> {
    return this.apiService.get<DatasetQuestionsResponse>(
      `/datasets/${datasetId}/questions`,
      { ...params, _t: Date.now() }
    );
  }

  getDatasetQuestion(
    datasetId: string,
    questionId: string
  ): Observable<{ success: boolean; data: DatasetQuestion }> {
    return this.apiService.get<{ success: boolean; data: DatasetQuestion }>(
      `/datasets/${datasetId}/questions/${questionId}`
    );
  }

  updateDatasetQuestion(
    datasetId: string,
    questionId: string,
    data: UpdateDatasetQuestionInput
  ): Observable<{ success: boolean; data: DatasetQuestion }> {
    return this.apiService.put<{ success: boolean; data: DatasetQuestion }>(
      `/datasets/${datasetId}/questions/${questionId}`,
      data
    );
  }

  getDatasetStats(
    datasetId: string
  ): Observable<DatasetStatsResponse> {
    return this.apiService.get<DatasetStatsResponse>(
      `/datasets/${datasetId}/stats`,
      { _t: Date.now() }
    );
  }

  // ── Dataset Files ─────────────────────────────────────

  getDatasetFiles(
    testBankId: string,
    datasetId: string
  ): Observable<DatasetFilesResponse> {
    return this.apiService.get<DatasetFilesResponse>(
      `/testbanks/${testBankId}/datasets/${datasetId}/files`
    );
  }

  uploadDatasetFiles(
    testBankId: string,
    datasetId: string,
    files: File[]
  ): Observable<{
    success: boolean;
    message: string;
    files: DatasetFile[];
  }> {
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file, file.name));
    return this.apiService.postFormData<{
      success: boolean;
      message: string;
      files: DatasetFile[];
    }>(`/testbanks/${testBankId}/datasets/${datasetId}/files`, formData);
  }

  downloadDatasetFile(
    testBankId: string,
    datasetId: string,
    fileId: string
  ): Observable<Blob> {
    return this.apiService.getBlob(
      `/testbanks/${testBankId}/datasets/${datasetId}/files/${fileId}/download`
    );
  }

  deleteDatasetFile(
    testBankId: string,
    datasetId: string,
    fileId: string
  ): Observable<{
    success: boolean;
    message: string;
    files: DatasetFile[];
  }> {
    return this.apiService.delete<{
      success: boolean;
      message: string;
      files: DatasetFile[];
    }>(`/testbanks/${testBankId}/datasets/${datasetId}/files/${fileId}`);
  }

  downloadDataset(
    testBankId: string,
    datasetId: string
  ): Observable<Blob> {
    return this.apiService.getBlob(
      `/testbanks/${testBankId}/datasets/${datasetId}/download`
    );
  }

  // ════════════════════════════════════════════
  // TEST GROUPS
  // ════════════════════════════════════════════

  getTestGroups(filter?: TestGroupFilter): Observable<PaginatedTestGroups> {
    return this.apiService.get<PaginatedTestGroups>("/test-groups", filter);
  }

  getTestGroupById(
    id: string
  ): Observable<{ success: boolean; testGroup: TestGroup }> {
    return this.apiService.get<{ success: boolean; testGroup: TestGroup }>(
      `/test-groups/${id}`
    );
  }

  createTestGroup(
    testGroup: Partial<TestGroup>
  ): Observable<{ success: boolean; testGroup: TestGroup }> {
    return this.apiService.post<{ success: boolean; testGroup: TestGroup }>(
      "/test-groups",
      testGroup
    );
  }

  updateTestGroup(
    id: string,
    testGroup: Partial<TestGroup>
  ): Observable<{ success: boolean; testGroup: TestGroup }> {
    return this.apiService.put<{ success: boolean; testGroup: TestGroup }>(
      `/test-groups/${id}`,
      testGroup
    );
  }

  deleteTestGroup(
    id: string
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.delete<{ success: boolean; message: string }>(
      `/test-groups/${id}`
    );
  }

  addTestToGroup(
    groupId: string,
    testId: string
  ): Observable<{ success: boolean; testGroup: TestGroup }> {
    return this.apiService.post<{ success: boolean; testGroup: TestGroup }>(
      `/test-groups/${groupId}/add-test`,
      { testId }
    );
  }

  removeTestFromGroup(
    groupId: string,
    testId: string
  ): Observable<{ success: boolean; message: string }> {
    return this.apiService.delete<{ success: boolean; message: string }>(
      `/test-groups/${groupId}/remove-test/${testId}`
    );
  }
}