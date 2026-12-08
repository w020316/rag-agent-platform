import {
  BarChart,
  Callout,
  ChartComparisonGrid,
  ChartContainer,
  H1,
  LineChart,
  MetricsGrid,
  PieChart,
  ReportSection,
  ReportShell,
  Stack,
  Table,
  Text,
  type MetricItem,
} from "qoder/canvas";

// —— 报告数据契约（由 scripts/lib/breakdown.mjs 产出，plugin 注入）——
interface CatRow {
  key: string;
  label: string;
  tokens: number;
  share: number;
}
interface ToolRow {
  tool: string;
  tokens: number;
  calls: number;
  /** 平均每次调用带来的重发 token；无调用记录时 null（不给 0） */
  perCall?: number | null;
  share: number;
}
interface FileRow {
  attr: string;
  label: string;
  kind: string;
  tool: string | null;
  selfTokens: number;
  reads: number;
  trips: number;
  billed: number;
  /** 单次读取的总代价（含此后每一程重发）；reads=0 时 null */
  perRead?: number | null;
  share: number;
}
interface ReqRow {
  index: number;
  time: string | null;
  ratio: number;
  inputTokens: number;
  /** 代理或转录任一有真值即非 null；两者都没则 null（不写 0） */
  outputTokens?: number | null;
  /** proxy=代理实测 / transcript-tokens=转录 input_tokens / transcript-ratio=转录 ratio×window */
  usageSource?: "proxy" | "transcript-tokens" | "transcript-ratio" | "transcript";
  credits: number;
  originalCredits: number;
  afterCompact: boolean;
}
interface CatChild {
  tool: string | null;
  label: string;
  kind: string | null;
  tokens: number;
  share: number;
  catShare: number;
  trips: number;
}
interface CatDetail {
  key: string;
  label: string;
  tokens: number;
  share: number;
  children: CatChild[];
}
interface SubagentRow {
  agentId: string;
  agentType: string | null;
  description: string | null;
  toolUseId: string | null;
  roundTrips: number;
  billedInputTokens: number;
  peakContextRatio: number;
  credits: number;
  originalCredits: number;
  error: string | null;
}
interface SubagentTotals {
  roundTrips: number;
  billedInputTokens: number;
  credits: number;
  originalCredits: number;
}
interface Subagents {
  scanned: boolean;
  dir: string | null;
  /** 试过的候选目录；用于区分「真没子代理」与「路径没找对」。 */
  probedPaths?: string[];
  /** ok=已汇总 / no-dir=无子代理目录 / dir-empty=目录在但无 agent 文件 / no-usage=有文件但转录无 usage / error=读取抛错 */
  reason?: string;
  count: number;
  items: SubagentRow[];
  totals: SubagentTotals;
  combined: SubagentTotals;
}
/** 逐项可用性：报告里每个数字到底是模型上报的真值、按真值推导、回退默认、手工录入，还是本地根本没有。
 *  v2 旧报告没这个对象，故全部字段可选，读取时一律走默认值（旧报告只可能来自桌面端富转录）。 */
type Avail = "measured" | "derived" | "fallback" | "manual" | "unavailable";
interface Availability {
  credits?: Avail;
  roundTrips?: Avail;
  contextRatio?: Avail;
  tokens?: Avail;
  /** 输出 token：代理或转录 output_tokens 任一有真值即 measured */
  outputTokens?: Avail;
  /** 缓存命中 token：代理或转录 cache_read_input_tokens 任一有真值即 measured */
  cachedTokens?: Avail;
  categoryShare?: Avail;
  toolShare?: Avail;
  fileShare?: Avail;
  systemPrompt?: Avail;
  contextWindow?: Avail;
  compactions?: Avail;
  compactionCost?: Avail;
  model?: Avail;
  title?: Avail;
  toolCalls?: Avail;
  fileReads?: Avail;
  userTurns?: Avail;
  /** 用户压缩阈值：manual 覆盖 → manual；默认 200K → fallback */
  userContextLimit?: Avail;
}
/** 官方 UI 真值（手工录入，来自 .qoder-credits/overrides/<sessionId>.json）。
 *  IDE 端转录不含 usage，本地算不出 Credits，这是唯一的真值通道；绝不覆盖 totals，只并列展示。 */
interface ManualTruth {
  file?: string;
  credits: number | null;
  originalCredits: number | null;
  model: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMin: number | null;
  note: string | null;
  /** 手工锁定模型窗口（如 qwen3-max=1000000），优先于 runtime-config / 反推 / fallback */
  contextWindow?: number | null;
  /** 手工指定 Qoder 压缩触发阈值（默认 200000），驱动 peakUserAdvice */
  userContextLimit?: number | null;
  /** 本地 credits ÷ 官方真值。有子代理时拿 combined 比（官方 UI 扣费 = 主链 + 子代理），
   *  否则覆盖率会被系统性低估（实测 ca2f7834：主链比 0.46、combined 比 0.89）。 */
  localCoverage?: number | null;
  /** main=只比主链 / combined=比主链+子代理 */
  localScope?: "main" | "combined";
  /** 参与对账的本地 credits（按 localScope 取 totals.credits 或 subagents.combined.credits） */
  localCredits?: number | null;
}
/** 峰值占比的「该不该压」结论。阈值算在数据层（breakdown.mjs peakAdvice），
 *  这里只管展示——否则 Canvas 与终端各持一套阈值迟早走偏。tone 直接喂 Callout。 */
interface PeakAdvice {
  level: "low" | "mid" | "sweet" | "high" | "over";
  tone: "info" | "success" | "warning" | "danger";
  text: string;
}
/** 一次压缩 = 一笔普通模型调用（整份上下文当 prompt、摘要当 completion），是会话里单笔最贵的开销。
 *  pre/post 是客户端自估口径；proxy 是能在代理日志里唯一对上时回填的供应商实测值，对不上就 null。 */
interface CompactionEvent {
  index: number;
  at: string | null;
  trigger: string | null;
  preTokens: number | null;
  postTokens: number | null;
  messagesSummarized: number | null;
  /** 压缩后首轮的往返序号与实测输入 = 压缩把上下文压到的地板 */
  nextRequestIndex: number | null;
  nextInputTokens: number | null;
  savedTokens: number | null;
  /** 数据层归一后的生效值：有代理实测就用实测，否则是客户端自估。
   *  渲染端直接取这两个，别自己按 proxy 分支——否则会与合计的口径分叉。 */
  effectiveInputTokens?: number | null;
  effectiveOutputTokens?: number | null;
  proxy?: {
    promptTokens: number;
    completionTokens: number;
    cachedTokens: number | null;
    ms: number | null;
    matchedBy: string;
  } | null;
}
interface CompactionCost {
  count: number;
  items: CompactionEvent[];
  /** measured = items 里有几笔拿到了供应商实测（其余为客户端自估） */
  totals: { preTokens: number; postTokens: number; savedTokens: number; measured?: number };
}
/** 链路健康度：代理覆盖率 + 最近记录时间 + 最近若干笔的三方归因计数。
 *  逐笔明细属于排障（CLI --request-log），报告只给一行结论。 */
