import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { ApiService } from "./api.service";
import {
  GenerateQuestionsRequest,
  GenerateQuestionsResponse,
  GenerateQuestionsFromDatasetRequest,
  GenerateQuestionsFromDatasetResponse,
  GenerateTestBankQuestionsFromDatasetRequest,
  GenerateTestBankQuestionsFromDatasetResponse,
  ImproveQuestionRequest,
  ImproveQuestionResponse,
  TranslateQuestionRequest,
  TranslateQuestionResponse,
  AdjustDifficultyRequest,
  AdjustDifficultyResponse,
  ExplainQuestionRequest,
  ExplainQuestionResponse,
  AIHealthResponse,
  AIModelsResponse,
  ChatRequest,
  ChatResponse,
  AIGeneratedQuestion,
  AIQuestionType,
  AILanguage,
} from "../models/ai.model";

@Injectable({ providedIn: "root" })
export class AiService {
  constructor(private api: ApiService) {}

  // ── Health ────────────────────────────────────────────
  checkHealth(): Observable<AIHealthResponse> {
    return this.api.get<AIHealthResponse>("/ai/health");
  }

  // ── Free Chat ─────────────────────────────────────────
  chat(request: ChatRequest): Observable<ChatResponse> {
    return this.api.post<ChatResponse>("/ai/chat", request);
  }

  // ── Generate JSON ─────────────────────────────────────
  generateQuestions(
    request: GenerateQuestionsRequest,
  ): Observable<GenerateQuestionsResponse> {
    return this.api.post<GenerateQuestionsResponse>(
      "/ai/generate-questions",
      request,
    );
  }

  generateTestBankQuestions(
    request: GenerateQuestionsRequest,
  ): Observable<GenerateQuestionsResponse> {
    return this.api.post<GenerateQuestionsResponse>(
      "/ai/generate-testbank-questions",
      request,
    );
  }

  // ── Generate Excel ────────────────────────────────────
  generateQuestionsExcel(request: GenerateQuestionsRequest): Observable<Blob> {
    return this.api.postBlob("/ai/generate-questions/excel", request);
  }

  generateTestBankQuestionsExcel(
    request: GenerateQuestionsRequest,
  ): Observable<Blob> {
    return this.api.postBlob("/ai/generate-testbank-questions/excel", request);
  }

  // ── Generate Dataset Excel ────────────────────────────
  generateQuestionsDatasetExcel(
    request: GenerateQuestionsRequest & { datasetTitle?: string },
  ): Observable<Blob> {
    return this.api.postBlob("/ai/generate-questions/dataset-excel", request);
  }

  generateTestBankQuestionsDatasetExcel(
    request: GenerateQuestionsRequest & { datasetTitle?: string },
  ): Observable<Blob> {
    return this.api.postBlob(
      "/ai/generate-testbank-questions/dataset-excel",
      request,
    );
  }
  generateQuestionsFromDataset(
    request: GenerateQuestionsFromDatasetRequest,
  ): Observable<GenerateQuestionsFromDatasetResponse> {
    return this.api.post<GenerateQuestionsFromDatasetResponse>(
      "/ai/generate-questions/dataset",
      request,
    );
  }

  generateTestBankQuestionsFromDataset(
    request: GenerateTestBankQuestionsFromDatasetRequest,
  ): Observable<GenerateTestBankQuestionsFromDatasetResponse> {
    return this.api.post<GenerateTestBankQuestionsFromDatasetResponse>(
      "/ai/generate-testbank-questions/dataset",
      request,
    );
  }
  // ── Operations ────────────────────────────────────────
  improveQuestion(
    request: ImproveQuestionRequest,
  ): Observable<ImproveQuestionResponse> {
    return this.api.post<ImproveQuestionResponse>(
      "/ai/improve-question",
      request,
    );
  }

  translateQuestion(
    request: TranslateQuestionRequest,
  ): Observable<TranslateQuestionResponse> {
    return this.api.post<TranslateQuestionResponse>(
      "/ai/translate-question",
      request,
    );
  }

  adjustDifficulty(
    request: AdjustDifficultyRequest,
  ): Observable<AdjustDifficultyResponse> {
    return this.api.post<AdjustDifficultyResponse>(
      "/ai/adjust-difficulty",
      request,
    );
  }

  explainQuestion(
    request: ExplainQuestionRequest,
  ): Observable<ExplainQuestionResponse> {
    return this.api.post<ExplainQuestionResponse>(
      "/ai/explain-question",
      request,
    );
  }

  // ── Models ────────────────────────────────────────────
  getAvailableModels(): Observable<AIModelsResponse> {
    return this.api.get<AIModelsResponse>("/ai/models");
  }

  // ── Grading / analysis / extraction (new endpoints) ────
  gradeDescriptiveAnswer(request: {
    question: AIGeneratedQuestion;
    userAnswer: string;
    maxScore?: number;
    rubric?: string;
    language?: AILanguage;
    model?: string;
  }): Observable<{
    success: boolean;
    score: number;
    maxScore: number;
    feedback: string;
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
  }> {
    return this.api.post("/ai/grade-descriptive", request);
  }

  analyzeResults(request: {
    results: any[];
    examTitle?: string;
    language?: AILanguage;
    model?: string;
  }): Observable<{
    success: boolean;
    stats: any;
    summary: string;
    insights: string[];
    recommendations: string[];
    risks: string[];
  }> {
    return this.api.post("/ai/analyze-results", request);
  }

  extractQuestions(request: {
    text: string;
    language?: AILanguage;
    count?: number;
    topic?: string;
    questionType?: AIQuestionType;
    model?: string;
  }): Observable<GenerateQuestionsResponse> {
    return this.api.post<GenerateQuestionsResponse>(
      "/ai/extract-questions",
      request,
    );
  }
}
