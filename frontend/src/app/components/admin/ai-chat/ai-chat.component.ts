"use strict";

import {
  Component,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  AfterViewChecked,
  HostBinding,
} from "@angular/core";
import { Router } from "@angular/router";
import { Subject, Subscription } from "rxjs";
import { takeUntil } from "rxjs/operators";

import { AiService } from "../../../services/ai.service";
import { AiAgentService } from "../../../services/ai-agent.service";
import { TestService } from "../../../services/test.service";
import {
  ConversationContext,
  createEmptyContext,
  updateContextWithResult,
  AgentMessageResponse,
  AgentResult,
  AgentCapability,
  SystemOverview,
  KnowledgeDocument,
  KnowledgeSearchResult,
} from "../../../models/ai-agent.model";
import {
  AIGeneratedQuestion,
  AIQuestionPreviewItem,
  AIQuestionType,
  AIDifficulty,
  AILanguage,
  AIModel,
  ChatMessage,
  ConversationSession,
  NotificationType,
} from "../../../models/ai.model";
import { TestBank, Dataset } from "../../../models/test.model";

// ─── Local types ────────────────────────────────────────────
type ChatConversation = ConversationSession & { agentSessionId: string };

interface Suggestion {
  text: string;
  icon?: string;
}

interface OpState {
  loading: boolean;
  /** HTML-ready plain text result (explain) or note (applied ops) */
  note?: string;
  error?: string;
}

interface ConversationGroup {
  key: string;
  label: string;
  items: ChatConversation[];
}

const STORAGE_THEME = "ai_theme";
const STORAGE_CONVERSATIONS = "ai_conversations_v2";
const MAX_CONVERSATIONS = 30;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ALLOWED_EXT = /\.(pdf|docx?|xlsx?|csv|txt|md|json|zip)$/i;

const FALLBACK_CAPABILITIES: AgentCapability[] = [
  { id: "create_testbank", icon: "school", color: "#6366F1", category: "ساخت", titleFa: "ساخت بانک سوال", titleEn: "Create question bank", exampleFa: "یک بانک سوال ریاضی با ۲۰ سوال تستی و سطح متوسط بساز", exampleEn: "", sendable: true },
  { id: "create_exam", icon: "assignment", color: "#0EA5E9", category: "ساخت", titleFa: "ساخت آزمون", titleEn: "Create exam", exampleFa: "یک آزمون بساز", exampleEn: "", sendable: true },
  { id: "create_dataset", icon: "dataset", color: "#F59E0B", category: "ساخت", titleFa: "ساخت دیتاست / پاسخنامه", titleEn: "Create dataset", exampleFa: "برای آخرین بانک سوال یک دیتاست بساز", exampleEn: "", sendable: true },
  { id: "create_survey", icon: "poll", color: "#EC4899", category: "ساخت", titleFa: "ساخت پرسشنامه", titleEn: "Create survey", exampleFa: "عنوان: پرسشنامه رضایت مشتری — با ۱۵ سوال، سوالات را خودت بساز", exampleEn: "", sendable: true },
  { id: "create_testgroup", icon: "groups", color: "#10B981", category: "ساخت", titleFa: "ساخت گروه آزمون", titleEn: "Create test group", exampleFa: "نام گروه: آزمون‌های ورودی ۱۴۰۵ — سازمان: دانشگاه نمونه", exampleEn: "", sendable: true },
  { id: "update_resource", icon: "edit", color: "#8B5CF6", category: "ویرایش", titleFa: "ویرایش هر بخش", titleEn: "Edit anything", exampleFa: "آخرین بانک سوال را ویرایش کن: عنوان=بانک ریاضی جدید", exampleEn: "", sendable: false },
  { id: "delete_resource", icon: "delete", color: "#EF4444", category: "حذف", titleFa: "حذف با تأیید", titleEn: "Delete with confirmation", exampleFa: "آخرین آزمون را حذف کن", exampleEn: "", sendable: false },
  { id: "add_question", icon: "help_center", color: "#14B8A6", category: "ویرایش", titleFa: "افزودن سوال به بانک", titleEn: "Add question to bank", exampleFa: "به آخرین بانک سوال یک سوال اضافه کن: سوال: پایتخت ایران چیست؟ گزینه‌ها: تهران|مشهد پاسخ صحیح: تهران", exampleEn: "", sendable: true },
  { id: "participants", icon: "person_add", color: "#06B6D4", category: "شرکت‌کننده", titleFa: "شرکت‌کننده تکی و گروهی", titleEn: "Participants", exampleFa: "شرکت‌کننده اضافه کن: نام=علی رضایی موبایل=09121234567 کد ملی=0012345678", exampleEn: "", sendable: false },
  { id: "list", icon: "list", color: "#64748B", category: "اطلاعات", titleFa: "لیست و آمار سیستم", titleEn: "List & stats", exampleFa: "وضعیت سیستم را نشان بده", exampleEn: "", sendable: true },
  { id: "export", icon: "download", color: "#84CC16", category: "خروجی", titleFa: "خروجی اکسل", titleEn: "Excel export", exampleFa: "خروجی اکسل آخرین بانک سوال را بده", exampleEn: "", sendable: true },
  { id: "upload_file", icon: "upload_file", color: "#F97316", category: "فایل", titleFa: "ساخت سوال از فایل", titleEn: "Questions from file", exampleFa: "از این فایل بانک سوال بساز", exampleEn: "", sendable: false },
  { id: "chat", icon: "smart_toy", color: "#6366F1", category: "گفتگو", titleFa: "چت آزاد و پرسش از فایل‌ها", titleEn: "Free chat", exampleFa: "بر اساس فایل‌های آپلودشده پاسخ سوالات من را بده", exampleEn: "", sendable: false },
];

@Component({
  selector: "app-ai-chat",
  templateUrl: "./ai-chat.component.html",
  styleUrls: ["./ai-chat.component.scss"],
  standalone: false,
})
export class AiChatComponent implements OnInit, OnDestroy, AfterViewChecked {
  @ViewChild("chatContainer") chatContainer?: ElementRef<HTMLDivElement>;
  @ViewChild("inputRef") inputRef?: ElementRef<HTMLTextAreaElement>;
  @ViewChild("fileInput") fileInput?: ElementRef<HTMLInputElement>;

  @HostBinding("class.dark") get isDark(): boolean {
    return this.theme === "dark";
  }

  // ── Theme / layout ──
  theme: "dark" | "light" = "dark";
  sidebarOpen = false;
  settingsOpen = false;
  genPanelOpen = false;
  dragOver = false;

  // ── Conversations ──
  conversations: ChatConversation[] = [];
  activeId = "";
  conversationSearch = "";

  // ── Composer / busy ──
  inputText = "";
  pendingFile: File | null = null;
  isBusy = false;
  elapsedSec = 0;
  lastUserText = "";

  // ── Models / health ──
  models: AIModel[] = [];
  selectedModel = "";
  showFreeOnly = true;
  isLoadingModels = false;
  healthOk: boolean | null = null;
  healthModel = "";
  language: AILanguage = "fa";

