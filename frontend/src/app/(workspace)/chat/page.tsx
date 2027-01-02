"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  Braces,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Menu,
  MoreHorizontal,
  Printer,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api, Citation, fetchDocumentBlob, friendlyModelMessage, streamChat, ToolCallEvent } from "../../../lib/api";
import type { DocumentChunk, KbDocument, McpTool, SharedConversationInfo, ShareListItem } from "../../../lib/api";
import {
  formatDateTime,
  formatExportTime,
  isExpiredAt,
  localDateStamp,
  localTimezoneLabel,
  parseBackendDate,
  toLocalIso,
} from "../../../lib/time";
import {
  exportChatPdf,
  openRenderedPrintFallback,
  type CitationAppendixMode,
  type PdfTemplate,
} from "../../../lib/exportChatPdf";
import { MarkdownView } from "../../../components/MarkdownView";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AsyncListState } from "../../../components/AsyncListState";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolCalls?: ToolCallEvent[];
  stopped?: boolean;
  error?: string;
  kbUsed?: boolean;
  /** 落库消息 ID（>0 时可用于点赞/点踩反馈） */
  serverId?: number;
  /** 回答反馈：like / dislike / null */
  feedback?: string | null;
  /** ISO 时间戳：JSON 导出审计用（缺失内容 #17） */
  createdAt?: string;
  /** 停止生成后的服务端落库同步状态 */
  persistState?: "syncing" | "saved" | "unsaved";
  /** 本次提问生效的阈值（0 表示本轮关闭了阈值过滤） */
  thresholdUsed?: number | null;
}

const SENSITIVE_HEADER_KEYS = new Set([
  "user-agent",
  "host",
  "accept",
  "accept-encoding",
  "accept-language",
  "connection",
  "content-length",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-dest",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
]);

/** 清理工具返回中的上游响应头等原始细节，只保留业务结果并限制长度 */
function sanitizeToolResult(raw: string): string {
  let cleaned = raw;
  try {
    const parsed = JSON.parse(raw);
    const stripHeaders = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(stripHeaders);
      if (node && typeof node === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          const lower = k.toLowerCase();
          if (lower === "headers" && v && typeof v === "object") continue;
          if (SENSITIVE_HEADER_KEYS.has(lower)) continue;
          out[k] = stripHeaders(v);
        }
        return out;
      }
      return node;
    };
    cleaned = JSON.stringify(stripHeaders(parsed), null, 2);
  } catch {
    cleaned = raw
      .split(/\r?\n/)
      .filter((line) => !/^(user-agent|host|accept-encoding|content-length|connection|x-forwarded-[\w-]+)\s*:/i.test(line.trim()))
      .join("\n");
  }
  return cleaned;
}

