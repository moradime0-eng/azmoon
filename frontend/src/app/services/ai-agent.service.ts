"use strict";

import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { ApiService } from "./api.service";

import {
  AgentMessageRequest,
  AgentMessageResponse,
  AgentUploadResponse,
  AgentSessionState,
  KnowledgeDocument,
  KnowledgeSearchResult,
  ConversationContext,
  CapabilitiesResponse,
  OverviewResponse,
} from "../models/ai-agent.model";
import { AILanguage } from "../models/ai.model";

@Injectable({ providedIn: "root" })
export class AiAgentService {
  private readonly base = "/ai/agent";

  constructor(private api: ApiService) {}

  // ─── Conversation ─────────────────────────────────────

  sendMessage(request: AgentMessageRequest): Observable<AgentMessageResponse> {
    if (request.context) {
      console.debug("[AiAgentService] Sending context to backend:", {
        lastTestBank: request.context.lastTestBank,
        lastDataset: request.context.lastDataset,
        resourceCount: request.context.createdResources.length,
        slots: request.context.slots,
      });
    }
    return this.api.post<AgentMessageResponse>(
      `${this.base}/message`,
      request,
    );
  }

  uploadFile(
    file: File,
    extra?: {
      message?: string;
      sessionId?: string;
      language?: AILanguage;
      model?: string;
    },
  ): Observable<AgentUploadResponse> {
    const formData = new FormData();
    formData.append("file", file);
    if (extra?.message) formData.append("message", extra.message);
    if (extra?.sessionId) formData.append("sessionId", extra.sessionId);
    if (extra?.language) formData.append("language", extra.language);
    if (extra?.model) formData.append("model", extra.model);

    return this.api.postFormData<AgentUploadResponse>(
      `${this.base}/upload`,
      formData,
    );
  }

  // ─── Export ───────────────────────────────────────────

  exportResource(
    resourceType: "testbank" | "dataset" | "exam",
    resourceId: string,
    format?: string,
  ): Observable<Blob> {
    return this.api.postBlob(`${this.base}/export`, {
      resourceType,
      resourceId,
      format: format || "questions",
    });
  }

  // ─── Session ──────────────────────────────────────────

  getSession(sessionId: string): Observable<AgentSessionState> {
    const id = encodeURIComponent(sessionId);
    return this.api.get<AgentSessionState>(`${this.base}/session/${id}`);
  }

  resetSession(
    sessionId?: string,
  ): Observable<{ success: boolean; message: string }> {
    return this.api.post<{ success: boolean; message: string }>(
      `${this.base}/reset`,
      { sessionId },
    );
  }

  cancelWizard(sessionId: string): Observable<AgentMessageResponse> {
    const request: AgentMessageRequest = {
      message: "لغو",
      sessionId,
    };
    return this.sendMessage(request);
  }

  // ─── Schema ───────────────────────────────────────────

  getSchema(): Observable<{ success: boolean; schema: string }> {
    return this.api.get<{ success: boolean; schema: string }>(
      `${this.base}/schema`,
    );
  }

  // ─── Knowledge ────────────────────────────────────────

  listDocuments(
    sessionId?: string,
  ): Observable<{ success: boolean; documents: KnowledgeDocument[] }> {
    const q = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return this.api.get<{ success: boolean; documents: KnowledgeDocument[] }>(
      `${this.base}/knowledge/documents${q}`,
    );
  }

  searchKnowledge(
    query: string,
    sessionId?: string,
  ): Observable<{ success: boolean; results: KnowledgeSearchResult[] }> {
    return this.api.post<{ success: boolean; results: KnowledgeSearchResult[] }>(
      `${this.base}/knowledge/search`,
      { query, sessionId },
    );
  }

  deleteDocument(
    documentId: string,
  ): Observable<{ success: boolean; message: string }> {
    const id = encodeURIComponent(documentId);
    return this.api.delete<{ success: boolean; message: string }>(
      `${this.base}/knowledge/documents/${id}`,
    );
  }

  getUploadStatus(jobKey: string): Observable<AgentUploadResponse> {
    const key = encodeURIComponent(jobKey);
    return this.api.get<AgentUploadResponse>(
      `${this.base}/upload-status/${key}`,
    );
  }

  // ─── Overview & capabilities (new chat page) ──────────

  getOverview(): Observable<OverviewResponse> {
    return this.api.get<OverviewResponse>(`${this.base}/overview`);
  }

  getCapabilities(): Observable<CapabilitiesResponse> {
    return this.api.get<CapabilitiesResponse>(`${this.base}/capabilities`);
  }

  /** Download a previously generated Excel (base64 payload from chat). */
  exportGenerated(
    bufferBase64: string,
    filename?: string,
    title?: string,
  ): Observable<Blob> {
    return this.api.postBlob(`${this.base}/export-generated`, {
      bufferBase64,
      filename,
      title,
    });
  }
}