  // ── Panels data ──
  overview: SystemOverview | null = null;
  capabilities: AgentCapability[] = FALLBACK_CAPABILITIES;
  knowledgeDocs: KnowledgeDocument[] = [];
  knowledgeQuery = "";
  knowledgeResults: KnowledgeSearchResult[] = [];
  isSearchingKnowledge = false;

  // ── Quick generation ──
  testBanks: TestBank[] = [];
  genBankId = "";
  datasets: Dataset[] = [];
  genDatasetId = "";
  genTopic = "";
  genQuestionType: AIQuestionType = "test";
  genCount = 10;
  genDifficulty: AIDifficulty = "medium";
  genContext = "";
  genSource: "ai" | "dataset" = "ai";
  isGenerating = false;
  isSavingBank = false;
  previewItems: AIQuestionPreviewItem[] = [];
  previewWarnings: string[] = [];
  saveBankId = "";
  newBankTitle = "";
  opStates: Record<number, OpState> = {};

  // ── Suggestions / toast ──
  suggestions: Suggestion[] = [];
  toastMsg = "";
  toastKind: NotificationType = "info";
  toastVisible = false;

  private destroy$ = new Subject<void>();
  private activeSub: Subscription | null = null;
  private busyTimer: ReturnType<typeof setInterval> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private uploadPollTimer: ReturnType<typeof setTimeout> | null = null;
  private uploadAttempts = 0;
  copiedId = "";
  private shouldScroll = false;
  private loadingMsgId = "";
  private htmlCache = new Map<string, string>();