/** 工具调用卡片（B-9）：默认折叠，点击标题展开入参/返回详情 */
function ToolCallCard({ tc, cardBg, subtleText }: { tc: ToolCallEvent; cardBg: string; subtleText: string }) {
  const [open, setOpen] = useState(false);
  const [fullResult, setFullResult] = useState(false);
  const failed = tc.result && (tc.result.includes("失败") || tc.result.includes("错误"));
  const cleanedResult = tc.result ? sanitizeToolResult(tc.result) : "";
  const resultLimit = 1200;
  const longResult = cleanedResult.length > resultLimit;
  const shownResult = fullResult || !longResult ? cleanedResult : `${cleanedResult.slice(0, resultLimit)}…`;
  return (
    <div className={`px-3 py-2 rounded-xl border text-xs ${cardBg}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 font-medium text-[#2563EB] text-left"
        aria-expanded={open}
      >
        <Wrench className="w-3.5 h-3.5 shrink-0" />
        <span className="flex-1 min-w-0 truncate">调用工具：{tc.name}</span>
        {failed && (
          <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/15 text-[#DC2626] text-[10px] font-semibold shrink-0">
            异常
          </span>
        )}
        {open ? (
          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        )}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5">
          {tc.arguments && (
            <div className={`text-[11px] font-mono break-all whitespace-pre-wrap ${subtleText}`}>
              入参：{tc.arguments}
            </div>
          )}
          {tc.result && (
            <div className={`text-[11px] break-all whitespace-pre-wrap ${subtleText}`}>
              <div>返回摘要：</div>
              <pre className="mt-1 max-h-64 overflow-y-auto font-mono whitespace-pre-wrap">{shownResult}</pre>
              {longResult && (
                <button
                  type="button"
                  onClick={() => setFullResult((v) => !v)}
                  className="mt-1 text-[#2563EB] hover:underline"
                >
                  {fullResult ? "收起" : `展开完整返回（${cleanedResult.length} 字符）`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const BUILTIN_TOOLS = [
  { name: "getCurrentTime", label: "获取当前时间", description: "按北京时间返回当前日期时间" },
  { name: "getKnowledgeBaseStats", label: "查询知识库统计", description: "查询知识库名称、已就绪/失败文档数与分块总数" },
  { name: "listMcpTools", label: "列出外部 MCP 工具", description: "列出当前租户已启用的 MCP 工具及参数说明" },
  { name: "callMcpTool", label: "调用外部 MCP 工具", description: "调用已启用的外部 MCP 工具（禁用后所有外部工具均不可用）" },
];

/** 已选知识库时的快捷问题（基于资料检索 + 引用溯源） */
const KB_QUICK_QUESTIONS = [
  "总结当前知识库的核心内容",
  "列出文档中提到的关键技术指标",
  "对比不同方案的优缺点与适用场景",
  "提取文档中的关键步骤与注意事项",
];

/** 未选择知识库时的通用快捷问题（通用问答模式，不涉及引用） */
const GENERAL_QUICK_QUESTIONS = [
  "帮我梳理本周的工作重点",
  "写一封得体的项目进度同步邮件",
  "解释一下 RAG 与向量检索的区别",
  "如何设计一个可扩展的微服务架构",
];

/** 自定义小时下拉选项值 */
const CUSTOM_EXPIRY_VALUE = -1;

/**
 * 把当前分享的到期时间映射到弹窗的有效期选项（永久 / 1 天 / 7 天 / 30 天 / 自定义小时）：
 * 预设档位附近（容差 15 分钟）匹配预设；非预设小时数自动回填到“自定义小时”，避免误覆盖。
 */
function mapExpirySelection(expiresAt?: string | null): { value: number; customHours: string } {
  if (!expiresAt || isExpiredAt(expiresAt)) return { value: 0, customHours: "48" };
  const d = parseBackendDate(expiresAt);
  const remainingMs = d.getTime() - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return { value: 0, customHours: "48" };
  const hours = remainingMs / 3_600_000;
  const presets = [24, 168, 720];
  for (const preset of presets) {
    if (Math.abs(preset - hours) <= 0.25) return { value: preset, customHours: String(preset) };
  }
  const custom = Math.max(1, Math.min(8760, Math.round(hours)));
  return { value: CUSTOM_EXPIRY_VALUE, customHours: String(custom) };
}

export default function ChatPage() {
  const {
    darkMode,
    language,
    tenantRole,
    knowledgeBases,
    knowledgeBasesLoading,
    knowledgeBasesError,
    selectedKbId,
    setSelectedKbId,
    loadKnowledgeBases,
    conversations,
    activeConversationId,
    setActiveConversationId,
    upsertConversation,
    patchConversationKb,
    loadConversations,
    streaming,
    setStreaming,
    setSidebarOpen,
    showToast,
  } = useWorkspaceStore();
  const isViewer = tenantRole === "VIEWER";

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyRetryTick, setHistoryRetryTick] = useState(0);
  const [input, setInput] = useState("");
  const [topK, setTopK] = useState(4);
  const [carryHistory, setCarryHistory] = useState(true);
  /** 高级参数折叠区（缺失内容 #10）：相关性阈值，null = 跟随服务端默认（当前 0.50） */
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [minScore, setMinScore] = useState<number | null>(null);
  const [coldStartHint, setColdStartHint] = useState(false);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [activeCitationKey, setActiveCitationKey] = useState<string | null>(null);
  const [previewCitation, setPreviewCitation] = useState<Citation | null>(null);
  /** 原文档全文预览（与单分块详情抽屉区分） */
  const [docPreviewCitation, setDocPreviewCitation] = useState<{ citation: Citation; kbId: number | null } | null>(null);
  const [docPreviewChunks, setDocPreviewChunks] = useState<DocumentChunk[]>([]);
  const [docPreviewMeta, setDocPreviewMeta] = useState<KbDocument | null>(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);
  const [docPreviewError, setDocPreviewError] = useState<string | null>(null);
  const [docFileBusy, setDocFileBusy] = useState<"download" | "open" | null>(null);
  const docPreviewContainerRef = useRef<HTMLDivElement>(null);
  const docPreviewSeqRef = useRef(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareInfo, setShareInfo] = useState<SharedConversationInfo | null>(null);
  const [shareExpiry, setShareExpiry] = useState(0);
  const [customHoursInput, setCustomHoursInput] = useState("48");
  /** 用户是否在本次弹窗中实际改过有效期（未改则不提交 expiresInHours，避免静默改配置） */
  const [shareExpiryTouched, setShareExpiryTouched] = useState(false);
  /** 当前分享是否已设置访问密码（弹窗回填提示：已设置密码，留空表示不修改） */
  const [shareHasPassword, setShareHasPassword] = useState(false);
  /** 当前分享的实际到期时间（展示给用户核对） */
  const [shareCurrentExpiresAt, setShareCurrentExpiresAt] = useState<string | null>(null);
  const [sharePassword, setSharePassword] = useState("");
  const [shareList, setShareList] = useState<ShareListItem[]>([]);
  const [shareListLoading, setShareListLoading] = useState(false);
  const [shareListError, setShareListError] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  /** 分享生成失败信息（P0-2）：持久展示在面板内，支持直接重试 */
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareRevokeTarget, setShareRevokeTarget] = useState<
    { kind: "current" } | { kind: "item"; id: number; title?: string } | null
  >(null);
  /** 当前租户已启用的 MCP 工具（Agent 能力可见化，支持查看与临时禁用） */
  const [mcpToolDetails, setMcpToolDetails] = useState<McpTool[]>([]);
  const [toolDialogOpen, setToolDialogOpen] = useState(false);
  const [disabledTools, setDisabledTools] = useState<string[]>([]);
  const [streamElapsed, setStreamElapsed] = useState(0);
  const [streamSlow, setStreamSlow] = useState(false);
  /** 引用阈值：0 表示展示全部引用；勾选「仅展示达标引用」时使用服务端阈值 */
  const [citationThreshold, setCitationThreshold] = useState(0);
  const [citationOnlyQualified, setCitationOnlyQualified] = useState(false);
  /** 按阈值过滤召回：开启时传自定义阈值或服务端默认；关闭时本轮真实传 minScore=0 */
  const [filterRecallByThreshold, setFilterRecallByThreshold] = useState(true);
  const [retrievalMeta, setRetrievalMeta] = useState<{ minScore: number; effectiveMinScore?: number; mode: string; citedCount: number; lexicalFallback?: boolean; nearMissCount?: number } | null>(null);
  const [reshareBusyId, setReshareBusyId] = useState<number | null>(null);
  const [cleanExpiredOpen, setCleanExpiredOpen] = useState(false);
  const [cleanExpiredBusy, setCleanExpiredBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [kbDocCount, setKbDocCount] = useState<number | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [localTitles, setLocalTitles] = useState<Record<number, string>>({});
  /** PDF 导出弹窗与进度 */
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfTemplate, setPdfTemplate] = useState<PdfTemplate>("simple");
  const [pdfHeaderText, setPdfHeaderText] = useState("");
  const [pdfWatermark, setPdfWatermark] = useState(false);
  const [pdfCitationMode, setPdfCitationMode] = useState<CitationAppendixMode>("summary");
  const [pdfExporting, setPdfExporting] = useState(false);
  const [pdfProgress, setPdfProgress] = useState(0);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfLockRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  /** 当前流式请求归属的会话 ID：切会话后旧流不得写入新会话视图或把 active 改回 */
  const streamConvIdRef = useRef<number | null>(null);
  // 新建会话时跳过一次 history 拉取，避免空数组覆盖乐观插入的消息
  const skipHistoryLoadRef = useRef(false);
  // 同步提交锁（P0-1）：setState 异步生效，事件双触发时 streaming 判断挡不住；
  // 在事件处理入口同步置位，同一时刻只允许一次提交，配合 3s 内同文去重双保险
  const submitLockRef = useRef(false);
  const lastSubmitRef = useRef<{ text: string; at: number } | null>(null);
  // 重新生成前的原回答备份：中途停止时恢复，避免用不完整内容覆盖原回答（A-1）
  const regenerateBackupRef = useRef<{ index: number; message: ChatMessage } | null>(null);
  // 流式响应看门狗：长时间无任何增量时超时中断并提示重试（A-4）
  const streamTimeoutRef = useRef(false);
  const lastActivityRef = useRef(Date.now());

  // 流式等待计时器
  useEffect(() => {
    if (!streaming) {
      setStreamElapsed(0);
      setStreamSlow(false);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setStreamElapsed(elapsed);
      setStreamSlow(elapsed >= 10);
      if (Date.now() - lastActivityRef.current > 90000) {
        streamTimeoutRef.current = true;
        abortRef.current?.abort();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [streaming]);

  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      setLoadingHistory(true);
      setHistoryError(null);
      if (skipHistoryLoadRef.current) {
        skipHistoryLoadRef.current = false;
        setLoadingHistory(false);
        return;
      }
      if (!activeConversationId) {
        setMessages([]);
        setLoadingHistory(false);
        return;
      }
      try {
        const list = await api.getMessages(activeConversationId);
        if (!cancelled) {
          setMessages(
            list.map((m) => ({
              id: String(m.id),
              serverId: m.id,
              role: m.role,
              content: m.content,
              citations: m.citations,
              toolCalls: m.toolCalls,
              feedback: m.feedback ?? null,
              createdAt: m.createdAt,
            }))
          );
        }
      } catch (err) {
        if (!cancelled && useWorkspaceStore.getState().activeConversationId === activeConversationId) {
          // P1-3：本地缓存的会话已失效（被删除或无权限）时自动重置，避免首次提问就报错
          const message = err instanceof Error ? err.message : "";
          // 若流式请求正在进行中，不因历史拉取失败而清空当前流式视图
          if (useWorkspaceStore.getState().streaming) {
            setHistoryError(message || "加载失败");
            return;
          }
          if (/对话不存在|无权限|404/.test(message)) {
            setMessages([]);
            skipHistoryLoadRef.current = true;
            setActiveConversationId(null);
            showToast("上次的会话已失效，已为你切换到新会话", "info");
          } else {
            // P2-02：历史消息加载失败显示错误与重试，不伪装成空白新会话
            setHistoryError(message || "加载失败");
          }
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    }
    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, historyRetryTick]);

  // 空知识库引导（C-9）：检测当前所选知识库的文档数量
  useEffect(() => {
    let cancelled = false;
    async function checkKbDocs() {
      if (!selectedKbId) {
        setKbDocCount(null);
        return;
      }
      try {
        const docs = await api.listDocs(selectedKbId);
        if (!cancelled) setKbDocCount(docs.length);
      } catch {
        if (!cancelled) setKbDocCount(null);
      }
    }
    checkKbDocs();
    return () => {
      cancelled = true;
    };
  }, [selectedKbId]);

  // P0-1：会话绑定的知识库回填选择器。刷新/切换会话后选择器必须与实际检索口径一致，
  // 否则追问会静默查错知识库。仅在会话列表中能找到该会话时同步，避免新建会话写入列表前的竞态。
  useEffect(() => {
    if (!activeConversationId) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;
    const boundKbId = conv.kbId ?? null;
    if (boundKbId !== selectedKbId) {
      setSelectedKbId(boundKbId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversationId, conversations]);

  // 会话内切换知识库时同步持久化，保证刷新后选择器不跳回旧库；失败时回滚（A-3）
  async function handleKbChange(value: string) {
    const nextKbId = value ? Number(value) : null;
    if (!activeConversationId) {
      setSelectedKbId(nextKbId);
      return;
    }
    const prevKbId = selectedKbId;
    setSelectedKbId(nextKbId);
    patchConversationKb(activeConversationId, nextKbId);
    try {
      await api.updateConversationKb(activeConversationId, nextKbId);
      await loadConversations();
    } catch (err) {
      setSelectedKbId(prevKbId);
      patchConversationKb(activeConversationId, prevKbId);
      showToast(err instanceof Error ? `切换知识库失败：${err.message}` : "同步会话知识库失败，已恢复原选择", "error");
    }
  }

  // 引用抽屉 / 分享面板支持 Esc 关闭（P1-9）
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (previewCitation) {
        setPreviewCitation(null);
      } else if (docPreviewCitation) {
        setDocPreviewCitation(null);
      } else if (pdfDialogOpen && !pdfExporting) {
        setPdfDialogOpen(false);
      } else if (mobileMoreOpen) {
        setMobileMoreOpen(false);
      } else if (toolDialogOpen) {
        setToolDialogOpen(false);
      } else if (shareOpen && !shareBusy) {
        setShareOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [previewCitation, docPreviewCitation, pdfDialogOpen, pdfExporting, mobileMoreOpen, shareOpen, shareBusy, toolDialogOpen]);

  useEffect(() => {
    // P2-11：只滚动消息容器自身，禁止 scrollIntoView 带动 window / 外层滚动容器
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: streaming ? "auto" : "smooth" });
  }, [messages, streaming]);

  // Agent 能力可见化：加载当前租户已启用的 MCP 工具名（缺失功能 #1）
  useEffect(() => {
    let cancelled = false;
    api.listMcpTools()
      .then((list) => {
        if (!cancelled) {
          const all = Array.isArray(list) ? list : [];
          const enabled = all.filter((t) => t.enabled !== false);
          setMcpToolDetails(enabled);
        }
      })
      .catch(() => {
        // 静默失败：工具列表加载不影响聊天主链路
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (knowledgeBasesError) {
      showToast("知识库列表加载失败，请先点击「重试」后再发送", "error");
      return;
    }
    if (!input.trim() || streaming) return;
    await submitQuestion(input.trim());
  }

  /** A-5：显式处理 Enter 键发送；textarea 支持真正的 Shift+Enter 换行（中等 #6） */
  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (input.trim() && !streaming) {
        void submitQuestion(input.trim());
      }
    }
  }

  /** textarea 自动增高：随内容行数伸缩，上限约 6 行 */
  function autoResizeComposer(el: HTMLTextAreaElement | null) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 144) + "px";
  }

  async function submitQuestion(
    questionText: string,
    opts?: { truncateFrom?: number; isRetry?: boolean; allowRecover?: boolean; disableThresholdForQuestion?: boolean }
  ) {
    if (!questionText) return;
    if (knowledgeBasesError) {
      showToast("知识库列表加载失败，请先点击「重试」后再发送", "error");
      return;
    }
    // P0-1：同步提交锁 + 短窗口同文去重。streaming 是异步 setState，
    // 双触发事件（按钮 click 与表单 submit 连发）能在同一渲染周期内都通过
    // streaming 判断，必须用 ref 同步拦截，否则同一条消息会发送两次。
    if (submitLockRef.current) return;
    const now = Date.now();
    if (
      !opts?.isRetry &&
      opts?.truncateFrom == null &&
      lastSubmitRef.current &&
      lastSubmitRef.current.text === questionText &&
      now - lastSubmitRef.current.at < 3000
    ) {
      return;
    }
    submitLockRef.current = true;
    lastSubmitRef.current = { text: questionText, at: now };
    try {
      await doSubmitQuestion(questionText, opts);
    } finally {
      submitLockRef.current = false;
    }
  }

  async function doSubmitQuestion(
    questionText: string,
    opts?: { truncateFrom?: number; isRetry?: boolean; allowRecover?: boolean; disableThresholdForQuestion?: boolean }
  ) {
    if (streaming) return;
    // 记录提问前是否复用了已有会话：用于识别「会话已失效」并自动重建
    const existingConversationId = activeConversationId;
    let convId = existingConversationId;
    const existingConvRecord = existingConversationId
      ? conversations.find((c) => c.id === existingConversationId)
      : undefined;
    // 已有会话以服务端绑定的知识库为准，避免选择器残留其它会话的旧值（A-3）
    let requestKbId = existingConvRecord ? (existingConvRecord.kbId ?? null) : selectedKbId;

    if (!convId) {
      try {
        const rawTitle = questionText.trim();
        const title = rawTitle.length > 30 ? `${rawTitle.slice(0, 30)}…` : rawTitle;
        const created = await api.createConversation(title, selectedKbId);
        // 若等待接口期间用户手动切换到了其它会话，不抢占当前视图（仍后台拉取列表刷新侧边栏）
        const stillOnSameView = useWorkspaceStore.getState().activeConversationId === existingConversationId;
        if (created?.id != null && stillOnSameView) {
          convId = created.id;
          const convWithKb = { ...created, kbId: created.kbId ?? selectedKbId };
          // (b) 先把后端返回的新会话对象乐观 upsert 到列表顶部，再原子设置 activeConversationId
          upsertConversation(convWithKb);
          patchConversationKb(created.id, convWithKb.kbId);
          setLocalTitles((prev) => ({ ...prev, [created.id]: created.title || title }));
          skipHistoryLoadRef.current = true;
          setActiveConversationId(created.id);
          requestKbId = convWithKb.kbId ?? null;
          // 后台强制刷新（store 内会等待在途旧请求结束后再拉新快照，且不会丢弃乐观插入项）
          void loadConversations(true);
        } else if (created?.id != null) {
          // 用户已切走：会话已落库但不写入当前视图，仅刷新侧边栏并中止本次提交展示
          void loadConversations(true);
          showToast("会话已创建并保留在侧边栏中，本次提问已取消（您已切换会话）", "info");
          return;
        }
      } catch {
        // fallback to stateless stream if conversation API is unavailable
      }
    }

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: "user",
      content: questionText,
      createdAt: new Date().toISOString(),
    };
    const assistantId = (Date.now() + 1).toString();
    // P1-07：「按阈值过滤召回」关闭或临时重试时，真实传 minScore=0 给后端而非仅前端过滤
    const effectiveMinScore = opts?.disableThresholdForQuestion || !filterRecallByThreshold ? 0 : minScore;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      citations: [],
      kbUsed: requestKbId != null,
      createdAt: new Date().toISOString(),
      thresholdUsed: effectiveMinScore,
    };

    // 视图守卫：流式回调只更新归属会话仍在屏幕上的消息，切走后绝不污染新会话视图或重置 active
    streamConvIdRef.current = convId ?? null;
    const isViewingStreamTarget = () =>
      useWorkspaceStore.getState().activeConversationId === (convId ?? null);
    const updateStreamMessages = (updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      if (!isViewingStreamTarget()) return;
      setMessages(updater);
    };

    // B-10：重新生成时截断旧回答（truncateFrom），替换而非追加；用户消息已存在，不再重复追加
    setMessages((prev) => {
      if (opts?.truncateFrom != null) {
        return [...prev.slice(0, opts.truncateFrom), assistantMsg];
      }
      return [...prev, userMsg, assistantMsg];
    });
    setInput("");
    setStreaming(true);
    stopRequestedRef.current = false;
    setColdStartHint(false);
    setStreamElapsed(0);
    streamTimeoutRef.current = false;
    lastActivityRef.current = Date.now();

    const controller = new AbortController();
    abortRef.current = controller;
    const coldTimer = setTimeout(() => setColdStartHint(true), 3000);
    let streamError: string | null = null;
    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    try {
      await streamChat(
        requestKbId,
        userMsg.content,
        {
          onCitations: (citations) => {
            markActivity();
            updateStreamMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, citations } : m))
            );
          },
          onMeta: (meta) => {
            markActivity();
            if (isViewingStreamTarget()) setRetrievalMeta(meta);
          },
          onToken: (text) => {
            clearTimeout(coldTimer);
            markActivity();
            if (isViewingStreamTarget()) setColdStartHint(false);
            updateStreamMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + text } : m
              )
            );
          },
          onToolCall: (toolCall) => {
            clearTimeout(coldTimer);
            markActivity();
            if (isViewingStreamTarget()) setColdStartHint(false);
            updateStreamMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolCalls: [...(m.toolCalls ?? []), toolCall] }
                  : m
              )
            );
          },
          onDone: (payload) => {
            clearTimeout(coldTimer);
            if (isViewingStreamTarget()) setColdStartHint(false);
            setStreaming(false);
            if (streamConvIdRef.current === convId) streamConvIdRef.current = null;
            // 完成后后台刷新会话列表（标题/排序与服务端一致），不影响 activeConversationId
            void loadConversations(true);
            if (!isViewingStreamTarget()) return;
            if (stopRequestedRef.current) {
              // 取消触发的流结束不覆盖停止标记，仅补充服务端消息 ID
              if (payload?.messageId && payload.messageId > 0) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, serverId: payload.messageId, persistState: "saved" } : m))
                );
              }
              return;
            }
            regenerateBackupRef.current = null;
            // 回填落库消息 ID，供点赞/点踩反馈定位（无会话或空回答时为 -1）
            if (payload?.messageId && payload.messageId > 0) {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, serverId: payload.messageId } : m))
              );
            }
          },
          onError: (err) => {
            clearTimeout(coldTimer);
            if (isViewingStreamTarget()) setColdStartHint(false);
            regenerateBackupRef.current = null;
            const friendlyErr = friendlyModelMessage(err);
            streamError = friendlyErr;
            updateStreamMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      error: friendlyErr,
                      content: m.content
                        ? `${m.content}\n\n[请求中断：${friendlyErr}]`
                        : m.content,
                    }
                  : m
              )
            );
            setStreaming(false);
            if (streamConvIdRef.current === convId) streamConvIdRef.current = null;
            void loadConversations(true);
          },
        },
        controller.signal,
        convId,
        topK,
        carryHistory,
        // 重试/重新生成时不再重复落库用户消息（严重 #4）
        opts?.isRetry ? false : undefined,
        // 高级参数：本次请求的相关性阈值；0 原样传给后端关闭召回阈值过滤
        effectiveMinScore,
        disabledTools
      );
    } catch {
      clearTimeout(coldTimer);
      if (isViewingStreamTarget()) setColdStartHint(false);
      if (stopRequestedRef.current) {
        // 主动停止由 handleStop 统一处理状态与落库同步，避免重复恢复/覆盖
        stopRequestedRef.current = false;
        setStreaming(false);
        if (streamConvIdRef.current === convId) streamConvIdRef.current = null;
        return;
      }
      const backup = isViewingStreamTarget() ? regenerateBackupRef.current : null;
      if (streamTimeoutRef.current) {
        if (convId) void api.cancelChat(convId).catch(() => undefined);
        if (backup && opts?.truncateFrom === backup.index) {
          setMessages((prev) => {
            const next = [...prev];
            if (backup.index < next.length) next[backup.index] = backup.message;
            return next;
          });
          regenerateBackupRef.current = null;
          showToast("重新生成响应超时，已保留原回答", "error");
        } else {
          regenerateBackupRef.current = null;
          updateStreamMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, error: "响应超时（90 秒未收到新内容），请点击重试", stopped: false }
                : m
            )
          );
        }
      } else if (backup && opts?.truncateFrom === backup.index) {
        // 用户在重新生成过程中点击停止：恢复原回答及引用/反馈（A-1）
        setMessages((prev) => {
          const next = [...prev];
          if (backup.index < next.length) next[backup.index] = backup.message;
          return next;
        });
        regenerateBackupRef.current = null;
        showToast("已停止本次重新生成，已保留原回答", "info");
      } else {
        updateStreamMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, stopped: true } : m))
        );
      }
      setStreaming(false);
      if (streamConvIdRef.current === convId) streamConvIdRef.current = null;
      void loadConversations(true);
    }

    // P1-3：复用的会话已失效时，自动新建会话并重发一次（仅当用户仍停留在该会话视图）
    if (
      streamError &&
      /对话不存在|无权限|not found/i.test(streamError) &&
      existingConversationId != null &&
      isViewingStreamTarget() &&
      opts?.allowRecover !== false
    ) {
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id && m.id !== assistantId));
      skipHistoryLoadRef.current = true;
      setActiveConversationId(null);
      showToast("原会话已失效，已自动新建会话并重新提问", "info");
      // 在同一提交锁内直接重发（submitQuestion 会被锁拦截）
      await doSubmitQuestion(questionText, { isRetry: opts?.isRetry, allowRecover: false });
    }
  }

  async function syncMessagesFromServer(convId: number) {
    try {
      const list = await api.getMessages(convId);
      if (useWorkspaceStore.getState().activeConversationId !== convId) return;
      if (useWorkspaceStore.getState().streaming) return;
      setMessages((prev) => {
        const prevAssistants = prev.filter((m) => m.role === "assistant");
        return list.map((m) => {
          const match = prevAssistants.find((pm) => pm.serverId === m.id || pm.content === m.content);
          return {
            id: String(m.id),
            serverId: m.id,
            role: m.role,
            content: m.content,
            citations: m.citations,
            toolCalls: m.toolCalls,
            feedback: m.feedback ?? null,
            createdAt: m.createdAt,
            stopped: match?.stopped,
          };
        });
      });
    } catch {
      // 同步失败时保留本地已输出内容，不覆盖清空
    }
  }

  function handleStop() {
    if (!streaming) return;
    const backup = regenerateBackupRef.current;
    const convId = streamConvIdRef.current ?? activeConversationId;
    stopRequestedRef.current = true;
    setColdStartHint(false);
    if (backup) {
      // 重新生成中停止：后端对 isRetry 不落库半截内容，恢复原回答即与服务端一致
      regenerateBackupRef.current = null;
      abortRef.current?.abort();
      setMessages((prev) => {
        const next = [...prev];
        if (backup.index < next.length) next[backup.index] = backup.message;
        return next;
      });
      setStreaming(false);
      showToast("已停止本次重新生成，已保留原回答", "info");
      return;
    }
    setStreaming(false);
    setMessages((prev) =>
      prev.map((m, idx) =>
        idx === prev.length - 1 && m.role === "assistant"
          ? { ...m, stopped: true, persistState: "syncing" }
          : m
      )
    );
    // P1-09：先调后端取消接口同步落库已输出 token，超时兜底再 abort 连接；随后拉取服务端消息核对
    const abortTimer = window.setTimeout(() => abortRef.current?.abort(), 6000);
    api
      .cancelChat(convId)
      .then((res) => {
        window.clearTimeout(abortTimer);
        abortRef.current?.abort();
        const saved = !!res?.persisted;
        const mid = res?.messageId && res.messageId > 0 ? res.messageId : undefined;
        setMessages((prev) =>
          prev.map((m, idx) =>
            idx === prev.length - 1 && m.role === "assistant"
              ? { ...m, stopped: true, persistState: saved ? "saved" : "unsaved", ...(mid ? { serverId: mid } : {}) }
              : m
          )
        );
        showToast(
          saved
            ? language === "en" ? "Stopped. Output saved to conversation." : "已停止生成，已输出的内容已保存到会话"
            : language === "en" ? "Stopped. Nothing new was saved on the server." : "已停止生成，服务端未保存本次回答",
          saved ? "success" : "info"
        );
        if (convId) {
          window.setTimeout(() => void syncMessagesFromServer(convId), 900);
        }
      })
      .catch(() => {
        window.clearTimeout(abortTimer);
        abortRef.current?.abort();
        setMessages((prev) =>
          prev.map((m, idx) =>
            idx === prev.length - 1 && m.role === "assistant" ? { ...m, stopped: true, persistState: undefined } : m
          )
        );
        if (convId) {
          window.setTimeout(() => void syncMessagesFromServer(convId), 1200);
        }
      });
  }

  /** 按引用阈值过滤参考来源（0 表示展示全部） */
  function filterCitations(citations: Citation[]): Citation[] {
    if (citationThreshold <= 0) return citations;
    return citations.filter((c) => c.score >= citationThreshold);
  }

  /**
   * P2-12：点击引用角标 [n] 只打开单个分块的引用预览（第三层抽屉），不再同时展开整段「参考来源」列表，
   * 避免出现「引用预览 + 分块详情」两层重复视图；再次点击同一角标关闭预览。
   * 需要浏览全部来源时仍可使用「参考来源 (N)」折叠按钮。
   */
  function handleCitationBadgeClick(msgId: string, chunkId: number, citation?: Citation) {
    const key = `${msgId}-${chunkId}`;
    const isSame = activeCitationKey === key;
    setActiveCitationKey(isSame ? null : key);
    if (isSame) {
      setPreviewCitation(null);
    } else if (citation) {
      setPreviewCitation(citation);
    }
  }

  function handleExport(format: "md" | "json") {
    if (messages.length === 0) return;
    const filename = `${exportFileBase}.${format}`;
    let content = "";
    let mime = "text/plain;charset=utf-8";
    if (format === "json") {
      // 带时间戳与角色元信息，便于审计（缺失内容：导出 JSON 缺 timestamp）
      const exportMessages = messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: m.createdAt ? toLocalIso(m.createdAt) : null,
        timestampLocal: m.createdAt ? formatExportTime(m.createdAt) : null,
        citations: m.citations ?? [],
        toolCalls: m.toolCalls ?? [],
      }));
      content = JSON.stringify(
        {
          conversationId: activeConversationId,
          title: exportTitle,
          kbName: currentKbName,
          exportedAt: toLocalIso(new Date()),
          exportedTimezone: localTimezoneLabel(),
          messages: exportMessages,
        },
        null,
        2
      );
      mime = "application/json;charset=utf-8";
    } else {
      content = `# ${exportTitle}\n\n` + messages.map((m) => {
        const roleLabel = m.role === "user" ? "## 用户" : "## 助手";
        const cites = m.citations && m.citations.length > 0
          ? "\n\n**引用溯源：**\n" + m.citations.map((c, i) => `- [${i + 1}] ${c.fileName || `文档 #${c.docId}`} · 分块 #${c.chunkIndex != null ? c.chunkIndex + 1 : c.chunkId} (Score: ${c.score.toFixed(4)}): ${c.content}`).join("\n")
          : "";
        return `${roleLabel}\n\n${m.content}${cites}`;
      }).join("\n\n---\n\n");
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // 延迟释放，避免部分浏览器下载尚未开始就回收 Blob URL
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    // B-11：交付类操作给出可见反馈（文件名 + 保存位置说明）
    showToast(`已导出 ${filename}（已保存到浏览器默认下载目录）`, "success");
  }

  /** 打开 PDF 导出选项弹窗（预览用 MarkdownView 渲染，下载直接生成 .pdf 文件） */
  function openPdfDialog() {
    setMobileMoreOpen(false);
    if (messages.length === 0) return;
    setPdfHeaderText(exportTitle);
    setPdfError(null);
    setPdfProgress(0);
    setPdfDialogOpen(true);
  }

  function handleExportPdf() {
    openPdfDialog();
  }

  function buildPdfOptions() {
    return {
      title: exportTitle,
      kbName: boundKbId != null ? currentKbName : undefined,
      messages: messages
        .filter((m) => (m.content || "").trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content, citations: m.citations, createdAt: m.createdAt })),
      template: pdfTemplate,
      headerText: pdfHeaderText.trim() || exportTitle,
      showWatermark: pdfWatermark,
      citationMode: pdfCitationMode,
      lang: language,
      fileBase: exportFileBase,
    };
  }

  /** 下载真正的 PDF 文件（Blob -> <a download>），带进度与防重复点击 */
  async function runPdfDownload() {
    if (pdfLockRef.current || messages.length === 0) return;
    pdfLockRef.current = true;
    setPdfExporting(true);
    setPdfError(null);
    setPdfProgress(3);
    try {
      const result = await exportChatPdf({
        ...buildPdfOptions(),
        onProgress: (p) => setPdfProgress(p),
      });
      setPdfProgress(100);
      showToast(
        language === "en"
          ? `Exported ${result.filename} (${result.pageCount} pages)`
          : `已导出 PDF 文件 ${result.filename}（${result.pageCount} 页）${result.truncated ? "（已达最大页数上限）" : ""}，已保存到下载目录`,
        "success"
      );
      setPdfDialogOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "PDF 生成失败";
      setPdfError(message);
      // 失败回退：打开已渲染 Markdown 的打印 HTML（Blob URL 新标签页，避免 window.open 拦截）
      try {
        openRenderedPrintFallback(buildPdfOptions());
        showToast(
          language === "en"
            ? "PDF rendering failed. Opened rendered print HTML instead (Ctrl/Cmd+P to save as PDF)."
            : "直接生成 PDF 失败，已改为打开渲染好的打印页面（可按 Ctrl+P 另存为 PDF）",
          "info"
        );
      } catch {
        showToast(message, "error");
      }
    } finally {
      setPdfExporting(false);
      pdfLockRef.current = false;
    }
  }

  function handleOpenPrintHtml(forceDownload = false) {
    try {
      const mode = openRenderedPrintFallback(buildPdfOptions(), forceDownload);
      showToast(
        mode === "opened"
          ? language === "en"
            ? "Opened rendered print page in a new tab (press Ctrl/Cmd+P to save as PDF)."
            : "已在新标签页打开渲染后的打印页（按 Ctrl+P 可另存为 PDF）"
          : language === "en"
            ? "Print HTML file downloaded."
            : "打印版 HTML 已下载（用浏览器打开后按 Ctrl+P 可另存为 PDF）",
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "打开打印视图失败", "error");
    }
  }

  /** 开启会话分享：生成/复用只读链接并复制到剪贴板 */
  async function handleCreateShare() {
    if (isViewer) {
      showToast("只读成员无法开启分享链接", "error");
      return;
    }
    if (!activeConversationId) {
      showToast("请先选择或创建会话后再分享", "error");
      return;
    }
    // P1-4：访问密码 4-32 位，前端先校验并给出明确提示，避免 400 静默失败
    const password = sharePassword.trim();
    if (password && (password.length < 4 || password.length > 32)) {
      const message = "访问密码需为 4-32 位字符";
      setShareError(message);
      showToast(message, "error");
      return;
    }
    const resolvedExpiry = resolveShareExpiryHours();
    if (shareExpiryTouched && resolvedExpiry == null) {
      const message =
        language === "en"
          ? "Expiry hours must be an integer 0 (permanent) or 1–8760."
          : "有效期小时数须为整数 0（永久）或 1–8760";
      setShareError(message);
      showToast(message, "error");
      return;
    }
    // 已有分享且本次什么都没改：直接复制当前链接，不提交任何字段
    if (!shareExpiryTouched && !password && shareToken) {
      setShareOpen(true);
      const existingUrl = `${window.location.origin}/share?token=${shareToken}`;
      try {
        await navigator.clipboard.writeText(existingUrl);
        showToast("分享设置未改动，已复制当前分享链接", "info");
      } catch {
        showToast("分享设置未改动，请手动复制分享链接", "info");
      }
      return;
    }
    setShareBusy(true);
    setShareError(null);
    try {
      // 仅提交用户实际改动的字段：未改有效期不传 expiresInHours，未改密码不传 password
      const payload: { expiresInHours?: number | null; password?: string | null } = {};
      if (shareExpiryTouched) {
        // 0 表示永久有效（后端显式清空到期时间），1–8760 表示有效期小时数（字段名与后端 expiresInHours 契约一致）
        payload.expiresInHours = resolvedExpiry ?? 0;
      }
      if (password) {
        payload.password = password;
      }
      const info = await api.shareConversation(activeConversationId, payload);
      setShareInfo(info);
      setShareToken(info.token);
      setShareCurrentExpiresAt(info.expiresAt ?? null);
      if (password || info.hasPassword) setShareHasPassword(true);
      setShareOpen(true);
      const url = `${window.location.origin}/share?token=${info.token}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast("分享链接已复制到剪贴板", "success");
      } catch {
        showToast("分享链接已生成，请手动复制", "info");
      }
      loadShareList();
    } catch (err) {
      // P0-2：失败信息持久展示在分享面板内（带重试入口），不再只靠转瞬即逝的 toast
      const message = err instanceof Error ? err.message : "生成分享链接失败";
      setShareError(message);
      showToast(message, "error");
    } finally {
      setShareBusy(false);
    }
  }

  async function loadShareList() {
    setShareListLoading(true);
    setShareListError(null);
    try {
      const list = await api.listShares();
      const items = Array.isArray(list) ? list : [];
      setShareList(items);
      const current = items.find((s) => s.id === activeConversationId);
      // 分享信息接口（含 expiresAt / hasPassword，绝不返回密码）优先，列表项兜底
      let settings: Awaited<ReturnType<typeof api.getShareSettings>> | null = null;
      if (activeConversationId != null) {
        try {
          settings = await api.getShareSettings(activeConversationId);
        } catch {
          settings = null;
        }
      }
      const shared = settings?.shared ?? !!current;
      if (shared) {
        const token = settings?.token ?? current?.shareToken ?? null;
        const expiresAt = settings?.expiresAt ?? current?.shareExpiresAt ?? null;
        const hasPassword = settings?.hasPassword ?? current?.hasPassword ?? false;
        setShareToken(token);
        setShareInfo({
          token: token ?? "",
          expiresAt,
          viewCount: settings?.viewCount ?? current?.shareViewCount ?? 0,
          lastViewedAt: settings?.lastViewedAt ?? current?.shareLastViewedAt ?? null,
          hasPassword,
        });
        // 回填当前有效期与密码状态：未改动时不会提交这些字段（避免直接保存静默改配置）
        setShareHasPassword(hasPassword);
        setShareCurrentExpiresAt(expiresAt);
        const expirySel = mapExpirySelection(expiresAt);
        setShareExpiry(expirySel.value);
        setCustomHoursInput(expirySel.customHours);
        setShareExpiryTouched(false);
        setSharePassword("");
      } else if (activeConversationId != null) {
        setShareToken(null);
        setShareInfo(null);
        setShareHasPassword(false);
        setShareCurrentExpiresAt(null);
        setShareExpiry(0);
        setShareExpiryTouched(false);
        setSharePassword("");
      }
    } catch (err) {
      setShareListError(err instanceof Error ? err.message : "加载分享列表失败");
    } finally {
      setShareListLoading(false);
    }
  }

  function openSharePanel() {
    setShareExpiryTouched(false);
    setShareError(null);
    setShareOpen(true);
    loadShareList();
  }

  async function doRevokeShareItem(id: number) {
    try {
      await api.unshareConversation(id);
      setShareList((prev) => prev.filter((s) => s.id !== id));
      if (activeConversationId === id) {
        setShareToken(null);
        setShareInfo(null);
        setShareCurrentExpiresAt(null);
        setShareHasPassword(false);
      }
      showToast("已取消分享，旧链接立即失效", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消分享失败");
    }
  }

  function handleRevokeShareItem(id: number) {
    const item = shareList.find((s) => s.id === id);
    setShareRevokeTarget({ kind: "item", id, title: item?.title });
  }

  async function doRevokeShare() {
    if (!activeConversationId) return;
    setShareBusy(true);
    try {
      await api.unshareConversation(activeConversationId);
      setShareToken(null);
      setShareInfo(null);
      setShareCurrentExpiresAt(null);
      setShareHasPassword(false);
      setShareList((prev) => prev.filter((s) => s.id !== activeConversationId));
      showToast("已取消分享，旧链接立即失效", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消分享失败");
    } finally {
      setShareBusy(false);
    }
  }

  function handleRevokeShare() {
    if (!activeConversationId) return;
    setShareRevokeTarget({ kind: "current" });
  }

  async function handleConfirmRevokeShare() {
    const target = shareRevokeTarget;
    setShareRevokeTarget(null);
    if (!target) return;
    if (target.kind === "current") {
      await doRevokeShare();
    } else {
      await doRevokeShareItem(target.id);
    }
  }

  /** 将自定义/预设有效期解析为 expiresInHours（0 永久，1–8760 小时；非法返回 null） */
  function resolveShareExpiryHours(): number | null {
    if (shareExpiry !== CUSTOM_EXPIRY_VALUE) {
      return Number.isInteger(shareExpiry) && shareExpiry >= 0 && shareExpiry <= 8760 ? shareExpiry : null;
    }
    const trimmed = customHoursInput.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0 || n > 8760) return null;
    return n;
  }

  async function handleReshareItem(item: ShareListItem) {
    if (isViewer || reshareBusyId != null) return;
    const hours = resolveShareExpiryHours();
    if (hours == null) {
      showToast(
        language === "en" ? "Custom expiry must be 0 or an integer in 1–8760 hours." : "自定义有效期须为 0（永久）或 1–8760 之间的整数小时",
        "error"
      );
      return;
    }
    setReshareBusyId(item.id);
    try {
      const info = await api.shareConversation(item.id, {
        // 重新分享已过期链接时，未指定正整数小时则沿用默认 30 天（720h），避免意外创建永久链接
        expiresInHours: hours > 0 ? hours : 720,
      });
      const url = `${window.location.origin}/share?token=${info.token}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast("已重新生成有效分享链接并复制", "success");
      } catch {
        showToast("已重新生成有效分享链接", "success");
      }
      await loadShareList();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重新分享失败", "error");
    } finally {
      setReshareBusyId(null);
    }
  }

  const expiredShareItems = shareList.filter((s) => isExpiredAt(s.shareExpiresAt));

  async function handleCleanExpiredShares() {
    if (cleanExpiredBusy || isViewer) return;
    setCleanExpiredBusy(true);
    try {
      for (const item of expiredShareItems) {
        await api.unshareConversation(item.id);
      }
      setShareList((prev) => prev.filter((s) => !expiredShareItems.some((e) => e.id === s.id)));
      if (activeConversationId && expiredShareItems.some((e) => e.id === activeConversationId)) {
        setShareToken(null);
        setShareInfo(null);
        setShareCurrentExpiresAt(null);
        setShareHasPassword(false);
      }
      setCleanExpiredOpen(false);
      showToast(`已清理 ${expiredShareItems.length} 个过期分享链接`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "清理过期分享失败", "error");
    } finally {
      setCleanExpiredBusy(false);
    }
  }

  async function handleCopyShareLink() {
    if (!shareToken || currentShareExpired) return;
    const url = `${window.location.origin}/share?token=${shareToken}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("分享链接已复制", "success");
    } catch {
      showToast("复制失败，请手动选中链接复制", "error");
    }
  }

  async function handleCopy(msgId: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(msgId);
      showToast("回答已复制到剪贴板", "success");
      setTimeout(() => setCopiedId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      showToast("复制失败，请手动选择文本复制", "error");
    }
  }

  /** 回答反馈闭环：对助手消息点赞/点踩（再次点击同一按钮可撤销） */
  async function handleFeedback(msg: ChatMessage, value: "like" | "dislike") {
    if (!activeConversationId) {
      showToast("未保存的临时会话暂不支持反馈，请先创建会话", "info");
      return;
    }
    const serverId = msg.serverId;
    if (!serverId || serverId <= 0) {
      showToast("该回答尚未保存，暂时无法反馈", "info");
      return;
    }
    const next = msg.feedback === value ? null : value;
    const previous = msg.feedback ?? null;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, feedback: next } : m))
    );
    try {
      await api.setMessageFeedback(activeConversationId, serverId, next);
      showToast(
        next === "like" ? "已点赞，感谢反馈" : next === "dislike" ? "已点踩，感谢反馈" : "已撤销反馈",
        "success"
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, feedback: previous } : m))
      );
      showToast(err instanceof Error ? err.message : "反馈提交失败");
    }
  }

  /** B-10：重新生成 = 截断该条回答后重新提交，替换而非追加；isRetry 防止重复落库 */
  function handleRegenerate(assistantIdx: number) {
    if (streaming || submitLockRef.current) return;
    const target = messages[assistantIdx];
    if (!target || target.role !== "assistant") return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        // 备份原回答：生成失败/停止时可恢复，不丢失已有内容与反馈状态（A-1）
        regenerateBackupRef.current = { index: assistantIdx, message: { ...target } };
        void submitQuestion(messages[i].content, { truncateFrom: assistantIdx, isRetry: true });
        break;
      }
    }
  }

  function handleRetryWithoutThreshold(assistantIdx: number) {
    if (streaming || submitLockRef.current) return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        setFilterRecallByThreshold(false);
        setCitationOnlyQualified(false);
        setCitationThreshold(0);
        void submitQuestion(messages[i].content, {
          truncateFrom: assistantIdx,
          isRetry: true,
          disableThresholdForQuestion: true,
        });
        break;
      }
    }
  }

  function toggleToolDisabled(name: string) {
    setDisabledTools((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]
    );
  }

  function isTargetDocChunk(chunk: DocumentChunk, idx?: number): boolean {
    const c = docPreviewCitation?.citation;
    if (!c) return false;
    if (chunk.id === c.chunkId) return true;
    if (idx != null && c.chunkIndex != null) return chunk.chunkIndex === c.chunkIndex;
    return false;
  }

  function scrollToDocTarget() {
    const el = docPreviewContainerRef.current?.querySelector<HTMLElement>('[data-doc-target-chunk="true"]');
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  /** 打开“原文档预览”：加载该 docId 的全部分块按 chunkIndex 拼接，定位并高亮被引用分块 */
  async function openDocPreview(citation: Citation) {
    setPreviewCitation(null);
    setDocPreviewCitation({ citation, kbId: boundKbId });
    setDocPreviewChunks([]);
    setDocPreviewMeta(null);
    setDocPreviewError(null);
    setDocPreviewLoading(true);
    const seq = ++docPreviewSeqRef.current;
    if (!boundKbId) {
      setDocPreviewLoading(false);
      setDocPreviewError(
        language === "en"
          ? "Cannot determine the knowledge base of this document. Please select the knowledge base first."
          : "未能确定该文档所属的知识库 ID，请先在输入区上方选择对应知识库后重试。"
      );
      return;
    }
    try {
      const [chunksRes, docsRes] = await Promise.allSettled([
        api.getDocumentChunks(boundKbId, citation.docId),
        api.listDocs(boundKbId),
      ]);
      if (seq !== docPreviewSeqRef.current) return;
      if (chunksRes.status === "rejected") {
        throw chunksRes.reason instanceof Error ? chunksRes.reason : new Error("加载原文分块失败");
      }
      const sorted = [...(Array.isArray(chunksRes.value) ? chunksRes.value : [])].sort(
        (a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0)
      );
      setDocPreviewChunks(sorted);
      if (docsRes.status === "fulfilled" && Array.isArray(docsRes.value)) {
        setDocPreviewMeta(docsRes.value.find((d) => d.id === citation.docId) ?? null);
      }
      window.setTimeout(() => scrollToDocTarget(), 120);
    } catch (err) {
      if (seq !== docPreviewSeqRef.current) return;
      setDocPreviewError(err instanceof Error ? err.message : "加载原文档内容失败");
    } finally {
      if (seq === docPreviewSeqRef.current) setDocPreviewLoading(false);
    }
  }

  /** 下载原文档：走带凭证的 fetchDocumentBlob */
  async function handleDownloadDocOriginal() {
    const ctx = docPreviewCitation;
    if (!ctx?.kbId || docFileBusy) return;
    setDocFileBusy("download");
    try {
      const blob = await fetchDocumentBlob(ctx.kbId, ctx.citation.docId, true);
      const url = URL.createObjectURL(blob);
      const fileName = docPreviewMeta?.fileName || ctx.citation.fileName || `document-${ctx.citation.docId}`;
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      showToast(language === "en" ? `Downloading ${fileName}` : `已开始下载原文档 ${fileName}`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "下载原文档失败", "error");
    } finally {
      setDocFileBusy(null);
    }
  }

  /** 新窗口打开原文件（PDF/文本等）：同样使用带凭证 Blob URL，避免裸 URL 401 */
  async function handleOpenDocOriginalInNewTab() {
    const ctx = docPreviewCitation;
    if (!ctx?.kbId || docFileBusy) return;
    setDocFileBusy("open");
    try {
      const blob = await fetchDocumentBlob(ctx.kbId, ctx.citation.docId, false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "打开原文件失败", "error");
    } finally {
      setDocFileBusy(null);
    }
  }

  const headerBg = darkMode
    ? "bg-[#0F172A]/90 border-slate-800"
    : "bg-white/90 border-slate-200";
  const cardBg = darkMode
    ? "bg-[#1E293B] border-slate-800"
    : "bg-white border-slate-200";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const currentConversation = conversations.find((c) => c.id === activeConversationId);
  // 当前会话实际绑定的知识库：优先取会话记录而非选择器，避免刷新/重命名后丢失知识库上下文（B-13）
  const boundKbId =
    activeConversationId && currentConversation ? currentConversation.kbId ?? null : selectedKbId;
  const currentKbName =
    knowledgeBases.find((k) => k.id === boundKbId)?.name ||
    (boundKbId == null ? "通用问答" : "智能问答工作台");
  const fallbackTitle = activeConversationId ? localTitles[activeConversationId] : undefined;
  const headerTitle = activeConversationId
    ? currentConversation?.title || fallbackTitle || "新对话"
    : "新对话";
  const selectedKbEmpty = boundKbId != null && kbDocCount === 0;
  const exportTitle = (currentConversation?.title || headerTitle || "新对话").trim() || "新对话";
  const safeExportTitle =
    exportTitle.replace(/[\\/:*?"<>|\r\n]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "nexusrag-chat";
  const exportFileBase = `${safeExportTitle}-${localDateStamp()}`;
  const currentShareExpired = isExpiredAt(shareCurrentExpiresAt);
  const targetDocChunkIndex = docPreviewChunks.findIndex((chunk, idx) => isTargetDocChunk(chunk, idx));

  return (
    <div
      className={`flex-1 h-full flex flex-col min-h-0 overflow-hidden ${
        darkMode ? "bg-[#0F172A] text-slate-100" : "bg-[#F8FAFC] text-slate-900"
      }`}
    >
      <header
        className={`h-14 px-4 md:px-6 border-b backdrop-blur-sm flex items-center justify-between gap-4 shrink-0 ${headerBg}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl hover:bg-slate-500/10 transition-colors"
            aria-label="打开侧边栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate">{headerTitle}</h1>
            <p className={`text-[11px] truncate ${subtleText}`}>
              {currentKbName} · 混合检索 + 引用溯源 · SSE 实时流式输出
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            {/* 移动端：收进“更多”菜单，带可区分图标与文字标签 */}
            <div className="relative sm:hidden">
              <button
                type="button"
                onClick={() => setMobileMoreOpen((v) => !v)}
                aria-expanded={mobileMoreOpen}
                aria-haspopup="menu"
                aria-label={language === "en" ? "More conversation actions" : "更多会话操作"}
                title={language === "en" ? "More actions" : "更多操作（导出 / 分享）"}
                className="min-w-[44px] min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs flex items-center justify-center gap-1 transition-colors"
              >
                <MoreHorizontal className="w-4 h-4" />
                <span>{language === "en" ? "More" : "更多"}</span>
              </button>
              {mobileMoreOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMobileMoreOpen(false)} aria-hidden="true" />
                  <div
                    role="menu"
                    aria-label={language === "en" ? "Conversation actions" : "会话操作菜单"}
                    className={`absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border p-1.5 shadow-xl space-y-0.5 ${
                      darkMode ? "bg-[#111827] border-slate-700 text-slate-100" : "bg-white border-slate-200 text-slate-900"
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setMobileMoreOpen(false); handleExport("md"); }}
                      title={language === "en" ? "Export Markdown (.md)" : "导出 Markdown (.md)"}
                      aria-label={language === "en" ? "Export Markdown" : "导出 Markdown"}
                      className="w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 hover:bg-slate-500/10 text-left"
                    >
                      <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                      <span>{language === "en" ? "Export Markdown (.md)" : "导出 Markdown（MD）"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setMobileMoreOpen(false); handleExport("json"); }}
                      title={language === "en" ? "Export JSON (.json)" : "导出 JSON (.json)"}
                      aria-label={language === "en" ? "Export JSON" : "导出 JSON"}
                      className="w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 hover:bg-slate-500/10 text-left"
                    >
                      <Braces className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{language === "en" ? "Export JSON (.json)" : "导出 JSON（含审计时间）"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportPdf}
                      title={language === "en" ? "Export PDF (.pdf)" : "导出 PDF（A4 排版直接下载）"}
                      aria-label={language === "en" ? "Export PDF" : "导出 PDF"}
                      className="w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 hover:bg-slate-500/10 text-left"
                    >
                      <Printer className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>{language === "en" ? "Export PDF (.pdf)" : "导出 PDF 文件"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setMobileMoreOpen(false); openSharePanel(); }}
                      disabled={shareBusy}
                      title={isViewer ? (language === "en" ? "Viewer cannot create share links" : "只读成员无法开启分享链接（可查看已有链接）") : (language === "en" ? "Share conversation" : "分享会话（有效期 / 访问密码）")}
                      aria-label={language === "en" ? "Share conversation" : "分享会话"}
                      className="w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 hover:bg-slate-500/10 text-left disabled:opacity-50"
                    >
                      <Share2 className="w-4 h-4 text-violet-500 shrink-0" />
                      <span>{language === "en" ? "Share conversation" : "分享会话 / 我的分享"}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 桌面端：保留带文字按钮，图标可区分 */}
            <button
              type="button"
              onClick={() => handleExport("md")}
              aria-label={language === "en" ? "Export Markdown" : "导出 Markdown"}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs items-center gap-1 transition-colors"
              title={`${language === "en" ? "Export Markdown" : "导出 Markdown"} · ${exportFileBase}.md`}
            >
              <FileText className="w-3.5 h-3.5 text-blue-500" />
              <span>MD</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport("json")}
              aria-label={language === "en" ? "Export JSON" : "导出 JSON"}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs items-center gap-1 transition-colors"
              title={`${language === "en" ? "Export JSON" : "导出 JSON"} · ${exportFileBase}.json`}
            >
              <Braces className="w-3.5 h-3.5 text-emerald-500" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              aria-label={language === "en" ? "Export PDF" : "导出 PDF"}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs items-center gap-1 transition-colors"
              title={language === "en" ? "Export PDF (A4 layout with Markdown formatting, downloads .pdf directly)" : "导出 PDF（A4 排版渲染 Markdown，直接下载 .pdf 文件）"}
            >
              <Printer className="w-3.5 h-3.5 text-rose-500" />
              <span>{language === "en" ? "PDF" : "PDF"}</span>
            </button>
            <button
              type="button"
              onClick={openSharePanel}
              disabled={shareBusy}
              aria-label={language === "en" ? "Share conversation" : "分享会话"}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs items-center gap-1 transition-colors disabled:opacity-50"
              title={isViewer ? (language === "en" ? "Viewer cannot create share links" : "只读成员无法开启分享链接（可查看已有链接）") : (language === "en" ? "Share conversation (expiry / password)" : "分享会话（有效期 / 访问密码）")}
            >
              <Share2 className="w-3.5 h-3.5 text-violet-500" />
              <span>{language === "en" ? "Share" : "分享"}</span>
            </button>
          </div>
        )}
      </header>

      {/* 768px centered reading column */}
      <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-6 md:py-8">
        <div className="max-w-3xl w-full mx-auto space-y-6">
          {/* 空知识库引导（C-9） */}
          {/* 知识库列表加载失败：显式错误态 + 重试，不静默当作「没有知识库」 */}
          {knowledgeBasesError && (
            <div
              role="alert"
              className="p-4 rounded-2xl border border-[#DC2626]/40 bg-[#DC2626]/10 text-xs flex flex-wrap items-center gap-3"
            >
              <div className="flex-1 min-w-[200px] space-y-1">
                <div className="font-semibold text-[#DC2626]">知识库列表加载失败</div>
                <p className={subtleText}>
                  无法获取知识库列表，已暂停发送问题（避免把问题静默当作「不使用知识库」提交）。原因：{knowledgeBasesError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void loadKnowledgeBases(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium shrink-0"
              >
                重试
              </button>
            </div>
          )}
          {selectedKbEmpty && messages.length === 0 && !loadingHistory && (
            <div className="p-4 rounded-2xl border border-[#D97706]/40 bg-[#D97706]/10 text-xs space-y-1.5">
              <div className="font-semibold text-[#D97706]">
                当前知识库「{currentKbName}」还没有文档
              </div>
              <p className={subtleText}>
                空知识库无法命中检索内容，请先前往「知识库管理」页上传文档（支持 .pdf / .docx / .md / .txt / .csv / .json），
                等文档状态变为「已就绪」后再提问；或在本页切换到其他知识库。
              </p>
            </div>
          )}
          {historyError && (
            <div role="alert" className="p-3.5 rounded-2xl border border-[#DC2626]/40 bg-[#DC2626]/10 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#DC2626]">历史消息加载失败：{historyError}</span>
              <button
                type="button"
                onClick={() => setHistoryRetryTick((n) => n + 1)}
                className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-[11px] font-medium"
              >
                重试
              </button>
            </div>
          )}
          {loadingHistory && messages.length === 0 ? (
            <div className={`py-14 text-center text-xs ${subtleText}`}>正在加载对话记录...</div>
          ) : messages.length === 0 && !streaming ? (
            <div className="flex flex-col items-center justify-center text-center py-14 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight">
                {boundKbId != null ? "基于企业知识库的精准问答" : "通用智能问答助手"}
              </h2>
              <p className={`text-xs max-w-md leading-relaxed ${subtleText}`}>
                {boundKbId != null
                  ? "在下方选择知识库或在知识库管理页上传文档，即可体验向量 + 全文混合检索与引用溯源。"
                  : "当前未选择知识库，将使用通用问答模式直接回答（不检索资料、不标注引用）；在下方选择知识库后可基于企业资料作答。"}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 w-full max-w-2xl text-left">
                {(boundKbId != null ? KB_QUICK_QUESTIONS : GENERAL_QUICK_QUESTIONS).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setInput(q);
                      // M-4：点击建议卡片后焦点移到输入框，避免按 Enter 重新触发卡片
                      composerInputRef.current?.focus();
                    }}
                    className={`p-4 rounded-2xl border text-xs leading-relaxed transition-all duration-150 hover:border-[#2563EB]/60 hover:-translate-y-0.5 hover:shadow-sm ${cardBg}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end animate-fade-in-up" data-no-i18n>
                  <div className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap bg-[#2563EB] text-white shadow-sm">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex items-start gap-3 animate-fade-in-up group" data-no-i18n>
                  <div className="w-7 h-7 rounded-lg bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div
                      className={`rounded-2xl rounded-tl-sm px-4 py-3 text-sm leading-relaxed border ${cardBg}`}
                    >
                      {msg.content ? (
                        <>
                          {/* A-1：完整 Markdown 渲染，引用角标 [n] 转为可点击来源标记 */}
                          <MarkdownView
                            content={msg.content}
                            citations={msg.citations}
                            onCitationClick={(num) => {
                              const citation = msg.citations?.[num - 1];
                              if (citation) {
                                handleCitationBadgeClick(msg.id, citation.chunkId, citation);
                              }
                            }}
                          />
                          {streaming &&
                            msgIdx === messages.length - 1 &&
                            msg.role === "assistant" && (
                              <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-[#2563EB] animate-pulse rounded-sm" aria-hidden="true" />
                            )}
                        </>
                      ) : streaming ? (
                        <div className="space-y-2">
                          <span className={subtleText}>
                            {coldStartHint ? "正在唤醒云端服务（免费实例冷启动约需 2–4 分钟）..." : "正在生成回答…"}
                            {streamElapsed > 0 ? `（已等待 ${streamElapsed} 秒）` : ""}
                          </span>
                          {coldStartHint && (
                            <div className="w-48 h-1.5 rounded-full bg-slate-700/40 overflow-hidden">
                              <div className="h-full w-1/3 rounded-full bg-[#2563EB] animate-indeterminate" />
                            </div>
                          )}
                          {streamSlow && !coldStartHint && (
                            <span className={`block text-[11px] ${subtleText}`}>
                              尚无内容返回，可继续等待或点击「停止」后重试
                            </span>
                          )}
                        </div>
                      ) : (
                        ""
                      )}
                      {msg.stopped && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 text-[11px] font-medium">
                            <span>已停止生成</span>
                          </span>
                          <span className={`text-[11px] ${subtleText}`}>
                            {msg.persistState === "syncing"
                              ? "正在同步服务端保存状态…"
                              : msg.persistState === "saved"
                              ? "已保存到会话记录"
                              : msg.persistState === "unsaved"
                              ? "未保存（已停止）"
                              : msg.content
                              ? "已保留当前输出"
                              : "未保存（已停止）"}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(msgIdx)}
                            disabled={streaming}
                            className="px-2.5 py-1 rounded-lg border border-amber-500/40 text-amber-400 hover:bg-amber-500/10 disabled:opacity-40 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            重新生成
                          </button>
                        </div>
                      )}
                      {msg.error && (
                        <div
                          role="alert"
                          className="mt-2 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs"
                        >
                          <span className="flex-1 min-w-0">回答失败：{msg.error}</span>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(msgIdx)}
                            disabled={streaming}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            重试
                          </button>
                        </div>
                      )}
                      {!msg.content && !msg.error && !streaming && !msg.stopped && (
                        <div role="alert" className="flex flex-wrap items-center gap-2 text-rose-400 text-xs">
                          <span>回答未生成，请重试</span>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(msgIdx)}
                            disabled={streaming}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            重试
                          </button>
                        </div>
                      )}
                      {msg.kbUsed &&
                        !streaming &&
                        !msg.error &&
                        msg.content &&
                        (!msg.toolCalls || msg.toolCalls.length === 0) &&
                        (!msg.citations || msg.citations.length === 0) && (
                          <div className={`mt-2 text-[11px] ${subtleText} space-y-1.5`}>
                            <div>本次回答未引用知识库内容，仅供参考。可能的原因与建议（可能是阈值过滤导致的假阴性）：</div>
                            <ul className="list-disc list-inside opacity-90">
                              <li>文档仍在索引中（「知识库管理」页确认状态为「已就绪」）</li>
                              <li>问题与文档内容相关性不足——尝试换用文档中的关键词提问</li>
                              <li>可在「检索调试」页用相同问题验证命中情况与相关性得分</li>
                            </ul>
                            {msg.thresholdUsed !== 0 && (
                              <button
                                type="button"
                                onClick={() => handleRetryWithoutThreshold(msgIdx)}
                                className="mt-1 px-2.5 py-1 rounded-lg border border-[#2563EB]/40 text-[#2563EB] hover:bg-[#2563EB]/10 text-[11px] font-medium"
                              >
                                临时关闭阈值重试本题
                              </button>
                            )}
                          </div>
                        )}
                    </div>

                    {msg.content && !streaming && (
                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 ${subtleText}`}
                          aria-label={language === "en" ? "Copy answer" : "复制回答"}
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#059669]" />
                              <span className="text-[#059669]">{language === "en" ? "Copied" : "已复制"}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>{language === "en" ? "Copy" : "复制"}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenerate(msgIdx)}
                          title={language === "en" ? "Regenerate" : "重新生成"}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 disabled:opacity-40 disabled:cursor-not-allowed ${subtleText}`}
                          aria-label={language === "en" ? "Regenerate" : "重新生成"}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{language === "en" ? "Regenerate" : "重新生成"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg, "like")}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 disabled:opacity-40 disabled:cursor-not-allowed ${
                            msg.feedback === "like" ? "text-[#059669]" : subtleText
                          }`}
                          aria-label={language === "en" ? "Like this answer" : "点赞该回答"}
                          aria-pressed={msg.feedback === "like"}
                          title={language === "en" ? "Helpful answer" : "回答有帮助，点个赞"}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          <span>{language === "en" ? (msg.feedback === "like" ? "Liked" : "Like") : (msg.feedback === "like" ? "已赞" : "赞")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg, "dislike")}
                          className={`px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 transition-colors hover:bg-slate-500/10 disabled:opacity-40 disabled:cursor-not-allowed ${
                            msg.feedback === "dislike" ? "text-[#DC2626]" : subtleText
                          }`}
                          aria-label={language === "en" ? "Dislike this answer" : "点踩该回答"}
                          aria-pressed={msg.feedback === "dislike"}
                          title={language === "en" ? "Inaccurate or unhelpful" : "回答不准确或没用，点个踩"}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                          <span>{language === "en" ? (msg.feedback === "dislike" ? "Disliked" : "Dislike") : (msg.feedback === "dislike" ? "已踩" : "踩")}</span>
                        </button>
                      </div>
                    )}

                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.toolCalls.map((tc, tIdx) => (
                          <ToolCallCard
                            key={`${msg.id}-tc-${tIdx}`}
                            tc={tc}
                            cardBg={cardBg}
                            subtleText={subtleText}
                          />
                        ))}
                      </div>
                    )}

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="space-y-2">
                        {msg.toolCalls && msg.toolCalls.length > 0 && (
                          <p className={`text-[10px] ${subtleText}`}>
                            本轮由工具调用结果回答，下列引用来自同轮检索，仅供参考。
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCitations((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className={`inline-flex items-center gap-1 text-xs font-medium ${subtleText} hover:text-[#2563EB] py-0.5 mr-1`}
                          >
                            <span>参考来源 ({filterCitations(msg.citations).length})</span>
                            {filterCitations(msg.citations).length < msg.citations.length && (
                              <span className="text-[10px] opacity-70">
                                已过滤 {msg.citations.length - filterCitations(msg.citations).length} 条低于阈值 {citationThreshold.toFixed(2)}
                              </span>
                            )}
                            {expandedCitations[msg.id] ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {msg.citations.map((c, idx) => {
                            if (citationThreshold > 0 && c.score < citationThreshold) return null;
                            const key = `${msg.id}-${c.chunkId}`;
                            const isActive = activeCitationKey === key;
                            return (
                              <button
                                key={c.chunkId}
                                type="button"
                                onClick={() => handleCitationBadgeClick(msg.id, c.chunkId, c)}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums border transition-colors ${
                                  isActive
                                    ? "bg-[#2563EB] text-white border-[#2563EB]"
                                    : darkMode
                                    ? "bg-slate-800 border-slate-700 text-blue-400 hover:border-blue-500/60"
                                    : "bg-blue-50 border-blue-200 text-[#2563EB] hover:border-blue-400"
                                }`}
                              >
                                [{idx + 1}] {c.fileName || `文档 #${c.docId}`}
                              </button>
                            );
                          })}
                        </div>

                        {expandedCitations[msg.id] && (
                          <div className="space-y-2">
                            {msg.citations.map((c, idx) => {
                              if (citationThreshold > 0 && c.score < citationThreshold) return null;
                              const key = `${msg.id}-${c.chunkId}`;
                              const isActive = activeCitationKey === key;
                              return (
                                <div
                                  key={c.chunkId}
                                  className={`p-3 rounded-xl border text-xs transition-colors ${cardBg} ${
                                    isActive ? "ring-1 ring-[#2563EB] border-[#2563EB]" : ""
                                  }`}
                                >
                                  <div className="flex items-center justify-between mb-1 font-medium text-[#2563EB]">
                                    <span className="truncate mr-2" title={c.fileName || undefined}>
                                      [{idx + 1}] {c.fileName || `文档 #${c.docId}`}
                                      {/* B-8：展示文档内分块序号而非全局 ID */}
                                      {c.chunkIndex != null
                                        ? ` · 第 ${c.chunkIndex + 1} 块`
                                        : ` · Chunk #${c.chunkId}`}
                                    </span>
                                    <span className="tabular-nums shrink-0">
                                      Score {c.score.toFixed(4)}
                                    </span>
                                  </div>
                                  <div className={`${subtleText} max-h-52 overflow-y-auto leading-relaxed`}>
                                    <MarkdownView content={c.content} />
                                  </div>
                                  <div className="mt-2 flex flex-wrap items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => void openDocPreview(c)}
                                      className="text-[11px] font-medium text-[#2563EB] hover:underline inline-flex items-center gap-1"
                                    >
                                      <BookOpen className="w-3 h-3" />
                                      {language === "en" ? "View original document" : "查看原文"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPreviewCitation(c)}
                                      className={`text-[11px] hover:underline ${subtleText}`}
                                    >
                                      {language === "en" ? "Chunk details" : "查看分块详情"}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            )
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Docked glassmorphic composer */}
      <div className="px-4 pb-4 pt-2 shrink-0">
        <form
          onSubmit={handleSend}
          className={`max-w-3xl mx-auto rounded-2xl border shadow-lg backdrop-blur-md p-2.5 space-y-2 ${
            darkMode
              ? "bg-[#111827]/85 border-slate-800"
              : "bg-white/85 border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <textarea
              ref={composerInputRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                autoResizeComposer(e.target);
              }}
              onKeyDown={handleComposerKeyDown}
              placeholder="输入问题，Enter 发送"
              aria-label="输入问题"
              className="flex-1 min-w-[140px] bg-transparent px-3 py-2 text-sm focus:outline-none resize-none max-h-36 leading-relaxed disabled:opacity-60 disabled:cursor-not-allowed"
            />
            {streaming && streamElapsed > 0 && (
              <span className={`text-xs px-2 shrink-0 ${streamSlow ? "text-[#D97706]" : subtleText}`}>
                {streamElapsed}s
              </span>
            )}
            {streaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="px-3.5 h-10 rounded-xl bg-[#DC2626] hover:bg-red-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
                aria-label="停止生成"
                title={messages[messages.length - 1]?.content ? "停止生成：中断本次请求，已输出的内容会保留" : "停止生成：中断本次请求（尚未输出内容时将不会保存回答，可点击重新生成）"}
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || !!knowledgeBasesError}
                title={knowledgeBasesError ? "知识库列表加载失败，请先重试后再发送" : "发送消息"}
                className="w-10 h-10 rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0 disabled:cursor-not-allowed"
                aria-label={knowledgeBasesError ? "知识库列表加载失败，无法发送" : "发送消息"}
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1 border-t border-inherit">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Database className={`w-3.5 h-3.5 shrink-0 ${subtleText}`} />
                <select
                  value={selectedKbId ?? ""}
                  onChange={(e) => handleKbChange(e.target.value)}
                  disabled={!!knowledgeBasesError}
                  aria-label="选择知识库"
                  title={
                    selectedKbId
                      ? "当前回答将基于所选知识库检索并标注引用来源"
                      : "未选择知识库：回答不基于任何资料，也不会提供引用来源"
                  }
                  className={`text-xs py-1 pr-2 rounded-md bg-transparent focus:outline-none max-w-[160px] truncate ${subtleText}`}
                >
                  <option value="">
                    {knowledgeBasesError ? "知识库列表加载失败，请先重试" : "不使用知识库"}
                  </option>
                  {knowledgeBases.map((kb) => (
                    <option key={kb.id} value={kb.id}>
                      {kb.name}
                    </option>
                  ))}
                </select>
                {/* 知识库状态引导：空库 / 未选择 / 全空三态 */}
                {selectedKbId && kbDocCount === 0 && (
                  <span className="text-[11px] text-[#D97706]">
                    当前知识库暂无文档，请先到「知识库」页上传
                  </span>
                )}
                {!knowledgeBasesError && knowledgeBasesLoading && knowledgeBases.length === 0 && (
                  <span className={`text-[11px] ${subtleText}`}>正在加载知识库…</span>
                )}
                {!knowledgeBasesError && !knowledgeBasesLoading && !selectedKbId && knowledgeBases.length === 0 && (
                  <a
                    href="/kb"
                    className="text-[11px] text-[#D97706] hover:underline"
                    title="创建并上传文档后即可基于资料问答"
                  >
                    还没有知识库，去创建 →
                  </a>
                )}
                {!selectedKbId && knowledgeBases.length > 0 && (
                  <span className={`text-[11px] ${subtleText}`} title="选择知识库后，回答会基于库内资料并标注引用来源">
                    未引用资料：回答不基于知识库，也不会标注引用来源
                  </span>
                )}
              </div>
              {/* C-7：TopK 与检索调试页口径统一（1–20），附说明 */}
              <select
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                aria-label="检索 TopK"
                title="TopK：每次检索召回的分块数量。召回后仍会按服务端相关性阈值（默认 0.50）过滤，低分块会被丢弃，因此实际引用数可能少于 TopK；可在「检索调试」页查看每个分块的得分"
                className={`text-xs py-1 px-1.5 rounded-md bg-transparent focus:outline-none ${subtleText}`}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((k) => (
                  <option key={k} value={k}>
                    Top-{k}
                  </option>
                ))}
              </select>
              {isViewer && (
                <span className="basis-full text-[10px] leading-snug text-slate-500 dark:text-slate-400" data-viewer-policy="true">
                  {language === "en"
                    ? "VIEWER: You can ask questions, rate answers and manage your own conversations, but cannot modify shared knowledge bases, share links, members, shared evaluations, tool configs or API keys."
                    : "只读成员（VIEWER）：可正常提问、对自己消息点赞点踩并管理本人会话（重命名/置顶/文件夹/标签/删除），但不能修改知识库/文档、分享链接、团队成员、共享评估、工具配置或 API Key。"}
                </span>
              )}
              {/* 缺失内容 #10：高级参数折叠区——相关性阈值与 TopK 档位说明 */}
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                aria-expanded={advancedOpen}
                className={`text-xs inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-slate-500/10 transition-colors ${subtleText}`}
                title="展开检索高级参数：相关性阈值"
              >
                高级 {advancedOpen ? "▾" : "▸"}
                {minScore != null && <span className="text-[#2563EB]">·阈值 {minScore.toFixed(2)}</span>}
              </button>
              <label
                className={`flex items-center gap-1.5 text-xs cursor-pointer select-none ${subtleText}`}
                title="开启后，Agent 携带最近多轮对话作为上下文；关闭则每次仅单轮问答"
              >
                <input
                  type="checkbox"
                  checked={carryHistory}
                  onChange={(e) => setCarryHistory(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                多轮上下文
              </label>
              <label
                className={`flex items-center gap-1.5 text-xs cursor-pointer select-none ${subtleText}`}
                title="开启时把当前相关性阈值（默认 0.5）传给后端控制召回范围；关闭时真实传 minScore=0 给后端召回（后端仍执行绝对向量安全下限），并非仅前端隐藏引用"
              >
                <input
                  type="checkbox"
                  checked={filterRecallByThreshold}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setFilterRecallByThreshold(checked);
                    if (!checked) {
                      setCitationOnlyQualified(false);
                      setCitationThreshold(0);
                    }
                  }}
                  className="accent-[#2563EB]"
                />
                按相关性阈值过滤
              </label>
              {!filterRecallByThreshold && (
                <span className="text-[11px] text-[#D97706]" title="当前已关闭相关性阈值召回过滤，本轮请求后端参数为 minScore=0（非仅前端隐藏引用）">
                  minScore=0
                </span>
              )}
              {filterRecallByThreshold && (
                <label
                  className={`flex items-center gap-1.5 text-xs cursor-pointer select-none ${subtleText}`}
                  title="开启后在前端仅展示得分达标的引用来源（后端仍按上方召回阈值检索）"
                >
                  <input
                    type="checkbox"
                    checked={citationOnlyQualified}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCitationOnlyQualified(checked);
                      setCitationThreshold(checked ? (minScore ?? retrievalMeta?.minScore ?? 0.5) : 0);
                    }}
                    className="accent-[#2563EB]"
                  />
                  仅展示达标引用
                </label>
              )}
              {filterRecallByThreshold && citationOnlyQualified && (
                <span
                  className={`text-[11px] tabular-nums ${subtleText}`}
                  title="过滤依据：优先使用本次提问自定义的相关性阈值，未自定义时使用服务端默认阈值"
                >
                  过滤阈值 {citationThreshold.toFixed(2)}（{minScore != null ? "自定义" : "服务端"}）
                </span>
              )}
              {selectedKbId != null && retrievalMeta && (
                <span className={`text-[11px] ${retrievalMeta.mode === "overview" ? "text-[#D97706]" : subtleText}`}>
                  {retrievalMeta.mode === "overview" ? "全库概览模式" : "混合检索"}
                  {" · 服务端阈值 "}
                  {retrievalMeta.minScore.toFixed(2)}
                  {" · 命中 "}
                  {retrievalMeta.citedCount}
                  {retrievalMeta.lexicalFallback ? " · 重排模式：词法兜底" : ""}
                </span>
              )}
              {/* Agent 工具调用可见入口：可点击查看工具清单并按会话临时启停（A-6） */}
              {(() => {
                const enabledBuiltin = BUILTIN_TOOLS.filter((t) => !disabledTools.includes(t.name)).length;
                const callDisabled = disabledTools.includes("callMcpTool");
                const enabledMcp = callDisabled
                  ? 0
                  : mcpToolDetails.filter((t) => !disabledTools.includes(t.name)).length;
                const totalEnabled = enabledBuiltin + enabledMcp;
                const disabledCount = disabledTools.length;
                return (
                  <button
                    type="button"
                    onClick={() => setToolDialogOpen(true)}
                    className={`text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md border transition-colors ${
                      disabledCount > 0
                        ? "border-[#D97706]/40 text-[#D97706] hover:bg-[#D97706]/10"
                        : `${subtleText} border-transparent hover:border-slate-500/30 hover:text-[#2563EB]`
                    }`}
                    title="点击查看可用工具，并可按会话临时启用/禁用"
                    aria-haspopup="dialog"
                  >
                    <Wrench className="w-3 h-3" />
                    {language === "en"
                      ? `${totalEnabled} tools available (built-in ${enabledBuiltin} · MCP ${enabledMcp}${disabledCount > 0 ? `, ${disabledCount} disabled` : ""})`
                      : `${totalEnabled} 个工具可用（内置 ${enabledBuiltin} · MCP ${enabledMcp}${disabledCount > 0 ? `，已禁用 ${disabledCount}` : ""}）`}
                  </button>
                );
              })()}
            </div>
            <span className={`text-[11px] ${subtleText}`}>
              Enter 发送 · Shift+Enter 换行
            </span>
          </div>
          {advancedOpen && (
            <div className="flex flex-wrap items-center gap-3 px-2 pt-1 border-t border-inherit">
              <label
                className={`flex items-center gap-1.5 text-xs ${subtleText}`}
                title="相关性阈值：低于该分数的检索分块不会进入回答。调低（如 0.05~0.15）更容易召回，调高（0.3 以上）更严格；可在「检索调试」页查看分块得分后决定"
              >
                相关性阈值
                <select
                  value={minScore ?? ""}
                  onChange={(e) => setMinScore(e.target.value === "" ? null : Number(e.target.value))}
                  aria-label="相关性阈值"
                  className={`text-xs py-1 px-1.5 rounded-md bg-transparent focus:outline-none ${subtleText}`}
                >
                  <option value="">默认（服务端配置）</option>
                  {[0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.5].map((v) => (
                    <option key={v} value={v}>
                      {v.toFixed(2)}
                    </option>
                  ))}
                </select>
              </label>
              {minScore != null && (
                <button
                  type="button"
                  onClick={() => setMinScore(null)}
                  className={`text-[11px] underline hover:no-underline ${subtleText}`}
                >
                  恢复默认
                </button>
              )}
            </div>
          )}
        </form>
      </div>

      {toolDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="会话可用工具"
            className={`w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-[#2563EB]" />
                  会话可用工具
                </h3>
                <p className={`text-[11px] mt-0.5 ${subtleText}`}>
                  Agent 会按问题自动决定是否调用；此处禁用的工具仅对当前会话生效，刷新页面后恢复。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setToolDialogOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭工具面板"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <h4 className={`text-xs font-semibold ${subtleText}`}>内置工具</h4>
              {BUILTIN_TOOLS.map((tool) => {
                const disabled = disabledTools.includes(tool.name);
                return (
                  <label
                    key={tool.name}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer ${
                      darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!disabled}
                      onChange={() => toggleToolDisabled(tool.name)}
                      className="mt-0.5 accent-[#2563EB]"
                    />
                    <span className="min-w-0">
                      <span className={`block font-medium ${disabled ? "line-through opacity-60" : ""}`}>
                        {tool.label}
                      </span>
                      <span className={`block text-[11px] mt-0.5 ${subtleText}`}>{tool.description}</span>
                      <span className={`block text-[10px] mt-0.5 font-mono ${subtleText}`}>{tool.name}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className={`text-xs font-semibold ${subtleText}`}>外部 MCP 工具（{mcpToolDetails.length}）</h4>
                <a href="/tools" className="text-[11px] text-[#2563EB] hover:underline inline-flex items-center gap-0.5">
                  管理工具 <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              {disabledTools.includes("callMcpTool") && (
                <p className="text-[11px] text-[#D97706]">
                  已禁用「调用外部 MCP 工具」，以下外部工具即使勾选也不会被调用。
                </p>
              )}
              {mcpToolDetails.length === 0 ? (
                <p className={`text-[11px] ${subtleText}`}>当前租户暂无已启用的外部 MCP 工具，可在「工具管理」页注册。</p>
              ) : (
                mcpToolDetails.map((tool) => {
                  const disabled = disabledTools.includes(tool.name);
                  return (
                    <label
                      key={tool.name}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer ${
                        darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={!disabled}
                        onChange={() => toggleToolDisabled(tool.name)}
                        className="mt-0.5 accent-[#2563EB]"
                      />
                      <span className="min-w-0">
                        <span className={`block font-medium ${disabled ? "line-through opacity-60" : ""}`}>
                          {tool.name}
                        </span>
                        <span className={`block text-[11px] mt-0.5 ${subtleText}`}>
                          {tool.description || "暂无描述"}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setToolDialogOpen(false)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {previewCitation && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]" onClick={() => setPreviewCitation(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="分块详情预览"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md h-full p-5 border-l flex flex-col gap-4 overflow-y-auto shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-3 gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold break-all">
                  {previewCitation.fileName || `文档 #${previewCitation.docId}`}
                </h3>
                <p className={`text-[11px] ${subtleText}`}>
                  {language === "en" ? "Chunk detail" : "分块详情"}
                  {" · "}
                  {previewCitation.fileName ? `文档 #${previewCitation.docId} · ` : ""}
                  {previewCitation.chunkIndex != null
                    ? (language === "en" ? `Chunk #${previewCitation.chunkIndex + 1}` : `第 ${previewCitation.chunkIndex + 1} 块`)
                    : `Chunk #${previewCitation.chunkId}`}
                  {" · Score "}
                  {previewCitation.score.toFixed(4)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCitation(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 shrink-0"
                aria-label={language === "en" ? "Close chunk details" : "关闭分块详情"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs leading-relaxed flex-1">
              <MarkdownView content={previewCitation.content} />
            </div>
            <div className="pt-2 border-t border-inherit flex justify-end">
              <button
                type="button"
                onClick={() => void openDocPreview(previewCitation)}
                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs inline-flex items-center gap-1.5"
              >
                <BookOpen className="w-3.5 h-3.5" />
                {language === "en" ? "View full original document" : "查看原文档全文"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 原文档全文预览（MF-1）：全部分块按 chunkIndex 拼接 + 高亮定位引用分块 + 版本信息 + 下载/新窗口原文件 */}
      {docPreviewCitation && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
          onClick={() => { docPreviewSeqRef.current += 1; setDocPreviewCitation(null); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="原文档预览"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-3xl h-full border-l flex flex-col shadow-2xl ${cardBg}`}
          >
            <div className="p-4 sm:p-5 border-b border-inherit space-y-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold break-all flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span className="break-all">{docPreviewMeta?.fileName || docPreviewCitation.citation.fileName || `文档 #${docPreviewCitation.citation.docId}`}</span>
                  </h3>
                  <p className={`text-[11px] mt-1 ${subtleText}`}>
                    {language === "en" ? "Original document preview" : "原文档全文预览"}
                    {" · "}
                    {language === "en" ? "Version" : "版本"} v{docPreviewMeta?.version ?? 1}
                    {docPreviewMeta?.updatedAt ? ` · ${language === "en" ? "Updated" : "更新"} ${formatDateTime(docPreviewMeta.updatedAt)}` : ""}
                    {docPreviewMeta?.fileType ? ` · ${String(docPreviewMeta.fileType).toUpperCase()}` : ""}
                    {" · "}
                    {docPreviewLoading
                      ? (language === "en" ? "Loading..." : "正在加载全文…")
                      : language === "en"
                        ? `${docPreviewChunks.length} chunks in total`
                        : `共 ${docPreviewChunks.length} 块`}
                    {!docPreviewLoading && targetDocChunkIndex >= 0 && (
                      <span className="text-[#2563EB] font-medium">
                        {" · "}{language === "en" ? `Cited chunk: ${targetDocChunkIndex + 1}/${docPreviewChunks.length}` : `当前引用位置：第 ${targetDocChunkIndex + 1}/${docPreviewChunks.length} 块`}
                      </span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { docPreviewSeqRef.current += 1; setDocPreviewCitation(null); }}
                  className="p-1.5 rounded-lg hover:bg-slate-500/10 shrink-0"
                  aria-label={language === "en" ? "Close original document preview" : "关闭原文档预览"}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadDocOriginal()}
                  disabled={!docPreviewCitation.kbId || docFileBusy != null}
                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {docFileBusy === "download" ? (language === "en" ? "Downloading..." : "下载中…") : (language === "en" ? "Download original" : "下载原文档")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenDocOriginalInNewTab()}
                  disabled={!docPreviewCitation.kbId || docFileBusy != null}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {docFileBusy === "open" ? (language === "en" ? "Opening..." : "打开中…") : (language === "en" ? "Open original in new tab" : "新窗口打开原文件")}
                </button>
                {targetDocChunkIndex >= 0 && (
                  <button
                    type="button"
                    onClick={scrollToDocTarget}
                    className="ml-auto text-[11px] text-[#2563EB] hover:underline"
                  >
                    {language === "en" ? "Jump to cited chunk" : "重新定位到引用分块"}
                  </button>
                )}
              </div>
            </div>

            <div ref={docPreviewContainerRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-2">
              {docPreviewLoading ? (
                <div className={`py-16 text-center text-xs ${subtleText}`}>
                  {language === "en" ? "Loading full document chunks..." : "正在加载原文档全部分块..."}
                </div>
              ) : docPreviewError ? (
                <div role="alert" className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-500 flex flex-wrap items-center justify-between gap-2">
                  <span>{language === "en" ? "Failed to load document: " : "原文档加载失败："}{docPreviewError}</span>
                  <button
                    type="button"
                    onClick={() => void openDocPreview(docPreviewCitation.citation)}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-[11px]"
                  >
                    {language === "en" ? "Retry" : "重试"}
                  </button>
                </div>
              ) : docPreviewChunks.length === 0 ? (
                <p className={`text-xs ${subtleText}`}>{language === "en" ? "No chunks found for this document." : "该文档暂无可展示的分块。"}</p>
              ) : (
                <>
                  <p className={`text-[11px] pb-1 ${subtleText}`}>
                    {language === "en"
                      ? "Chunks are concatenated in chunkIndex order. Highlighted section is the cited chunk."
                      : "以下按分块序号顺序拼接为全文（高亮区域为本次引用命中的分块）。"}
                  </p>
                  {docPreviewChunks.map((chunk, idx) => {
                    const isTarget = idx === targetDocChunkIndex || isTargetDocChunk(chunk, idx);
                    return (
                      <div
                        key={chunk.id}
                        data-doc-target-chunk={isTarget ? "true" : undefined}
                        className={`rounded-xl border p-3 text-xs transition-colors ${
                          isTarget
                            ? "border-[#2563EB] bg-[#2563EB]/10 ring-2 ring-[#2563EB]/30"
                            : darkMode
                              ? "border-slate-800 bg-[#0F172A]/40"
                              : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5 text-[10px]">
                          <span className={isTarget ? "font-semibold text-[#2563EB]" : subtleText}>
                            {language === "en" ? `Chunk ${idx + 1}/${docPreviewChunks.length}` : `第 ${idx + 1}/${docPreviewChunks.length} 块`}
                            {chunk.chunkIndex != null && chunk.chunkIndex !== idx ? ` (chunkIndex=${chunk.chunkIndex})` : ""}
                            {isTarget ? (language === "en" ? " · Cited source" : " · 被引用分块") : ""}
                          </span>
                          {chunk.tokenCount != null && <span className={subtleText}>{chunk.tokenCount} tokens</span>}
                        </div>
                        <div className="leading-relaxed">
                          <MarkdownView content={chunk.content} />
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PDF 导出选项与预览弹窗（P3-1 / MF-2） */}
      {pdfDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]" onClick={() => { if (!pdfExporting) setPdfDialogOpen(false); }}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={language === "en" ? "Export PDF" : "导出 PDF 文件"}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-3xl max-h-[90dvh] rounded-2xl border flex flex-col shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit px-5 py-3.5 shrink-0">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-rose-500" />
                {language === "en" ? "Export PDF" : "导出 PDF 文件"}
              </h3>
              <button
                type="button"
                onClick={() => { if (!pdfExporting) setPdfDialogOpen(false); }}
                disabled={pdfExporting}
                className="p-1 rounded-lg hover:bg-slate-500/10 disabled:opacity-40"
                aria-label={language === "en" ? "Close PDF export" : "关闭导出 PDF"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-4 flex-1 min-h-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1 block">
                  <span className={subtleText}>{language === "en" ? "Template" : "导出模板"}</span>
                  <select
                    value={pdfTemplate}
                    disabled={pdfExporting}
                    onChange={(e) => setPdfTemplate(e.target.value as PdfTemplate)}
                    className="w-full px-3 py-2 rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="simple">{language === "en" ? "Simple (rounded cards)" : "简洁模板（圆角卡片）"}</option>
                    <option value="formal">{language === "en" ? "Formal (business archive)" : "正式模板（商务归档）"}</option>
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className={subtleText}>{language === "en" ? "Citations appendix" : "引用附录内容"}</span>
                  <select
                    value={pdfCitationMode}
                    disabled={pdfExporting}
                    onChange={(e) => setPdfCitationMode(e.target.value as CitationAppendixMode)}
                    className="w-full px-3 py-2 rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="summary">{language === "en" ? "Summary (file name + chunk no.)" : "精简附录（仅文件名 + 分块号，推荐）"}</option>
                    <option value="full">{language === "en" ? "Full citation text appendix" : "完整引用附录（含分块原文）"}</option>
                    <option value="none">{language === "en" ? "No citations" : "不附带引用附录"}</option>
                  </select>
                </label>
                <label className="space-y-1 block sm:col-span-2">
                  <span className={subtleText}>{language === "en" ? "Header text (running header + title)" : "页眉标题（文档大标题与第 2 页起页眉）"}</span>
                  <input
                    value={pdfHeaderText}
                    disabled={pdfExporting}
                    maxLength={120}
                    onChange={(e) => setPdfHeaderText(e.target.value)}
                    placeholder={exportTitle}
                    className="w-full px-3 py-2 rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className={`inline-flex items-center gap-2 cursor-pointer ${subtleText}`}>
                  <input
                    type="checkbox"
                    checked={pdfWatermark}
                    disabled={pdfExporting}
                    onChange={(e) => setPdfWatermark(e.target.checked)}
                    className="accent-[#2563EB]"
                  />
                  {language === "en" ? "Add watermark (NexusRAG · EXPORT)" : "添加浅色水印（NexusRAG · 导出文档）"}
                </label>
                <span className={`text-[11px] ${subtleText}`}>
                  {language === "en" ? "A4 portrait · page numbers & running header/footer included" : "A4 纵向 · 含页眉、页脚页码与导出日期"}
                </span>
              </div>

              {/* 弹窗预览：用 MarkdownView 真实渲染标题/加粗/列表/表格/代码块 */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 max-h-64 overflow-y-auto space-y-4 text-slate-900 text-xs">
                <div className="border-b border-slate-200 pb-2">
                  <div className="text-base font-bold text-slate-900">{pdfHeaderText.trim() || exportTitle}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {language === "en" ? `Preview · ${messages.length} messages` : `内容预览 · 共 ${messages.length} 条消息（PDF 正文将以 A4 分页输出）`}
                  </div>
                </div>
                {messages.map((m, i) => (
                  <div key={m.id || i} className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#2563EB]">
                      {m.role === "user" ? (language === "en" ? "User" : "用户") : (language === "en" ? "Nexus Assistant" : "Nexus 助手")}
                    </div>
                    <div className="leading-relaxed text-slate-900">
                      {m.role === "user" ? <div className="whitespace-pre-wrap">{m.content}</div> : <MarkdownView content={m.content} />}
                    </div>
                  </div>
                ))}
              </div>

              {(pdfExporting || pdfProgress > 0) && pdfExporting && (
                <div role="status" aria-live="polite" className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-[#2563EB] font-medium">
                    <span>{language === "en" ? "Generating PDF pages..." : "正在分段渲染 Markdown 并生成 PDF 页面..."}</span>
                    <span>{pdfProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden">
                    <div className="h-full bg-[#2563EB] transition-all duration-200" style={{ width: `${Math.min(100, Math.max(0, pdfProgress))}%` }} />
                  </div>
                </div>
              )}
              {pdfError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                  {language === "en" ? "PDF export failed: " : "PDF 导出失败："}{pdfError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-inherit shrink-0">
              <button
                type="button"
                onClick={() => handleOpenPrintHtml(false)}
                disabled={pdfExporting}
                title={language === "en" ? "Open rendered HTML in a new tab for browser print (Ctrl+P)" : "打开 Markdown 渲染后的 HTML 页面，可浏览器 Ctrl+P 另存为 PDF"}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-50"
              >
                {language === "en" ? "Print HTML alternative" : "打印 HTML 备选"}
              </button>
              <button
                type="button"
                onClick={() => { if (!pdfExporting) setPdfDialogOpen(false); }}
                disabled={pdfExporting}
                className="px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-50"
              >
                {language === "en" ? "Cancel" : "取消"}
              </button>
              <button
                type="button"
                onClick={() => void runPdfDownload()}
                disabled={pdfExporting}
                aria-busy={pdfExporting}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {pdfExporting ? (language === "en" ? `Exporting ${pdfProgress}%` : `导出中 ${pdfProgress}%`) : (language === "en" ? "Download PDF" : "下载 PDF 文件")}
              </button>
            </div>
          </div>
        </div>
      )}

      {shareOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="分享会话"
            className={`w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-inherit pb-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-[#2563EB]" />
                分享会话
              </h3>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
                aria-label="关闭分享"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isViewer && (
              <p role="status" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
                只读成员无法开启分享链接；下方可查看本人已有分享记录。
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs space-y-1 block">
                <span className={subtleText}>有效期</span>
                <select
                  value={shareExpiry}
                  disabled={isViewer}
                  aria-label="分享有效期"
                  onChange={(e) => {
                    setShareExpiry(Number(e.target.value));
                    setShareExpiryTouched(true);
                    setShareError(null);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value={0}>{language === "en" ? "Permanent" : "永久有效"}</option>
                  <option value={24}>{language === "en" ? "1 day (24 hours)" : "1 天（24 小时）"}</option>
                  <option value={168}>{language === "en" ? "7 days (168 hours)" : "7 天（168 小时）"}</option>
                  <option value={720}>{language === "en" ? "30 days (720 hours)" : "30 天（720 小时）"}</option>
                  <option value={CUSTOM_EXPIRY_VALUE}>{language === "en" ? "Custom hours..." : "自定义小时..."}</option>
                </select>
                {shareExpiry === CUSTOM_EXPIRY_VALUE && (
                  <div className="mt-1.5 space-y-1">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={8760}
                      step={1}
                      value={customHoursInput}
                      disabled={isViewer}
                      aria-label={language === "en" ? "Custom expiry hours (0-8760)" : "自定义有效期小时数（0–8760）"}
                      placeholder={language === "en" ? "1–8760 (0 = permanent)" : "输入 1–8760，或 0 表示永久"}
                      onChange={(e) => {
                        setCustomHoursInput(e.target.value);
                        setShareExpiryTouched(true);
                        setShareError(null);
                      }}
                      className="w-full px-3 py-1.5 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                    />
                    {resolveShareExpiryHours() == null && (
                      <span className="block text-[10px] text-[#DC2626]">
                        {language === "en" ? "Enter an integer from 0 to 8760 (0 = permanent)." : "请输入 0–8760 的整数（0 表示永久有效）"}
                      </span>
                    )}
                  </div>
                )}
                <span className={`block text-[10px] ${subtleText}`}>
                  {language === "en"
                    ? "Presets: permanent / 1d / 7d / 30d, or choose Custom to enter 1–8760 integer hours (0 = permanent)."
                    : "支持预设档位或「自定义小时」；自定义输入 1–8760 整数小时限时有效，输入 0 表示永久有效"}
                </span>
                {shareToken && (
                  <span className={`block text-[10px] ${subtleText}`}>
                    {shareCurrentExpiresAt
                      ? `当前到期时间：${formatDateTime(shareCurrentExpiresAt)}（保持不变则不提交修改）`
                      : "当前为永久有效（保持不变则不提交修改）"}
                  </span>
                )}
              </label>
              <label className="text-xs space-y-1 block">
                <span className={subtleText}>访问密码（可选，4-32 位）</span>
                <input
                  value={sharePassword}
                  disabled={isViewer}
                  aria-label="访问密码（留空表示不修改）"
                  onChange={(e) => setSharePassword(e.target.value)}
                  maxLength={32}
                  placeholder={shareHasPassword ? "已设置密码，留空表示不修改" : "留空表示不设密码"}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-[#2563EB]"
                />
                {shareHasPassword && (
                  <span className={`block text-[10px] ${subtleText}`}>
                    已设置访问密码；留空表示继续使用原密码，填写新密码才会覆盖
                  </span>
                )}
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCreateShare}
                disabled={isViewer || shareBusy || !activeConversationId || (shareListLoading && !shareToken)}
                title={shareListLoading && !shareToken ? "正在确认当前分享状态，避免重复生成链接" : undefined}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {shareBusy || (shareListLoading && !shareToken)
                  ? "处理中..."
                  : shareToken
                  ? "更新分享设置"
                  : "生成分享链接"}
              </button>
            </div>

            {/* P0-2：失败信息持久展示，避免冷启动期间无限「处理中...」且无重试入口 */}
            {shareError && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs"
              >
                <span className="flex-1 min-w-0">生成失败：{shareError}</span>
                <button
                  type="button"
                  onClick={handleCreateShare}
                  disabled={shareBusy}
                  className="px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium shrink-0"
                >
                  重试
                </button>
              </div>
            )}

            {shareToken ? (
              <>
                <code className="block p-3 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 font-mono text-[11px] break-all select-all">
                  {typeof window !== "undefined" ? `${window.location.origin}/share?token=${shareToken}` : shareToken}
                </code>
                <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${subtleText}`}>
                  <span>
                    {language === "en"
                      ? `Viewed ${shareInfo?.viewCount ?? 0} times · last viewed ${
                          shareInfo?.lastViewedAt ? formatDateTime(shareInfo.lastViewedAt) : "never"
                        } · ${
                          shareInfo?.expiresAt
                            ? `expires ${formatDateTime(shareInfo.expiresAt)}`
                            : "never expires"
                        }`
                      : `访问 ${shareInfo?.viewCount ?? 0} 次 · 最近访问 ${
                          shareInfo?.lastViewedAt ? formatDateTime(shareInfo.lastViewedAt) : "暂无"
                        } · 有效期 ${
                          shareInfo?.expiresAt ? formatDateTime(shareInfo.expiresAt) : "永久"
                        }`}
                  </span>
                  <span>{shareInfo?.hasPassword ? "已设置访问密码" : "无访问密码"}</span>
                  {currentShareExpired ? (
                    <span className="px-1.5 py-0.5 rounded bg-slate-500/20 text-slate-500 font-medium">
                      {language === "en" ? "Expired" : "已过期"}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 font-medium">
                      {language === "en" ? "Active" : "有效中"}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    disabled={currentShareExpired}
                    title={currentShareExpired ? "链接已过期，请修改有效期或点击「重新分享」" : undefined}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-500/10 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {language === "en" ? "Copy link" : "复制链接"}
                  </button>
                  <a
                    href={currentShareExpired ? undefined : `/share?token=${shareToken}`}
                    aria-disabled={currentShareExpired}
                    onClick={(e) => { if (currentShareExpired) e.preventDefault(); }}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 ${
                      currentShareExpired ? "opacity-40 cursor-not-allowed pointer-events-none" : "hover:bg-slate-500/10"
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {language === "en" ? "Open" : "打开"}
                  </a>
                  <button
                    type="button"
                    onClick={handleRevokeShare}
                    disabled={shareBusy || isViewer}
                    className="px-3 py-1.5 text-xs rounded-lg bg-[#DC2626] hover:bg-red-500 text-white disabled:opacity-50"
                  >
                    取消分享
                  </button>
                </div>
              </>
            ) : shareListLoading ? (
              <p className={`text-xs ${subtleText}`}>正在检查该会话的分享状态...</p>
            ) : shareListError && !shareToken ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                <span className="flex-1 min-w-0">分享状态加载失败：{shareListError}</span>
                <button
                  type="button"
                  onClick={loadShareList}
                  className="px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-[11px] shrink-0"
                >
                  重试
                </button>
              </div>
            ) : (
              <p className={`text-xs ${subtleText}`}>当前会话尚未开启分享，设置有效期与密码后生成链接。</p>
            )}

            {/* 分享列表统一管理 */}
            <div className="pt-2 border-t border-inherit space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold">
                  我的分享{shareListLoading ? "（加载中…）" : `（${shareList.length}）`}
                </h4>
                <div className="flex items-center gap-2">
                  {!isViewer && expiredShareItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCleanExpiredOpen(true)}
                      className="text-[11px] text-amber-600 hover:underline"
                    >
                      清理过期分享
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={loadShareList}
                    disabled={shareListLoading}
                    className={`text-[11px] ${subtleText} hover:text-[#2563EB] disabled:opacity-50`}
                  >
                    {shareListLoading ? "加载中..." : "刷新"}
                  </button>
                </div>
              </div>
              <AsyncListState
                loading={shareListLoading}
                error={shareListError}
                hasData={shareList.length > 0}
                isEmpty={shareList.length === 0}
                onRetry={loadShareList}
                compact
                loadingNode={
                  <div className="space-y-1.5" aria-busy="true">
                    <div className="h-12 rounded-xl bg-slate-500/10 animate-pulse" />
                    <div className="h-12 rounded-xl bg-slate-500/10 animate-pulse" />
                  </div>
                }
                emptyNode={<p className={`text-[11px] ${subtleText}`}>暂无已开启分享的会话。</p>}
              >
                <div className="space-y-1.5">
                  {shareList.map((item) => {
                    const itemExpired = isExpiredAt(item.shareExpiresAt);
                    return (
                    <div
                      key={item.id}
                      className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        itemExpired ? "opacity-65" : ""
                      } ${
                        darkMode ? "bg-[#0F172A]/60 border-slate-800" : "bg-[#F8FAFC] border-slate-200"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate flex items-center gap-1.5">
                          <span className="truncate">{item.title || `对话 #${item.id}`}</span>
                          {itemExpired ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-500/20 text-slate-500 text-[10px] shrink-0">{language === "en" ? "Expired" : "已过期"}</span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 text-[10px] shrink-0">{language === "en" ? "Active" : "有效"}</span>
                          )}
                        </div>
                        <div className={`text-[10px] mt-0.5 ${subtleText}`}>
                          {language === "en"
                            ? `Viewed ${item.shareViewCount ?? 0} times · last viewed ${
                                item.shareLastViewedAt ? formatDateTime(item.shareLastViewedAt) : "never"
                              } · ${
                                item.shareExpiresAt
                                  ? `expires ${formatDateTime(item.shareExpiresAt)}`
                                  : "never expires"
                              }`
                            : `访问 ${item.shareViewCount ?? 0} 次 · 最近 ${
                                item.shareLastViewedAt ? formatDateTime(item.shareLastViewedAt) : "暂无"
                              } · ${
                                item.shareExpiresAt ? `到期 ${formatDateTime(item.shareExpiresAt)}` : "永久"
                              }`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {itemExpired ? (
                          <button
                            type="button"
                            onClick={() => handleReshareItem(item)}
                            disabled={isViewer || reshareBusyId === item.id}
                            title={isViewer ? "只读成员无法开启分享链接" : "重新分享该会话并生成有效链接"}
                            className="px-2 py-1 rounded-lg bg-[#2563EB] text-white text-[10px] disabled:opacity-50"
                          >
                            {reshareBusyId === item.id ? "处理中…" : "重新分享"}
                          </button>
                        ) : (
                          <>
                            <a
                              href={item.shareToken ? `/share?token=${item.shareToken}` : undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${language === "en" ? "Open share" : "打开分享"} ${item.title || item.id}`}
                              className={`px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] ${subtleText} hover:text-[#2563EB]`}
                            >
                              {language === "en" ? "Open" : "打开"}
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                const url = `${window.location.origin}/share?token=${item.shareToken}`;
                                navigator.clipboard.writeText(url).then(
                                  () => showToast("分享链接已复制", "success"),
                                  () => showToast("复制失败，请手动复制", "error")
                                );
                              }}
                              className={`px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] ${subtleText} hover:text-[#2563EB]`}
                            >
                              {language === "en" ? "Copy" : "复制"}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRevokeShareItem(item.id)}
                          disabled={isViewer}
                          className="p-1.5 rounded-lg hover:bg-[#DC2626]/15 text-slate-400 hover:text-[#DC2626] disabled:opacity-40"
                          aria-label={`取消分享 ${item.title}`}
                          title={isViewer ? "只读成员无法开启分享链接" : "取消分享"}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </AsyncListState>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={shareRevokeTarget != null}
        title="取消分享"
        description={
          shareRevokeTarget?.kind === "item"
            ? `确定取消分享「${shareRevokeTarget.title || `对话 #${shareRevokeTarget.id}`}」吗？取消后旧分享链接立即失效，访问者将无法再查看。`
            : "确定取消当前会话的分享吗？取消后旧分享链接立即失效，访问者将无法再查看。"
        }
        confirmLabel="确认取消分享"
        danger
        onConfirm={handleConfirmRevokeShare}
        onCancel={() => setShareRevokeTarget(null)}
      />
      <ConfirmDialog
        open={cleanExpiredOpen}
        title={language === "en" ? "Clean up expired shares" : "清理过期分享链接"}
        description={
          language === "en"
            ? `${expiredShareItems.length} expired share link(s) will be closed (chat history will NOT be deleted). Details:`
            : `共 ${expiredShareItems.length} 条已过期分享将被关闭。此操作只关闭过期分享链接，不会删除任何聊天记录。`
        }
        confirmLabel={language === "en" ? "Clean up expired" : "清理过期分享"}
        danger
        busy={cleanExpiredBusy}
        onConfirm={handleCleanExpiredShares}
        onCancel={() => {
          if (!cleanExpiredBusy) setCleanExpiredOpen(false);
        }}
      >
        {expiredShareItems.length > 0 && (
          <ul className="max-h-52 overflow-y-auto space-y-1.5 rounded-xl border border-slate-500/20 p-2.5 text-[11px] leading-relaxed">
            {expiredShareItems.map((item) => (
              <li key={item.id} className="break-all">
                <span className="font-medium">• {item.title || `对话 #${item.id}`}</span>
                <span className={`block text-[10px] ${subtleText}`}>
                  {item.shareToken ? `token: ${item.shareToken.slice(0, 10)}… · ` : `ID: ${item.id} · `}
                  {language === "en" ? "expired at " : "至 "}
                  {formatDateTime(item.shareExpiresAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
