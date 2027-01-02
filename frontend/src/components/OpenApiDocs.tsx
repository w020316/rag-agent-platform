"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Play,
  Square,
  Terminal,
} from "lucide-react";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8080").replace(/\/+$/, "");

function CodeBlock({ code, isEn, darkMode, title }: { code: string; isEn: boolean; darkMode: boolean; title?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 剪贴板权限不可用时用户仍可手动选中复制
    }
  }
  return (
    <div className={`rounded-xl border overflow-hidden ${darkMode ? "border-slate-700 bg-[#0B1220]" : "border-slate-200 bg-slate-900"}`}>
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border-b border-white/10 text-[11px] text-slate-400">
        <span>{title || "code"}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? (isEn ? "Copied" : "已复制") : isEn ? "Copy" : "复制"}
        </button>
      </div>
      <pre className="p-3 text-[11px] leading-relaxed text-slate-100 overflow-x-auto whitespace-pre font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface Row {
  cells: string[];
}

function DocTable({ headers, rows, darkMode }: { headers: string[]; rows: Row[]; darkMode: boolean }) {
  return (
    <div className={`overflow-x-auto rounded-xl border ${darkMode ? "border-slate-700/80" : "border-slate-200"}`}>
      <table className="w-full text-left text-[11px] leading-relaxed border-collapse min-w-[560px]">
        <thead className={darkMode ? "bg-slate-800/70 text-slate-200" : "bg-slate-50 text-slate-700"}>
          <tr>
            {headers.map((h) => (
              <th key={h} className={`px-2.5 py-2 font-semibold border-b ${darkMode ? "border-slate-700" : "border-slate-200"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className={darkMode ? "divide-y divide-slate-800 text-slate-300" : "divide-y divide-slate-100 text-slate-700"}>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.cells.map((c, ci) => (
                <td
                  key={ci}
                  className={`px-2.5 py-2 align-top ${ci === 0 || ci === 1 ? "font-mono break-all" : ""}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function buildPostmanCollection() {
  const noauth: Record<string, unknown> = { type: "noauth" };
  const keyAuth: Record<string, unknown> = {
    type: "apikey",
    apikey: [{ key: "key", value: "X-API-Key", type: "string" }, { key: "value", value: "{{apiKey}}", type: "string" }],
  };
  const bearerAuth: Record<string, unknown> = {
    type: "bearer",
    bearer: [{ key: "token", value: "{{jwtToken}}", type: "string" }],
  };
  const jsonReq = (method: string, rawPath: string, body?: object, auth: Record<string, unknown> = keyAuth, extraHeaders: Record<string, string>[] = []) => {
    const segments = rawPath.replace(/^\//, "").split("/");
    const headers: Record<string, string>[] = [...extraHeaders];
    if (body !== undefined) headers.push({ key: "Content-Type", value: "application/json" });
    const req: Record<string, unknown> = {
      method,
      header: headers,
      url: { raw: `{{baseUrl}}${rawPath}`, host: ["{{baseUrl}}"], path: segments },
      auth,
    };
    if (body !== undefined) {
      (req as Record<string, unknown>).body = { mode: "raw", raw: JSON.stringify(body, null, 2), options: { raw: { language: "json" } } };
    }
    return req;
  };

  return {
    info: {
      _postman_id: "nexusrag-openapi-v2-1",
      name: "NexusRAG Open API (v2.1)",
      description: "NexusRAG open API collection. Set collection variables: baseUrl, apiKey (nxr_...), jwtToken (session JWT from Login). API Key endpoints use X-API-Key; session endpoints use Bearer JWT.",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    variable: [
      { key: "baseUrl", value: API_BASE },
      { key: "apiKey", value: "nxr_replace_me" },
      { key: "jwtToken", value: "" },
      { key: "kbId", value: "1" },
      { key: "docId", value: "1" },
      { key: "conversationId", value: "1" },
      { key: "messageId", value: "1" },
      { key: "shareToken", value: "replace_with_share_token" },
    ],
    item: [
      {
        name: "Auth - Login (session JWT)",
        event: [
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                "const body = pm.response.json();",
                "if (body && body.data && body.data.token) { pm.collectionVariables.set('jwtToken', body.data.token); }",
              ],
            },
          },
        ],
        request: jsonReq("POST", "/api/auth/login", { username: "your_username", password: "your_password" }, noauth),
      },
      { name: "KB - List (X-API-Key kb:read)", request: jsonReq("GET", "/api/kb", undefined, keyAuth) },
      { name: "KB - List documents (kb:read)", request: jsonReq("GET", "/api/kb/{{kbId}}/documents", undefined, keyAuth) },
      { name: "KB - List chunks (kb:read)", request: jsonReq("GET", "/api/kb/{{kbId}}/documents/{{docId}}/chunks", undefined, keyAuth) },
      {
        name: "KB - Search debug (kb:search)",
        request: jsonReq("POST", "/api/kb/{{kbId}}/search-debug", { query: "travel reimbursement policy", topK: 5 }, keyAuth),
      },
      {
        name: "Chat - Stream SSE (chat:stream)",
        request: jsonReq("POST", "/api/chat/stream", { kbId: 1, question: "What is the reimbursement policy?" }, keyAuth, [{ key: "Accept", value: "text/event-stream" }]),
      },
      { name: "Conversations - List (session JWT)", request: jsonReq("GET", "/api/conversations", undefined, bearerAuth) },
      { name: "Conversations - Create (session JWT)", request: jsonReq("POST", "/api/conversations", { kbId: 1, title: "API demo" }, bearerAuth) },
      { name: "Conversations - Messages (session JWT)", request: jsonReq("GET", "/api/conversations/{{conversationId}}/messages", undefined, bearerAuth) },
      {
        name: "Conversations - Feedback (session JWT)",
        request: jsonReq("POST", "/api/conversations/{{conversationId}}/messages/{{messageId}}/feedback", { feedback: "like" }, bearerAuth),
      },
      { name: "API Keys - List (session JWT only)", request: jsonReq("GET", "/api/keys", undefined, bearerAuth) },
      { name: "Share - Public read (no auth)", request: jsonReq("GET", "/api/share/{{shareToken}}", undefined, noauth) },
    ],
  };
}

const GET_PRESETS = [
  { label: "GET /api/kb", path: "/api/kb" },
  { label: "GET /api/kb/{kbId}/documents", path: "/api/kb/{kbId}/documents" },
  { label: "GET /api/kb/{kbId}/documents/{docId}/chunks", path: "/api/kb/{kbId}/documents/{docId}/chunks" },
  { label: "GET /api/share/{token} (public)", path: "/api/share/" },
];

export function OpenApiDocs({ isEn, darkMode = true }: { isEn: boolean; darkMode?: boolean }) {
  const t = (zh: string, en: string) => (isEn ? en : zh);
  const headingCls = `text-xs font-semibold pt-2 ${darkMode ? "text-slate-100" : "text-slate-900"}`;
  const subCls = `text-[11px] leading-relaxed ${darkMode ? "text-slate-400" : "text-slate-600"}`;
  const inputCls = `px-2.5 py-1.5 rounded-lg text-xs border bg-transparent focus:outline-none focus:border-[#2563EB] ${
    darkMode ? "border-slate-700 text-slate-200" : "border-slate-300 text-slate-800"
  }`;

  const [exampleTab, setExampleTab] = useState<"curl" | "python" | "js" | "java">("curl");
  const [postmanMsg, setPostmanMsg] = useState("");

  // 在线只读调试器状态（绝不读取主站 localStorage 凭据或 Cookie）
  const [presetIdx, setPresetIdx] = useState(0);
  const [customPath, setCustomPath] = useState("");
  const [useCustomPath, setUseCustomPath] = useState(false);
  const [kbId, setKbId] = useState("1");
  const [docId, setDocId] = useState("1");
  const [authKind, setAuthKind] = useState<"apiKey" | "jwt">("apiKey");
  const [credential, setCredential] = useState("");
  const [running, setRunning] = useState(false);
  const [probeError, setProbeError] = useState("");
  const [probeResult, setProbeResult] = useState<{
    status: number;
    ms: number;
    contentType: string;
    rateHeaders: Record<string, string>;
    body: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const examples = useMemo(() => {
    const base = API_BASE;
    const curl = [
      `# 1) List knowledge bases with an API Key (scope kb:read)`,
      `curl -i "${base}/api/kb" \\`,
      `  -H "X-API-Key: nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"`,
      ``,
      `# 2) Retrieval debug (scope kb:search)`,
      `curl -N -X POST "${base}/api/kb/1/search-debug" \\`,
      `  -H "X-API-Key: nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{"query":"差旅报销标准","topK":5,"minScore":0.5}'`,
      ``,
      `# 3) SSE streaming Q&A (scope chat:stream)`,
      `curl -N -X POST "${base}/api/chat/stream" \\`,
      `  -H "X-API-Key: nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "Accept: text/event-stream" \\`,
      `  -d '{"kbId":1,"question":"差旅报销标准是多少？","topK":4}'`,
      ``,
      `# 4) Session endpoints need a login JWT instead of X-API-Key:`,
      `TOKEN=$(curl -s -X POST "${base}/api/auth/login" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{"username":"your_username","password":"your_password"}' | python -c "import sys,json;print(json.load(sys.stdin)['data']['token'])")`,
      `curl "${base}/api/conversations" -H "Authorization: Bearer $TOKEN"`,
    ].join("\n");

    const python = [
      `import json, requests`,
      ``,
      `BASE = "${base}"`,
      `API_KEY = "nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"`,
      `KEY_HEADERS = {"X-API-Key": API_KEY}`,
      ``,
      `# 1) List knowledge bases -> ApiResponse envelope {code, message, data}`,
      `r = requests.get(f"{BASE}/api/kb", headers=KEY_HEADERS, timeout=30)`,
      `r.raise_for_status()  # always check HTTP status, not only body["code"]`,
      `kbs = r.json()["data"]`,
      `print("KB count:", len(kbs))`,
      ``,
      `# 2) Retrieval debug (hybrid RRF + rerank / lexical fallback)`,
      `s = requests.post(f"{BASE}/api/kb/{kbs[0]['id']}/search-debug",`,
      `    headers=KEY_HEADERS, json={"query": "差旅报销", "topK": 5}, timeout=30)`,
      `s.raise_for_status()`,
      `print(s.json()["data"]["rerankMode"], s.json()["data"]["lexicalFallback"])`,
      ``,
      `# 3) SSE streaming Q&A with proper event/data parsing`,
      `def iter_sse(resp):`,
      `    event, data_lines = "message", []`,
      `    for raw in resp.iter_lines(decode_unicode=True):`,
      `        line = raw or ""`,
      `        if line == "":  # blank line => end of one SSE block`,
      `            if data_lines:`,
      `                yield event, "\\n".join(data_lines)`,
      `            event, data_lines = "message", []`,
      `        elif line.startswith("event:"):`,
      `            event = line[6:].strip()`,
      `        elif line.startswith("data:"):`,
      `            data_lines.append(line[5:].lstrip())`,
      ``,
      `with requests.post(f"{BASE}/api/chat/stream",`,
      `        headers={**KEY_HEADERS, "Accept": "text/event-stream"},`,
      `        json={"kbId": kbs[0]["id"], "question": "差旅报销标准？", "topK": 4},`,
      `        stream=True, timeout=(15, 120)) as resp:`,
      `    resp.raise_for_status()`,
      `    for event, data in iter_sse(resp):`,
      `        if event == "token":`,
      `            print(json.loads(data)["text"], end="", flush=True)`,
      `        elif event in ("citations", "meta", "tool_call", "done"): `,
      `            print(f"\\n[{event}]", json.loads(data))`,
      `        elif event == "error":`,
      `            raise RuntimeError(json.loads(data)["message"])`,
    ].join("\n");

    const js = [
      `// Node.js 18+ or browser (note CORS: origin must be in backend allow-list)`,
      `const BASE = "${base}";`,
      `const API_KEY = "nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";`,
      ``,
      `const listRes = await fetch(\`\${BASE}/api/kb\`, {`,
      `  headers: { "X-API-Key": API_KEY },`,
      `  credentials: "omit",`,
      `});`,
      `if (!listRes.ok) throw new Error(\`HTTP \${listRes.status}\`);`,
      `const { data: kbs } = await listRes.json();`,
      `console.log(kbs);`,
      ``,
      `// SSE over fetch POST with AbortController cancellation`,
      `const controller = new AbortController();`,
      `setTimeout(() => controller.abort(), 60_000); // client-side timeout / cancel`,
      ``,
      `const res = await fetch(\`\${BASE}/api/chat/stream\`, {`,
      `  method: "POST",`,
      `  headers: {`,
      `    "X-API-Key": API_KEY,`,
      `    "Content-Type": "application/json",`,
      `    Accept: "text/event-stream",`,
      `  },`,
      `  credentials: "omit",`,
      `  body: JSON.stringify({ kbId: kbs[0].id, question: "差旅报销标准？", topK: 4 }),`,
      `  signal: controller.signal,`,
      `});`,
      `if (!res.ok || !res.body) throw new Error(\`HTTP \${res.status}\`);`,
      ``,
      `const reader = res.body.getReader();`,
      `const decoder = new TextDecoder();`,
      `let buffer = "";`,
      `let stopped = false;`,
      `try {`,
      `  while (!stopped) {`,
      `    const { value, done } = await reader.read();`,
      `    if (done) break; // server closes after done / error (no [DONE] sentinel)`,
      `    buffer += decoder.decode(value, { stream: true });`,
      `    const blocks = buffer.split(/\\r?\\n\\r?\\n/);`,
      `    buffer = blocks.pop() || "";`,
      `    for (const block of blocks) {`,
      `      let event = "message";`,
      `      const dataLines = [];`,
      `      for (const line of block.split(/\\r?\\n/)) {`,
      `        if (line.startsWith("event:")) event = line.slice(6).trim();`,
      `        else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));`,
      `      }`,
      `      if (!dataLines.length) continue;`,
      `      const data = JSON.parse(dataLines.join("\\n"));`,
      `      if (event === "token") process.stdout.write(data.text);`,
      `      else if (event === "tool_call") console.log("\\n[tool]", data.name);`,
      `      else if (event === "done") { console.log("\\n[done] messageId=", data.messageId); stopped = true; break; }`,
      `      else if (event === "error") { throw new Error(data.message); }`,
      `    }`,
      `  }`,
      `} finally {`,
      `  reader.cancel().catch(() => {});`,
      `}`,
    ].join("\n");

    const java = [
      `// Java 17+ with OkHttp 4.x (implementation("com.squareup.okhttp3:okhttp:4.12.0"))`,
      `import okhttp3.*;`,
      `import java.io.BufferedReader;`,
      `import java.io.InputStreamReader;`,
      `import java.nio.charset.StandardCharsets;`,
      `import java.util.concurrent.TimeUnit;`,
      ``,
      `OkHttpClient client = new OkHttpClient.Builder()`,
      `    .connectTimeout(15, TimeUnit.SECONDS)`,
      `    .readTimeout(120, TimeUnit.SECONDS)`,
      `    .build();`,
      `String base = "${base}";`,
      `String apiKey = "nxr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";`,
      ``,
      `// List KBs`,
      `Request listReq = new Request.Builder()`,
      `    .url(base + "/api/kb")`,
      `    .header("X-API-Key", apiKey)`,
      `    .get().build();`,
      `try (Response resp = client.newCall(listReq).execute()) {`,
      `    if (!resp.isSuccessful()) throw new RuntimeException("HTTP " + resp.code());`,
      `    System.out.println(resp.body().string());`,
      `}`,
      ``,
      `// SSE streaming with manual cancel: call.cancel()`,
      `String jsonBody = "{\\"kbId\\":1,\\"question\\":\\"差旅报销标准？\\",\\"topK\\":4}";`,
      `Request streamReq = new Request.Builder()`,
      `    .url(base + "/api/chat/stream")`,
      `    .header("X-API-Key", apiKey)`,
      `    .header("Accept", "text/event-stream")`,
      `    .post(RequestBody.create(jsonBody, MediaType.get("application/json; charset=utf-8")))`,
      `    .build();`,
      `Call call = client.newCall(streamReq);`,
      `// cancel from another thread / UI callback when needed: call.cancel();`,
      `try (Response resp = call.execute()) {`,
      `    if (!resp.isSuccessful()) throw new RuntimeException("HTTP " + resp.code());`,
      `    BufferedReader reader = new BufferedReader(`,
      `        new InputStreamReader(resp.body().byteStream(), StandardCharsets.UTF_8));`,
      `    String line, event = "message";`,
      `    StringBuilder data = new StringBuilder();`,
      `    while ((line = reader.readLine()) != null) {`,
      `        if (line.isEmpty()) {`,
      `            if (data.length() > 0) {`,
      `                System.out.println(event + " => " + data);`,
      `                if (event.equals("done") || event.equals("error")) break;`,
      `            }`,
      `            event = "message"; data.setLength(0);`,
      `        } else if (line.startsWith("event:")) {`,
      `            event = line.substring(6).trim();`,
      `        } else if (line.startsWith("data:")) {`,
      `            String v = line.substring(5);`,
      `            if (v.startsWith(" ")) v = v.substring(1);`,
      `            if (data.length() > 0) data.append("\\n");`,
      `            data.append(v);`,
      `        }`,
      `    }`,
      `}`,
    ].join("\n");

    return { curl, python, js, java };
  }, []);

  function downloadPostman() {
    try {
      const json = JSON.stringify(buildPostmanCollection(), null, 2);
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "nexusrag-openapi-postman-v2.1.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPostmanMsg(t("已生成 Postman Collection v2.1 文件", "Postman Collection v2.1 downloaded"));
    } catch {
      setPostmanMsg(t("生成下载文件失败，请重试", "Failed to generate download, please retry"));
    }
  }

  function resolveProbePath(): string {
    const raw = (useCustomPath ? customPath : GET_PRESETS[presetIdx].path).trim();
    const kbParam = encodeURIComponent(kbId.trim() || "1");
    const docParam = encodeURIComponent(docId.trim() || "1");
    const withIds = raw
      .replaceAll("{kbId}", kbParam)
      .replaceAll("{docId}", docParam);
    return withIds;
  }

  async function runProbe() {
    setProbeError("");
    setProbeResult(null);
    const path = resolveProbePath();
    if (!path.startsWith("/api/") || /\s/.test(path) || path.includes("..")) {
      setProbeError(t("仅支持以 /api/ 开头的只读 GET 路径（不允许空格或 ..）。", "Only read-only GET paths starting with /api/ are allowed (no spaces or ..)."));
      return;
    }
    const trimmedKey = credential.trim();
    const isPublicGet = path.startsWith("/api/share/") || path.startsWith("/api/health");
    if (!trimmedKey && !isPublicGet) {
      setProbeError(
        authKind === "apiKey"
          ? t("请先输入你的 API Key（nxr_...）再执行试调；为避免误用账号权限，调试器不会自动携带主站登录凭据或 Cookie（公开分享接口 /api/share/{token} 可留空免鉴权）。", "Enter your API Key (nxr_...) before testing. The debugger never attaches workspace credentials or cookies (public /api/share/{token} GETs may leave this blank).")
          : t("请输入会话 JWT Token 后再执行试调（公开分享接口 /api/share/{token} 可留空免鉴权）。", "Enter a session JWT Token before testing (public /api/share/{token} GETs may leave this blank).")
      );
      return;
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (trimmedKey) {
      if (authKind === "apiKey") headers["X-API-Key"] = trimmedKey;
      else headers["Authorization"] = `Bearer ${trimmedKey}`;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const started = performance.now();
    setRunning(true);
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: "GET",
        headers,
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      const ms = Math.round(performance.now() - started);
      const contentType = res.headers.get("Content-Type") || "";
      const rateHeaders: Record<string, string> = {};
      for (const h of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"]) {
        const v = res.headers.get(h);
        if (v) rateHeaders[h] = v;
      }
      let body: string;
      if (contentType.toLowerCase().includes("application/json")) {
        const text = await res.text();
        try {
          body = JSON.stringify(JSON.parse(text), null, 2);
        } catch {
          body = text;
        }
      } else {
        const buf = await res.arrayBuffer();
        body = t(
          `非 JSON 响应（${contentType || "unknown"}，共 ${buf.byteLength} 字节）。原文文件接口 /file 直接返回二进制字节流，不属于 JSON 包络。`,
          `Non-JSON response (${contentType || "unknown"}, ${buf.byteLength} bytes). The /file endpoint returns raw binary bytes, not a JSON envelope.`
        );
      }
      setProbeResult({ status: res.status, ms, contentType, rateHeaders, body: body.slice(0, 20000) });
    } catch (err) {
      const aborted = err instanceof Error && err.name === "AbortError";
      setProbeError(
        aborted
          ? t("请求已取消或超过 30 秒超时。若后端免费实例正在冷启动唤醒（约 2–4 分钟），请稍后重试。", "Request cancelled or timed out after 30s. If the free instance is waking up (~2–4 min), retry later.")
          : t("网络请求失败（可能跨域受限、后端不可达或正在冷启动唤醒 2–4 分钟）。", "Network request failed (CORS restriction, backend unreachable, or cold-start waking 2–4 min).")
      );
    } finally {
      clearTimeout(timeout);
      setRunning(false);
      abortRef.current = null;
    }
  }

  const needsKbId = !useCustomPath && (presetIdx === 1 || presetIdx === 2);
  const needsDocId = !useCustomPath && presetIdx === 2;

  return (
    <div className="space-y-5 text-xs leading-relaxed">
      {/* 1. 概览与认证 */}
      <div className="space-y-2">
        <p className={subCls}>
          {t(
            "API 基础地址（Base URL）：",
            "Base URL:"
          )}{" "}
          <code className="px-1.5 py-0.5 rounded bg-[#2563EB]/10 text-[#2563EB] font-mono break-all">{API_BASE}</code>
          {t(
            "（与前端实际请求后端一致；如自建部署请通过 NEXT_PUBLIC_API_BASE 配置）。接口路径同时支持 /api/kb 与 /api/kbs 别名。",
            "(same target the frontend calls; override via NEXT_PUBLIC_API_BASE for self-hosting). Both /api/kb and /api/kbs aliases are routed."
          )}
        </p>
        <h3 className={headingCls}>{t("1. 认证方式与调用边界（真实后端行为）", "1. Authentication & access boundaries (verified backend behavior)")}</h3>
        <DocTable
          darkMode={darkMode}
          headers={[t("请求头", "Header"), t("凭证类型", "Credential"), t("适用范围与注意", "Scope & caveats")]}
          rows={[
            {
              cells: [
                "X-API-Key: nxr_<32 hex>",
                t("开放 API Key（非 Bearer）", "Open API Key (NOT Bearer)"),
                t(
                  "在「个人中心 → API Key」创建，前缀 nxr_，明文仅创建时返回一次（data.apiKey）。仅放行下方 Scope 白名单接口；携带 X-API-Key 访问未开放路径即使免登录也会返回 403。切勿同时发送 Authorization 头——后端优先处理 Authorization 并跳过 API Key 过滤器。",
                  "Created in Profile → API Key, nxr_ prefix; plaintext (data.apiKey) shown only once. Only whitelisted routes are allowed; sending X-API-Key to a non-whitelisted route returns 403 even if that route is permitAll. Never send an Authorization header alongside it — Authorization takes precedence and skips API-key auth."
                ),
              ],
            },
            {
              cells: [
                "Authorization: Bearer <JWT>",
                t("会话 JWT（或 httpOnly Cookie nexusrag_token）", "Session JWT (or httpOnly cookie nexusrag_token)"),
                t(
                  "由 POST /api/auth/login 返回 data.token 并写入 httpOnly Cookie。用于会话/消息/反馈、API Key 管理、知识库写入与上传、分享管理等非白名单接口。同时受角色权限约束（只读成员写操作返回 403）。",
                  "Returned as data.token by POST /api/auth/login (also sets httpOnly cookie). Required for conversation/message/feedback, API Key management, KB writes/uploads, share management, etc. Role guards still apply (viewer writes return 403)."
                ),
              ],
            },
            {
              cells: [
                t("免鉴权（不要带 X-API-Key）", "No auth (do NOT send X-API-Key)"),
                "Public endpoints",
                t(
                  "GET /api/health、GET /api/health/live、GET /api/share/{token}（仅无密码分享）、POST /api/auth/login|register|forgot|reset-password、GET /api/auth/reset-password/validate 以及带密码分享 POST /api/share/{token}/access。",
                  "GET /api/health, GET /api/health/live, GET /api/share/{token} (passwordless shares only), POST /api/auth/login|register|forgot|reset-password, GET /api/auth/reset-password/validate, and POST /api/share/{token}/access for password-protected shares."
                ),
              ],
            },
          ]}
        />
      </div>

      {/* 2. OpenAPI / Postman */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("2. 完整 OpenAPI 规范与 Postman 导入", "2. Full OpenAPI spec & Postman import")}</h3>
        <p className={subCls}>
          {t(
            "后端集成 springdoc-openapi 2.8.5。当前部署已对 /v3/api-docs/** 与 /swagger-ui/** 开放匿名只读访问（规范文档不包含密钥或内部配置）；所有 /api/** 业务接口与 /api/admin/** 仍要求会话 JWT/Cookie 或对应开放 API Key，不会因放行文档而放宽。规范同时列出开放 API 与内部管理端点，调用权限以第 3 节 Scope 白名单为准：",
            "The backend bundles springdoc-openapi 2.8.5. This deployment allows anonymous read-only access to /v3/api-docs/** and /swagger-ui/** (the spec contains no secrets or internal config); all /api/** business endpoints and /api/admin/** still require a session JWT/cookie or an appropriate open API key. The spec lists both open and internal endpoints — authorization follows the scope whitelist in section 3:"
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`${API_BASE}/v3/api-docs`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-[#2563EB]/15 text-[#2563EB] hover:bg-[#2563EB]/25 font-medium inline-flex items-center gap-1 transition-colors"
          >
            OpenAPI JSON (/v3/api-docs) <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href={`${API_BASE}/swagger-ui/index.html`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-[#2563EB]/15 text-[#2563EB] hover:bg-[#2563EB]/25 font-medium inline-flex items-center gap-1 transition-colors"
          >
            Swagger UI <ExternalLink className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={downloadPostman}
            className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-emerald-600 text-white font-medium inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {t("下载 Postman Collection (v2.1)", "Download Postman Collection (v2.1)")}
          </button>
          {postmanMsg && <span className="text-[11px] text-emerald-500">{postmanMsg}</span>}
        </div>
        <p className={subCls}>
          {t(
            "另有 YAML 规范入口 " + API_BASE + "/v3/api-docs.yaml。Postman 导入后请在 Collection Variables 中设置 apiKey（nxr_...）、jwtToken（登录请求已内置自动提取 data.token 到 jwtToken 的脚本）与 baseUrl；集合内含 12 个真实接口请求。",
            "YAML spec is also at " + API_BASE + "/v3/api-docs.yaml. After importing into Postman, set apiKey (nxr_...) and baseUrl in Collection Variables; the login request includes a test script that auto-saves data.token into jwtToken. 12 real requests are included."
          )}
        </p>
      </div>

      {/* 3. Scope 映射表 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("3. API Key Scope 与路由白名单精确对照", "3. API Key scopes & exact route whitelist")}</h3>
        <p className={subCls}>
          {t(
            "以下映射逐行核对自 ApiKeyAuthFilter.isAllowedRoute 正则白名单（创建时不传 scopes 默认三项全开；数组传空会报 400；至少保留一个合法 scope）：",
            "Verified directly against ApiKeyAuthFilter.isAllowedRoute regex whitelist (omitting scopes defaults to all three; an empty scope array is rejected with 400; at least one valid scope is required):"
          )}
        </p>
        <DocTable
          darkMode={darkMode}
          headers={["Scope", t("允许的方法与路径（{kbId}/{docId} 必须为纯数字）", "Allowed methods & paths ({kbId}/{docId} must be digits)")]}
          rows={[
            {
              cells: [
                "kb:read",
                "GET / HEAD  ·  /api/kb 或 /api/kbs\nGET / HEAD  ·  /api/kb(s)/{kbId}/documents\nGET / HEAD  ·  /api/kb(s)/{kbId}/documents/{docId}/chunks\nGET / HEAD  ·  /api/kb(s)/{kbId}/documents/{docId}/file  （?download=true|false）",
              ],
            },
            {
              cells: [
                "kb:search",
                "POST  ·  /api/kb(s)/{kbId}/search-debug",
              ],
            },
            {
              cells: [
                "chat:stream",
                "POST  ·  /api/chat/stream",
              ],
            },
          ]}
        />
        <div className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${darkMode ? "border-blue-500/25 bg-blue-500/10 text-blue-200" : "border-blue-200 bg-blue-50 text-blue-900"}`}>
          <p className="font-semibold">{t("逐字对照白名单要点（常见误读澄清）：", "Exact whitelist clarifications (common misreadings):")}</p>
          <ul className="list-disc list-inside space-y-0.5">
            <li>{t("仅 kb:read（无 kb:search）：不能 POST search-debug（检索调试必须 kb:search 且仅 POST）；GET /api/kb/{kbId} 单库详情也不在 kb:read 白名单内（后端本身未提供该路由）。", "With kb:read ONLY: POST search-debug is forbidden (requires kb:search via POST only); GET /api/kb/{kbId} detail is NOT in kb:read either (and has no backend route).")}</li>
            <li>{t("仅 kb:search（无 kb:read）：不能 GET /api/kb 知识库列表、documents、chunks 或 file（读取必须 kb:read 且仅 GET/HEAD）。", "With kb:search ONLY: GET /api/kb list, documents, chunks and file are forbidden (reads require kb:read with GET/HEAD only).")}</li>
            <li>{t("仅 chat:stream：仅可 POST /api/chat/stream；不能 GET 知识库列表/文档/分块，也不能 POST /api/chat/cancel。", "With chat:stream ONLY: only POST /api/chat/stream is allowed — cannot GET KBs/docs/chunks or POST /api/chat/cancel.")}</li>
            <li>{t("路径参数 {kbId}、{docId} 在白名单正则中限定为 \\d+（纯数字），带非数字或尾斜杠以外的多段后缀均不命中。", "Regex path vars {kbId}/{docId} must match \\d+ (digits only); trailing slash is normalized, extra path segments do not match.")}</li>
          </ul>
        </div>
        <p className={`${subCls} ${darkMode ? "text-amber-300/90" : "text-amber-700"}`}>
          {t(
            "白名单外一律返回 403（message: \"API Key 权限范围不足或该接口不对开放密钥开放\"）：后端没有 GET /api/kb/{kbId} 单库详情路由（查单库请从 GET /api/kb 列表按 id 匹配）；POST /api/chat/cancel、会话/消息/反馈、API Key 管理（/api/keys）、知识库创建/上传/修改/删除、检索评估、Traces、MCP、团队与管理台接口均只能用会话 JWT/Cookie 调用。",
            "Anything outside this whitelist returns 403 (message: \"API Key 权限范围不足或该接口不对开放密钥开放\"): there is no GET /api/kb/{kbId} detail route (find the KB in GET /api/kb by id); POST /api/chat/cancel, conversations/messages/feedback, API Key management (/api/keys), KB create/upload/update/delete, evaluations, traces, MCP, team and admin APIs all require session JWT/cookie."
          )}
        </p>
      </div>

      {/* 4. 开放端点清单 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("4. 开放端点与常用接口清单", "4. Open endpoints & core API directory")}</h3>
        <DocTable
          darkMode={darkMode}
          headers={[t("方法", "Method"), t("路径", "Path"), t("鉴权 / Scope", "Auth / Scope"), t("参数 / 请求体与响应 data", "Params / body & response data")]}
          rows={[
            {
              cells: [
                "GET",
                "/api/kb（别名 /api/kbs）",
                "X-API-Key kb:read / Session",
                t("返回 data: KnowledgeBase[]（id, name, description, chunkSize, chunkOverlap, ownerId, documentCount, createdAt），全量数组不分页。", "Returns data: KnowledgeBase[] (id, name, description, chunkSize, chunkOverlap, ownerId, documentCount, createdAt), full array without pagination."),
              ],
            },
            {
              cells: [
                "POST / PATCH / DELETE",
                "/api/kb  ·  /api/kb/{kbId}",
                "Session only",
                t("新建 body {name(1~128字), description?, chunkSize?(200~2000,默认500), chunkOverlap?(0~size/2,默认80)}；PATCH 同字段部分更新；DELETE 删除。同名返回 409。", "Create body {name(1–128 chars), description?, chunkSize?(200–2000, default 500), chunkOverlap?(0–size/2, default 80)}; PATCH partial update; DELETE removes. Duplicate name -> 409."),
              ],
            },
            {
              cells: [
                "GET",
                "/api/kb/{kbId}/documents",
                "X-API-Key kb:read / Session",
                t("返回 data: KbDocument[]（id, kbId, fileName, fileType, status[PENDING/PROCESSING/READY/FAILED], chunkCount, totalChunks, errorMessage, createdAt；不返回 fileContent 二进制）。", "Returns data: KbDocument[] (id, kbId, fileName, fileType, status[PENDING/PROCESSING/READY/FAILED], chunkCount, totalChunks, errorMessage, createdAt; fileContent omitted)."),
              ],
            },
            {
              cells: [
                "POST",
                "/api/kb/{kbId}/documents",
                "Session only",
                t("multipart/form-data：file（必填，单文件 ≤10MB）、overwrite（默认 false）。支持扩展名 pdf/docx/txt/md/csv/json；10MB–100MB 走 /api/kb/{kbId}/uploads 分片续传系列接口（会话鉴权）。", "multipart/form-data: file (required, ≤10MB), overwrite (default false). Extensions pdf/docx/txt/md/csv/json; 10–100MB uses /api/kb/{kbId}/uploads multipart session endpoints (session auth)."),
              ],
            },
            {
              cells: [
                "GET",
                "/api/kb/{kbId}/documents/{docId}/file?download=false",
                "X-API-Key kb:read / Session",
                t("原文预览/下载：直接返回 ResponseEntity<byte[]>（Content-Type 按类型为 pdf/json/csv/docx/text，Content-Disposition 为 inline 或 download=true 时 attachment）。非 ApiResponse JSON 包络。", "Raw file preview/download: returns raw bytes (Content-Type per file type; Content-Disposition inline, or attachment when download=true). Not wrapped in JSON."),
              ],
            },
            {
              cells: [
                "GET",
                "/api/kb/{kbId}/documents/{docId}/chunks",
                "X-API-Key kb:read / Session",
                t("返回 data: [{id, docId, chunkIndex(从0开始), content}] 按 chunkIndex 升序全量返回。", "Returns data: [{id, docId, chunkIndex (0-based), content}] ordered by chunkIndex, unpaginated."),
              ],
            },
            {
              cells: [
                "POST",
                "/api/kb/{kbId}/search-debug",
                "X-API-Key kb:search / Session",
                t("Body {query(必填非空), topK(默认5,1~20), minScore?(0~1,默认跟随服务端阈值), vectorWeight?(0~1,默认0.5)}。返回 data: {query, latencyMs, chunks[RerankResult], minScore, vectorWeight, lexicalWeight, hitCount, embeddingModel, embeddingDimension, rerankMode, lexicalFallback}。RerankResult 含 chunkId/docId/chunkIndex/fileName/content/baseScore/rerankScore/vectorScore/fulltextScore/lexicalScore/score/belowThreshold/exactCodeHit。", "Body {query(required), topK(default 5, 1–20), minScore?(0–1, server threshold if omitted), vectorWeight?(0–1, default 0.5)}. Returns data: {query, latencyMs, chunks[RerankResult], minScore, vectorWeight, lexicalWeight, hitCount, embeddingModel, embeddingDimension, rerankMode, lexicalFallback}. RerankResult fields: chunkId/docId/chunkIndex/fileName/content/baseScore/rerankScore/vectorScore/fulltextScore/lexicalScore/score/belowThreshold/exactCodeHit."),
              ],
            },
            {
              cells: [
                "POST",
                "/api/chat/stream",
                "X-API-Key chat:stream / Session",
                t("SSE 流式问答（详见下方 SSE 协议专节）。", "SSE streaming Q&A (see dedicated SSE section below)."),
              ],
            },
            {
              cells: [
                "POST",
                "/api/chat/cancel",
                "Session only",
                t("Body {conversationId?}：取消指定会话活跃流（不填取消本人全部活跃流）。返回 data {cancelled, persisted, contentLength, messageId}。API Key 调用返回 403。", "Body {conversationId?}: cancels active stream of that conversation (all of yours if omitted). Returns data {cancelled, persisted, contentLength, messageId}. Returns 403 for API keys."),
              ],
            },
            {
              cells: [
                "GET / POST",
                "/api/conversations",
                "Session only",
                t("GET 返回本人会话列表 data: Conversation[]；POST body {kbId?, title?} 创建并返回会话对象（含 id、title、shareToken 等）。重命名用 PATCH /api/conversations/{id}，删除用 DELETE /api/conversations/{id}（删除当前用户空请求体 DELETE /api/conversations 批量清理）。", "GET lists your conversations (data: Conversation[]); POST body {kbId?, title?} creates one. Rename via PATCH /api/conversations/{id}, delete via DELETE /api/conversations/{id}."),
              ],
            },
            {
              cells: [
                "GET",
                "/api/conversations/{id}/messages",
                "Session only",
                t("返回 data: MessageItem[]：{id, conversationId, role(user|assistant), content, citations[RetrievedChunk], toolCalls, feedback(like|dislike|null), createdAt}。", "Returns data: MessageItem[]: {id, conversationId, role(user|assistant), content, citations[RetrievedChunk], toolCalls, feedback(like|dislike|null), createdAt}."),
              ],
            },
            {
              cells: [
                "POST",
                "/api/conversations/{id}/messages/{messageId}/feedback",
                "Session only",
                t("引用/回答反馈：body {feedback: \"like\" | \"dislike\"}，传空字符串或 null 清除；非法值返回 400。返回 data {messageId, feedback}。", "Message feedback: body {feedback: \"like\" | \"dislike\"}; empty string or null clears; invalid values return 400. Returns data {messageId, feedback}."),
              ],
            },
            {
              cells: [
                "GET / POST / PATCH / DELETE",
                "/api/conversations/...",
                "Session only",
                t("文件夹 GET/POST /api/conversations/folders、PATCH/DELETE /folders/{id}；打标 PATCH /{id}/folder、PATCH /{id}/tag；置顶 PATCH /{id}/pin；搜索 GET /api/conversations/search?q=（上限 50 条）。", "Folders GET/POST /api/conversations/folders, PATCH/DELETE /folders/{id}; PATCH /{id}/folder, /{id}/tag; pin PATCH /{id}/pin; search GET /api/conversations/search?q= (max 50 rows)."),
              ],
            },
            {
              cells: [
                "POST / GET / DELETE",
                "/api/conversations/{id}/share",
                "Session only",
                t("开启/更新分享 POST body {expiresInHours?(null 保持不变, 0 永久, 1~8760 限时), password?(4~32字符, null/空保持原密码)}，返回 data {token, expiresAt, hasPassword, viewCount, lastViewedAt}（重复开启保留原 token）。另有 GET /{id}/share、GET /api/conversations/shares、DELETE /{id}/share 取消。", "Enable/update share POST body {expiresInHours?(null unchanged, 0 permanent, 1–8760 hours), password?(4–32 chars, null/empty unchanged)} -> data {token, expiresAt, hasPassword, viewCount, lastViewedAt} (re-enabling keeps existing token). Also GET /{id}/share, GET /api/conversations/shares, DELETE /{id}/share."),
              ],
            },
            {
              cells: [
                "GET / POST",
                "/api/share/{token}  ·  /api/share/{token}/access",
                t("公开免登录（不带 X-API-Key）", "Public (no X-API-Key)"),
                t("GET /{token} 读取无密码分享；POST /{token}/access body {password} 访问带密码分享（同一 token+IP 10 次/分钟）。返回 data {title, createdAt, expiresAt, messages[{role, content, citations, toolCalls, createdAt}]}；过期返回 410，无效/取消 404。", "GET /{token} reads passwordless shares; POST /{token}/access body {password} accesses password-protected shares (10 req/min per token+IP). Returns data {title, createdAt, expiresAt, messages[{role, content, citations, toolCalls, createdAt}]}; expired returns 410, invalid/revoked 404."),
              ],
            },
            {
              cells: [
                "GET / POST / PUT / DELETE",
                "/api/keys  ·  /api/keys/{id}(/purge)",
                "Session only",
                t("GET 列表（项含 callCount、monthlyQuota、monthlyUsed、scopes、expiresAt、lastUsedAt 等）；POST 创建 body {name(1~64,不含<>), scopes?(数组或逗号串,默认三项), expiresInDays?(1~3650), expiresAt?(ISO 支持 Z/±HH:mm 偏移), monthlyQuota?(正整数,不传不限)} -> data 含明文 apiKey（仅此次可见）；PUT /{id} 修改未吊销 Key 的 {name?(1~128), scopes?(至少一项), expiresAt?(显式 null 清除), monthlyQuota?(正整数/null或空串清除)}（已吊销 Key 修改报 400，不可恢复）；DELETE /{id} 吊销；DELETE /{id}/purge 永久删除已吊销 Key（未吊销先删报 400）。", "GET lists (items include callCount, monthlyQuota, monthlyUsed, scopes, expiresAt, lastUsedAt); POST creates body {name(1–64, no <>), scopes?(array or CSV, default all three), expiresInDays?(1–3650), expiresAt?(ISO with Z or ±HH:mm offset), monthlyQuota?(positive int, omit = unlimited)} -> data includes plaintext apiKey (only once). PUT /{id} updates an active key {name?(1–128), scopes?(non-empty), expiresAt?(explicit null clears), monthlyQuota?(positive int / null or '' clears)} — updating a revoked key returns 400 (revocation is irreversible). DELETE /{id} revokes; DELETE /{id}/purge hard-deletes an already-revoked key (400 if not revoked first)."),
              ],
            },
            {
              cells: [
                "REST",
                t("其它内部会话接口", "Other session-only APIs"),
                "Session only",
                t("检索评估 /api/evaluations（GET/POST/PUT/{id}/DELETE/{id}，POST /batch 批量，GET /batches、/batches/{id}、/batches/compare，DELETE /batches/{id}）；链路 GET /api/traces?limit=20&userId=、GET/DELETE /api/traces/{id}；MCP 工具 GET/POST /api/mcp/tools、PUT/DELETE /api/mcp/tools/{name}、PATCH /{name}/enabled、POST /{name}/test；团队 /api/tenant/members、/invites；认证 /api/auth/me、PUT /api/auth/password；管理台 /api/admin/**（需全局管理员角色）。均不对 API Key 开放。", "Evaluations /api/evaluations (GET/POST, PUT/DELETE /{id}, POST /batch, GET /batches, /batches/{id}, /batches/compare, DELETE /batches/{id}); traces GET /api/traces?limit=20&userId=, GET/DELETE /api/traces/{id}; MCP tools GET/POST /api/mcp/tools, PUT/DELETE /{name}, PATCH /{name}/enabled, POST /{name}/test; team /api/tenant/members, /invites; auth /api/auth/me, PUT /api/auth/password; admin /api/admin/** (global admin only). None are callable with X-API-Key."),
              ],
            },
          ]}
        />
        <p className={subCls}>
          {t(
            "检索与重排口径：候选召回为「向量 + 全文」两路混合检索（RRF 融合，RRF_K=60）；重排环节在已配置外部语义重排模型（rerank.externalEnabled=true）时调用外部模型，未配置时使用词法重叠兜底（lexicalFallback=true，非神经语义重排），并按 vectorWeight 调节向量/词法得分权重。",
            "Retrieval & rerank semantics: candidate recall is two-way hybrid retrieval — vector + fulltext fused with RRF (RRF_K=60). The rerank stage calls an external semantic reranker when configured (rerank.externalEnabled=true); otherwise it falls back to lexical overlap scoring (lexicalFallback=true, NOT neural semantic rerank), blending vector and lexical scores by vectorWeight."
          )}
        </p>
      </div>

      {/* 5. 响应包络与错误码 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("5. 响应包络与常见 HTTP 错误码", "5. Response envelope & HTTP error codes")}</h3>
        <p className={subCls}>
          {t(
            "常规 REST 接口统一返回 ApiResponse<T>：{\"code\":200,\"message\":\"success\",\"data\":...}；业务异常返回 {\"code\":<httpStatus>,\"message\":\"原因\",\"data\":null}。但有三类例外务必注意：① 认证/限流过滤器（ApiKeyAuthFilter、RateLimitFilter、SecurityConfig 401/403）手写 JSON {\"code\":..., \"message\":\"...\"}，不含 data 字段；② 原文下载 /file 返回二进制；③ /api/chat/stream 返回 text/event-stream 裸 SSE 流。客户端必须先判断 HTTP 状态码 res.ok，再解析包络或事件。",
            "Standard REST responses wrap ApiResponse<T>: {\"code\":200,\"message\":\"success\",\"data\":...}; BizException errors return {\"code\":<httpStatus>,\"message\":\"reason\",\"data\":null}. Three exceptions: ① filter-level rejections (ApiKeyAuthFilter, RateLimitFilter, SecurityConfig 401/403) write {\"code\":..., \"message\":\"...\"} without data; ② /file returns binary bytes; ③ /api/chat/stream is raw text/event-stream. Always check HTTP status (res.ok / resp.raise_for_status()) first."
          )}
        </p>
        <CodeBlock
          darkMode={darkMode}
          isEn={isEn}
          title={isEn ? "Envelope & error examples" : "包络与错误示例"}
          code={[
            `// 200 OK (GET /api/kb)`,
            `{ "code": 200, "message": "success", "data": [ { "id": 1, "name": "产品手册", "chunkSize": 500, "chunkOverlap": 80, "documentCount": 3 } ] }`,
            ``,
            `// 400 Bad Request (POST /api/kb/{id}/search-debug with empty query)`,
            `{ "code": 400, "message": "查询内容不能为空", "data": null }`,
            ``,
            `// 401 Unauthorized (invalid / expired / revoked API key — written by ApiKeyAuthFilter)`,
            `{ "code": 401, "message": "无效或已吊销的 API Key" }`,
            ``,
            `// 403 Forbidden (API key scope mismatch or non-whitelisted route)`,
            `{ "code": 403, "message": "API Key 权限范围不足或该接口不对开放密钥开放" }`,
            ``,
            `// 429 Too Many Requests (RateLimitFilter, Retry-After: 17 header also present)`,
            `{ "code": 429, "message": "请求过于频繁（每分钟上限 30 次），请在 17 秒后重试" }`,
          ].join("\n")}
        />
        <DocTable
          darkMode={darkMode}
          headers={["HTTP / code", t("典型触发场景", "Typical causes"), t("处理建议", "Recommended action")]}
          rows={[
            { cells: ["400", t("参数校验失败、缺少必填参数、字段类型错误（如数值传字符串）、JSON 语法错误、扩展名/大小限制（业务层 >10MB）、chunkSize 越界、scope 为空或非法", "Bean validation failure, missing param, type mismatch (string for number), malformed JSON, extension/business size limit (>10MB), invalid chunkSize or scope"), t("按 message 修正参数与 Content-Type: application/json；切勿把字符串数字当数字传", "Fix params per message and send Content-Type: application/json; numeric fields must be JSON numbers")] },
            { cells: ["401", t("未携带凭证、JWT 过期/无效、API Key 无效/已吊销/已过期/属主停用或换团队", "Missing/expired JWT; API key invalid, revoked, expired, owner disabled or moved tenant"), t("会话重新登录获取新 JWT；API Key 在「个人中心 → API Key」重建", "Re-login for a fresh JWT, or create a new API key in Profile → API Key")] },
            { cells: ["403", t("API Key 缺少所需 scope 或访问非白名单路径；只读成员执行写操作；账号被禁用登录", "Missing scope or non-whitelisted path for API key; viewer write attempt; disabled account login"), t("检查 Key 的 scopes 与白名单表；只读成员联系管理员调整角色", "Check key scopes against whitelist; ask an admin for role changes")] },
            { cells: ["404", t("资源不存在，或资源属于其它租户/用户（跨租户统一隐藏为 404），原文未留档", "Resource missing or belongs to another tenant/user (hidden as 404); original file blob missing"), t("确认 kbId/docId/会话 ID 属于当前账号租户", "Verify kbId/docId/conversation ID belongs to your tenant")] },
            { cells: ["405", t("HTTP 方法不支持（如对 /api/auth/login 发 GET）", "Unsupported HTTP method (e.g. GET on /api/auth/login)"), t("按接口表使用正确 Method", "Use the exact method listed in the endpoint table")] },
            { cells: ["409", t("知识库或文档名称重复（同名冲突）", "Duplicate KB or document name conflict"), t("更换名称后重试；上传时可设 overwrite=true", "Choose another name; use overwrite=true on upload if intended")] },
            { cells: ["410", t("分享链接已过有效期（Gone）", "Share link has expired (Gone)"), t("联系分享者在「分享管理」重新生成或延长有效期", "Ask the sharer to regenerate or extend the share")] },
            { cells: ["429", t("触发分级每分钟限流（带 X-RateLimit-* 与 Retry-After 头）、API Key 当月 monthlyQuota 配额耗尽（过滤器直接写 429，无 Retry-After 头）、或登录连续失败锁定（5 次锁 15 分钟）", "Per-minute bucket exceeded (with X-RateLimit-* & Retry-After headers), API Key monthlyQuota exhausted (filter-written 429 without Retry-After), or login lockout (5 failures -> 15 min lock)"), t("严格按 Retry-After（秒）退避，不要立即并发重发", "Back off for exactly Retry-After seconds; avoid parallel retries")] },
            { cells: ["500", t("未捕获服务端异常或序列化失败", "Unhandled server exception or serialization failure"), t("稍后重试，向管理员提供 X-Request-Id/时间点（若响应头提供）", "Retry later and report timestamp / X-Request-Id to an admin if exposed")] },
            { cells: ["503", t("上游模型服务不可用/配额耗尽（流式中途以 event:error 下发友好信息，流前阶段可能返回非 200 JSON）", "Upstream model unavailable / quota exhausted (mid-stream sent as event: error; pre-stream may return non-200 JSON)"), t("自动退避重试或稍后手动重试；持续出现检查管理员模型配置与配额", "Retry with backoff; if persistent, ask admin to check provider quota/config")] },
          ]}
        />
        <p className={subCls}>
          {t("补充：415 表示 JSON 接口收到了非 application/json 的 Content-Type；413 为 Servlet 上传体积超限保护触发（业务层先检查单文件 >10MB 通常直接返回 400）。", "Also: 415 means a JSON endpoint received a non-application/json Content-Type; 413 is the container upload-size guard (business-layer >10MB checks normally return 400 first).")}
        </p>
      </div>

      {/* 6. SSE 协议专节 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("6. SSE 流式问答协议专节（POST /api/chat/stream）", "6. SSE streaming protocol (POST /api/chat/stream)")}</h3>
        <DocTable
          darkMode={darkMode}
          headers={[t("请求字段", "Field"), t("类型 / 默认", "Type / default"), t("说明", "Description")]}
          rows={[
            { cells: ["question", t("string · 必填", "string · required"), t("@NotBlank 非空校验；空字符串返回 400「问题不能为空」。", "@NotBlank required; blank returns 400.") ] },
            { cells: ["kbId", t("Long · 可选", "Long · optional"), t("知识库 ID（纯数字）。不传或 null 为通用问答模式（不检索知识库、不标注引用）。注意 body 里 kbId 允许 null，但白名单路径参数（如 search-debug）必须为数字。", "Knowledge base ID. Omit/null for general Q&A without retrieval or citations.") ] },
            { cells: ["conversationId / convId", t("Long · 可选", "Long · optional"), t("会话 ID（convId 为兼容别名，conversationId 优先）。传入则校验归属、保存用户消息并携带最近 10 条历史；不传则本次问答不落库到会话消息表（仍记录 Trace）。", "Conversation ID (convId alias; conversationId wins). When present, validates ownership, saves user message and loads up to 10 recent messages; omit to skip conversation persistence (a Trace is still recorded).") ] },
            { cells: ["topK", t("int · 默认 4", "int · default 4"), t("1~20（服务端自动钳制）。Retriever 先取 topK*2 候选再重排截断到 topK。", "1–20 (clamped server-side). Retriever fetches topK*2 candidates, reranks and truncates to topK.") ] },
            { cells: ["minScore", t("double · 可选", "double · optional"), t("0~1；不传跟随管理端运行时阈值。精确代号命中可豁免阈值。", "0–1; defaults to the admin runtime threshold. Exact short-code hits may bypass the threshold.") ] },
            { cells: ["carryHistory", t("boolean · 默认 true", "boolean · default true"), t("false 时不携带历史对话，按单轮处理。", "false disables multi-turn context for this call.")] },
            { cells: ["persistUserMessage", t("boolean · 默认 true", "boolean · default true"), t("false 表示「重新生成/重试」语义：不重复写入用户消息，正常完成后覆盖最近一条助手回答，且终止时绝不覆盖原回答。", "false = regenerate/retry: does not duplicate the user message, overwrites the last assistant answer on normal completion, and never overwrites it on abort.")] },
            { cells: ["disabledTools", t("string[] · 可选", "string[] · optional"), t("本次临时禁用的工具名（如 getKnowledgeBaseStats、callMcpTool 或具体 MCP 工具名）。", "Tool names disabled for this run only.")] },
          ]}
        />

        <p className={`${subCls} font-medium`}>{t("事件名、顺序与 payload（SseEmitter 原生 event/data 帧，data 为 JSON）：", "Event names, ordering & payloads (native SSE event:/data: frames with JSON data):")}</p>
        <DocTable
          darkMode={darkMode}
          headers={[t("事件 event", "Event"), t("顺序 / 次数", "Order / count"), t("data JSON 示例", "data JSON example"), t("字段与语义", "Fields & semantics")]}
          rows={[
            {
              cells: [
                "citations",
                t("第 1 帧，通常 1 次（检索前抛错则无）", "1st frame, once (omitted if retrieval throws before stream)"),
                `[{"chunkId":101,"docId":7,"chunkIndex":2,"fileName":"报销制度.md","content":"...原文...","score":0.86,"vectorScore":0.91,"fulltextScore":0.78}]`,
                t("最终入选引用分块数组（未命中为 []）。score 为重排后相关度分；回答正文用 [1] 对应数组下标 0。", "Cited chunks array ([] if none). score is the post-rerank relevance; [1] in text maps to index 0."),
              ],
            },
            {
              cells: [
                "meta",
                t("紧跟 citations，1 次", "Immediately after citations, once"),
                `{"minScore":0.5,"effectiveMinScore":0.5,"mode":"retrieval","citedCount":1,"nearMissCount":2,"lexicalFallback":true}`,
                t("mode: retrieval | overview（总结型问题抽样）；lexicalFallback: 是否未启用外部语义重排而走词法兜底；若多轮问题被改写还会带 retrievalQuery。", "mode: retrieval | overview (sampled summary mode); lexicalFallback: true when external semantic rerank is not active; retrievalQuery appears when follow-up query was rewritten."),
              ],
            },
            {
              cells: [
                "token",
                t("0~N 次（流式增量）", "0..N times (incremental)"),
                `{"text":"根据报销制度"}`
                ,
                t("正文增量片段（已剔除 think 标签与内部标记）。客户端按顺序拼接 text 得到可见答案。", "Text delta (think tags/internal markers stripped). Concatenate in arrival order."),
              ],
            },
            {
              cells: [
                "tool_call",
                t("0~N 次（可在 token 之间穿插）", "0..N times (may interleave with tokens)"),
                `{"name":"getKnowledgeBaseStats","arguments":"{\\"kbId\\":0}","result":"..."}`,
                t("工具执行后发出（非调用前）：name 真实工具名（callMcpTool 包装已还原为内层 MCP 工具名）、arguments 入参 JSON 字符串、result 结果（超过 500 字截断加 ...）。", "Emitted after tool execution: name (unwrapped real MCP tool name for callMcpTool), arguments JSON string, result (truncated at 500 chars + ...)."),
              ],
            },
            {
              cells: [
                "done",
                t("正常完成时最后 1 帧，随后连接关闭", "Final frame on normal completion, then socket closes"),
                `{"messageId":512}`,
                t("助手回答已成功落库并返回消息 ID（未传 conversationId 或未满足落库条件时为 -1）。正常完成时先 persist 再发 done。", "Assistant message persisted; messageId is the saved ID (-1 if no conversationId / not persisted). Persist happens before done is sent."),
              ],
            },
            {
              cells: [
                "error",
                t("异常终止帧，发送后服务端 complete 关闭，不再发 done", "Terminal frame on error; server completes after it — no done follows"),
                `{"message":"上游模型限流，请稍后重试"}`,
                t("检索阶段失败（进入流前 catch）或上游模型报错（429/5xx/超时）时下发友好文案。收到 error 应停止解析并展示 message。", "Sent on retrieval failure or upstream model error (429/5xx/timeout). Stop parsing and surface message."),
              ],
            },
          ]}
        />
        <CodeBlock
          darkMode={darkMode}
          isEn={isEn}
          title={isEn ? "Raw SSE wire format (example sequence)" : "SSE 原始帧示例（典型顺序）"}
          code={[
            `event:citations`,
            `data:[{"chunkId":101,"docId":7,"chunkIndex":0,"fileName":"policy.md","content":"差旅报销上限...","score":0.88,"vectorScore":0.92,"fulltextScore":0.7}]`,
            ``,
            `event:meta`,
            `data:{"minScore":0.5,"effectiveMinScore":0.5,"mode":"retrieval","citedCount":1,"nearMissCount":0,"lexicalFallback":true}`,
            ``,
            `event:token`,
            `data:{"text":"差旅报销"}`
            ,
            ``,
            `event:token`,
            `data:{"text":"上限为..."}`,
            ``,
            `event:done`,
            `data:{"messageId":512}`,
            ``,
            t("// 之后服务端关闭连接（不会额外发送 data: [DONE]）", "// Server closes the connection after this (no literal data: [DONE] is sent)"),
          ].join("\n")}
        />
        <ul className={`list-disc list-inside space-y-1.5 ${subCls}`}>
          <li>
            {t(
              "[DONE] 与结束判定：服务端从不发送字面量 data: [DONE]（前端仅兼容旧格式保留了解析分支）。客户端应以收到 done 或 error 或底层流 EOF（done=true）作为终止条件；不要死等 [DONE]。",
              "[DONE] & termination: the server never sends literal data: [DONE] (the web client only keeps a legacy parser branch). Stop on event done, event error, or transport EOF (reader done=true); never block waiting for [DONE]."
            )}
          </li>
          <li>
            {t(
              "帧解析：按空行（\\n\\n 或 \\r\\n\\r\\n）切分事件块，支持多行 data:（以 \\n 连接后 JSON.parse）及行首「:」注释心跳忽略。注意 error 事件后服务端直接关闭连接，流可能不带 done 帧。",
              "Framing: split blocks on blank lines (\\n\\n or \\r\\n\\r\\n), join multiple data: lines with \\n before JSON.parse, ignore ':' comment lines. Streams that end via error or timeout do not include a done event."
            )}
          </li>
          <li>
            {t(
              "客户端取消：浏览器/Node 用 AbortController.abort()（Python requests 关闭响应 resp.close()，Java 用 call.cancel()）。底层 TCP 断开后服务端 onCompletion/onError 标记 disconnected，幂等落库「已发送出去的可见文本」，后续不再推送 token。",
              "Client cancellation: AbortController.abort() (browser/Node), closing the response (Python), or call.cancel() (OkHttp). When the connection drops, the server marks disconnected and idempotently persists the already-emitted visible text, stopping further token sends."
            )}
          </li>
          <li>
            {t(
              "显式取消（会话通道）：POST /api/chat/cancel（仅会话 JWT/Cookie，API Key 返回 403）body {conversationId} 会触发服务端主动取消，返回 {cancelled, persisted, contentLength, messageId}；纯流式连接本身不会下发「cancelled」事件，而是直接结束。",
              "Explicit cancel (session auth): POST /api/chat/cancel (session JWT/cookie only — 403 for API keys) with {conversationId} triggers server-side cancellation and returns {cancelled, persisted, contentLength, messageId}. The SSE stream itself closes without a separate cancelled event."
            )}
          </li>
          <li>
            {t(
              "服务端落库语义：用户消息在流开始前保存（persistUserMessage=true 且有 conversationId）；助手消息幂等只保存一次——正常完成保存非空全文（重新生成模式覆盖旧回答）；用户主动停止/断连/120s 超时仅当可见文本去空白后长度 ≥ 2 字符才保存部分文本（重新生成模式的部分文本不覆盖原回答）；上游模型报错（upstreamFailed）绝不保存半截回答也不覆盖原回答，但仍会记录 Trace。",
              "Server persistence: user message is saved before streaming (when conversationId is set and persistUserMessage=true). Assistant save is idempotent: normal completion saves non-empty full text (regenerate overwrites previous answer); user stop/disconnect/timeout saves partial text only if trimmed visible text is ≥ 2 chars (and regenerate never overwrites on abort); upstream failures (upstreamFailed) never save partial text or overwrite existing answers. A Trace is recorded regardless."
            )}
          </li>
          <li>
            {t(
              "超时与断线重连边界：SseEmitter 超时固定为 120,000 ms（120 秒）。超时后按已发可见文本落库并关闭连接，可能收不到 done。服务端不支持 Last-Event-ID 或偏移量断点续传（resume token），断线后无法从原 token 位置接着推流。正确重连策略：先用 GET /api/conversations/{id}/messages（会话鉴权）查询该轮助手消息是否已落库；未落库需要重发时，若用户消息已写入且希望走「重新生成」覆盖语义，可带 persistUserMessage:false 重新 POST /api/chat/stream（避免重复插入用户消息），否则新建请求。不要把断线重试当作无缝续传。",
              "Timeout & reconnect boundary: SseEmitter timeout is fixed at 120,000 ms (120s). On timeout the server persists already-emitted visible text and closes without a done event. There is NO Last-Event-ID or resume-token continuation — a dropped stream cannot resume from an exact token offset. Recovery strategy: (1) if you have conversationId, query GET /api/conversations/{id}/messages (session auth) to check whether an answer was persisted; (2) to re-run an already-saved user turn as a regenerate (avoiding a duplicate user message), re-POST /api/chat/stream with persistUserMessage:false; otherwise send a fresh request. Never treat reconnect as transparent mid-stream resume."
            )}
          </li>
        </ul>
      </div>

      {/* 7. 限流与分页 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("7. 限流响应头、三档配额与分页约定", "7. Rate-limit headers, tiered buckets & pagination")}</h3>
        <DocTable
          darkMode={darkMode}
          headers={[t("响应头", "Response header"), t("出现位置", "When present"), t("含义", "Meaning")]}
          rows={[
            { cells: ["X-RateLimit-Limit", t("所有进入限流器的 /api 响应", "All rate-limited /api responses"), t("当前命中桶的每分钟上限（整数）。", "Per-minute quota of the bucket hit by this request.")] },
            { cells: ["X-RateLimit-Remaining", t("所有进入限流器的 /api 响应", "All rate-limited /api responses"), t("当前 60 秒滑动窗口剩余可用次数（最小为 0）。", "Remaining requests in the current 60s sliding window (min 0).")] },
            { cells: ["X-RateLimit-Reset", t("所有进入限流器的 /api 响应", "All rate-limited /api responses"), t("Unix 时间戳（秒，epoch seconds，向上取整）：窗口内最早一次请求过期的时间点。不是剩余秒数！", "Unix epoch seconds (rounded up): when the oldest request in the window expires. Not a duration!")] },
            { cells: ["Retry-After", t("仅 429 响应", "Only on HTTP 429"), t("建议重试等待秒数（整数 ≥1）。客户端应按此值退避，最多再加少量抖动。", "Seconds to wait before retrying (integer ≥1). Back off for this duration (optionally add small jitter).")] },
          ]}
        />
        <p className={subCls}>
          {t(
            "以上 4 个头均已通过 CORS Access-Control-Expose-Headers 暴露给浏览器跨域读取（SecurityConfig）。限流算法为 60 秒滑动窗口（窗口不随新请求滑动延长，而是窗口内旧请求超 60s 后释放名额）。",
            "All four headers are listed in CORS Access-Control-Expose-Headers (SecurityConfig), so browsers can read them cross-origin. Algorithm: 60-second sliding log (older entries expire after 60s)."
          )}
        </p>
        <DocTable
          darkMode={darkMode}
          headers={[t("桶 / 场景", "Bucket / scenario"), t("匹配范围", "Matched routes"), t("配额（base = 管理端每分钟基准，默认 30）", "Quota (base = admin per-minute limit, default 30)")]}
          rows={[
            { cells: [t("heavy（重资源桶）", "heavy (resource-heavy bucket)"), "POST /api/chat/stream、POST /api/kb(s)/{id}/search-debug、POST /api/evaluations/batch、POST /api/mcp/tools/{name}/test", t("limit = base（默认 30 次/分）", "limit = base (default 30/min)")] },
            { cells: [t("write（业务写桶）", "write (business write bucket)"), t("其余非 GET/HEAD 的 /api 业务写请求（如 POST/PATCH/PUT/DELETE）", "Other non-GET/HEAD business writes (POST/PATCH/PUT/DELETE)"), t("limit = max(base × 3, 60)（默认 90 次/分）", "limit = max(base × 3, 60) (default 90/min)")] },
            { cells: [t("light（读取桶）", "light (read bucket)"), t("其余业务 GET / HEAD 请求（包括 kb:read 调用的列表/分块/原文接口）", "Other business GET / HEAD (including kb:read GETs)"), t("limit = max(base × 10, 200)（默认 300 次/分）", "limit = max(base × 10, 200) (default 300/min)")] },
            { cells: [t("认证 IP 桶", "Auth IP bucket"), "POST /api/auth/login、register、reset-password；POST /api/auth/forgot(/-password)", t("login/register/reset-password：20 次/分/IP；forgot：5 次/分/IP（重资源/写桶不适用）", "login/register/reset-password: 20/min/IP; forgot: 5/min/IP (not covered by heavy/write buckets)")] },
            { cells: [t("分享密码防爆破桶", "Share password guard"), "POST /api/share/{token}/access", t("10 次/分（按 token + IP 维度）", "10/min per share token + client IP")] },
          ]}
        />
        <p className={subCls}>
          {t(
            "桶维度：heavy/light/write 按登录用户 userId 隔离计数（key = 桶类型:userId）——同一用户用 API Key 与网页会话调用会共享同一 userId 桶（API Key 归属创建人 principal）。豁免路径：OPTIONS 预检、/api/admin/**、/api/health*、非 /api/ 路径、GET /api/share/**（公开分享读取本身不受业务桶限流，但注意不要给它带 X-API-Key）。另注意登录连续失败 5 次会触发账号级锁定 15 分钟（即使未超 IP 桶也返回 429）。此外，API Key 达到当月 monthlyQuota 时由 ApiKeyAuthFilter 在限流过滤器之前直接返回 429（正文含「本月调用配额已达上限」，并携带 Retry-After 秒数，不携带 X-RateLimit-*），需下月重置或调高 monthlyQuota。",
            "Bucket keying: heavy/light/write counters are keyed by userId — your API Key calls and your browser session share the same user's buckets (API keys authenticate as their owner). Exemptions: OPTIONS preflight, /api/admin/**, /api/health*, non-/api/ paths, and non-access /api/share/** (never attach X-API-Key to public share GETs). Separately, 5 consecutive failed logins lock the account for 15 minutes (429 even if IP bucket is not full). Also: when a key exceeds its monthlyQuota, ApiKeyAuthFilter rejects with 429 BEFORE RateLimitFilter runs, with code=429, a monthly-quota message and a Retry-After header (seconds until next month UTC), but no X-RateLimit-* headers — wait for the reset or raise monthlyQuota."
          )}
        </p>
        <DocTable
          darkMode={darkMode}
          headers={[t("分页风格", "Style"), t("适用接口", "Endpoints"), t("参数与返回", "Params & response")]}
          rows={[
            { cells: [t("不分页（全量数组）", "Unpaginated array"), "GET /api/kb、GET /api/conversations、GET /api/kb/{id}/documents、GET .../chunks、GET /api/keys", t("无 page/size 参数，data 直接为数组。客户端自行按 id/name 过滤。", "No page/size params; data is a plain array. Filter client-side by id/name.")] },
            { cells: [t("page / size 页码分页（会话鉴权的管理台列表）", "page / size paging (session-only admin lists)"), "GET /api/admin/users、GET /api/admin/audit-logs 等 AdminController 列表", t("query: page（从 1 开始，<1 归 1）、size（默认 20；users 最大 100、audit-logs 最大 500）。data 为 {items: [...], total, page, size}（OFFSET=(page-1)*size）。不对 API Key 开放。", "Query: page (1-based), size (default 20; max 100 for users, max 500 for audit-logs). data is {items: [...], total, page, size}. Not open to API keys.")] },
            { cells: [t("limit 条数截断", "limit top-N"), "GET /api/traces?limit=20（会话鉴权）；GET /api/conversations/search?q=（固定 LIMIT 50）", t("Traces 用 limit 参数（默认 20）直接返回数组 data，不支持游标翻页；会话搜索固定最多返回最新 50 条。", "Traces takes limit (default 20) and returns an array without cursor paging; conversation search caps at the latest 50 matches.")] },
          ]}
        />
      </div>

      {/* 8. 多语言示例 */}
      <div className="space-y-2">
        <h3 className={headingCls}>{t("8. 多语言调用示例（cURL / Python / JavaScript fetch / Java OkHttp）", "8. Code examples (cURL / Python / JavaScript fetch / Java OkHttp)")}</h3>
        <div className="flex flex-wrap gap-1.5">
          {([
            ["curl", "cURL"],
            ["python", "Python (requests SSE)"],
            ["js", "JavaScript fetch (SSE stream)"],
            ["java", "Java / OkHttp (SSE)"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setExampleTab(key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                exampleTab === key
                  ? "bg-[#2563EB] border-[#2563EB] text-white"
                  : darkMode
                  ? "border-slate-700 text-slate-300 hover:border-slate-500"
                  : "border-slate-300 text-slate-600 hover:border-slate-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <CodeBlock
          darkMode={darkMode}
          isEn={isEn}
          title={exampleTab}
          code={examples[exampleTab]}
        />
      </div>

      {/* 9. 在线只读试调 */}
      <div className={`p-4 rounded-xl border space-y-3 ${darkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
        <h3 className={`${headingCls} pt-0`}>{t("9. 在线只读试调（仅限 GET，不携带主站凭据）", "9. Live read-only API tester (GET only, no workspace credentials)")}</h3>
        <p className={subCls}>
          {t(
            "安全约束：仅发起 GET 请求并设置 credentials: \"omit\"（不发送 Cookie），绝不读取浏览器 localStorage 中的登录 token。只有你手动填写凭证时才附带对应请求头：API Key 模式发送 X-API-Key（后端真实识别头，不能用 Bearer 发 nxr_ Key），JWT 模式才发送 Authorization: Bearer <jwt>。",
            "Security guarantees: sends GET requests only with credentials: \"omit\" (no cookies) and never reads workspace tokens from localStorage. Headers are attached ONLY from what you type here: API Key mode sends X-API-Key (the actual header backend expects — nxr_ keys must NOT be sent as Bearer), JWT mode sends Authorization: Bearer <jwt>."
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={authKind}
            onChange={(e) => {
              setAuthKind(e.target.value as "apiKey" | "jwt");
              setCredential("");
            }}
            className={inputCls}
            aria-label={t("试调鉴权方式", "Tester auth mode")}
          >
            <option value="apiKey">API Key (X-API-Key)</option>
            <option value="jwt">Session JWT (Authorization: Bearer)</option>
          </select>
          <input
            type="password"
            value={credential}
            onChange={(e) => setCredential(e.target.value)}
            placeholder={authKind === "apiKey" ? "nxr_xxxxxxxxxxxxxxxx..." : t("粘贴会话 JWT Token", "Paste session JWT token")}
            autoComplete="off"
            className={`${inputCls} flex-1 min-w-[220px]`}
            aria-label={t("试调凭证", "Tester credential")}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px]">
            <input
              type="checkbox"
              checked={useCustomPath}
              onChange={(e) => setUseCustomPath(e.target.checked)}
            />
            {t("自定义 GET 路径", "Custom GET path")}
          </label>
          {useCustomPath ? (
            <input
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder="/api/kb"
              className={`${inputCls} flex-1 min-w-[240px] font-mono`}
              aria-label={t("自定义 GET 路径", "Custom GET path input")}
            />
          ) : (
            <>
              <select
                value={presetIdx}
                onChange={(e) => setPresetIdx(Number(e.target.value))}
                className={`${inputCls} font-mono`}
                aria-label={t("预设 GET 接口", "Preset GET endpoint")}
              >
                {GET_PRESETS.map((p, i) => (
                  <option key={p.label} value={i}>{p.label}</option>
                ))}
              </select>
              {needsKbId && (
                <input
                  value={kbId}
                  onChange={(e) => setKbId(e.target.value)}
                  placeholder="kbId"
                  className={`${inputCls} w-24 font-mono`}
                  aria-label="kbId"
                />
              )}
              {needsDocId && (
                <input
                  value={docId}
                  onChange={(e) => setDocId(e.target.value)}
                  placeholder="docId"
                  className={`${inputCls} w-24 font-mono`}
                  aria-label="docId"
                />
              )}
            </>
          )}
          {!running ? (
            <button
              type="button"
              onClick={runProbe}
              className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Play className="w-3 h-3" />
              {t("发送 GET 试调", "Send GET request")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Square className="w-3 h-3" />
              {t("取消", "Cancel")}
            </button>
          )}
        </div>

        <p className={subCls}>
          {t(
            "提示：GET /api/kb、documents、chunks、file 需 kb:read API Key（JWT 模式也可访问对应会话接口）；公开分享 GET /api/share/{token} 与 GET /api/health 可留空凭证免鉴权试调。若遇超时或 5xx，免费实例可能正在冷启动唤醒（约 2–4 分钟），请等待后重试，勿频繁重复点击。",
            "Tip: GET /api/kb, documents, chunks and file accept a kb:read API key (or session JWT for JWT-mode endpoints). Public GET /api/share/{token} and GET /api/health can be tested with the credential field left blank. On timeout or 5xx, the free instance may be waking up (~2–4 min) — wait and retry without rapid resubmission."
          )}
        </p>

        {probeError && (
          <div role="alert" className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-400">
            {probeError}
          </div>
        )}
        {probeResult && (
          <div className="space-y-2">
            <div className={`flex flex-wrap items-center gap-3 text-[11px] font-mono px-2.5 py-1.5 rounded-lg border ${darkMode ? "border-slate-700 bg-slate-800/60" : "border-slate-200 bg-white"}`}>
              <span className={probeResult.status >= 200 && probeResult.status < 300 ? "text-emerald-500 font-semibold" : "text-red-400 font-semibold"}>
                HTTP {probeResult.status}
              </span>
              <span>{probeResult.ms} ms</span>
              {Object.entries(probeResult.rateHeaders).map(([k, v]) => (
                <span key={k} className="opacity-80">{k}: {v}</span>
              ))}
            </div>
            <CodeBlock darkMode={darkMode} isEn={isEn} title="response" code={probeResult.body} />
          </div>
        )}
      </div>
    </div>
  );
}
