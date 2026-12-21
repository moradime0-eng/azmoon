// src/app/services/survey-admin.service.ts

import { Injectable } from "@angular/core";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Observable } from "rxjs";
import { map } from "rxjs/operators";
import { environment } from "../../environments/environment";

export interface PaginationParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  [key: string]: any;
}

export interface PaginatedResponse<T = any> {
  success: boolean;
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  hasNext?: boolean;
  hasPrev?: boolean;
  sections?: string[];
  stages?: any[];
  responseTypes?: string[];
  stats?: any;
  accessMode?: string;
  totalAll?: number;
  stageCounts?: Record<string, number>;
  sectionCounts?: Record<string, number>;
  [key: string]: any;
}

@Injectable({ providedIn: "root" })
export class SurveyAdminService {
  private base = `${environment.apiUrl}/survey/admin`;

  constructor(private http: HttpClient) {}

  private toHttpParams(params: Record<string, any>): HttpParams {
    let httpParams = new HttpParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        httpParams = httpParams.set(key, String(value));
      }
    });
    return httpParams;
  }

  private normalizePagination<T = any>(res: any): PaginatedResponse<T> {
    const p = res?.pagination || {};
    return {
      ...res,
      items: res?.items || [],
      page: p.page ?? res?.page ?? 1,
      limit: p.limit ?? res?.limit ?? 15,
      total: p.total ?? res?.total ?? 0,
      pages: p.totalPages ?? p.pages ?? res?.pages ?? res?.totalPages ?? 0,
      hasNext: p.hasNext ?? res?.hasNext ?? false,
      hasPrev: p.hasPrev ?? res?.hasPrev ?? false,
    };
  }

  // ── Templates ──────────────────────────
  listTemplates(): Observable<any> {
    return this.http.get(`${this.base}/templates`);
  }

  getTemplate(id: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${id}`);
  }

  createTemplate(data: any): Observable<any> {
    return this.http.post(`${this.base}/templates`, data);
  }

  updateTemplate(id: string, data: any): Observable<any> {
    return this.http.patch(`${this.base}/templates/${id}`, data);
  }

  deleteTemplate(id: string): Observable<any> {
    return this.http.delete(`${this.base}/templates/${id}`);
  }

  duplicateTemplate(id: string): Observable<any> {
    return this.http.post(`${this.base}/templates/${id}/duplicate`, {});
  }

  // ── Demographics ──────────────────────
  addDemographic(templateId: string, data: any): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/demographics`,
      data,
    );
  }

  updateDemographic(
    templateId: string,
    fieldId: string,
    data: any,
  ): Observable<any> {
    return this.http.patch(
      `${this.base}/templates/${templateId}/demographics/${fieldId}`,
      data,
    );
  }

  deleteDemographic(templateId: string, fieldId: string): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/demographics/${fieldId}`,
    );
  }

  // ── Stages ────────────────────────────
  addStage(templateId: string, data: any): Observable<any> {
    return this.http.post(`${this.base}/templates/${templateId}/stages`, data);
  }

  updateStage(templateId: string, stageId: string, data: any): Observable<any> {
    return this.http.patch(
      `${this.base}/templates/${templateId}/stages/${stageId}`,
      data,
    );
  }

  deleteStage(templateId: string, stageId: string): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/stages/${stageId}`,
    );
  }

  // ── Questions ─────────────────────────
  addQuestion(templateId: string, data: any): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/questions`,
      data,
    );
  }

  updateQuestion(
    templateId: string,
    questionId: string,
    data: any,
  ): Observable<any> {
    return this.http.patch(
      `${this.base}/templates/${templateId}/questions/${questionId}`,
      data,
    );
  }

  deleteQuestion(templateId: string, questionId: string): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/questions/${questionId}`,
    );
  }

  bulkImportQuestions(templateId: string, questions: any[]): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/questions/bulk`,
      { questions },
    );
  }

  reorderQuestions(templateId: string, orderedIds: string[]): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/questions/reorder`,
      { orderedIds },
    );
  }

  // ── MTM ───────────────────────────────
  addMTM(templateId: string, data: any): Observable<any> {
    return this.http.post(`${this.base}/templates/${templateId}/mtm`, data);
  }

  updateMTM(templateId: string, mtmId: string, data: any): Observable<any> {
    return this.http.patch(
      `${this.base}/templates/${templateId}/mtm/${mtmId}`,
      data,
    );
  }

  deleteMTM(templateId: string, mtmId: string): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/mtm/${mtmId}`,
    );
  }

  bulkImportMTM(templateId: string, mtmQuestions: any[]): Observable<any> {
    return this.http.post(`${this.base}/templates/${templateId}/mtm/bulk`, {
      mtmQuestions,
    });
  }

  // ── Participants ──────────────────────
  listParticipants(templateId: string): Observable<any> {
    return this.http.get(
      `${this.base}/templates/${templateId}/participants`,
    );
  }

  addParticipant(templateId: string, data: any): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/participants`,
      data,
    );
  }

  updateParticipant(
    templateId: string,
    participantId: string,
    data: any,
  ): Observable<any> {
    return this.http.patch(
      `${this.base}/templates/${templateId}/participants/${participantId}`,
      data,
    );
  }

  deleteParticipant(
    templateId: string,
    participantId: string,
  ): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/participants/${participantId}`,
    );
  }

  bulkImportParticipants(
    templateId: string,
    participants: any[],
  ): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/participants/bulk`,
      { participants },
    );
  }

  importFromGlobalParticipants(
    templateId: string,
    participantIds: string[],
  ): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/participants/import-global`,
      { participantIds },
    );
  }

  // ═══════════════════════════════════════
  // ★ Paginated List Endpoints (NORMALIZED)
  // ═══════════════════════════════════════

  listStagesPaginated(
    templateId: string,
    params: PaginationParams = {},
  ): Observable<PaginatedResponse> {
    return this.http
      .get<any>(`${this.base}/templates/${templateId}/stages/list`, {
        params: this.toHttpParams(params),
      })
      .pipe(map((res) => this.normalizePagination(res)));
  }

  listDemographicsPaginated(
    templateId: string,
    params: PaginationParams = {},
  ): Observable<PaginatedResponse> {
    return this.http
      .get<any>(`${this.base}/templates/${templateId}/demographics/list`, {
        params: this.toHttpParams(params),
      })
      .pipe(map((res) => this.normalizePagination(res)));
  }

  listQuestionsPaginated(
    templateId: string,
    params: PaginationParams = {},
  ): Observable<PaginatedResponse> {
    return this.http
      .get<any>(`${this.base}/templates/${templateId}/questions/list`, {
        params: this.toHttpParams(params),
      })
      .pipe(map((res) => this.normalizePagination(res)));
  }

  listMTMPaginated(
    templateId: string,
    params: PaginationParams = {},
  ): Observable<PaginatedResponse> {
    return this.http
      .get<any>(`${this.base}/templates/${templateId}/mtm/list`, {
        params: this.toHttpParams(params),
      })
      .pipe(map((res) => this.normalizePagination(res)));
  }

  listParticipantsPaginated(
    templateId: string,
    params: PaginationParams = {},
  ): Observable<PaginatedResponse> {
    return this.http
      .get<any>(`${this.base}/templates/${templateId}/participants/list`, {
        params: this.toHttpParams(params),
      })
      .pipe(map((res) => this.normalizePagination(res)));
  }

  // ── Responses ─────────────────────────
  listResponses(templateId: string, params?: any): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}/responses`, {
      params,
    });
  }

  getStats(templateId: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}/stats`);
  }

  exportExcel(templateId: string, status?: string): Observable<Blob> {
    const params: any = { format: "xlsx" };
    if (status) params.status = status;
    return this.http.get(`${this.base}/templates/${templateId}/export`, {
      responseType: "blob",
      params,
    });
  }

  exportCsv(templateId: string, status?: string): Observable<Blob> {
    const params: any = { format: "csv" };
    if (status) params.status = status;
    return this.http.get(`${this.base}/templates/${templateId}/export`, {
      responseType: "blob",
      params,
    });
  }

  getResponseDetail(responseId: string): Observable<any> {
    return this.http.get(`${this.base}/responses/${responseId}`);
  }

  deleteResponse(responseId: string): Observable<any> {
    return this.http.delete(`${this.base}/responses/${responseId}`);
  }

  bulkImportDemographics(
    templateId: string,
    demographics: any[],
  ): Observable<any> {
    return this.http.post(
      `${this.base}/templates/${templateId}/demographics/bulk`,
      { demographics },
    );
  }

  // ── Analytics ─────────────────────────
  getAnalytics(templateId: string, params?: any): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}/analytics`, {
      params,
    });
  }

  getCrossTab(
    templateId: string,
    questionCode: string,
    demographicKey: string,
    params?: any,
  ): Observable<any> {
    return this.http.get(
      `${this.base}/templates/${templateId}/analytics/crosstab`,
      {
        params: { questionCode, demographicKey, ...params },
      },
    );
  }

  exportAnalyticsExcel(templateId: string, params?: any): Observable<Blob> {
    return this.http.get(
      `${this.base}/templates/${templateId}/analytics/export`,
      {
        responseType: "blob",
        params,
      },
    );
  }

  exportStages(templateId: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}`);
  }

  exportDemographics(templateId: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}`);
  }

  exportQuestions(templateId: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}`);
  }

  exportMTM(templateId: string): Observable<any> {
    return this.http.get(`${this.base}/templates/${templateId}`);
  }

  // ★ Music Upload (GridFS)
  uploadMusic(templateId: string, file: File): Observable<any> {
    const formData = new FormData();
    formData.append("music", file);
    return this.http.post(
      `${this.base}/templates/${templateId}/upload-music`,
      formData,
    );
  }

  deleteMusic(templateId: string): Observable<any> {
    return this.http.delete(
      `${this.base}/templates/${templateId}/delete-music`,
    );
  }
}