interface LinkHealth {
  matched: number;
  requests: number;
  coverage: number;
  /** proxy / transcript-tokens / transcript-ratio / mixed / transcript（v3 旧报告）/ null */
  usageSource?: "proxy" | "transcript-tokens" | "transcript-ratio" | "mixed" | "transcript" | null;
  /** 三档拆分：代理实测 / 转录 input_tokens / 转录 ratio×window */
  breakdown?: { proxy: number; transcriptTokens: number; transcriptRatio: number };
  logRecords?: number;
  lastRecordAt?: string | null;
  /** 参与归因的最近笔数；0 = 运行中的代理是旧版或还没记到诊断 */
  recentRequests?: number;
  proxyErrors?: number | null;
  upstreamRejected?: number | null;
  aborted?: number | null;
  truncated?: number | null;
  noUsage?: number | null;
  slowestMs?: number | null;
  /** 被更新流量推翻的那条陈旧拉起失败记录；null = 没有 */
  supersededFailure?: { error: string; port?: number; at?: string | null } | null;
}
interface Report {
  schemaVersion: number;
  generatedAt: string;
  pluginVersion?: string;
  /** 转录来自哪一代客户端：桌面端富转录有 usage 真值，IDE 端精简转录没有。v2 旧报告无此字段。 */
  source?: "desktop-rich" | "ide-lite" | "unknown";
  /** usage 数字的来源：proxy=代理实测 / transcript-tokens=转录 input_tokens 真值 /
   *  transcript-ratio=转录 ratio×window 推导 / mixed=多档混合 / transcript=v3 旧报告兼容。无 usage 时 null。 */
  usageSource?: "proxy" | "transcript-tokens" | "transcript-ratio" | "mixed" | "transcript" | null;
  /** 可直接粘贴执行的插件入口命令（generate.mjs 用 proxy.mjs 的 selfCmd() 注入）。
   *  Windows 上是插件自带启动器的绝对路径，不要求用户装 Node；模板是静态文本，拿不到就只能硬编码。 */
  selfCmd?: string | null;
  /** 链路健康度一行结论（逐笔明细留给 CLI --request-log） */
  linkHealth?: LinkHealth | null;
  /** 代理 join 诊断（lib/proxylog.mjs）+ 配置/状态（generate.mjs 注入） */
  proxy?: {
    matched: number;
    requests: number;
    /** 三档拆分：代理实测 / 转录 input_tokens / 转录 ratio×window */
    breakdown?: { proxy: number; transcriptTokens: number; transcriptRatio: number };
    logPath?: string;
    logExists?: boolean;
    logRecords?: number;
    /** config.json 里 upstream 合法 = 用户已配置代理 */
    configured?: boolean;
    enabled?: boolean;
    port?: number;
    /** 最近一条代理记录的时间；null = 从无流量 */
    lastRecordAt?: string | null;
    /** 已配置但长期零流量（多半已改回官方模型）——软提示可 --stop-proxy */
    dormant?: boolean;
    /** 最近一次自动拉起失败（如端口被占）；ok 时为 null */
    status?: { error: string; port?: number; at?: string | null } | null;
    /** status 那条失败记录是否已被更新的流量推翻（代理在它之后还记到了流量）。
     *  status.json 只写不清，陈旧失败会把用户推去改本来正确的 Base URL，故必须判掉。 */
    statusSuperseded?: boolean;
  };
  availability?: Availability;
  manual?: ManualTruth | null;
  session: {
    id: string | null;
    title: string | null;
    /** custom-title / first-user / session-id —— 令产物文件名可解释 */
    titleSource?: string;
    model: string | null;
    /** runtime-config / manual / unavailable */
    modelSource?: string;
    cwd: string | null;
    turns: number;
    roundTrips: number;
    compactions: number;
    startedAt: string | null;
    endedAt: string | null;
  };
  context: {
    contextWindow: number;
    /** runtime-config=实测 / derived-from-usage=从 usage 反推 / manual=ManualTruth 手工锁定 /
     *  fallback=读不到静默回退 200000 / caller=调用方传入（旧枚举，兼容）。
     *  报告里每个 token 数字都要乘它，回退时必须标出来。 */
    contextWindowSource?: string;
    systemPromptTokens: number;
    netContextTokens: number;
    /** 峰值 = 当前窗口口径：自最近一次压缩起算，压缩边界处归零重新累积 */
    peakContextTokens: number;
    peakContextRatio: number;
    /** 本场历史峰值（跨压缩）；整场没压缩过时与上面相等 */
    peakSessionTokens?: number;
    peakSessionRatio?: number;
    /** 历史峰值是否值得单独交代（与当前窗口峰值相差 ≥1 个百分点），渲染端直接取用不再自判 */
    peakSessionNotable?: boolean;
    /** 峰值占比的「该不该压」结论（对模型窗口）；无有效占比时 null */
    peakAdvice?: PeakAdvice | null;
    /** 用户压缩阈值（Qoder 自动触发点），与模型窗口独立。默认 200000，ManualTruth 可覆盖 */
    userContextLimit?: number;
    /** default=内置 200K / manual=overrides 手写 / config=插件配置 / derived=实测反推 */
    userContextLimitSource?: "default" | "manual" | "config" | "derived";
    /** peakContextTokens ÷ userContextLimit */
    peakUserRatio?: number;
    /** 对用户阈值的「快自动压缩了吗」结论；与 peakAdvice 可矛盾（模型窗口未满但用户阈值已超） */
    peakUserAdvice?: PeakAdvice | null;
    /** v3.2 当前占用头条口径：段内单调递增 ⇒ 峰值≡当前，故以 netContextTokens 作头条，peak 退灰字 */
    currentContextTokens?: number;
    netUserRatio?: number;
    netUserAdvice?: PeakAdvice | null;
    netWindowRatio?: number;
    /** v3.2 自动压缩自校准：本场 trigger=auto 的实际触发点（无需外部配置）与「阈值是否被强制」判定 */
    observedAutoCompactions?: number;
    observedAutoTriggerTokens?: number | null;
    autoTriggerRatio?: number | null;
    thresholdNotEnforced?: boolean;
  };
  totals: {
    billedInputTokens: number;
    netContextTokens: number;
    peakContextTokens: number;
    amplification: number;
    attributedTokens: number;
    coverage: number;
    credits: number;
    originalCredits: number;
    /** 输出 token 总量：仅代理路径有真值，否则 0 且 availability.outputTokens=unavailable */
    outputTokens?: number;
    /** 供应商上下文缓存命中的那部分 prompt：仅代理路径有真值 */
    cachedTokens?: number;
    cachedTrips?: number;
    /** 缓存命中 ÷ 计费输入总量（全局实测约 91.5%：重复叠加的前缀正是缓存的命中对象） */
    cachedShare?: number;
    /** 两个不依赖 usage 的计数，IDE 端占比全缺时仍有可展示的真值 */
    toolCalls?: number;
    fileReads?: number;
  };
  /** credits 的分子到底覆盖了多少：与计费输入总量并排展示时，部分覆盖不说就等于把局部真值当全量。 */
  creditsCoverage?: {
    /** 真正累加进 totals.credits 的往返数 */
    trips: number;
    roundTrips: number;
    /** 这些往返的计费输入之和 */
    tokens: number;
    tokenShare: number;
    /** trips === roundTrips：全覆盖时不必再啰嗦覆盖范围 */
    full: boolean;
  };
  /** 压缩单笔成本（此前只显示「压缩 N 次」，而它是会话里单笔最贵的调用） */
  compactionCost?: CompactionCost;
  byCategory: CatRow[];
  byCategoryDetail: CatDetail[];
  byTool: ToolRow[];
  byFile: FileRow[];
  byRequest: ReqRow[];
  subagents?: Subagents;
  identity: { sumAttributed: number; billedInputTokens: number; absDiff: number; ok: boolean | null };
}