  // Typewriter animation
  private animatingId = "";
  private animShown = 0;
  private animTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private router: Router,
    private aiService: AiService,
    private aiAgentService: AiAgentService,
    private testService: TestService,
  ) {}

  // ════════════════════════════════════════════════
  // Lifecycle
  // ════════════════════════════════════════════════

  ngOnInit(): void {
    this.loadTheme();
    this.settingsOpen = typeof window !== "undefined" && window.innerWidth > 1150;
    this.loadConversations();
    if (!this.conversations.length) {
      this.createConversation(true);
    } else {
      this.activeId = this.conversations[0].id;
      this.ensureContext(this.activeConversation);
    }
    this.setDefaultSuggestions();
    this.checkHealth();
    this.loadModels();
    this.loadOverview();
    this.loadCapabilities();
    this.loadTestBanks();
    this.loadKnowledgeDocuments();
    this.focusInput();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.cancelBusy(false);
    this.stopTypewriter();
    if (this.busyTimer) clearInterval(this.busyTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.copyTimer) clearTimeout(this.copyTimer);
    if (this.uploadPollTimer) clearTimeout(this.uploadPollTimer);
  }

  ngAfterViewChecked(): void {
    if (this.shouldScroll) {
      this.shouldScroll = false;
      this.scrollToBottom();
    }
  }

  // ════════════════════════════════════════════════
  // Accessors
  // ════════════════════════════════════════════════

  get activeConversation(): ChatConversation | null {
    return this.conversations.find((c) => c.id === this.activeId) || null;
  }

  get messages(): ChatMessage[] {
    return this.activeConversation?.messages || [];
  }

  get activeTitle(): string {
    return this.activeConversation?.title || "دستیار هوشمند";
  }

  get resources(): ConversationContext["createdResources"] {
    return this.activeConversation?.context?.createdResources || [];
  }

  get filteredModels(): AIModel[] {
    return this.showFreeOnly
      ? this.models.filter((m) => m.isFree)
      : this.models;
  }

  get freeModelsCount(): number {
    return this.models.filter((m) => m.isFree).length;
  }

  get selectedCount(): number {
    return this.previewItems.filter((i) => i.selected).length;
  }

  get busyStatusText(): string {
    if (!this.isBusy) return "";
    const s = this.elapsedSec;
    if (s < 4) return "در حال ارسال درخواست…";
    if (s < 12) return "هوش مصنوعی در حال تحلیل درخواست…";
    if (s < 30) return "در حال پردازش… لطفاً صبر کنید";
    if (s < 90) return "عملیات‌های سنگین (ساخت بانک سوال) ممکن است چند دقیقه طول بکشند…";
    return "هنوز در حال انجام است… می‌توانید منتظر بمانید یا لغو کنید";
  }

  get inputPlaceholder(): string {
    const last = [...this.messages].reverse().find((m) => m.role === "assistant");
    const data = last?.data as AgentMessageResponse | undefined;
    if (data?.action === "awaiting_confirmation") {
      return "بله یا نه بنویسید… (یا از دکمه‌های پایین پیام استفاده کنید)";
    }
    if (data?.wizard?.field) {
      const f = data.wizard.field;
      const labels: Record<string, string> = {
        title: "عنوان را بنویسید…",
        target: "عنوان دقیق، شناسه یا «آخرین …» را بنویسید…",
        fields: "مثلاً: عنوان=عنوان جدید (یا فقط عنوان جدید)…",
        question: "متن سوال جدید را بنویسید…",
        organization: "نام سازمان را بنویسید…",
        name: "نام را بنویسید…",
      };
      return labels[f] || "پاسخ خود را بنویسید…";
    }
    return "هر دستوری بنویسید؛ مثلاً: یک بانک سوال ریاضی با ۲۰ سوال بساز…";
  }

  get groupedConversations(): ConversationGroup[] {
    const q = this.conversationSearch.trim().toLowerCase();
    const items = this.conversations.filter(
      (c) => !q || c.title.toLowerCase().includes(q),
    );
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const groups: ConversationGroup[] = [
      { key: "today", label: "امروز", items: [] },
      { key: "yesterday", label: "دیروز", items: [] },
      { key: "week", label: "۷ روز اخیر", items: [] },
      { key: "older", label: "قدیمی‌تر", items: [] },
    ];
    for (const c of items) {
      const t = new Date(c.updatedAt).getTime();
      if (now - t < day) groups[0].items.push(c);
      else if (now - t < 2 * day) groups[1].items.push(c);
      else if (now - t < 7 * day) groups[2].items.push(c);
      else groups[3].items.push(c);
    }
    return groups.filter((g) => g.items.length > 0);
  }

  // ════════════════════════════════════════════════
  // Conversations
  // ════════════════════════════════════════════════

  private uid(): string {
    return (
      Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10)
    );
  }

  private generateSessionId(): string {
    return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private ensureContext(conv: ChatConversation | null): void {
    if (conv && !conv.context) {
      conv.context = createEmptyContext();
    }
  }

  createConversation(silent = false): ChatConversation {
    const conv: ChatConversation = {
      id: this.uid(),
      agentSessionId: this.generateSessionId(),
      title: "گفتگوی جدید",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      context: createEmptyContext(),
    };
    this.conversations.unshift(conv);
    this.trimConversations();
    this.activeId = conv.id;
    this.addWelcomeMessage(conv);
    this.saveConversations();
    if (!silent) {
      this.inputText = "";
      this.pendingFile = null;
      this.setDefaultSuggestions();
      this.sidebarOpen = false;
      this.focusInput();
    }
    return conv;
  }

  newConversation(): void {
    if (this.isBusy) this.cancelBusy();
    this.createConversation();
  }

  loadConversation(id: string): void {
    if (this.isBusy) this.cancelBusy();
    this.activeId = id;
    this.ensureContext(this.activeConversation);
    this.pendingFile = null;
    this.sidebarOpen = false;
    this.restoreSuggestionsFromMessages();
    this.requestScroll();
    this.focusInput();
  }

  deleteConversation(id: string, ev: Event): void {
    ev.stopPropagation();
    this.conversations = this.conversations.filter((c) => c.id !== id);
    if (this.activeId === id) {
      if (this.conversations.length) {
        this.activeId = this.conversations[0].id;
        this.ensureContext(this.activeConversation);
      } else {
        this.createConversation(true);
      }
    }
    this.saveConversations();
    this.toast("گفتگو حذف شد", "info");
  }

  private trimConversations(): void {
    if (this.conversations.length > MAX_CONVERSATIONS) {
      this.conversations.length = MAX_CONVERSATIONS;
    }
  }

  private addWelcomeMessage(conv: ChatConversation): void {
    conv.messages.push({
      id: this.uid(),
      role: "assistant",
      type: "welcome",
      content: [
        "سلام! من **دستیار هوشمند آزمون** هستم 🤖",
        "",
        "می‌توانم برای شما **بسازم، ویرایش کنم یا حذف کنم**: بانک سوال، آزمون، دیتاست (پاسخنامه)، پرسشنامه، گروه آزمون و شرکت‌کننده — و از روی فایل‌های آپلودی هم سوال استخراج کنم.",
        "",
        "کافی است به زبان طبیعی بنویسید؛ مثلاً:",
        "• «یک بانک سوال ریاضی با ۲۰ سوال تستی بساز»",
        "• «آخرین آزمون را ویرایش کن: مدت=۶۰»",
        "• «عنوان: پرسشنامه رضایت مشتری — با ۱۵ سوال بساز»",
        "",
        "برای شروع، یکی از کارت‌های زیر را انتخاب کنید یا پیام خودتان را بنویسید 👇",
      ].join("\n"),
      timestamp: new Date(),
    });
  }

  private loadConversations(): void {
    try {
      const raw = localStorage.getItem(STORAGE_CONVERSATIONS);
      if (!raw) return;
      const parsed = JSON.parse(raw) as ChatConversation[];
      if (!Array.isArray(parsed)) return;
      this.conversations = parsed.map((c) => ({
        ...c,
        createdAt: new Date(c.createdAt),
        updatedAt: new Date(c.updatedAt),
        agentSessionId: c.agentSessionId || this.generateSessionId(),
        context: c.context || createEmptyContext(),
        messages: (c.messages || []).map((m) => ({
          ...m,
          timestamp: new Date(m.timestamp),
        })),
      }));
      this.trimConversations();
    } catch {
      this.conversations = [];
    }
  }

  private saveConversations(): void {
    try {
      localStorage.setItem(
        STORAGE_CONVERSATIONS,
        JSON.stringify(this.conversations),
      );
    } catch {
      // storage full — drop oldest conversations and retry once
      try {
        this.conversations.length = Math.min(this.conversations.length, 10);
        localStorage.setItem(
          STORAGE_CONVERSATIONS,
          JSON.stringify(this.conversations),
        );
      } catch {
        /* ignore */
      }
    }
  }

  private touchActiveConversation(): void {
    const conv = this.activeConversation;
    if (!conv) return;
    conv.updatedAt = new Date();
    if (conv.title === "گفتگوی جدید") {
      const firstUser = conv.messages.find((m) => m.role === "user");
      if (firstUser) {
        conv.title = firstUser.content.replace(/\n/g, " ").slice(0, 60);
      }
    }
    // move to top (most recent first)
    this.conversations = [
      conv,
      ...this.conversations.filter((c) => c.id !== conv.id),
    ];
  }

  // ════════════════════════════════════════════════
  // Messages helpers
  // ════════════════════════════════════════════════

  private addMsg(
    role: "user" | "assistant",
    content: string,
    opts?: {
      type?: ChatMessage["type"];
      data?: unknown;
      file?: ChatMessage["file"];
    },
  ): ChatMessage {
    const conv = this.activeConversation;
    const msg: ChatMessage = {
      id: this.uid(),
      role,
      type: opts?.type || "text",
      content,
      timestamp: new Date(),
      data: opts?.data,
      file: opts?.file,
    };
    if (conv) conv.messages.push(msg);
    this.requestScroll();
    return msg;
  }

  private addLoading(label?: string): ChatMessage {
    const msg = this.addMsg("assistant", label || "در حال پردازش…", {
      type: "loading",
    });
    this.loadingMsgId = msg.id;
    return msg;
  }

  private removeLoading(): void {
    const conv = this.activeConversation;
    if (!conv || !this.loadingMsgId) return;
    conv.messages = conv.messages.filter((m) => m.id !== this.loadingMsgId);
    this.loadingMsgId = "";
  }

  private requestScroll(): void {
    this.shouldScroll = true;
  }

  private scrollToBottom(): void {
    const el = this.chatContainer?.nativeElement;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }

  private focusInput(): void {
    setTimeout(() => this.inputRef?.nativeElement?.focus(), 60);
  }

  getDisplayContent(m: ChatMessage): string {
    if (this.animatingId === m.id) {
      return m.content.slice(0, this.animShown);
    }
    return m.content;
  }

  getResult(m: ChatMessage): AgentResult | undefined {
    const data = m.data as AgentMessageResponse | undefined;
    return data?.result;
  }

  isConfirmMessage(m: ChatMessage): boolean {
    const data = m.data as AgentMessageResponse | undefined;
    return !!data && data.action === "awaiting_confirmation";
  }

  formatTime(d: Date | string): string {
    try {
      return new Date(d).toLocaleTimeString("fa-IR", {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  trackByMsgId(_: number, m: ChatMessage): string {
    return m.id;
  }

  trackByConvId(_: number, c: ChatConversation): string {
    return c.id;
  }

  trackByIndex(i: number): number {
    return i;
  }

  // ════════════════════════════════════════════════
  // Markdown-lite (safe: escape first, then add our own tags)
  // ════════════════════════════════════════════════

  formatHtml(content: string): string {
    if (!content) return "";
    const cached = this.htmlCache.get(content);
    if (cached !== undefined) return cached;

    const codeBlocks: string[] = [];
    let text = String(content)
      .replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, _lang, code) => {
        codeBlocks.push(this.escapeHtml(String(code)));
        return `\u0000CODE${codeBlocks.length - 1}\u0000`;
      })
      .replace(/`(#[^`]+)`/g, (_m, code) => {
        codeBlocks.push(this.escapeHtml(String(code)));
        return `\u0000CODE${codeBlocks.length - 1}\u0000`;
      });

    const escaped = this.escapeHtml(text);
    const lines = escaped.split("\n");
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // code placeholder line
      const codeMatch = trimmed.match(/^\u0000CODE(\d+)\u0000$/);
      if (codeMatch) {
        out.push(
          `<pre class="md-code"><code>${codeBlocks[Number(codeMatch[1])] || ""}</code></pre>`,
        );
        i++;
        continue;
      }

      // table: header row + separator row
      if (
        trimmed.startsWith("|") &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) &&
        lines[i + 1].includes("-")
      ) {
        const rows: string[][] = [];
        const parseRow = (r: string) =>
          r
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim());
        rows.push(parseRow(line));
        i += 2;
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        const [head, ...body] = rows;
        out.push(
          `<table class="md-table"><thead><tr>${head
            .map((c) => `<th>${this.inlineMd(c)}</th>`)
            .join("")}</tr></thead><tbody>${body
            .map((r) => `<tr>${r.map((c) => `<td>${this.inlineMd(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`,
        );
        continue;
      }

      // headings
      const h = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        const lvl = Math.min(h[1].length + 2, 6);
        out.push(`<h${lvl}>${this.inlineMd(h[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // hr
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        out.push("<hr>");
        i++;
        continue;
      }

      // unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(`<li>${this.inlineMd(lines[i].trim().replace(/^[-*•]\s+/, ""))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // ordered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          items.push(`<li>${this.inlineMd(lines[i].trim().replace(/^\d+[.)]\s+/, ""))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // blockquote
      if (trimmed.startsWith("&gt;")) {
        out.push(`<blockquote>${this.inlineMd(trimmed.replace(/^&gt;\s?/, ""))}</blockquote>`);
        i++;
        continue;
      }

      if (!trimmed) {
        i++;
        continue;
      }

      // paragraph (merge following plain lines)
      const para: string[] = [this.inlineMd(line)];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|[-*•]\s|\d+[.)]\s|\|)/.test(lines[i].trim()) &&
        !/^\u0000CODE\d+\u0000$/.test(lines[i].trim())
      ) {
        para.push(this.inlineMd(lines[i]));
        i++;
      }
      out.push(`<p>${para.join("<br>")}</p>`);
    }

    let html = out.join("");
    html = html.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => {
      return `<code class="md-inline">${codeBlocks[Number(idx)] || ""}</code>`;
    });

    if (this.htmlCache.size > 400) this.htmlCache.clear();
    this.htmlCache.set(content, html);
    return html;
  }

  private escapeHtml(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  private inlineMd(escapedLine: string): string {
    let t = escapedLine;
    // links: [label](https://…)
    t = t.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_m, label, url) =>
        `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`,
    );
    // bold
    t = t.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    // italic
    t = t.replace(/(^|[^*])\*([^*\n]{1,200})\*/g, "$1<em>$2</em>");
    return t;
  }

  // Typewriter effect for assistant replies
  private startTypewriter(msg: ChatMessage): void {
    this.stopTypewriter();
    const len = msg.content.length;
    if (len < 60 || len > 9000) return;
    this.animatingId = msg.id;
    this.animShown = 0;
    const step = Math.max(3, Math.ceil(len / 140));
    this.animTimer = setInterval(() => {
      this.animShown += step;
      if (this.animShown >= len) {
        this.stopTypewriter();
        return;
      }
      this.scrollToBottom();
    }, 24);
  }

  private stopTypewriter(): void {
    if (this.animTimer) {
      clearInterval(this.animTimer);
      this.animTimer = null;
    }
    this.animatingId = "";
    this.animShown = 0;
  }

  // ════════════════════════════════════════════════
  // Sending flow
  // ════════════════════════════════════════════════

  onInputKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      this.onSend();
    }
  }

  autoResize(): void {
    const el = this.inputRef?.nativeElement;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 170) + "px";
  }

  onSend(): void {
    if (this.isBusy) return;
    const text = this.inputText.trim();
    if (this.pendingFile) {
      this.uploadFlow(text);
      return;
    }
    if (!text) return;
    this.inputText = "";
    this.autoResize();
    this.sendText(text);
  }

  canSend(): boolean {
    return !this.isBusy && (!!this.inputText.trim() || !!this.pendingFile);
  }

  sendSuggestion(s: Suggestion): void {
    if (this.isBusy) return;
    this.sendText(s.text);
  }

  sendCapability(cap: AgentCapability): void {
    const example = this.language === "en" ? cap.exampleEn || cap.exampleFa : cap.exampleFa;
    if (cap.id === "upload_file") {
      this.triggerFileInput();
      if (example) this.inputText = example;
      this.focusInput();
      return;
    }
    if (cap.sendable) {
      this.sendText(example);
    } else {
      this.inputText = example;
      this.focusInput();
      this.autoResize();
    }
  }

  confirmAction(yes: boolean): void {
    if (this.isBusy) return;
    this.sendText(yes ? "بله" : "نه");
  }

  regenerate(): void {
    if (this.isBusy || !this.lastUserText) return;
    this.sendText(this.lastUserText);
  }

  private buildHistory(limit = 12): { role: string; content: string }[] {
    return this.messages
      .filter(
        (m) =>
          (m.role === "user" || m.role === "assistant") &&
          m.type !== "loading" &&
          m.type !== "welcome",
      )
      .slice(-limit)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  }

  private sendText(text: string): void {
    const conv = this.activeConversation;
    if (!conv || !text.trim()) return;
    this.stopTypewriter();
    this.lastUserText = text;
    this.addMsg("user", text);
    this.touchActiveConversation();

    this.beginBusy("در حال پردازش درخواست شما…");
    this.addLoading();

    this.activeSub = this.aiAgentService
      .sendMessage({
        message: text,
        sessionId: conv.agentSessionId,
        language: this.language,
        model: this.selectedModel || undefined,
        history: this.buildHistory(),
        context: conv.context,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (resp) => {
          this.endBusy();
          this.handleAgentResponse(resp);
        },
        error: (err) => {
          this.endBusy();
          this.removeLoading();
          const msg = this.getErrorMessage(err);
          this.addMsg("assistant", `❌ ${msg}`, { type: "error" });
          this.toast(msg, "error");
          this.saveConversations();
        },
      });
  }

  private beginBusy(label: string): void {
    this.isBusy = true;
    this.elapsedSec = 0;
    if (this.busyTimer) clearInterval(this.busyTimer);
    this.busyTimer = setInterval(() => {
      this.elapsedSec++;
    }, 1000);
    void label;
  }

  private endBusy(): void {
    this.isBusy = false;
    if (this.busyTimer) {
      clearInterval(this.busyTimer);
      this.busyTimer = null;
    }
    this.elapsedSec = 0;
  }

  cancelBusy(showToast = true): void {
    if (this.activeSub) {
      this.activeSub.unsubscribe();
      this.activeSub = null;
    }
    if (this.uploadPollTimer) {
      clearTimeout(this.uploadPollTimer);
      this.uploadPollTimer = null;
    }
    this.endBusy();
    this.removeLoading();
    if (showToast) this.toast("عملیات لغو شد", "warning");
    this.saveConversations();
  }

  private handleAgentResponse(resp: AgentMessageResponse): void {
    this.removeLoading();
    const conv = this.activeConversation;
    if (!conv) return;

    const reply = (resp.reply || "پاسخی دریافت نشد.").trim();
    const msg = this.addMsg("assistant", reply, { data: resp });

    // persist context (last created resources…) for the next requests
    if (resp.result?.resourceId && resp.result?.resourceType) {
      conv.context = updateContextWithResult(
        conv.context ?? createEmptyContext(),
        resp.result,
      );
    }
    this.touchActiveConversation();
    this.saveConversations();

    if (resp.action === "executed" || resp.action === "tool_executed") {
      this.loadOverview();
      this.loadKnowledgeDocuments();
      this.loadTestBanks();
    }
    if (resp.export) {
      this.handleExportReady(resp.export);
    }

    this.updateSuggestions(resp);
    this.startTypewriter(msg);
    this.requestScroll();
  }

  private handleExportReady(exp: {
    resourceType: string;
    resourceId: string;
    resourceTitle?: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _hasBuffer?: boolean;
    _bufferBase64?: string;
    _filename?: string;
  }): void {
    const title = exp.resourceTitle || exp.resourceType || "export";
    const filename = `${title.replace(/[\\/:*?"<>|]/g, "_")}.xlsx`;
    const fail = () => {
      this.addMsg(
        "assistant",
        "❌ دانلود خودکار فایل انجام نشد. از دکمه «دانلود اکسل» روی پیام نتیجه استفاده کنید.",
        { type: "error" },
      );
    };
    if (exp._hasBuffer && exp._bufferBase64) {
      this.aiAgentService
        .exportGenerated(exp._bufferBase64, exp._filename || filename, title)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (blob) => this.downloadBlob(blob, exp._filename || filename),
          error: fail,
        });
      return;
    }
    if (
      exp.resourceId &&
      (exp.resourceType === "testbank" ||
        exp.resourceType === "dataset" ||
        exp.resourceType === "exam")
    ) {
      this.aiAgentService
        .exportResource(
          exp.resourceType,
          exp.resourceId,
        )
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (blob) => this.downloadBlob(blob, filename),
          error: fail,
        });
    }
  }

  // ════════════════════════════════════════════════
  // File upload
  // ════════════════════════════════════════════════

  triggerFileInput(): void {
    this.fileInput?.nativeElement?.click();
  }

  onFileSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.setPendingFile(file);
    input.value = "";
  }

  onDragOver(ev: DragEvent): void {
    ev.preventDefault();
    this.dragOver = true;
  }

  onDragLeave(ev: DragEvent): void {
    this.dragOver = false;
  }

  onDropFile(ev: DragEvent): void {
    ev.preventDefault();
    this.dragOver = false;
    const file = ev.dataTransfer?.files?.[0];
    if (file) this.setPendingFile(file);
  }

  private setPendingFile(file: File): void {
    if (file.size > MAX_FILE_SIZE) {
      this.toast("حجم فایل نباید بیشتر از ۵۰ مگابایت باشد", "error");
      return;
    }
    if (!ALLOWED_EXT.test(file.name)) {
      this.toast("فرمت فایل پشتیبانی نمی‌شود. مجاز: PDF, Word, Excel, CSV, TXT, JSON, ZIP", "error");
      return;
    }
    this.pendingFile = file;
    this.toast(`فایل «${file.name}» آماده ارسال است`, "success");
    this.focusInput();
  }

  removePendingFile(): void {
    this.pendingFile = null;
  }

  formatSize(bytes: number): string {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let i = 0;
    let v = bytes;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  private uploadFlow(text: string): void {
    const conv = this.activeConversation;
    const file = this.pendingFile;
    if (!conv || !file) return;
    this.stopTypewriter();
    this.lastUserText = text;
    this.addMsg("user", text || `📄 فایل: ${file.name}`, {
      type: "file-upload",
      file: { name: file.name, size: file.size, type: file.type, content: "" },
    });
    this.touchActiveConversation();
    this.beginBusy("در حال آپلود و پردازش فایل…");
    this.addLoading("📄 فایل در حال پردازش است…");
    this.inputText = "";
    this.autoResize();

    this.activeSub = this.aiAgentService
      .uploadFile(file, {
        message: text || undefined,
        sessionId: conv.agentSessionId,
        language: this.language,
        model: this.selectedModel || undefined,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (resp) => {
          if (resp.processing && resp.jobKey) {
            this.uploadAttempts = 0;
            this.pollUploadStatus(resp.jobKey);
            return;
          }
          this.pendingFile = null;
          this.endBusy();
          this.handleAgentResponse(
            resp as unknown as AgentMessageResponse,
          );
        },
        error: (err) => {
          this.pendingFile = null;
          this.endBusy();
          this.removeLoading();
          const msg = this.getErrorMessage(err);
          this.addMsg("assistant", `❌ ${msg}`, { type: "error" });
          this.toast(msg, "error");
          this.saveConversations();
        },
      });
  }

  private pollUploadStatus(jobKey: string): void {
    this.uploadAttempts++;
    if (this.uploadAttempts > 48) {
      this.endBusy();
      this.removeLoading();
      this.addMsg(
        "assistant",
        "⏱ پردازش فایل بیش از حد طول کشید. لطفاً بعد از چند لحظه دوباره تلاش کنید یا فایل را مجدداً ارسال کنید.",
        { type: "error" },
      );
      this.pendingFile = null;
      return;
    }
    this.uploadPollTimer = setTimeout(() => {
      this.aiAgentService
        .getUploadStatus(jobKey)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (resp) => {
            const status = (resp as { status?: string }).status;
            if (status === "done" || resp.reply) {
              this.pendingFile = null;
              this.endBusy();
              this.handleAgentResponse(
                resp as unknown as AgentMessageResponse,
              );
              return;
            }
            if (status === "error") {
              this.pendingFile = null;
              this.endBusy();
              this.removeLoading();
              this.addMsg(
                "assistant",
                resp.reply || "❌ خطا در پردازش فایل",
                { type: "error" },
              );
              return;
            }
            this.pollUploadStatus(jobKey);
          },
          error: () => this.pollUploadStatus(jobKey),
        });
    }, 2500);
  }

  // ════════════════════════════════════════════════
  // Suggestions
  // ════════════════════════════════════════════════

  private setDefaultSuggestions(): void {
    this.suggestions = [
      { text: "یک بانک سوال ریاضی با ۲۰ سوال تستی بساز", icon: "school" },
      { text: "وضعیت سیستم را نشان بده", icon: "monitoring" },
      { text: "راهنما", icon: "help" },
    ];
  }

  private restoreSuggestionsFromMessages(): void {
    const last = [...this.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.type !== "welcome");
    const data = last?.data as AgentMessageResponse | undefined;
    if (data) this.updateSuggestions(data);
    else this.setDefaultSuggestions();
  }

  private updateSuggestions(resp: AgentMessageResponse): void {
    if (resp.action === "awaiting_confirmation") {
      this.suggestions = [
        { text: "بله", icon: "check" },
        { text: "نه", icon: "close" },
        { text: "لغو", icon: "cancel" },
      ];
      return;
    }
    if (resp.action === "executed" && resp.result?.resourceType) {
      const t = resp.result.resourceType;
      const byType: Record<string, Suggestion[]> = {
        testbank: [
          { text: "برای این بانک دیتاست بساز", icon: "dataset" },
          { text: "یک آزمون با این بانک بساز", icon: "assignment" },
          { text: "خروجی اکسل این بانک سوال را بده", icon: "download" },
        ],
        dataset: [
          { text: "یک آزمون با این دیتاست بساز", icon: "assignment" },
          { text: "خروجی اکسل این دیتاست را بده", icon: "download" },
        ],
        exam: [
          { text: "لیست آزمون‌ها را نشان بده", icon: "list" },
          { text: "وضعیت سیستم را نشان بده", icon: "monitoring" },
        ],
        survey: [
          { text: "لیست پرسشنامه‌ها را نشان بده", icon: "poll" },
          { text: "آخرین پرسشنامه را ویرایش کن: توضیحات=نسخه جدید", icon: "edit" },
        ],
        testgroup: [{ text: "لیست گروه‌های آزمون را نشان بده", icon: "groups" }],
      };
      this.suggestions = byType[t] || [
        { text: "وضعیت سیستم را نشان بده", icon: "monitoring" },
      ];
      return;
    }
    if (resp.action === "file_processed" || resp.metadata) {
      this.suggestions = [
        { text: "از این فایل بانک سوال بساز", icon: "school" },
        { text: "این فایل را خلاصه کن", icon: "summarize" },
      ];
      return;
    }
    this.setDefaultSuggestions();
  }

  // ════════════════════════════════════════════════
  // Models / health / overview / capabilities
  // ════════════════════════════════════════════════

  checkHealth(): void {
    this.aiService
      .checkHealth()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.healthOk = r.success !== false;
          this.healthModel = r.model || "";
        },
        error: () => {
          this.healthOk = false;
        },
      });
  }

  loadModels(): void {
    this.isLoadingModels = true;
    this.aiService
      .getAvailableModels()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.isLoadingModels = false;
          this.models = r.models || [];
          if (!this.selectedModel && r.defaultModel) {
            this.selectedModel = "";
          }
        },
        error: () => {
          this.isLoadingModels = false;
        },
      });
  }

  selectModel(value: string): void {
    this.selectedModel = value;
    this.toast(
      value ? `مدل انتخاب شد: ${value}` : "مدل پیش‌فرض سرور استفاده می‌شود",
      "info",
    );
  }

  onModelSelectChange(ev: Event): void {
    this.selectModel((ev.target as HTMLSelectElement).value);
  }

  loadOverview(): void {
    this.aiAgentService
      .getOverview()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (r.success) this.overview = r.overview;
        },
        error: () => undefined,
      });
  }

  loadCapabilities(): void {
    this.aiAgentService
      .getCapabilities()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (r.success && r.capabilities?.length) {
            this.capabilities = r.capabilities;
          }
        },
        error: () => undefined,
      });
  }

  // ════════════════════════════════════════════════
  // Knowledge base panel
  // ════════════════════════════════════════════════

  loadKnowledgeDocuments(): void {
    const conv = this.activeConversation;
    this.aiAgentService
      .listDocuments(conv?.agentSessionId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.knowledgeDocs = r.documents || [];
        },
        error: () => {
          this.knowledgeDocs = [];
        },
      });
  }

  searchKnowledge(): void {
    const q = this.knowledgeQuery.trim();
    if (!q) return;
    this.isSearchingKnowledge = true;
    this.aiAgentService
      .searchKnowledge(q, this.activeConversation?.agentSessionId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.isSearchingKnowledge = false;
          this.knowledgeResults = r.results || [];
          if (!this.knowledgeResults.length) {
            this.toast("نتیجه‌ای در اسناد آپلودشده یافت نشد", "warning");
          }
        },
        error: (err) => {
          this.isSearchingKnowledge = false;
          this.toast(this.getErrorMessage(err), "error");
        },
      });
  }

  deleteKnowledgeDoc(id: string): void {
    this.aiAgentService
      .deleteDocument(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.knowledgeDocs = this.knowledgeDocs.filter((d) => d._id !== id);
          this.toast("سند حذف شد", "success");
        },
        error: (err) => this.toast(this.getErrorMessage(err), "error"),
      });
  }

  // ════════════════════════════════════════════════
  // Quick question generation + preview
  // ════════════════════════════════════════════════

  loadTestBanks(): void {
    this.testService
      .getTestBanks({ page: 1, limit: 100, sortBy: "createdAt", sortOrder: "desc" })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (r.success) this.testBanks = r.testBanks || [];
        },
        error: () => {
          this.testBanks = [];
        },
      });
  }

  onGenBankChange(bankId: string): void {
    this.genBankId = bankId;
    this.genDatasetId = "";
    this.datasets = [];
    if (!bankId) return;
    this.testService
      .getDatasets(bankId, { page: 1, limit: 100 })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (r.success) this.datasets = r.datasets || [];
        },
        error: () => {
          this.datasets = [];
        },
      });
  }

  generateQuestions(): void {
    if (this.isGenerating || this.isBusy) return;
    const topic = this.genTopic.trim();
    if (topic.length < 3) {
      this.toast("موضوع سوال را وارد کنید (حداقل ۳ کاراکتر)", "warning");
      return;
    }
    if (this.genSource === "dataset" && !this.genDatasetId) {
      this.toast("ابتدا بانک و دیتاست را انتخاب کنید", "warning");
      return;
    }
    this.isGenerating = true;
    const model = this.selectedModel || undefined;
    const obs =
      this.genSource === "dataset"
        ? this.aiService.generateQuestionsFromDataset({
            datasetId: this.genDatasetId,
            topic,
            questionType: this.genQuestionType,
            count: this.genCount,
            difficulty: this.genDifficulty,
            language: this.language,
            model,
          })
        : this.aiService.generateTestBankQuestions({
            topic,
            questionType: this.genQuestionType,
            count: this.genCount,
            difficulty: this.genDifficulty,
            language: this.language,
            context: this.genContext.trim() || undefined,
            model,
          });
    obs.pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.isGenerating = false;
        const questions = r.questions || [];
        this.previewItems = questions.map((q) => ({
          question: q,
          selected: true,
          expanded: false,
          edited: false,
        }));
        this.previewWarnings = r.warnings || [];
        if (questions.length) {
          this.addMsg(
            "assistant",
            `✅ ${questions.length} سوال تولید شد. پایین پیام می‌توانید آن‌ها را ویرایش کنید، انتخاب کنید و در بانک سوال ذخیره نمایید.`,
          );
          this.toast(`${questions.length} سوال تولید شد`, "success");
        } else {
          this.toast("سوالی تولید نشد. دوباره تلاش کنید", "warning");
        }
        this.saveConversations();
      },
      error: (err) => {
        this.isGenerating = false;
        this.toast(this.getErrorMessage(err), "error");
      },
    });
  }

  toggleItem(i: number): void {
    const item = this.previewItems[i];
    if (item) item.expanded = !item.expanded;
  }

  toggleSelect(i: number): void {
    const item = this.previewItems[i];
    if (item) item.selected = !item.selected;
  }

  selectAllPreview(): void {
    this.previewItems.forEach((i) => (i.selected = true));
  }

  deselectAllPreview(): void {
    this.previewItems.forEach((i) => (i.selected = false));
  }

  removeItem(i: number): void {
    this.previewItems.splice(i, 1);
    delete this.opStates[i];
  }

  clearPreview(): void {
    this.previewItems = [];
    this.previewWarnings = [];
    this.opStates = {};
  }

  markItemEdited(i: number): void {
    const item = this.previewItems[i];
    if (item) item.edited = true;
  }

  setCorrectOption(i: number, j: number): void {
    const item = this.previewItems[i];
    if (!item) return;
    item.question.options?.forEach((o, idx) => {
      o.isCorrect = idx === j;
    });
    item.question.correctAnswer = j;
    item.edited = true;
  }

  opState(i: number): OpState {
    return this.opStates[i] ?? { loading: false };
  }

  getQuestionTypeLabel(t: string): string {
    const map: Record<string, string> = {
      test: "تستی",
      descriptive: "تشریحی",
      numerical: "عددی",
    };
    return map[t] || t;
  }

  runInlineOp(i: number, type: "improve" | "translate" | "adjust" | "explain"): void {
    const item = this.previewItems[i];
    if (!item || this.opStates[i]?.loading) return;
    const question = item.question;
    this.opStates[i] = { loading: true };

    const done = (note?: string) => {
      this.opStates[i] = { loading: false, note };
    };
    const fail = (err: unknown) => {
      this.opStates[i] = {
        loading: false,
        error: this.getErrorMessage(err),
      };
    };

    if (type === "improve") {
      this.aiService
        .improveQuestion({
          question,
          improvements: ["clarity", "accuracy"],
          language: this.language,
        })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            item.question = r.improved;
            item.edited = true;
            done(r.reasoning || "سوال بهبود یافت و جایگزین شد.");
          },
          error: fail,
        });
    } else if (type === "translate") {
      const target: AILanguage = this.language === "fa" ? "en" : "fa";
      this.aiService
        .translateQuestion({ question, targetLanguage: target })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            item.question = r.translated;
            item.edited = true;
            done(`ترجمه به ${target === "fa" ? "فارسی" : "انگلیسی"} اعمال شد.`);
          },
          error: fail,
        });
    } else if (type === "adjust") {
      const order: AIDifficulty[] = ["easy", "medium", "hard"];
      const cur = order.indexOf(this.genDifficulty);
      const locked = order[Math.min(cur + 1, 2)];
      this.aiService
        .adjustDifficulty({
          question,
          targetDifficulty: locked,
          language: this.language,
        })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            item.question = r.adjusted;
            item.edited = true;
            done(r.reasoning || `سطح دشواری به ${locked} تغییر کرد.`);
          },
          error: fail,
        });
    } else {
      this.aiService
        .explainQuestion({ question, language: this.language })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            const e = r.explanation;
            const text = [
              e.summary,
              ...(e.steps?.length
                ? ["", "مراحل حل:", ...e.steps.map((s, idx) => `${idx + 1}. ${s}`)]
                : []),
              ...(e.commonMistakes?.length
                ? ["", "اشتباهات رایج:", ...e.commonMistakes.map((s) => `• ${s}`)]
                : []),
            ]
              .filter(Boolean)
              .join("\n");
            done(text);
          },
          error: fail,
        });
    }
  }

  private toBankQuestions(
    items: AIQuestionPreviewItem[],
    startOrder: number,
  ): Record<string, unknown>[] {
    return items.map((item, idx) => {
      const q = item.question;
      return {
        questionText: q.questionText,
        questionType: q.questionType,
        options: (q.options || []).map((o) => ({
          text: o.text,
          isCorrect: !!o.isCorrect,
        })),
        weight: q.weight || 1,
        order: startOrder + idx,
        unit: q.unit || "",
        answerGuide: q.answerGuide || "",
        numericalTolerance: q.numericalTolerance ?? 0,
        correctAnswer: q.correctAnswer ?? null,
      };
    });
  }

  saveToTestBank(): void {
    const selected = this.previewItems.filter((i) => i.selected);
    if (!selected.length) {
      this.toast("حداقل یک سوال انتخاب کنید", "warning");
      return;
    }
    const creatingNew = !this.saveBankId && !!this.newBankTitle.trim();
    if (!this.saveBankId && !creatingNew) {
      this.toast("بانک سوال مقصد را انتخاب کنید یا عنوان بانک جدید بنویسید", "warning");
      return;
    }
    this.isSavingBank = true;

    const finishNewBank = (bank: TestBank) => {
      this.isSavingBank = false;
      const bankId = bank._id || "";
      const result: AgentResult = {
        resourceType: "testbank",
        resourceId: bankId,
        title: bank.title,
        questionCount: selected.length,
      };
      const conv = this.activeConversation;
      if (conv) {
        conv.context = updateContextWithResult(
          conv.context ?? createEmptyContext(),
          result,
        );
      }
      this.addMsg(
        "assistant",
        `✅ ${selected.length} سوال در بانک «${bank.title}» ذخیره شد.`,
        { type: "save-confirm", data: { result } as AgentMessageResponse },
      );
      this.toast("سوالات ذخیره شدند", "success");
      this.loadTestBanks();
      this.saveConversations();
    };

    if (creatingNew) {
      this.testService
        .createTestBank({
          title: this.newBankTitle.trim(),
          testType: this.genTopic.trim() || "عمومی",
          questionMode:
            this.genQuestionType === "mixed"
              ? "mixed"
              : this.genQuestionType,
          description: this.genContext.trim(),
          questions: this.toBankQuestions(selected, 0) as never,
        })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            if (r.success && r.testBank) finishNewBank(r.testBank);
            else {
              this.isSavingBank = false;
              this.toast("خطا در ساخت بانک سوال", "error");
            }
          },
          error: (err) => {
            this.isSavingBank = false;
            this.toast(this.getErrorMessage(err), "error");
          },
        });
      return;
    }

    const bankId = this.saveBankId;
    this.testService
      .getTestBankById(bankId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (!res.success) {
            this.isSavingBank = false;
            this.toast("خطا در بارگذاری بانک سوال", "error");
            return;
          }
          const bank = res.testBank;
          const existing = (bank.questions as unknown[]) || [];
          this.testService
            .updateTestBank(bankId, {
              ...bank,
              questions: [
                ...existing,
                ...this.toBankQuestions(selected, existing.length),
              ] as never,
            })
            .pipe(takeUntil(this.destroy$))
            .subscribe({
              next: (r) => {
                this.isSavingBank = false;
                if (r.success) {
                  finishNewBank({ ...bank, title: bank.title });
                } else {
                  this.toast("خطا در ذخیره‌سازی", "error");
                }
              },
              error: (err) => {
                this.isSavingBank = false;
                this.toast(this.getErrorMessage(err), "error");
              },
            });
        },
        error: (err) => {
          this.isSavingBank = false;
          this.toast(this.getErrorMessage(err), "error");
        },
      });
  }

  downloadPreviewCsv(): void {
    const selected = this.previewItems.filter((i) => i.selected);
    if (!selected.length) {
      this.toast("حداقل یک سوال انتخاب کنید", "warning");
      return;
    }
    const esc = (v: unknown) =>
      `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows: string[][] = [
      ["ردیف", "متن سوال", "نوع", "گزینه‌ها", "پاسخ صحیح", "راهنمای پاسخ", "وزن"],
    ];
    selected.forEach((item, idx) => {
      const q = item.question;
      const opts = (q.options || []).map((o) => o.text).join(" | ");
      const correct =
        q.questionType === "test"
          ? (q.options || []).find((o) => o.isCorrect)?.text || ""
          : q.answerGuide || q.correctAnswer || "";
      rows.push([
        String(idx + 1),
        q.questionText,
        this.getQuestionTypeLabel(q.questionType),
        opts,
        String(correct),
        q.answerGuide || "",
        String(q.weight || 1),
      ]);
    });
    const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    this.downloadBlob(blob, `questions-${Date.now()}.csv`);
    this.toast("فایل CSV دانلود شد", "success");
  }

  // ════════════════════════════════════════════════
  // Resources actions
  // ════════════════════════════════════════════════

  resourceIcon(type?: string): string {
    const map: Record<string, string> = {
      testbank: "school",
      dataset: "dataset",
      exam: "assignment",
      survey: "poll",
      testgroup: "groups",
      participant: "person",
      participant_group: "person_add",
      knowledge_document: "description",
      result: "fact_check",
    };
    return map[type || ""] || "inventory_2";
  }

  resourceLabel(type?: string): string {
    const map: Record<string, string> = {
      testbank: "بانک سوال",
      dataset: "دیتاست",
      exam: "آزمون",
      survey: "پرسشنامه",
      testgroup: "گروه آزمون",
      participant: "شرکت‌کننده",
      participant_group: "گروه شرکت‌کنندگان",
      knowledge_document: "سند دانش",
    };
    return map[type || ""] || type || "منبع";
  }

  canNavigate(result?: AgentResult): boolean {
    return !!(
      result?.resourceId &&
      ["testbank", "dataset", "exam", "survey"].includes(
        result.resourceType || "",
      )
    );
  }

  canExport(result?: AgentResult): boolean {
    return !!(
      result?.resourceId &&
      ["testbank", "dataset", "exam"].includes(result.resourceType || "")
    );
  }

  navigateToResource(result?: AgentResult): void {
    if (!result?.resourceId) return;
    const id = result.resourceId;
    switch (result.resourceType) {
      case "testbank":
        this.router.navigate(["/admin/testbanks/edit", id]);
        break;
      case "exam":
        this.router.navigate(["/admin/tests", id]);
        break;
      case "survey":
        this.router.navigate(["/admin/surveys/edit", id]);
        break;
      case "dataset": {
        const parentId = this.activeConversation?.context?.slots?.testBankId;
        if (parentId) {
          this.router.navigate(["/admin/testbanks", parentId, "datasets"]);
        } else {
          this.router.navigate(["/admin/testbanks"]);
        }
        break;
      }
      default:
        this.router.navigate(["/admin"]);
    }
  }

  exportResource(result?: AgentResult): void {
    if (!result?.resourceId || !this.canExport(result)) return;
    const type = result.resourceType as "testbank" | "dataset" | "exam";
    const filename = `${(result.title || type).replace(/[\\/:*?"<>|]/g, "_")}.xlsx`;
    this.toast("در حال آماده‌سازی فایل اکسل…", "info");
    this.aiAgentService
      .exportResource(type, result.resourceId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (blob) => {
          this.downloadBlob(blob, filename);
          this.toast("فایل اکسل دانلود شد", "success");
        },
        error: (err) => this.toast(this.getErrorMessage(err), "error"),
      });
  }

  downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  copyText(text: string, id?: string): void {
    const done = () => {
      if (id) {
        this.copiedId = id;
        if (this.copyTimer) clearTimeout(this.copyTimer);
        this.copyTimer = setTimeout(() => (this.copiedId = ""), 2000);
      }
      this.toast("کپی شد", "success");
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => this.toast("کپی ناموفق بود", "error"));
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        done();
      } catch {
        this.toast("کپی ناموفق بود", "error");
      }
      document.body.removeChild(ta);
    }
  }

  // ════════════════════════════════════════════════
  // Misc UI
  // ════════════════════════════════════════════════

  toggleTheme(): void {
    this.theme = this.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(STORAGE_THEME, this.theme);
    } catch {
      /* ignore */
    }
  }

  private loadTheme(): void {
    try {
      const t = localStorage.getItem(STORAGE_THEME);
      if (t === "light" || t === "dark") this.theme = t;
    } catch {
      /* ignore */
    }
  }

  toggleSidebar(): void {
    this.sidebarOpen = !this.sidebarOpen;
  }

  closeSidebar(): void {
    this.sidebarOpen = false;
  }

  toggleSettings(): void {
    this.settingsOpen = !this.settingsOpen;
  }

  goDashboard(): void {
    this.router.navigate(["/admin"]);
  }

  setLanguage(lang: AILanguage): void {
    this.language = lang;
  }

  toast(msg: string, kind: NotificationType): void {
    this.toastMsg = msg;
    this.toastKind = kind;
    this.toastVisible = true;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastVisible = false), 3500);
  }

  get toastIcon(): string {
    const map: Record<NotificationType, string> = {
      success: "check_circle",
      error: "error",
      warning: "warning",
      info: "info",
    };
    return map[this.toastKind];
  }

  getErrorMessage(err: unknown): string {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const e = err as any;
    const m =
      e?.error?.message ||
      e?.error?.error?.message ||
      e?.message ||
      "";
    if (typeof m === "string" && m.trim()) {
      if (m.includes("429") || m.includes("Rate limited") || m.includes("بیش از حد مجاز"))
        return "تعداد درخواست‌ها بیش از حد مجاز است؛ چند لحظه صبر کنید و دوباره تلاش کنید.";
      if (m.includes("timed out") || m.includes("timeout"))
        return "درخواست زمان‌بر بود. لطفاً دوباره تلاش کنید.";
      if (m.includes("not configured") || m.includes("API_KEY"))
        return "سرویس هوش مصنوعی روی سرور پیکربندی نشده است (OPENROUTER_API_KEY).";
      return m.slice(0, 300);
    }
    if (e?.status === 0) return "اتصال به سرور برقرار نشد. اتصال اینترنت/سرور را بررسی کنید.";
    return "خطایی رخ داد. لطفاً دوباره تلاش کنید.";
  }
}
