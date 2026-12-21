"use strict";

import { Injectable } from "@angular/core";
import {
  HttpClient,
  HttpHeaders,
  HttpParams,
  HttpRequest,
  HttpEvent,
  HttpResponse,
} from "@angular/common/http";
import { catchError, map, Observable } from "rxjs";
import { environment } from "../../environments/environment";

// ── Pagination types ──────────────────────────────────────
export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  [key: string]: any;
}

@Injectable({
  providedIn: "root",
})
export class ApiService {
  private baseUrl = environment.apiUrl;

  constructor(private http: HttpClient) {}

  // ── Auth headers (JSON) ───────────────────────────────
  private getHeaders(): HttpHeaders {
    const token = localStorage.getItem("token");
    return new HttpHeaders({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });
  }

  // ── Auth headers (no Content-Type — for FormData) ─────
  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem("token");
    let headers = new HttpHeaders();
    if (token) {
      headers = headers.set("Authorization", `Bearer ${token}`);
    }
    return headers;
  }

  // ── Build HttpParams ──────────────────────────────────
  private buildParams(
    params?: PaginationParams | Record<string, any>,
  ): HttpParams {
    let httpParams = new HttpParams();
    if (!params) return httpParams;

    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        httpParams = httpParams.set(key, String(value));
      }
    });

    return httpParams;
  }

  // ── GET ───────────────────────────────────────────────
  get<T>(
    endpoint: string,
    params?: PaginationParams | Record<string, any>,
  ): Observable<T> {
    const finalParams = { ...params, _t: Date.now() };

    return this.http.get<T>(`${this.baseUrl}${endpoint}`, {
      headers: this.getHeaders(),
      params: this.buildParams(finalParams),
    });
  }

  // ── POST ─────────────────────────────────────────────
  post<T>(endpoint: string, data: any): Observable<T> {
    return this.http.post<T>(`${this.baseUrl}${endpoint}`, data, {
      headers: this.getHeaders(),
    });
  }

  // ── PUT ──────────────────────────────────────────────
  put<T>(endpoint: string, data: any): Observable<T> {
    return this.http.put<T>(`${this.baseUrl}${endpoint}`, data, {
      headers: this.getHeaders(),
    });
  }

  // ── DELETE ───────────────────────────────────────────
  delete<T>(endpoint: string, body?: any): Observable<T> {
    return this.http.delete<T>(`${this.baseUrl}${endpoint}`, {
      headers: this.getHeaders(),
      ...(body ? { body } : {}),
    });
  }

  // ── File upload (single file) ─────────────────────────
  uploadFile<T>(
    endpoint: string,
    file: File,
    params?: Record<string, any>,
  ): Observable<T> {
    const formData = new FormData();
    formData.append("file", file);

    return this.http.post<T>(`${this.baseUrl}${endpoint}`, formData, {
      headers: this.getAuthHeaders(),
      params: this.buildParams(params),
    });
  }

  // ── FormData POST ─────────────────────────────────────
  postFormData<T>(endpoint: string, formData: FormData): Observable<T> {
    return this.http.post<T>(`${this.baseUrl}${endpoint}`, formData, {
      headers: this.getAuthHeaders(),
    });
  }

  // ── FormData PUT ──────────────────────────────────────
  putFormData<T>(endpoint: string, formData: FormData): Observable<T> {
    return this.http.put<T>(`${this.baseUrl}${endpoint}`, formData, {
      headers: this.getAuthHeaders(),
    });
  }

  // ── Blob (file download) ──────────────────────────────
  getBlob(endpoint: string, params?: Record<string, any>): Observable<Blob> {
    return this.http.get(`${this.baseUrl}${endpoint}`, {
      headers: this.getAuthHeaders(),
      responseType: "blob",
      params: this.buildParams(params),
    });
  }

  // ── Upload with progress reporting ───────────────────
  uploadWithProgress<T>(
    endpoint: string,
    formData: FormData,
  ): Observable<HttpEvent<T>> {
    const req = new HttpRequest<FormData>(
      "POST",
      `${this.baseUrl}${endpoint}`,
      formData,
      {
        headers: this.getAuthHeaders(),
        reportProgress: true,
      },
    );
    return this.http.request<T>(req);
  }

  // ── DELETE with body ─────────────────────────────────
  deleteWithBody<T>(endpoint: string, body: any): Observable<T> {
    return this.http.delete<T>(`${this.baseUrl}${endpoint}`, {
      headers: this.getHeaders(),
      body,
    });
  }

  // ── POST and get Blob ─────────────────────────────────
  postBlob(endpoint: string, body: any): Observable<Blob> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.http
      .post(url, body, {
        headers: this.getHeaders(),
        responseType: "blob",
        observe: "response",
      })
      .pipe(
        map((response: HttpResponse<Blob>) => {
          const blob = response.body;
          if (!blob) throw new Error("Empty response body");
          return blob;
        }),
        catchError(async (err) => {
          if (err.error instanceof Blob) {
            const text = await err.error.text();
            try {
              const parsed = JSON.parse(text);
              throw { ...err, error: parsed };
            } catch {
              throw err;
            }
          }
          throw err;
        }),
      );
  }
}