// 注入点：下一行的 REPORT 初值会被 render-canvas.mjs 按整行替换为真实报告 JSON。
const REPORT = {"schemaVersion":3.2,"generatedAt":"2026-12-07T12:23:21.087Z","source":"desktop-rich","usageSource":"transcript-ratio","availability":{"credits":"measured","roundTrips":"measured","contextRatio":"measured","tokens":"derived","outputTokens":"unavailable","cachedTokens":"unavailable","categoryShare":"derived","toolShare":"derived","fileShare":"derived","systemPrompt":"derived","contextWindow":"fallback","compactions":"measured","compactionCost":"measured","model":"measured","title":"measured","toolCalls":"measured","fileReads":"measured","userTurns":"measured","userContextLimit":"fallback"},"session":{"id":"852684c9-a7a3-4615-aa2e-d7ee75d47578","title":"图五是在qoder国际版当中给Claude安装了","titleSource":"first-user","model":"gfmodel","modelSource":"runtime-config","cwd":"D:\\xm\\wz\\rag-agent-platform","turns":10,"roundTrips":76,"compactions":1,"startedAt":"2026-12-07T11:42:26.863Z","endedAt":"2026-12-07T12:23:20.872Z"},"context":{"contextWindow":200000,"contextWindowSource":"fallback","systemPromptTokens":31659,"netContextTokens":58271,"peakContextTokens":58271,"peakContextRatio":0.291355,"peakSessionTokens":165974,"peakSessionRatio":0.82987,"peakSessionNotable":true,"peakAdvice":{"level":"low","tone":"info","text":"低于盈亏线（39%）。此时压缩在 token 上是亏的：省下的还不够付摘要输出加压缩后重读，别压"},"userContextLimit":200000,"userContextLimitSource":"default","peakUserRatio":0.291355,"peakUserAdvice":{"level":"low","tone":"info","text":"低于盈亏线（39%）。此时压缩在 token 上是亏的：省下的还不够付摘要输出加压缩后重读，别压"},"currentContextTokens":58271,"netUserRatio":0.291355,"netUserAdvice":{"level":"low","tone":"info","text":"低于盈亏线（39%）。此时压缩在 token 上是亏的：省下的还不够付摘要输出加压缩后重读，别压"},"netWindowRatio":0.291355,"observedAutoCompactions":1,"observedAutoTriggerTokens":167450,"autoTriggerRatio":0.83725,"thresholdNotEnforced":false},"totals":{"billedInputTokens":7780114,"netContextTokens":58271,"peakContextTokens":58271,"amplification":133.52,"attributedTokens":7780114,"coverage":1,"credits":52.213,"originalCredits":52.213,"outputTokens":0,"cachedTokens":0,"cachedTrips":0,"cachedShare":0,"toolCalls":93,"fileReads":34},"creditsCoverage":{"trips":76,"roundTrips":76,"tokens":7780114,"tokenShare":1,"full":true},"compactionCost":{"count":1,"items":[{"index":1,"at":"2026-12-07T12:19:13.232Z","trigger":"auto","preTokens":167450,"postTokens":5306,"messagesSummarized":299,"nextRequestIndex":66,"nextInputTokens":41874,"savedTokens":125576,"proxy":null,"effectiveInputTokens":167450,"effectiveOutputTokens":5306}],"totals":{"preTokens":167450,"postTokens":5306,"savedTokens":125576,"measured":0}},"proxy":{"matched":0,"requests":76,"breakdown":{"proxy":0,"transcriptTokens":0,"transcriptRatio":76},"logPath":"C:\\Users\\86181\\.qoder-credits-proxy\\usage.jsonl","logExists":false,"logRecords":0,"configured":false,"enabled":true,"port":49787,"lastRecordAt":null,"dormant":false,"status":null,"statusSuperseded":false},"byCategory":[{"key":"tool_result","label":"工具返回","tokens":2072384,"share":0.26636934982789295},{"key":"system","label":"系统提示词","tokens":2406084,"share":0.30926076404535974},{"key":"compact_summary","label":"压缩摘要","tokens":21558,"share":0.0027709414995502},{"key":"assistant_thinking","label":"模型思考","tokens":1397453,"share":0.17961859746392853},{"key":"assistant_tool_use","label":"工具调用","tokens":280291,"share":0.03602660623055428},{"key":"assistant_text","label":"模型回复","tokens":156005,"share":0.020051785580878348},{"key":"user_input","label":"用户输入","tokens":191461,"share":0.024609049041953796},{"key":"attachment","label":"附件/技能","tokens":1254877,"share":0.16129290630988125}],"byCategoryDetail":[{"key":"tool_result","label":"工具返回","tokens":2072384,"share":0.26636934982789295,"children":[{"tool":"Bash","label":"（无路径）","kind":"shell","tokens":1238398,"share":0.15917482542445732,"catShare":0.5975718509930051,"trips":1409},{"tool":"Read","label":"backend/src/main/java/com/ragagent/agent/ChatController.java","kind":"read","tokens":183237,"share":0.02355199309068369,"catShare":0.08841855531014041,"trips":58},{"tool":"Read","label":"C:/Users/86181/AppData/Local/Programs/Qoder CN/resources/qoder-helper/skills/references/knowledge/logs.md","kind":"read","tokens":126082,"share":0.016205646519676063,"catShare":0.06083900617750085,"trips":28},{"tool":"Read","label":"backend/src/main/java/com/ragagent/session/ConversationService.java","kind":"read","tokens":71900,"share":0.009241501575795084,"catShare":0.03469431292213695,"trips":56},{"tool":"Read","label":"backend/src/main/java/com/ragagent/agent/McpToolRegistry.java","kind":"read","tokens":71375,"share":0.009173977106661516,"catShare":0.034440813526740305,"trips":58},{"tool":"Read","label":"backend/src/main/java/com/ragagent/agent/AgentTools.java","kind":"read","tokens":45705,"share":0.005874625444281205,"catShare":0.022054434746628805,"trips":57},{"tool":"Read","label":"backend/src/main/java/com/ragagent/auth/LoginAttemptService.java","kind":"read","tokens":41544,"share":0.005339726033356907,"catShare":0.020046323035315516,"trips":62},{"tool":"Read","label":"frontend/src/lib/api.ts","kind":"read","tokens":28797,"share":0.0037013933414072257,"catShare":0.013895717896217328,"trips":53},{"tool":"Read","label":"backend/src/main/java/com/ragagent/agent/McpToolController.java","kind":"read","tokens":24454,"share":0.00314311278572435,"catShare":0.011799829025956568,"trips":55},{"tool":"Read","label":"backend/src/main/java/com/ragagent/session/JsonbStringTypeHandler.java","kind":"read","tokens":24347,"share":0.003129364663465843,"catShare":0.011748216022180458,"trips":62},{"tool":"Read","label":"backend/src/test/java/com/ragagent/agent/McpToolRegistryTest.java","kind":"read","tokens":22819,"share":0.0029329935498760614,"catShare":0.011011002398628568,"trips":61},{"tool":"Grep","label":"backend/src/main/resources/sql/schema.sql","kind":"search","tokens":22735,"share":0.0029221570403214978,"catShare":0.010970320129585357,"trips":56},{"tool":"Read","label":"frontend/src/app/(workspace)/chat/page.tsx","kind":"read","tokens":22087,"share":0.0028388821196247177,"catShare":0.010657690614400573,"trips":49},{"tool":"Grep","label":"backend/src/main/java","kind":"search","tokens":20749,"share":0.0026668660726009825,"catShare":0.010011910433103894,"trips":112},{"tool":"Read","label":"backend/src/main/java/com/ragagent/config/DatabaseSchemaInitializer.java","kind":"read","tokens":19601,"share":0.0025193366151446545,"catShare":0.00945805745583136,"trips":62},{"tool":null,"label":"其他 17 项","kind":null,"tokens":108556,"share":0.013952948444816139,"catShare":0.05238195931262904,"trips":1004}]},{"key":"system","label":"系统提示词","tokens":2406084,"share":0.30926076404535974,"children":[]},{"key":"compact_summary","label":"压缩摘要","tokens":21558,"share":0.0027709414995502,"children":[]},{"key":"assistant_thinking","label":"模型思考","tokens":1397453,"share":0.17961859746392853,"children":[]},{"key":"assistant_tool_use","label":"工具调用","tokens":280291,"share":0.03602660623055428,"children":[{"tool":"Edit","label":"backend/src/main/java/com/ragagent/agent/McpToolRegistry.java","kind":"write","tokens":102444,"share":0.01316740313664641,"catShare":0.36549107768799755,"trips":48},{"tool":"Bash","label":"（无路径）","kind":"shell","tokens":87910,"share":0.011299292256288323,"catShare":0.31363743184628246,"trips":1409},{"tool":"Edit","label":"frontend/src/lib/api.ts","kind":"write","tokens":19739,"share":0.0025371631536701576,"catShare":0.0704247060473429,"trips":93},{"tool":"Edit","label":"backend/src/main/java/com/ragagent/agent/ChatController.java","kind":"write","tokens":12589,"share":0.0016181318211095452,"catShare":0.04491491123960498,"trips":89},{"tool":"Grep","label":"frontend/src/app/(workspace)/chat/page.tsx","kind":"search","tokens":5099,"share":0.0006553741605723494,"catShare":0.018191393226945823,"trips":155},{"tool":"Grep","label":"backend/src/main/java","kind":"search","tokens":4459,"share":0.0005731513339504661,"catShare":0.0159091125675994,"trips":112},{"tool":"Edit","label":"backend/pom.xml","kind":"write","tokens":4001,"share":0.000514272140177632,"catShare":0.014274787274896741,"trips":40},{"tool":"Skill","label":"（无路径）","kind":"other","tokens":3765,"share":0.00048398680326147377,"catShare":0.013434149199737915,"trips":29},{"tool":"Grep","label":"backend/src/main/java/com/ragagent/observability/TraceService.java","kind":"search","tokens":2478,"share":0.0003185587282828732,"catShare":0.00884231854214185,"trips":55},{"tool":"Grep","label":"backend/src/main/resources/sql/schema.sql","kind":"search","tokens":2464,"share":0.00031668696988705906,"catShare":0.008790363651252717,"trips":56},{"tool":"Grep","label":"backend/src/main/java/com/ragagent/common/GlobalExceptionHandler.java","kind":"search","tokens":2106,"share":0.00027074714359846976,"catShare":0.007515199790560573,"trips":51},{"tool":"Grep","label":"backend/src/main/java/com/ragagent/common/BizException.java","kind":"search","tokens":2049,"share":0.00026337050559666666,"catShare":0.007310444506241093,"trips":57},{"tool":"Read","label":"backend/src/main/java/com/ragagent/config/DatabaseSchemaInitializer.java","kind":"read","tokens":1972,"share":0.0002535181499516633,"catShare":0.007036970075095603,"trips":62},{"tool":"Read","label":"backend/src/main/java/com/ragagent/session/JsonbStringTypeHandler.java","kind":"read","tokens":1911,"share":0.00024559570776567374,"catShare":0.006817064760248863,"trips":62},{"tool":"Read","label":"backend/src/test/java/com/ragagent/auth/LoginAttemptServiceTest.java","kind":"read","tokens":1881,"share":0.00024181595756956887,"catShare":0.006712149238317207,"trips":61},{"tool":null,"label":"其他 17 项","kind":null,"tokens":25422,"share":0.0032675382622260082,"catShare":0.09069792034573598,"trips":863}]},{"key":"assistant_text","label":"模型回复","tokens":156005,"share":0.020051785580878348,"children":[]},{"key":"user_input","label":"用户输入","tokens":191461,"share":0.024609049041953796,"children":[]},{"key":"attachment","label":"附件/技能","tokens":1254877,"share":0.16129290630988125,"children":[]}],"byTool":[{"tool":"Bash","tokens":1326308,"calls":57,"perCall":23269,"share":0.1704741176807454},{"tool":"Read","tokens":748684,"calls":15,"perCall":49912,"share":0.09623047786159017},{"tool":"Edit","tokens":149055,"calls":6,"perCall":24843,"share":0.019158513128149063},{"tool":"Grep","tokens":113666,"calls":13,"perCall":8744,"share":0.01460985679588831},{"tool":"mcp_call","tokens":10920,"calls":1,"perCall":10920,"share":0.0014035901202816405},{"tool":"Skill","tokens":4041,"calls":1,"perCall":4041,"share":0.0005194004717928011}],"byFile":[{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\agent\\ChatController.java","label":"backend/src/main/java/com/ragagent/agent/ChatController.java","kind":"read","tool":"Read","selfTokens":3577,"reads":3,"trips":294,"billed":202133,"perRead":67378,"share":0.025980723972961296},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\agent\\McpToolRegistry.java","label":"backend/src/main/java/com/ragagent/agent/McpToolRegistry.java","kind":"read","tool":"Read","selfTokens":3422,"reads":2,"trips":212,"billed":177974,"perRead":88987,"share":0.022875542344574593},{"attr":"file:C:\\Users\\86181\\AppData\\Local\\Programs\\Qoder CN\\resources\\qoder-helper\\skills\\references\\knowledge\\logs.md","label":"C:/Users/86181/AppData/Local/Programs/Qoder CN/resources/qoder-helper/skills/references/knowledge/logs.md","kind":"read","tool":"Read","selfTokens":4292,"reads":1,"trips":56,"billed":127059,"perRead":127059,"share":0.016331212693695623},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\session\\ConversationService.java","label":"backend/src/main/java/com/ragagent/session/ConversationService.java","kind":"read","tool":"Read","selfTokens":1315,"reads":1,"trips":112,"billed":73636,"perRead":73636,"share":0.009464621940942781},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\frontend\\src\\lib\\api.ts","label":"frontend/src/lib/api.ts","kind":"read","tool":"Read","selfTokens":1031,"reads":3,"trips":292,"billed":52134,"perRead":17378,"share":0.0067009350143751485},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\agent\\AgentTools.java","label":"backend/src/main/java/com/ragagent/agent/AgentTools.java","kind":"read","tool":"Read","selfTokens":831,"reads":1,"trips":114,"billed":47299,"perRead":47299,"share":0.00607946917085639},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\auth\\LoginAttemptService.java","label":"backend/src/main/java/com/ragagent/auth/LoginAttemptService.java","kind":"read","tool":"Read","selfTokens":704,"reads":1,"trips":124,"billed":43393,"perRead":43393,"share":0.005577399298936593},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\session\\JsonbStringTypeHandler.java","label":"backend/src/main/java/com/ragagent/session/JsonbStringTypeHandler.java","kind":"read","tool":"Read","selfTokens":426,"reads":1,"trips":124,"billed":26258,"perRead":26258,"share":0.0033749603712315175},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\agent\\McpToolController.java","label":"backend/src/main/java/com/ragagent/agent/McpToolController.java","kind":"read","tool":"Read","selfTokens":474,"reads":1,"trips":110,"billed":26106,"perRead":26106,"share":0.0033554852712462664},{"attr":"file:backend/src/main/java","label":"backend/src/main/java","kind":"search","tool":"Grep","selfTokens":435,"reads":2,"trips":224,"billed":25208,"perRead":12604,"share":0.0032400174065514496},{"attr":"file:backend/src/main/resources/sql/schema.sql","label":"backend/src/main/resources/sql/schema.sql","kind":"search","tool":"Grep","selfTokens":450,"reads":1,"trips":112,"billed":25199,"perRead":25199,"share":0.003238844010208557},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\test\\java\\com\\ragagent\\agent\\McpToolRegistryTest.java","label":"backend/src/test/java/com/ragagent/agent/McpToolRegistryTest.java","kind":"read","tool":"Read","selfTokens":406,"reads":1,"trips":122,"billed":24640,"perRead":24640,"share":0.0031670089926853218},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\frontend\\src\\app\\(workspace)\\chat\\page.tsx","label":"frontend/src/app/(workspace)/chat/page.tsx","kind":"read","tool":"Read","selfTokens":476,"reads":1,"trips":98,"billed":23572,"perRead":23572,"share":0.00302983831601203},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\config\\DatabaseSchemaInitializer.java","label":"backend/src/main/java/com/ragagent/config/DatabaseSchemaInitializer.java","kind":"read","tool":"Read","selfTokens":350,"reads":1,"trips":124,"billed":21573,"perRead":21573,"share":0.002772854765096318},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\test\\java\\com\\ragagent\\auth\\LoginAttemptServiceTest.java","label":"backend/src/test/java/com/ragagent/auth/LoginAttemptServiceTest.java","kind":"read","tool":"Read","selfTokens":325,"reads":1,"trips":122,"billed":19724,"perRead":19724,"share":0.0025351672971003197},{"attr":"file:frontend/src/app/(workspace)/chat/page.tsx","label":"frontend/src/app/(workspace)/chat/page.tsx","kind":"search","tool":"Grep","selfTokens":370,"reads":3,"trips":310,"billed":19250,"perRead":6417,"share":0.002474311031771354},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\security\\TenantContext.java","label":"backend/src/main/java/com/ragagent/security/TenantContext.java","kind":"read","tool":"Read","selfTokens":276,"reads":1,"trips":114,"billed":15709,"perRead":15709,"share":0.0020191738762411113},{"attr":"file:backend/src/main/java/com/ragagent/common/GlobalExceptionHandler.java","label":"backend/src/main/java/com/ragagent/common/GlobalExceptionHandler.java","kind":"search","tool":"Grep","selfTokens":275,"reads":1,"trips":102,"billed":14129,"perRead":14129,"share":0.0018159869387702238},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\src\\main\\java\\com\\ragagent\\observability\\RagTrace.java","label":"backend/src/main/java/com/ragagent/observability/RagTrace.java","kind":"read","tool":"Read","selfTokens":211,"reads":1,"trips":110,"billed":11621,"perRead":11621,"share":0.0014936864815041397},{"attr":"file:backend/src/main/resources/application.yml","label":"backend/src/main/resources/application.yml","kind":"search","tool":"Grep","selfTokens":117,"reads":1,"trips":100,"billed":5903,"perRead":5903,"share":0.0007586849280093977},{"attr":"file:frontend/src/components/Sidebar.tsx","label":"frontend/src/components/Sidebar.tsx","kind":"search","tool":"Grep","selfTokens":106,"reads":1,"trips":108,"billed":5740,"perRead":5740,"share":0.0007378097297496836},{"attr":"file:frontend/src/stores/useWorkspaceStore.ts","label":"frontend/src/stores/useWorkspaceStore.ts","kind":"search","tool":"Grep","selfTokens":101,"reads":1,"trips":108,"billed":5469,"perRead":5469,"share":0.000703007384006774},{"attr":"file:backend/src/main/java/com/ragagent/common/BizException.java","label":"backend/src/main/java/com/ragagent/common/BizException.java","kind":"search","tool":"Grep","selfTokens":89,"reads":1,"trips":114,"billed":5066,"perRead":5066,"share":0.0006511104166139819},{"attr":"file:D:\\xm\\wz\\rag-agent-platform\\backend\\pom.xml","label":"backend/pom.xml","kind":"write","tool":"Edit","selfTokens":119,"reads":1,"trips":80,"billed":4909,"perRead":4909,"share":0.0006309111822797753},{"attr":"file:backend/src/main/java/com/ragagent/observability/TraceService.java","label":"backend/src/main/java/com/ragagent/observability/TraceService.java","kind":"search","tool":"Grep","selfTokens":73,"reads":1,"trips":110,"billed":4021,"perRead":4021,"share":0.000516773048103328},{"attr":"file:frontend/src/lib/api.ts","label":"frontend/src/lib/api.ts","kind":"search","tool":"Grep","selfTokens":68,"reads":1,"trips":108,"billed":3682,"perRead":3682,"share":0.00047331190210357074}],"byAttr":[{"attr":"system","tokens":2406084,"share":0.30926076404535974},{"attr":"assistant_thinking","tokens":1397453,"share":0.17961859746392853},{"attr":"attachment","tokens":1254877,"share":0.16129290630988125},{"attr":"tool_result|Bash","tokens":1238398,"share":0.15917482542445732},{"attr":"tool_result|Read","tokens":723872,"share":0.09304131156634933},{"attr":"user_input","tokens":191461,"share":0.024609049041953796},{"attr":"assistant_text","tokens":156005,"share":0.020051785580878348},{"attr":"tool_use|Edit","tokens":138774,"share":0.01783697025160374},{"attr":"tool_result|Grep","tokens":88681,"share":0.011398427585435559},{"attr":"tool_use|Bash","tokens":87910,"share":0.011299292256288323},{"attr":"tool_use|Grep","tokens":24985,"share":0.003211429210452765},{"attr":"tool_use|Read","tokens":24812,"share":0.003189166295240861},{"attr":"compact_summary","tokens":21558,"share":0.0027709414995502},{"attr":"tool_result|mcp_call","tokens":10875,"share":0.0013978287065744641},{"attr":"tool_result|Edit","tokens":10282,"share":0.0013215428765453278},{"attr":"tool_use|Skill","tokens":3765,"share":0.00048398680326147377},{"attr":"tool_result|Skill","tokens":276,"share":0.00003541366853132735},{"attr":"tool_use|mcp_call","tokens":45,"share":0.000005761413707176397}],"byRequest":[{"index":1,"time":"19:42","ratio":0.209435,"inputTokens":41887,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.94,"originalCredits":0.94,"afterCompact":false},{"index":2,"time":"19:43","ratio":0.24136,"inputTokens":48272,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.397,"originalCredits":0.397,"afterCompact":false},{"index":3,"time":"19:43","ratio":0.291995,"inputTokens":58399,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.502,"originalCredits":0.502,"afterCompact":false},{"index":4,"time":"19:43","ratio":0.301535,"inputTokens":60307,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.39,"originalCredits":0.39,"afterCompact":false},{"index":5,"time":"19:43","ratio":0.307435,"inputTokens":61487,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.399,"originalCredits":0.399,"afterCompact":false},{"index":6,"time":"19:43","ratio":0.30973,"inputTokens":61946,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.392,"originalCredits":0.392,"afterCompact":false},{"index":7,"time":"19:44","ratio":0.317305,"inputTokens":63461,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.533,"originalCredits":0.533,"afterCompact":false},{"index":8,"time":"19:45","ratio":0.34473,"inputTokens":68946,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.632,"originalCredits":0.632,"afterCompact":false},{"index":9,"time":"19:45","ratio":0.36097,"inputTokens":72194,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.482,"originalCredits":0.482,"afterCompact":false},{"index":10,"time":"19:45","ratio":0.37089,"inputTokens":74178,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.572,"originalCredits":0.572,"afterCompact":false},{"index":11,"time":"19:45","ratio":0.38227,"inputTokens":76454,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.484,"originalCredits":0.484,"afterCompact":false},{"index":12,"time":"19:45","ratio":0.38403,"inputTokens":76806,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.453,"originalCredits":0.453,"afterCompact":false},{"index":13,"time":"19:46","ratio":0.38749,"inputTokens":77498,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.494,"originalCredits":0.494,"afterCompact":false},{"index":14,"time":"19:47","ratio":0.3913,"inputTokens":78260,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.767,"originalCredits":0.767,"afterCompact":false},{"index":15,"time":"19:48","ratio":0.415115,"inputTokens":83023,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.665,"originalCredits":0.665,"afterCompact":false},{"index":16,"time":"19:48","ratio":0.42437,"inputTokens":84874,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.678,"originalCredits":0.678,"afterCompact":false},{"index":17,"time":"19:49","ratio":0.43826,"inputTokens":87652,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.663,"originalCredits":0.663,"afterCompact":false},{"index":18,"time":"19:49","ratio":0.44715,"inputTokens":89430,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.563,"originalCredits":0.563,"afterCompact":false},{"index":19,"time":"19:49","ratio":0.44901,"inputTokens":89802,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.532,"originalCredits":0.532,"afterCompact":false},{"index":20,"time":"19:49","ratio":0.44995,"inputTokens":89990,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.534,"originalCredits":0.534,"afterCompact":false},{"index":21,"time":"19:49","ratio":0.451285,"inputTokens":90257,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.532,"originalCredits":0.532,"afterCompact":false},{"index":22,"time":"19:49","ratio":0.452275,"inputTokens":90455,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.544,"originalCredits":0.544,"afterCompact":false},{"index":23,"time":"19:49","ratio":0.45405,"inputTokens":90810,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.546,"originalCredits":0.546,"afterCompact":false},{"index":24,"time":"19:49","ratio":0.45805,"inputTokens":91610,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.551,"originalCredits":0.551,"afterCompact":false},{"index":25,"time":"19:50","ratio":0.45929,"inputTokens":91858,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.552,"originalCredits":0.552,"afterCompact":false},{"index":26,"time":"19:50","ratio":0.460915,"inputTokens":92183,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.547,"originalCredits":0.547,"afterCompact":false},{"index":27,"time":"19:50","ratio":0.46432,"inputTokens":92864,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.558,"originalCredits":0.558,"afterCompact":false},{"index":28,"time":"19:50","ratio":0.466665,"inputTokens":93333,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.569,"originalCredits":0.569,"afterCompact":false},{"index":29,"time":"19:51","ratio":0.471095,"inputTokens":94219,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.667,"originalCredits":0.667,"afterCompact":false},{"index":30,"time":"19:51","ratio":0.493135,"inputTokens":98627,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.707,"originalCredits":0.707,"afterCompact":false},{"index":31,"time":"20:08","ratio":0.51924,"inputTokens":103848,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.748,"originalCredits":0.748,"afterCompact":false},{"index":32,"time":"20:08","ratio":0.528395,"inputTokens":105679,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.72,"originalCredits":0.72,"afterCompact":false},{"index":33,"time":"20:08","ratio":0.542115,"inputTokens":108423,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.696,"originalCredits":0.696,"afterCompact":false},{"index":34,"time":"20:08","ratio":0.54485,"inputTokens":108970,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.647,"originalCredits":0.647,"afterCompact":false},{"index":35,"time":"20:09","ratio":0.54693,"inputTokens":109386,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.666,"originalCredits":0.666,"afterCompact":false},{"index":36,"time":"20:09","ratio":0.56312,"inputTokens":112624,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.744,"originalCredits":0.744,"afterCompact":false},{"index":37,"time":"20:09","ratio":0.590625,"inputTokens":118125,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.834,"originalCredits":0.834,"afterCompact":false},{"index":38,"time":"20:10","ratio":0.61124,"inputTokens":122248,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.797,"originalCredits":0.797,"afterCompact":false},{"index":39,"time":"20:10","ratio":0.61656,"inputTokens":123312,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.747,"originalCredits":0.747,"afterCompact":false},{"index":40,"time":"20:10","ratio":0.618325,"inputTokens":123665,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.722,"originalCredits":0.722,"afterCompact":false},{"index":41,"time":"20:10","ratio":0.63379,"inputTokens":126758,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.816,"originalCredits":0.816,"afterCompact":false},{"index":42,"time":"20:10","ratio":0.670225,"inputTokens":134045,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.943,"originalCredits":0.943,"afterCompact":false},{"index":43,"time":"20:11","ratio":0.68849,"inputTokens":137698,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.875,"originalCredits":0.875,"afterCompact":false},{"index":44,"time":"20:11","ratio":0.69129,"inputTokens":138258,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.862,"originalCredits":0.862,"afterCompact":false},{"index":45,"time":"20:11","ratio":0.696905,"inputTokens":139381,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.884,"originalCredits":0.884,"afterCompact":false},{"index":46,"time":"20:11","ratio":0.71072,"inputTokens":142144,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.877,"originalCredits":0.877,"afterCompact":false},{"index":47,"time":"20:12","ratio":0.712455,"inputTokens":142491,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.837,"originalCredits":0.837,"afterCompact":false},{"index":48,"time":"20:12","ratio":0.71354,"inputTokens":142708,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.837,"originalCredits":0.837,"afterCompact":false},{"index":49,"time":"20:12","ratio":0.714835,"inputTokens":142967,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.849,"originalCredits":0.849,"afterCompact":false},{"index":50,"time":"20:12","ratio":0.71753,"inputTokens":143506,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.862,"originalCredits":0.862,"afterCompact":false},{"index":51,"time":"20:12","ratio":0.724595,"inputTokens":144919,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.866,"originalCredits":0.866,"afterCompact":false},{"index":52,"time":"20:12","ratio":0.7265,"inputTokens":145300,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.913,"originalCredits":0.913,"afterCompact":false},{"index":53,"time":"20:13","ratio":0.73517,"inputTokens":147034,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.981,"originalCredits":0.981,"afterCompact":false},{"index":54,"time":"20:13","ratio":0.745765,"inputTokens":149153,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.933,"originalCredits":0.933,"afterCompact":false},{"index":55,"time":"20:13","ratio":0.76171,"inputTokens":152342,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.935,"originalCredits":0.935,"afterCompact":false},{"index":56,"time":"20:14","ratio":0.763355,"inputTokens":152671,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.914,"originalCredits":0.914,"afterCompact":false},{"index":57,"time":"20:14","ratio":0.76835,"inputTokens":153670,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.923,"originalCredits":0.923,"afterCompact":false},{"index":58,"time":"20:14","ratio":0.77424,"inputTokens":154848,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.943,"originalCredits":0.943,"afterCompact":false},{"index":59,"time":"20:14","ratio":0.77976,"inputTokens":155952,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.945,"originalCredits":0.945,"afterCompact":false},{"index":60,"time":"20:15","ratio":0.78329,"inputTokens":156658,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.973,"originalCredits":0.973,"afterCompact":false},{"index":61,"time":"20:15","ratio":0.78776,"inputTokens":157552,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.931,"originalCredits":0.931,"afterCompact":false},{"index":62,"time":"20:15","ratio":0.78911,"inputTokens":157822,"outputTokens":null,"usageSource":"transcript-ratio","credits":1.07,"originalCredits":1.07,"afterCompact":false},{"index":63,"time":"20:16","ratio":0.80258,"inputTokens":160516,"outputTokens":null,"usageSource":"transcript-ratio","credits":1.027,"originalCredits":1.027,"afterCompact":false},{"index":64,"time":"20:16","ratio":0.82505,"inputTokens":165010,"outputTokens":null,"usageSource":"transcript-ratio","credits":1.078,"originalCredits":1.078,"afterCompact":false},{"index":65,"time":"20:17","ratio":0.82987,"inputTokens":165974,"outputTokens":null,"usageSource":"transcript-ratio","credits":1.07,"originalCredits":1.07,"afterCompact":false},{"index":66,"time":"20:20","ratio":0.20937,"inputTokens":41874,"outputTokens":null,"usageSource":"transcript-ratio","credits":1.154,"originalCredits":1.154,"afterCompact":true},{"index":67,"time":"20:20","ratio":0.23443,"inputTokens":46886,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.36,"originalCredits":0.36,"afterCompact":false},{"index":68,"time":"20:20","ratio":0.23735,"inputTokens":47470,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.293,"originalCredits":0.293,"afterCompact":false},{"index":69,"time":"20:21","ratio":0.242475,"inputTokens":48495,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.316,"originalCredits":0.316,"afterCompact":false},{"index":70,"time":"20:21","ratio":0.247725,"inputTokens":49545,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.33,"originalCredits":0.33,"afterCompact":false},{"index":71,"time":"20:21","ratio":0.25667,"inputTokens":51334,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.403,"originalCredits":0.403,"afterCompact":false},{"index":72,"time":"20:21","ratio":0.267545,"inputTokens":53509,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.371,"originalCredits":0.371,"afterCompact":false},{"index":73,"time":"20:21","ratio":0.271275,"inputTokens":54255,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.343,"originalCredits":0.343,"afterCompact":false},{"index":74,"time":"20:22","ratio":0.274445,"inputTokens":54889,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.346,"originalCredits":0.346,"afterCompact":false},{"index":75,"time":"20:22","ratio":0.284235,"inputTokens":56847,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.423,"originalCredits":0.423,"afterCompact":false},{"index":76,"time":"20:23","ratio":0.291355,"inputTokens":58271,"outputTokens":null,"usageSource":"transcript-ratio","credits":0.563,"originalCredits":0.563,"afterCompact":false}],"identity":{"sumAttributed":7780114,"billedInputTokens":7780114,"absDiff":0,"ok":true},"pluginVersion":"2.7.4","selfCmd":"\"C:\\Users\\86181\\.qoder-cn\\plugins\\cache\\qoder-marketplace\\qoder-credits-inspector\\2.7.4\\bin\\credits-inspector.cmd\" cli","linkHealth":{"matched":0,"requests":76,"coverage":0,"usageSource":"transcript-ratio","breakdown":{"proxy":0,"transcriptTokens":0,"transcriptRatio":76},"logRecords":0,"lastRecordAt":null,"recentRequests":0,"proxyErrors":null,"clientAbort":null,"clientAbortMaxMs":null,"upstreamRejected":null,"aborted":null,"truncated":null,"noUsage":null,"slowestMs":null,"supersededFailure":null},"subagents":{"scanned":false,"dir":null,"probedPaths":["C:\\Users\\86181\\.qoder-cn\\projects\\D--xm-wz-rag-agent-platform\\852684c9-a7a3-4615-aa2e-d7ee75d47578\\subagents","C:\\Users\\86181\\.qoder-cn\\projects\\852684c9-a7a3-4615-aa2e-d7ee75d47578\\subagents"],"reason":"no-dir","count":0,"items":[],"totals":{"roundTrips":0,"billedInputTokens":0,"credits":0,"originalCredits":0},"combined":{"roundTrips":76,"billedInputTokens":7780114,"credits":52.213,"originalCredits":52.213}},"manual":null,"artifacts":{"report":"report.json","canvas":"图五是在qoder国际版当中给Claude安装了__852684c9.canvas.tsx"}} as unknown as Report;

function human(n: number): string {
  if (!isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}

function pct(x: number): string {
  return (x * 100).toFixed(1) + "%";
}

// —— 可用性口径：把 report.availability 翻成人话，并决定某个数字该显示值、「≈」还是「—」——
const AVAIL_LABEL: Record<string, string> = {
  measured: "实测",
  derived: "推导",
  fallback: "回退",
  manual: "手工",
  unavailable: "不可用",
};

const SOURCE_LABEL: Record<string, string> = {
  "desktop-rich": "桌面端富转录",
  "ide-lite": "IDE 端精简转录",
  unknown: "来源未知",
};

function availOf(av: Availability | undefined, key: keyof Availability, dflt: Avail = "measured"): Avail {
  return (av?.[key] as Avail | undefined) ?? dflt;
}

/** 段标题旁的性质标注：实测不标（默认就是实测），其余标出来。 */
function availTag(av: Availability | undefined, key: keyof Availability, dflt: Avail = "measured"): string {
  const v = availOf(av, key, dflt);
  return v === "measured" ? "" : `（${AVAIL_LABEL[v]}）`;
}

/** 不可用的量显示「—」而不是 0：IDE 端的 0 是「读不到」，不是「没发生」。 */
function orDash(
  v: number,
  av: Availability | undefined,
  key: keyof Availability,
  fmt: (n: number) => string = String
): string {
  return availOf(av, key) === "unavailable" ? "—" : fmt(v);
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "read":
      return "读取";
    case "write":
      return "写入";
    case "search":
      return "搜索";
    case "shell":
      return "命令";
    default:
      return "其他";
  }
}

function shortTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function SessionTokensReport() {
  if (!REPORT) {
    return (
      <ReportShell width="wide" ariaLabel="会话 token 消耗截析">
        <Stack gap="component">
          <H1>会话 token 消耗截析</H1>
          <Text tone="secondary">报告数据尚未注入。请在会话中触发一次 Stop 钩子，或运行 CLI 生成 report.json。</Text>
        </Stack>
      </ReportShell>
    );
  }

  const r = REPORT;
  const s = r.session;
  const c = r.context;
  const t = r.totals;
  const av = r.availability;
  const manual = r.manual ?? null;
  const sourceLabel = SOURCE_LABEL[r.source ?? "unknown"] ?? "来源未知";
  // 有没有 usage 决定整份报告是「真值/推导」还是「一律 —」。手工回填的 credits 不算有 usage，
  // 否则下面按 ratio 推导的图表会照画一堆 0。
  const hasUsage = availOf(av, "roundTrips") === "measured";
  const manualCredits = manual?.credits ?? null;

  // 报告里出现的命令一律用数据层注入的插件入口（Windows 上是自带启动器的绝对路径，免装 Node）。
  // 旧报告没有这个字段时回退原写法，不比改动前更差。
  const CLI = r.selfCmd || "node scripts/cli.mjs";

  // credits 覆盖范围：credits 与「计费输入总量」并排放在头部，读者一除就得到单价。
  // 混合会话里 credits 只来自转录路径的那几笔（实测某会话 413 笔里只有 1 笔带 credits），
  // 部分覆盖不说出来 = 把局部真值当全量展示。
  const cov = r.creditsCoverage ?? null;
  const covPartial = !!(cov && !cov.full && cov.roundTrips > 0);
  const covNote = covPartial ? ` · 仅覆盖 ${cov!.trips}/${cov!.roundTrips} 笔往返（占计费输入 ${pct(cov!.tokenShare)}）` : "";

  // 缓存命中：代理记录里一直带着 cachedTokens，此前采集了却从不呈现。
  const cachedMeasured = availOf(av, "cachedTokens") === "measured";
  const cachedText = cachedMeasured
    ? `输入 ${human(t.billedInputTokens)}，其中缓存命中 ${human(t.cachedTokens ?? 0)}（${pct(t.cachedShare ?? 0)}，${t.cachedTrips ?? 0} 笔往返带缓存）——供应商对重复叠加的前缀打折，故按 token 数的节省大于按计费的节省。`
    : "";

  // 代理告警只在「失败记录仍然成立」时才报：status.json 只写不清，陈旧失败会把用户推去改
  // 本来正确的 Base URL，越修越坏；而同一份报告里的 lastRecordAt / matched 是它在跑的硬证据。
  const proxyAlarm = r.proxy?.status && !r.proxy.statusSuperseded ? r.proxy.status : null;
  const proxyAlive = !proxyAlarm && (r.proxy?.logRecords ?? 0) > 0;

  // 官方 UI 一场会话扣费 = 主链 + 子代理，故有子代理时 headline 必须给 combined，否则比 UI 少一截
  const creditScope =
    r.subagents && r.subagents.count > 0
      ? {
          credits: r.subagents.combined.credits,
          note: `主链 ${t.credits} + 子代理 ${r.subagents.totals.credits} · 原始 ${r.subagents.combined.originalCredits}`,
        }
      : { credits: t.credits, note: `原始 ${t.originalCredits}（实测）` };

  const headline: MetricItem[] = [
    {
      label: "计费输入总量",
      value: hasUsage ? human(t.billedInputTokens) : "—",
      description: hasUsage
        ? availOf(av, "tokens") === "measured"
          ? `Σ prompt_tokens（实测真值）${covPartial ? ` · 覆盖全部 ${cov!.roundTrips} 笔往返` : ""}`
          : `Σ 上下文 × 往返${availTag(av, "tokens", "derived")}${covPartial ? ` · 覆盖全部 ${cov!.roundTrips} 笔往返` : ""}`
        : "转录无 usage",
    },
    {
      label: "当前上下文",
      value: hasUsage ? human(t.netContextTokens) : "—",
      description: hasUsage
        ? `峰值 ${pct(c.peakContextRatio)}${s.compactions ? "（压缩后起算）" : ""}`
        : "转录无 usage",
    },
    {
      label: "重发放大",
      value: hasUsage ? `${t.amplification}×` : "—",
      description: `往返 ${hasUsage ? `${s.roundTrips} 次` : "—"}`,
    },
    {
      label: "Credits",
      // 代理路径（自定义模型）token 是实测真值但 credits 无来源：hasUsage 为真也要显示「—」，
      // 否则 t.credits=0 会被读成「这次没花钱」。
      value:
        manualCredits != null
          ? `${manualCredits}`
          : hasUsage && availOf(av, "credits") !== "unavailable"
            ? `${creditScope.credits}`
            : "—",
      description:
        manualCredits != null
          ? `官方 UI 手工录入 · 本地 ${creditScope.credits}`
          : hasUsage && availOf(av, "credits") !== "unavailable"
            ? `${creditScope.note}${covNote}`
            : r.usageSource === "proxy" || r.usageSource === "transcript-tokens" || r.usageSource === "mixed"
              ? "自定义模型（BYOK）不经 Qoder 计费网关，无 credits 真值"
              : hasUsage
                ? "转录带 usage 但没有 credits 字段，本地无计费真值"
                : "本地不可用，见下方告警",
    },
  ];

  const pieData = r.byCategory.map((x) => ({ label: x.label, value: x.tokens }));

  // 系统提示词是报告里少数「用户能直接动」的一项：它每轮被完整重发，总量 = 每请求规模 × 往返数，
  // 而它的大小由装了多少插件与技能决定。占比小时不必啰嗦。
  const sysCat = r.byCategory.find((x) => x.key === "system");
  const sysNote =
    hasUsage && sysCat && sysCat.share >= 0.1
      ? ` 系统提示词占 ${pct(sysCat.share)}（${human(c.systemPromptTokens)}/请求 × ${s.roundTrips} 次往返 = ${human(sysCat.tokens)}）：它每轮都被完整重发，大小由你装了多少插件与技能决定，精简技能能直接压低这一项——本插件自己的技能描述也常驻在里面（约 170 token）。`
      : "";

  const tools = r.byTool.slice(0, 8);
  const toolCategories = tools.map((x) => x.tool);
  const toolSeries = [{ name: "重发 tokens", data: tools.map((x) => x.tokens) }];
  // 「单次」= 平均每次调用带来的重发 token。总量榜会埋掉次数少但每次极贵的工具：
  // 实测 Read 只 29 次却吃 335 万，单次是 Edit 的 2.6 倍。
  const toolRows = tools.map((x) => [
    x.tool,
    human(x.tokens),
    pct(x.share),
    String(x.calls),
    x.perCall == null ? "—" : human(x.perCall),
  ]);

  const files = r.byFile.slice(0, 20);
  const fileRows = files.map((f) => [
    f.label,
    kindLabel(f.kind),
    human(f.billed),
    pct(f.share),
    f.perRead == null ? "—" : human(f.perRead),
    String(f.trips),
    String(f.reads),
  ]);

  const byReq = r.byRequest ?? [];
  const reqLabels = byReq.map((x, i) => x.time || `#${x.index ?? i + 1}`);
  const reqInputs = byReq.map((x) => x.inputTokens);
  const reqCredits = byReq.map((x) => x.credits);
  // credits 只在覆盖全部往返时才画曲线：部分覆盖（BYOK 混合会话实测 413 笔里 1 笔有 credits）
  // 画出来是一地零，既读不出形状，还会暗示「其余往返没花钱」。
  const showCreditsChart = hasUsage && !covPartial && availOf(av, "credits") !== "unavailable";

  // 按类别下钻：类别小计行（accent/neutral）+ 其工具/文件明细行（default），用 rowTone 分组着色。
  const catDetail = r.byCategoryDetail ?? [];
  const detailRows: string[][] = [];
  const detailTones: ("accent" | "neutral" | "default")[] = [];
  for (const cc of catDetail) {
    const hasKids = cc.children.length > 0;
    detailRows.push([cc.label, "—", hasKids ? "小计" : "（整体，无工具/文件归属）", human(cc.tokens), pct(cc.share), "100%", "—"]);
    detailTones.push(hasKids ? "accent" : "neutral");
    for (const k of cc.children) {
      detailRows.push(["", k.tool || "—", k.label, human(k.tokens), pct(k.share), pct(k.catShare), String(k.trips)]);
      detailTones.push("default");
    }
  }

  // 子代理账：Agent 派发的子代理消耗不在主链里，单独一段呈现（无子代理则整段不渲染）。
  const sub = r.subagents;
  const subItems = sub?.items ?? [];
  const subRows: string[][] = [];
  const subTones: ("accent" | "default")[] = [];
  for (const a of subItems) {
    subRows.push([
      a.description || a.agentId,
      a.agentType || "—",
      String(a.roundTrips),
      human(a.billedInputTokens),
      pct(a.peakContextRatio),
      String(a.credits),
      String(a.originalCredits),
      a.error || "—",
    ]);
    subTones.push("default");
  }
  if (sub && subItems.length > 0) {
    subRows.push([
      "合计（主链 + 子代理）",
      "—",
      String(sub.combined.roundTrips),
      human(sub.combined.billedInputTokens),
      "—",
      String(sub.combined.credits),
      String(sub.combined.originalCredits),
      `主链 ${t.credits} / 子代理 ${sub.totals.credits}`,
    ]);
    subTones.push("accent");
  }

  // 压缩单笔成本：输入/摘要一律取数据层归一后的生效值（有代理实测就是实测，否则是客户端自估），
  // 并用「口径」列把两者分开——混着显示会让自估值被当成实测。
  const ccost = r.compactionCost;
  const ccItems = ccost?.items ?? [];
  const compactRows: string[][] = ccItems.map((e) => [
    `#${e.index}`,
    shortTime(e.at),
    e.trigger || "—",
    e.effectiveInputTokens == null ? "—" : human(e.effectiveInputTokens),
    e.effectiveOutputTokens == null ? "—" : human(e.effectiveOutputTokens),
    e.nextInputTokens == null ? "—" : human(e.nextInputTokens),
    e.savedTokens == null ? "—" : human(e.savedTokens),
    e.proxy && e.proxy.ms != null ? `${Math.round(e.proxy.ms / 1000)}s` : "—",
    e.proxy ? "实测" : "自估",
  ]);

  // IDE 端仅剩的真值：工具调用次数与文件读取次数（不依赖 usage，两种转录都写 tool_use 块）。
  const residueRows: string[][] = [];
  if (!hasUsage) {
    for (const x of r.byTool.filter((v) => v.calls > 0).sort((a, b) => b.calls - a.calls).slice(0, 15)) {
      residueRows.push([x.tool, "工具", String(x.calls), "—", "—"]);
    }
    for (const f of r.byFile.filter((v) => v.reads > 0).sort((a, b) => b.reads - a.reads).slice(0, 15)) {
      residueRows.push([f.label, kindLabel(f.kind), "—", String(f.reads), String(f.trips)]);
    }
  }

  // A1 三值：一次带 usage 的往返都没有时 0 <= max(2,0) 恒成立，会把「没数据」判成「校验通过」，
  // 故 breakdown.mjs 在 reqCount===0 时给 null；这里必须显示「不适用」而不是绿色通过。
  const identityText =
    r.identity.ok == null
      ? "恒等式 A1 不适用（本转录没有一次带 usage 的往返）。"
      : r.identity.ok
        ? `归因覆盖 ${pct(t.coverage)}${availTag(av, "categoryShare", "derived")}，恒等式 A1 通过（|Δ|=${r.identity.absDiff}）。`
        : `归因覆盖 ${pct(t.coverage)}，恒等式 A1 未通过（|Δ|=${r.identity.absDiff}）。`;
  // 窗口读不到时是静默回退的 200000，而所有 token 数字都乘它 —— 必须显式标 ≈ 与来源。
  const cwIsFallback = availOf(av, "contextWindow") === "fallback";
  const cwText = cwIsFallback ? `≈${human(c.contextWindow)}（回退值）` : human(c.contextWindow);
  // 当前占用头条：以最新上下文（currentContextTokens）为准；段内单调递增 ⇒ 旧版峰值与当前恒等，故合并为一条。
  const curCtx = c.currentContextTokens ?? c.peakContextTokens;
  const netAdv = c.netUserAdvice || c.peakUserAdvice || c.peakAdvice || null;
  const limitSrcLabel =
    c.userContextLimitSource === "manual" ? "手工"
    : c.userContextLimitSource === "config" ? "配置"
    : c.userContextLimitSource === "derived" ? "实测反推"
    : "默认";
  // 阈值来源非 manual/config/derived ⇒ 用的是内置兜底 200K，不是用户在 Qoder 设的真值，需显式提示如何改。
  const limitIsDefault = c.userContextLimitSource !== "manual" && c.userContextLimitSource !== "config" && c.userContextLimitSource !== "derived";
  // 上下文对比表：把旧版挤成一段小字的「界面显示 / 自动压缩实况 / 历史高点」拆成可扫读的行，无数据不占位。
  const ctxRows: string[][] = [];
  if (c.userContextLimit != null && Number.isFinite(c.contextWindow)) {
    ctxRows.push(
      c.contextWindow > c.userContextLimit
        ? ["Qoder 界面进度条", pct(c.netWindowRatio ?? c.peakContextRatio), `按模型物理窗口 ${cwText} 算，比你真实占比低约 ${(c.contextWindow / c.userContextLimit).toFixed(1)} 倍——界面显得偏空、有迷惑性，别信它`]
        : ["Qoder 界面进度条", pct(c.netWindowRatio ?? c.peakContextRatio), `按模型窗口 ${cwText} 算，与你实设上限一致，显示无偏差`],
    );
  }
  if (c.observedAutoCompactions != null && c.observedAutoCompactions > 0 && c.observedAutoTriggerTokens != null) {
    ctxRows.push(["自动压缩实况", `自动 ${c.observedAutoCompactions} 次`, `触发点在 ~${human(c.observedAutoTriggerTokens)}（窗口的 ${pct(c.autoTriggerRatio ?? 0)}）`]);
  } else if (s.compactions > 0) {
    ctxRows.push(["压缩实况", `手动 ${s.compactions} 次`, "本场未见自动压缩，均为你手动触发"]);
  }
  if (c.peakSessionNotable) {
    ctxRows.push(["压缩前历史高点", `${pct(c.peakSessionRatio ?? 0)}（${human(c.peakSessionTokens ?? 0)}）`, "本场曾达到的最高占用"]);
  }

  // 链路健康度：把 --request-log 的逐笔归因压成一行结论（明细属于排障，留在 CLI）。
  // 分两档：本会话确实走在代理链路上（proxy/mixed）才印「最近 N 笔」的失败统计与排障命令；
  // token 全来自转录的会话里，那些统计说的是别的会话，印成 warning + 命令是噪音，只留覆盖率与最近记录时间。
  // 纯官方模型用户从没配过代理，整行不渲染。
  const lhRaw = r.linkHealth ?? null;
  const lh = lhRaw && (r.proxy?.configured || lhRaw.matched > 0) ? lhRaw : null;
  const lhOnPath = !!lh && (lh.matched > 0 || lh.usageSource === "proxy" || lh.usageSource === "mixed");
  const lhErrors = lh ? lh.proxyErrors ?? 0 : 0;
  const lhBad = lhOnPath && lhErrors > 0;
  const lhTone: "info" | "warning" = lhBad ? "warning" : "info";
  // 三档拆分一行说清：代理实测 / 转录 input_tokens / 转录 ratio×window 各多少笔。
  // 旧报告（v3）无 breakdown 字段时退回到只报 matched。
  const lhBd = lh?.breakdown ?? null;
  const lhBdText = lhBd
    ? `拆分：代理 ${lhBd.proxy} 笔 · 转录 input_tokens ${lhBd.transcriptTokens} 笔 · 转录 ratio×窗口 ${lhBd.transcriptRatio} 笔`
    : "";
  const lhSrcNote = !lh
    ? ""
    : lh.usageSource === "proxy"
      ? "：全部为供应商实测"
      : lh.usageSource === "transcript-tokens"
        ? "：本会话 token 全来自转录 input_tokens（BYOK，代理未在链路上）"
        : lh.usageSource === "transcript-ratio"
          ? "：本会话 token 由 ratio×窗口推导（官方模型）"
          : lh.usageSource === "mixed"
            ? "：多源混合，以下拆分列为准"
            : lh.usageSource === "transcript"
              ? "：本会话 token 全部来自转录，代理不在链路上"
              : "";
  const lhText = !lh
    ? ""
    : [
        lh.requests > 0
          ? `代理覆盖 ${lh.matched}/${lh.requests} 笔往返（${pct(lh.coverage)}）${lhSrcNote}`
          : "本会话没有带 usage 的往返，代理无从覆盖",
        lhBdText,
        lh.lastRecordAt ? `代理最近记录 ${shortTime(lh.lastRecordAt)}` : proxyAlive ? "代理有记录但无时间戳" : "代理从未记到流量",
        lhOnPath && lh.recentRequests
          ? `最近 ${lh.recentRequests} 笔：代理失败 ${lh.proxyErrors} · 上游报错 ${lh.upstreamRejected} · 客户端提前断开 ${lh.aborted} · 成功但无 usage ${lh.noUsage}${
              lh.slowestMs != null ? ` · 最慢 ${Math.round(lh.slowestMs / 1000)}s` : ""
            }`
          : lhOnPath
            ? "请求诊断日志为空（运行中的代理是旧版，或还没记到）"
            : "",
        lhBad ? `有「代理失败」= 请求没出得去或代理自己抛了，跑 ${CLI} --request-log 看归因` : "",
        !lhOnPath && lhErrors > 0 ? `代理另有 ${lhErrors} 笔失败，属于走代理的那些会话` : "",
        lh.supersededFailure
          ? `${shortTime(lh.supersededFailure.at ?? null)} 那条「拉起失败（${lh.supersededFailure.error}）」已被之后的流量推翻，无需处理`
          : "",
      ]
        .filter(Boolean)
        .join("。") + "。";

  return (
    <ReportShell width="wide" ariaLabel="会话 token 消耗截析">
      <Stack gap="sectionCompact">
        <header>
          <Stack gap="component">
            <H1>会话 token 消耗截析</H1>
            <Text tone="secondary">
              {s.model || "未知模型"}
              {s.modelSource === "manual" ? "（手工录入）" : ""} · {sourceLabel} · 会话{" "}
              {String(s.id || "").slice(0, 8)}
              {s.title ? `「${s.title}」` : ""} · {shortTime(s.startedAt)} →{" "}
              {shortTime(s.endedAt)} · 压缩{" "}
              {availOf(av, "compactions") === "unavailable" ? "—" : `${s.compactions} 次`}
              {r.usageSource ? ` · usage 来源 ${
                r.usageSource === "proxy"
                  ? "代理实测"
                  : r.usageSource === "transcript-tokens"
                    ? "转录 input_tokens"
                    : r.usageSource === "transcript-ratio"
                      ? "转录 ratio×窗口"
                      : r.usageSource === "mixed"
                        ? "多源混合"
                        : "转录"
              }` : ""}
              {r.pluginVersion ? ` · v${r.pluginVersion}` : ""} · schema v{r.schemaVersion}
            </Text>
            <MetricsGrid variant="header" columns={4} items={headline} />
          </Stack>
        </header>

        {!hasUsage && r.source === "desktop-rich" && (
          <Callout tone="danger" title="本报告数值不可用：自定义模型（BYOK）不经 Qoder 计费网关">
            转录是桌面端富布局，但 assistant entry 里没有 message.usage——自定义模型（如千问
            tokenplan）的响应不经 Qoder 计费网关，credits / context_usage_ratio 无来源，提供商返回的
            usage 客户端也不落盘（已实测扫过 ~/.qoder-cn、~/.qoder、~/.qoder-cli 与 %APPDATA%\QoderCN）。
            本地补救（改一个配置文件即可，免装 Node、之后全自动）：编辑 {"`~/.qoder-credits-proxy/config.json`"}，
            把 {"`upstream`"} 填成你的供应商根地址（= Base URL 去掉结尾 /v1），再把自定义模型 Base URL 的 host:port
            换成 {`127.0.0.1:${r.proxy?.port ?? 49787}`}（路径保留），新开一个会话即自动拉起代理、按 message.id
            精确 join 出实测 token（credits 仍无真值）。装了 Node 也可用 {"`--setup-proxy`"} / {"`--check-proxy`"} 一步到位。
            手工回填通道同样可用：
            {"`.qoder-credits/overrides/<sessionId>.json`"}。
          </Callout>
        )}

        {!hasUsage && r.source !== "desktop-rich" && (
          <Callout tone="danger" title="本报告数值不可用：转录不含 message.usage">
            这是 {sourceLabel}（IDE 端客户端）。它的转录只写 session_meta / user / assistant / progress 四种 entry，
            message.usage 整个字段不存在，也不落到本地任何其它文件（已实测扫过 ~/.qoder-cn、~/.qoder、
            ~/.qoder-cli 与 %APPDATA%\QoderCN）。因此 Credits、token 与各类占比一律显示「—」而不是 0 ——
            0 会被误读成「这次没花钱」。真值只有官方 UI 有：把它填进{" "}
            {"`.qoder-credits/overrides/<sessionId>.json`"} 后重跑，上方会出现「官方 UI 真值」一段并与本地并列对账。
          </Callout>
        )}

        {manual && (
          <Callout tone="success" title="官方 UI 真值（手工录入，未覆盖任何本地数字）">
            Credits {manual.credits ?? "—"} · 原价 {manual.originalCredits ?? "—"}
            {manual.model ? ` · 模型 ${manual.model}` : ""}
            {manual.durationMin != null ? ` · 时长 ${manual.durationMin} min` : ""}
            {manual.startedAt ? ` · ${shortTime(manual.startedAt)}` : ""}
            {manual.localCoverage != null
              ? ` · 本地${manual.localScope === "combined" ? "合计（主链+子代理）" : "主链"} ${manual.localCredits ?? t.credits}，覆盖 ${pct(manual.localCoverage)}`
              : " · 本地无 usage，无法对账"}
            {manual.note ? `。备注：${manual.note}` : ""}
          </Callout>
        )}

        {sub && sub.count === 0 && sub.reason && sub.reason !== "no-dir" && (
          <Callout tone="warning" title={`子代理账未汇总（${sub.reason}）`}>
            探测过的候选目录：{(sub.probedPaths ?? []).join("  |  ") || "（无）"}
          </Callout>
        )}

        {proxyAlarm && (
          <Callout tone="warning" title={`代理自动启动失败（${proxyAlarm.error}）`}>
            {proxyAlarm.error === "EADDRINUSE"
              ? `端口 ${proxyAlarm.port ?? "—"} 被占用，自定义模型将无法对话。请换一个空闲端口重启代理：${CLI} --setup-proxy --port <新端口>，并把模型 Base URL 改成新端口。`
              : `代理未就绪（${proxyAlarm.error}），自定义模型可能无法对话。请运行 ${CLI} --check-proxy 查看链路状态。`}
          </Callout>
        )}

        {r.proxy?.dormant && !proxyAlarm && (
          <Callout tone="info" title="代理长期空闲">
            代理已配置但超过 14 天没有记录到流量（可能你已改回官方模型）。如不再使用自定义模型，可运行{" "}
            {CLI} --stop-proxy 停用代理；保留也不影响官方模型。
          </Callout>
        )}

        {cwIsFallback && (
          <Callout tone="warning" title="上下文窗口为回退值 200K（未从 runtime-config / usage 反推 / ManualTruth 拿到真值）">
            本会话所有以窗口为分母的占比与「峰值建议」都可能偏大，而绝对 token 数（已改以 S 真值为底）不受影响。
            建议在 {"`.qoder-credits/overrides/<sessionId>.json`"} 里手工填 {"`contextWindow`"}（如 qwen3-max=1000000），或等一笔带 input_tokens+ratio 的往返写入转录后自动反推生效。
          </Callout>
        )}

        {hasUsage && netAdv && c.userContextLimit != null && (
          <Stack gap="component">
            <Callout
              tone={netAdv.tone}
              title={`你真实的上下文占用 ${pct(c.netUserRatio ?? c.peakUserRatio ?? 0)}（${human(curCtx)} / 阈值 ${human(c.userContextLimit)}・${limitSrcLabel}）`}
            >
              {netAdv.text}
              {limitIsDefault && (
                <Text tone="secondary">
                  {` ⚙ 这里的 ${human(c.userContextLimit)} 是插件内置默认值，不是你在 Qoder「模型管理」里设的真实上限（插件读不到那个设置）。想按真实阈值算：在 ~/.qoder-credits-proxy/config.json 填 "userContextLimit": <你的上限>（对所有会话生效），或对本会话在 .qoder-credits/overrides/<会话id>.json 填同名字段，重跑报告即生效。`}
                </Text>
              )}
            </Callout>
            {ctxRows.length > 0 && (
              <Table
                headers={["对比口径", "数值", "说明"]}
                rows={ctxRows}
                density="compact"
              />
            )}
          </Stack>
        )}

        {c.thresholdNotEnforced && (
          <Callout tone="warning" title="⚠ 自动压缩不会在你设的阈值触发（本条最重要）">
            你的模型物理窗口是 {cwText}，Qoder 的自动压缩要等上下文涨到窗口 ~85%（≈{human(Math.round(c.contextWindow * 0.85))}）才触发；
            你在模型管理里设的 {human(c.userContextLimit)} 上限远在其下，永远不会触发自动压缩。
            请照上面「你真实的上下文占用」那条，到点自己手动压缩，别等它自动压。
          </Callout>
        )}

        {lh && (
          <Callout tone={lhTone} title="链路健康度">
            {lhText}
          </Callout>
        )}

        <Callout tone="info" title="度量口径">
          计费输入总量逐笔锁定真值（优先级：代理 promptTokens &gt; 转录 usage.input_tokens &gt; ratio{availTag(av, "contextRatio")} × {cwText}
          {cwIsFallback ? "，未拿到真窗口、全部 token 数字随之带 ≈" : ""}）；各类别/文件按块估算规模比例分摊
          {availTag(av, "categoryShare", "derived")}。{identityText}
          {cachedText ? ` ${cachedText}` : ""}
          {covPartial
            ? ` Credits 只来自 ${cov!.trips}/${cov!.roundTrips} 笔往返（占计费输入 ${pct(cov!.tokenShare)}），其余往返走代理实测、不经 Qoder 计费，故不要拿 Credits 去除以计费输入总量算单价。`
            : ""}
        </Callout>

        {byReq.length > 0 && (
          <ReportSection
            title="逐请求明细（每一次往返）"
            description={
              showCreditsChart
                ? "每个 round-trip 的真实输入规模与 credits；曲线骤降处为上下文压缩重置（顶部四项为会话累计，此处为每一次）"
                : `每个 round-trip 的真实输入规模；曲线骤降处为上下文压缩重置。credits 曲线未画：本会话只有 ${cov?.trips ?? 0}/${cov?.roundTrips ?? byReq.length} 笔往返带 credits（其余走代理实测、不经 Qoder 计费），画出来是一地零。`
            }
            meta={`${byReq.length} 次往返 · 压缩 ${orDash(s.compactions, av, "compactions")} 次`}
            divided
          >
            {showCreditsChart ? (
              <ChartComparisonGrid>
                <ChartContainer title="每次输入 tokens" ariaLabel="每次输入 tokens">
                  <LineChart
                    categories={reqLabels}
                    series={[{ name: "输入 tokens", data: reqInputs, tone: "info" }]}
                    height={220}
                    valueFormatter={human}
                    ariaLabel="每次请求输入 tokens"
                  />
                </ChartContainer>
                <ChartContainer title="每次 credits" ariaLabel="每次 credits">
                  <LineChart
                    categories={reqLabels}
                    series={[{ name: "credits", data: reqCredits, tone: "warning" }]}
                    height={220}
                    ariaLabel="每次请求 credits"
                  />
                </ChartContainer>
              </ChartComparisonGrid>
            ) : (
              <ChartContainer title="每次输入 tokens" ariaLabel="每次输入 tokens">
                <LineChart
                  categories={reqLabels}
                  series={[{ name: "输入 tokens", data: reqInputs, tone: "info" }]}
                  height={220}
                  valueFormatter={human}
                  ariaLabel="每次请求输入 tokens"
                />
              </ChartContainer>
            )}
          </ReportSection>
        )}

        {hasUsage && ccItems.length > 0 && (
          <ReportSection
            title="压缩单笔成本（会话里最贵的那几笔调用）"
            description="每次压缩本身就是一笔普通模型调用：整份上下文当 prompt 进去、摘要当 completion 出来。此前报告只显示「压缩 N 次」，把单笔最贵的开销藏成了一个计数。「省下」= 压缩前规模 − 压缩后首轮实测输入（地板）。口径列：实测=能在代理日志里唯一对上的供应商真值；自估=客户端在压缩边界里写的前后规模。"
            meta={`${ccItems.length} 次 · 输入累计 ${human(ccost?.totals.preTokens ?? 0)} · 摘要累计 ${human(ccost?.totals.postTokens ?? 0)} · 累计省下 ${human(ccost?.totals.savedTokens ?? 0)} · 其中 ${ccost?.totals.measured ?? 0} 笔为供应商实测`}
            divided
          >
            <Table
              headers={["第几次", "时刻", "触发", "输入", "摘要输出", "压缩后首轮", "省下", "耗时", "口径"]}
              rows={compactRows}
              density="compact"
              stickyHeader
            />
          </ReportSection>
        )}

        {sub && subItems.length > 0 && (
          <ReportSection
            title="子代理账（Agent 派发）"
            description="子代理的每次往返只写进它自己的独立转录，不计入上方主链任何数字；官方 UI 的一场会话扣费 = 主链 + 各子代理。"
            meta={`${subItems.length} 个子代理 · 主链 ${t.credits} + 子代理 ${sub.totals.credits} = 合计 ${sub.combined.credits} Credits`}
            divided
          >
            <Table
              headers={["子代理", "类型", "往返", "计费输入", "峰值占比", "Credits", "原价", "备注"]}
              rows={subRows}
              rowTone={subTones}
              density="compact"
              stickyHeader
            />
          </ReportSection>
        )}

        {hasUsage && r.byCategory.length > 0 && (
          <ReportSection
            title="按类别占比"
            description={`会话计费输入 token 在各来源间的分布（完整划分，占比之和 = 100%）${sysNote}`}
            meta={human(t.billedInputTokens) + ` tokens${availTag(av, "categoryShare", "derived")}`}
            divided
          >
            <ChartContainer ariaLabel="按类别占比">
              <PieChart donut data={pieData} centerLabel="计费输入" valueFormatter={human} />
            </ChartContainer>
          </ReportSection>
        )}

        {hasUsage && catDetail.length > 0 && (
          <ReportSection
            title="按类别下钻（工具 / 文件路径）"
            description="每个类别的消耗再拆到工具与具体文件/路径：工具返回、工具调用可精确到路径，其余类别为整体（无文件归属）。数值均为重发计费 token。"
            meta={`占总额=占计费输入总量 · 占本类=占该类别 · 程数=存活往返累计${availTag(av, "fileShare", "derived")}`}
            divided
          >
            <Table
              headers={["类别", "工具", "文件 / 路径", "重发 tokens", "占总额", "占本类", "程数"]}
              rows={detailRows}
              rowTone={detailTones}
              density="compact"
              stickyHeader
            />
          </ReportSection>
        )}

        {hasUsage && tools.length > 0 && (
          <ReportSection
            title="按工具占比"
            description="各工具相关内容（调用参数 + 返回）重发累计的计费 token 占比（仅工具相关块，非完整划分，占比之和 < 100%）。「单次」= 平均每次调用带来的重发 token：总量榜会把「次数少但每次极贵」的工具埋掉，这一列专门把它捞出来。"
            meta={`token 占比${availTag(av, "toolShare", "derived")} · 调用次数为实测`}
            divided
          >
            <Stack gap="component">
              <ChartContainer ariaLabel="按工具占比">
                <BarChart horizontal categories={toolCategories} series={toolSeries} valueFormatter={human} ariaLabel="按工具占比" />
              </ChartContainer>
              <Table
                headers={["工具", "重发 tokens", "占比", "调用", "单次"]}
                rows={toolRows}
                density="compact"
                stickyHeader
              />
            </Stack>
          </ReportSection>
        )}

        {hasUsage && fileRows.length > 0 && (
          <ReportSection
            title="按文件占比"
            description="精确到路径/文件名：内容随上下文被重复发送累计的计费 token 占比（Top 20，仅可归因文件的块）。「单次读取」= 这个文件平均每次被读取最终烧掉多少（含此后每一程的重发）——读一次就烧掉十几万的文件，在按总量排序的榜上毫不起眼。"
            meta={`程数=存活往返累计 · 读取=返回次数（实测）${availTag(av, "fileShare", "derived")}`}
            divided
          >
            <Table
              headers={["文件", "种类", "重发 tokens", "占比", "单次读取", "程数", "读取"]}
              rows={fileRows}
              density="compact"
              stickyHeader
            />
          </ReportSection>
        )}

        {!hasUsage && residueRows.length > 0 && (
          <ReportSection
            title="工具调用与文件读取（计数为实测）"
            description="占比与 token 一律不可用，但 tool_use 块两种转录都写，所以「谁被调了几次、谁被读了几次」仍是真值 —— IDE 端不是一无所有。"
            meta={`${t.toolCalls ?? 0} 次工具调用${availTag(av, "toolCalls")} · ${t.fileReads ?? 0} 次文件读取${availTag(av, "fileReads")} · ${s.turns} 轮对话`}
            divided
          >
            <Table
              headers={["工具 / 文件", "种类", "调用", "读取", "程数"]}
              rows={residueRows}
              density="compact"
              stickyHeader
            />
          </ReportSection>
        )}
      </Stack>
    </ReportShell>
  );
}
