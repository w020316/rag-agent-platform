"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "../../components/Sidebar";
import {
  loadStoredLanguage,
  loadStoredTheme,
  resolveDark,
  useWorkspaceStore,
} from "../../stores/useWorkspaceStore";
import { api } from "../../lib/api";
import { translateText } from "../../lib/i18n-text";
import { AutoTranslate } from "../../components/AutoTranslate";
import { RateLimitBanner } from "../../components/RateLimitBanner";

const CHANGELOG_VERSION = "v2.10.0";
const CHANGELOG_USER_ITEMS = [
  "账号与密钥更安全：API Key 仅开放知识库读取、检索与问答权限，注销账号需验证密码与用户名。",
  "只读成员（VIEWER）：可正常提问、对自己消息点赞点踩并管理本人会话（重命名/置顶/文件夹/标签/删除），但不能修改知识库/文档、分享链接、团队成员、共享评估、工具配置或 API Key。",
  "数据与评测更可信：删除知识库自动解除关联，评测统一 Precision@K / MRR 口径，检索结果可一键选块生成回归用例。",
  "界面与隐私更清爽：修复手机聊天顶栏裁切与底部导航遮挡，分享过期一眼可见，链路记录支持单条删除。",
];
const CHANGELOG_ITEMS = [
  {
    version: "v2.10.0",
    date: "2026-12-26",
    notes: [
      "分享与时效：修复限时分享因时区误判为「已过期」及清理误关有效链接的问题；清理确认框逐条列出会话标题与准确到期时间；支持自定义 1–8760 小时有效期。",
      "问答体验：新建会话首条消息后侧栏与页头即时同步，不再回退欢迎页；支持真正下载 PDF 文件（Markdown 渲染、页眉页脚与页码、可选水印/模板）；「查看原文」打开完整原文档并定位高亮引用分块、支持带凭证下载。",
      "检索与评测：短编号/型号（如 P3、P5）按完整词边界精确召回；批次对比 Precision 差值按百分比正确显示（+20.0%）；新增批次趋势折线图与对比报告导出。",
      "MCP 工具：支持 tools/list 自动发现、多工具批量导入、inputSchema 与试运行示例、Streamable HTTP / SSE 传输及受限 stdio；敏感请求头掩码回显；保存超时自动核对服务端状态。",
      "账号与团队：修改密码后其他设备会话立即失效且禁止新旧密码相同；API Key 支持改名/权限/有效期/月度配额与调用统计；团队成员展示部门/备注并支持筛选、档案编辑与邀请历史；管理台支持新建用户、批量导入与用户详情。",
      "界面与开放能力：英文模式补齐关键文案、单复数与标点，落地页支持中英切换；版本公告改为内联横幅不再遮挡输入区；帮助页新增完整开放 API 文档（Scope 映射、SSE 协议、限流/分页、OpenAPI/Postman 与只读试调）。",
    ],
  },
  {
    version: "v2.8.0",
    date: "2026-12-18",
    notes: [
      "AI 通道与容错：支持配置多个 OpenAI 兼容备用模型通道（可在服务端配置多个兼容 OpenAI 协议的备用模型服务），上游 429/5xx/超时自动冷却并切换下一个通道，流式在首个 token 前无感切换；文档入库重试优先遵循 Retry-After，失败原因写入文档记录并展示",
      "引用准确性：默认相关性阈值提升至 0.50，未命中时不再附带低相关引用；限流/5xx 提示改为「自动退避重试并切换备用通道」，不再承诺固定恢复时长",
      "问答与知识库状态一致：知识库列表加载失败给出错误提示与重试并禁止发送，不再显示为「还没有知识库」；欢迎文案与快捷问题随是否已选知识库动态切换",
      "只读成员（VIEWER）：可正常提问、对自己消息点赞点踩并管理本人会话（重命名/置顶/文件夹/标签/删除），但不能修改知识库/文档、分享链接、团队成员、共享评估、工具配置或 API Key。；跨租户或不存在资源统一返回 404",
      "停止与保存：首个 token 前停止不写入空内容或残余字符；上游报错不保存半截回答、不覆盖原回答；用户主动停止仍保留已生成内容",
      "安全：用户名白名单校验（前后端一致）；知识库/审计/用户/用量/评估的 CSV 导出统一防公式注入；分享设置弹窗回填当前到期时间与密码状态且仅提交改动字段；初始管理员不再使用弱默认口令（由部署管理员指定或随机生成）",
      "体验与可访问性：我的操作日志动作与详情分列展示；注册页邀请码改为中性提示（提交后校验）；帮助页代码高亮对比度、调试页批次对比下拉可访问名称、知识库卡片交互结构、新建知识库弹窗焦点管理；调试页新增「模型通道状态」面板",
    ],
  },
  {
    version: "v2.7.0",
    date: "2026-12-17",
    notes: [
      "多轮追问改写：短追问与指代型问题（如「那它的保修呢」）会自动拼接上一轮问题再检索与重排，回答更准确",
      "账号与安全：个人中心清空邮箱后立即生效不再回填；忘记密码改为异步发信，响应耗时不再随账号是否存在而变化，降低账号枚举风险；重置密码页加载时先校验链接是否有效/过期/已使用",
      "管理台与团队：删除/批量删除用户后同步刷新租户视图；团队成员邀请表单不再被浏览器原生校验拦截，邮箱错误即时给出内联提示；注册页说明未填邀请码将创建个人租户",
      "知识库：新建知识库每次回到默认分块参数 500/80；批量移动不再默认选中第一个目标知识库并在移动后刷新列表计数；切换知识库时清空旧统计避免闪现；重建索引排队时不再残留旧的分块进度；知识库重命名失败保留编辑态并内联报错",
      "问答与分享：删除/重命名对话成功给出提示；引用原文抽屉标题展示文档文件名；分享页支持点击引用角标与参考来源预览原文；达标引用过滤依据补充英文翻译",
      "体验与国际化：API Key 吊销/删除后立即收起明文区；调试页 Token 用量补充「未上报」说明；全站术语统一为「分块 / 分段」并补齐英文翻译（重置校验、注册说明、分享引用、帮助/法律/落地页等）",
    ],
  },
  {
    version: "v2.6.0",
    date: "2026-12-16",
    notes: [
      "权限与安全：新增只读成员（Viewer）模式——只读成员可正常提问、检索与管理本人会话，知识库/工具/团队共享设置等写操作受保护；MCP 工具调用超时仅允许 1000–60000 毫秒并返回明确校验错误",
      "限流与健康检查：API 限流实际生效并返回 X-RateLimit-* 响应头与 429 Retry-After 提示；/actuator/health 允许匿名探活，邮件/Redis 健康检查不再误报 503",
      "登录与账号：新增独立 /register 注册页与团队邀请码自动识别；登录过期/跳转登录页给出明确提示与返回路径；登录页大写锁定提示；忘记密码首次冷启动自动重试，邮件服务不可用时返回降级说明且不长时间等待；登录会话列表与退出范围统一为最近 30 天",
      "个人中心：退出登录不再卡死（6 秒超时保护）；登录设备说明与时间字段本地化；租户/全局/团队角色分开展示",
      "团队与邀请：修复损坏头像；邀请前实时探测邮件服务可用性并提示走链接邀请；成员重置密码与自定义密码规则统一为 6 位字母+数字；支持刷新邀请码列表",
      "管理控制台：用户批量操作改为逐条记录审计并生成可读汇总；重置用户密码支持自定义或自动生成临时密码，结果弹窗可复制；支持按筛选导出用户 CSV；审计动作/目标类型/详情中文化，CSV 导出表头本地化；健康状态自动刷新；表格加载骨架与移动端横向滚动提示；用户/趋势/审计异步竞态修复；支持单行删除用户",
      "知识库与调试：批量移动缺少目标时给出明确提示；排队状态显示「等待解析」；卡片操作按钮常显；评估编辑/Trace/批次详情统一支持 Esc 关闭；批量回归后保留原知识库选择；导出 JSON/CSV 使用本地时区并标注",
      "问答与分享：只读成员可正常提问与管理本人会话，反馈/分享/共享资源修改给出权限说明；PDF 打印弹窗被拦截时自动降级下载 HTML；工具数量统计包含内置能力；停止重新生成保留原回答；分享页隐私提示与元信息分句展示",
      "主题与国际化：帮助中心与法律页全面中英双语，FAQ 支持搜索与有用/无用反馈；全站补齐英文词条与动态文案模式；帮助/法律/分享页同步 html.dark；修复侧栏在移动端打开后错位及桌面端首次渲染闪烁；主题切换按钮标签随语言变化",
    ],
  },
  {
    version: "v2.5.0",
    date: "2026-12-15",
    notes: [
      "问答：生成中点击停止不再覆盖答案或截断内容、历史记录完整落库；无知识库时走通用问答并明确提示；会话切换知识库服务端持久化；重新生成超时 90 秒可重试并显示等待时长",
      "知识库：首屏骨架屏与加载态；大文件分片上传显示已用时间/速率/剩余时间/重试并可取消；删除知识库超时控制与错误提示；新增中文校验（空名称/路径字符/扩展名）与 Markdown 原文预览；下载原文档真实触发文件保存",
      "会话侧栏：文件夹重命名支持回车提交、悬浮操作与计数刷新；会话标签超 16 字前端拦截；会话头部保留知识库上下文",
      "分享与导出：分享列表加载态/失败重试/防重复生成；Markdown/JSON 导出立即下载；PDF 打印给出明确操作引导",
      "检索调试：评估用例支持编辑复核标注并重算指标；删除评估/批次二次确认；批次回归明确 Top-K 与无知识库校验；Trace 详情展示会话标题/知识库名/文件名并隐藏原始 JSON；修复零差值显示与 Token 统计",
      "MCP 工具：试运行遵循端点超时并展示等待上限；删除后清理试运行面板；注册/保存/注销统一成功反馈；按 Schema 描述、枚举、默认值生成示例参数",
      "管理控制台：支持删除废弃租户并清理其全量数据；配置阈值/限流超范围不再静默截断；统计范围切换加载态；角色中文展示；禁止当前账号自行降级/禁用/删除并给出规则说明；分页切换保留旧数据加载态；导出明确成功提示",
      "个人中心：语言切换当前页立即生效；英文模式补齐设置/知识库/帮助等页面残留文案；昵称/邮箱校验；退出其他设备、注销单设备、清理历史命令行会话均支持确认与忙碌态；设备列表分组筛选与分页",
      "团队协作：团队概况与管理入口常显；所有者邮箱缺失给出补充指引；支持转让所有权与退出团队（含确认/忙碌态/限制说明）",
      "登录与找回：忘记密码防账号枚举统一文案；登录/找回显示等待进度且不误报冷启动；字段校验不再重复提示；帮助页代码复制带成功/失败反馈；主题同步 html.dark；菜单补充 ARIA 角色",
    ],
  },
  {
    version: "v2.4.0",
    date: "2026-12-15",
    notes: [
      "问答：重新生成不再追加重复用户消息；停止生成后可一键重试；内部提示词与身份设定标记不再泄露到回答正文",
      "检索与评测：文档重建/覆盖/重新索引会保留分块 ID，历史评测期望分块不再失效；批次对比展示基线/对比方向与逐题升降明细，并提示已失效的期望分块",
      "团队成员：支持重置成员密码、邀请邮箱持久保存与失败原因提示；移除成员后人数与列表即时同步；成员仅展示昵称/头像",
      "登录与找回：注册可选填邮箱；忘记密码说明与团队重置路径闭环；登录后跳回原访问页面；新增 /register 直达注册",
      "知识库：移动端文档行不再挤压操作按钮；分块编辑/移动弹窗支持 Esc 与遮罩关闭；分片上传显示百分比、速率、剩余时间与重试状态，取消时清理服务端会话",
      "检索调试：Trace 支持点击查看命中分块的文件名/分片序号/失效状态与重排得分；批次可查看逐题明细",
      "全站：英文切换改为整段精确匹配，不再出现子串误替换；邀请与个人资料同步到侧边栏头像/昵称",
      "MCP 工具：GET 参数按 UTF-8 编码并拼接查询串；失败返回 HTTP 状态与上游响应摘要；工具注册页补充 JSON-RPC / GET 调用约定说明",
      "分享与安全：分享密码改用 POST 访问；撤销分享增加二次确认；分享页工具调用默认折叠并截断长内容",
      "帮助与首页文案对齐向量 + 全文混合检索、上传大小限制与密码找回路径；未登录访问统一跳转并保留返回路径；API 401/403 返回 JSON 错误体；健康检查异常返回 503",
    ],
  },
  {
    version: "v2.3.0",
    date: "2026-12-10",
    notes: [
      "会话会记住所选知识库：刷新或重新打开历史会话后，顶部选择器与实际检索口径保持一致，追问不再查错库",
      "知识库创建、上传、删除文档后，列表与统计数字立即刷新，无需手动刷新页面",
      "语言切换即时生效：切回中文不再需要刷新，英文模式补充了界面语言、登录时间等残留文案",
      "分享密码、分块参数、API Key 与文件夹名称增加输入校验与明确提示，不再静默失败",
      "引用角标更易区分，引用原文支持 Markdown 渲染；分片预览增加加载骨架与正确的分片序号",
      "批量重建索引后立即显示排队状态；大文件分片上传支持「取消上传」",
      "批量回归评测中，期望分块留空的题目按「--」计入，不再拉低平均 Precision",
      "团队页补充成员搜索空状态与邀请生成后的复制引导；API Key 支持删除已吊销记录",
      "登录设备默认折叠并显示可读设备名；管理台统计与趋势图增加加载骨架与 Y 轴刻度",
      "公开页面与分享页的联系方式支持通过环境变量配置产品支持邮箱；未配置时统一展示 GitHub Issues 支持渠道（不展示个人邮箱）",
    ],
  },
  {
    version: "v2.1.0",
    date: "2026-12-10",
    notes: [
      "问答：TopK 新增 Top-3 / Top-5 档位；新增「高级」参数区，可按需调整本次提问的相关性阈值",
      "个人中心：修改密码新增逐项行内校验（原密码 / 新密码规则 / 两次确认一致），不再静默无响应",
      "知识库：创建时名称为空立即提示并红框标注",
      "团队：邀请成员新增「使用步骤」说明；成员未填写邮箱时悬停给出补充指引",
      "登录：密码规则提示统一，明确注册账号为 6 位以上字母+数字",
      "帮助：新增 MCP 工具注册流程与检索参数调整说明",
    ],
  },
  {
    version: "v1.9.0",
    date: "2026-12-10",
    notes: [
      "知识库：支持原文档预览/下载、同名文档覆盖更新（版本号递增）、批量移动/重建/导出 CSV",
      "大文件上传升级：超过 10MB 自动分片续传，单文件最大 100MB，中断后可继续",
      "问答：总结类问题支持全库/文档概览；新增「仅展示达标引用」与服务端阈值展示",
      "会话：支持文件夹、标签、消息内容级搜索；新增 Ctrl/⌘+K、Ctrl/⌘+J 等快捷键",
      "分享：支持有效期、访问密码、访问次数统计与统一管理；分享页展示工具调用",
      "团队：成员用量与最后活跃、搜索分页、邀请备注/部门与邮件邀请",
      "评测：新增批量回归评测、批次间效果对比与趋势图",
      "管理台：租户视图、批量用户治理、审计日志筛选/导出、系统健康与运行时阈值配置",
      "个人中心：昵称/头像、登录设备管理、个人操作日志与自助找回密码",
      "导航与登录界面支持中英文切换；错误提示附带请求 ID 便于排障",
    ],
  },
  {
    version: "v1.8.0",
    date: "2026-12-10",
    notes: [
      "修复退出登录后仍停留在已登录工作台的问题，登出后立即回到登录页",
      "上传空文件、超过 10MB 或格式不支持时给出明确提示，不再静默失败",
      "历史会话已失效时自动重置为新会话，首次提问不再报错",
      "修改密码、知识库重命名等表单补充行内校验、保存与取消按钮",
      "检索调试、评估历史与分享页的时间统一显示为本地时区",
      "版本公告改为可关闭的浮动卡片，不再遮挡页面操作；同一版本只提醒一次",
    ],
  },
  {
    version: "v1.7.0",
    date: "2026-12-10",
    notes: [
      "新增团队成员页：邀请链接加入团队、成员角色（所有者/管理员/成员/只读）与移出成员",
      "管理控制台支持禁用/启用、删除用户、调整全局角色，并新增操作审计日志",
      "管理控制台新用量趋势图（近 7/30 天）与 CSV 导出",
      "知识库文档支持按状态筛选、名称搜索、批量删除，向量化展示真实进度与预计剩余",
      "对话支持导出 PDF（打印视图）与生成只读分享链接",
      "帮助页新增开放 API 接入示例（cURL / Python）与错误码对照表",
    ],
  },
  {
    version: "v1.6.0",
    date: "2026-12-10",
    notes: [
      "时间工具改为按北京时间返回，并在回答中标注时区",
      "知识库名称增加唯一校验：创建同名知识库会直接提示，不再生成重复库",
      "检索调试支持调整相关性阈值与向量/词法权重，并标注低于阈值的未命中分块",
      "MCP 工具支持直接编辑与启用/禁用，禁用后 Agent 不再调用",
      "API Key 创建后支持一键复制与下载，列表补充创建时间与权限范围",
      "管理控制台支持用户搜索、角色筛选与分页；重置密码增加二次确认；用量统计支持近 7 天/30 天范围",
      "新增公开产品首页；代码块支持语法高亮与块级复制；未检索到资料时不再使用「根据参考资料」措辞",
    ],
  },
  {
    version: "v1.5.0",
    date: "2026-12-08",
    notes: [
      "修复：上游模型服务繁忙时回答失败的问题，界面统一显示友好提示并自动重试",
      "修复：点击「重试/重新生成」不再向会话追加重复的用户消息",
      "检索与聊天支持取消与进度：大文档向量化实时显示已完成分片数，可随时取消",
      "输入框升级为多行文本框，Shift+Enter 真正支持换行",
      "新增后端唤醒横幅：免费实例冷启动时全局提示，不再疑似「点击无响应」",
      "帮助文档页开放免登录访问；登录页/404 页链接闭环修复",
      "上传前前置校验文件类型（拖拽同样生效）；MCP 试运行结果支持完整查看",
      "助手身份品牌化为 NexusRAG 助手，不再暴露上游模型信息",
    ],
  },
  {
    version: "v1.4.0",
    date: "2026-12-08",
    notes: [
      "回答正文全面支持 Markdown 渲染（标题/表格/代码块/列表），引用角标可点击溯源",
      "MCP 工具注册中心按租户隔离，支持自定义请求头（鉴权）、超时与一键试运行",
      "知识库支持分块参数配置、批量上传、文档重命名与失败重建索引",
      "新增个人中心（改密码/邮箱/注销账号）、开放 API Key 管理与管理员控制台",
      "对话支持搜索、置顶、清空全部与多轮上下文开关；主题支持跟随系统并持久化",
    ],
  },
  {
    version: "v1.3.0",
    date: "2026-12-08",
    notes: [
      "修复：新建会话后首次提问回答不渲染的问题",
      "引用溯源升级：回答正文 [n] 角标可点击查看原文，参考来源显示文件名与相关性分数",
      "回答失败时给出明确错误提示与一键重试；流式输出新增打字光标",
      "检索新增相关性阈值：未命中知识库时不再返回无关引用",
    ],
  },
  {
    version: "v1.2.0",
    date: "2026-12-06",
    notes: [
      "新增 RAG 检索评估面板（/debug 支持相关/不相关标注与 Precision@K、MRR 计算）",
      "新增文档分块侧滑预览与一键导出对话（Markdown / JSON）",
      "新增全局错误 Toast、SSE 已停止生成标签与冷启动进度条",
    ],
  },
];

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const {
    username,
    themeMode,
    darkMode,
    language,
    tenantRole,
    setThemeMode,
    setUsername,
    setProfileDisplay,
    setRole,
    setTenantRole,
    setLanguage,
    showToast,
    loadKnowledgeBases,
    loadConversations,
    logout,
    toast,
    clearToast,
  } = useWorkspaceStore();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [restoringSession, setRestoringSession] = useState(false);
  // 全局「后端唤醒中」横幅（严重 #5）：请求超过 8 秒未返回时显示（api.ts 派发慢请求事件）
  const [slowNetwork, setSlowNetwork] = useState(false);

  useEffect(() => {
    const onSlow = () => setSlowNetwork(true);
    const onSlowDone = () => setSlowNetwork(false);
    window.addEventListener("nexusrag:slow-network", onSlow);
    window.addEventListener("nexusrag:slow-network-done", onSlowDone);
    return () => {
      window.removeEventListener("nexusrag:slow-network", onSlow);
      window.removeEventListener("nexusrag:slow-network-done", onSlowDone);
    };
  }, []);

  // 主题初始化（B-6 / M-13）：localStorage 持久化 + system 跟随系统并监听变化
  useEffect(() => {
    const stored = loadStoredTheme();
    setThemeMode(stored);
    if (stored === "system") {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const onChange = () => {
        // 直接同步 darkMode，避免整页重置 themeMode
        useWorkspaceStore.setState({ darkMode: media.matches });
      };
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
  }, [setThemeMode]);

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  // 同步到 <html> 的 class，供全局 CSS 变量使用
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  }, [language]);

  useEffect(() => {
    const savedUser = localStorage.getItem("nexusrag_user");
    const hasToken = localStorage.getItem("nexusrag_token");
    const buildLoginUrl = (expired: boolean) => {
      const back = `${window.location.pathname}${window.location.search}`;
      const params = new URLSearchParams();
      if (back && back !== "/") params.set("redirect", back);
      if (expired) params.set("expired", "1");
      const qs = params.toString();
      return `/login${qs ? `?${qs}` : ""}`;
    };
    // cookie 模式下没有本地 token，也视为已登录（由后端 Cookie 通道鉴权）
    if (savedUser && (hasToken || localStorage.getItem("nexusrag_auth_mode") === "cookie")) {
      setUsername(savedUser);
      setRestoringSession(true);
      // 拉取角色（管理员控制台入口用）并校验登录态
      api
        .me()
        .then((profile) => {
          if (profile.username) setUsername(profile.username);
          setRole(profile.role);
          setTenantRole(profile.tenantRole ?? null);
          setProfileDisplay({ nickname: profile.nickname, avatar: profile.avatar });
        })
        .catch(() => {
          // me 失败（401）时 request() 会派发 unauthorized 事件统一处理；兜底标记登录已过期
          router.replace(buildLoginUrl(true));
        })
        .finally(() => setRestoringSession(false));
      loadKnowledgeBases();
      loadConversations();
      // 恢复上次会话（B-2：刷新后自动回到上次对话）
      const lastConv = localStorage.getItem("nexusrag_last_conversation");
      if (lastConv) {
        useWorkspaceStore.setState({ activeConversationId: Number(lastConv) });
      }
    } else if (savedUser && !hasToken) {
      // cookie 模式登录态未知：先放行，由 me() 探测；失败会跳登录
      setUsername(savedUser);
      setRestoringSession(true);
      api
        .me()
        .then((profile) => {
          if (profile.username) setUsername(profile.username);
          setRole(profile.role);
          setTenantRole(profile.tenantRole ?? null);
          setProfileDisplay({ nickname: profile.nickname, avatar: profile.avatar });
          loadKnowledgeBases();
          loadConversations();
        })
        .catch(() => {
          router.replace(buildLoginUrl(true));
        })
        .finally(() => setRestoringSession(false));
    } else {
      router.replace(buildLoginUrl(false));
    }

    const onUnauthorized = () => {
      void logout();
      showToast("登录已过期，请重新登录");
      router.replace(buildLoginUrl(true));
    };
    window.addEventListener("nexusrag:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nexusrag:unauthorized", onUnauthorized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // Toast 兜底自动消失：即使 store 定时器被并发消息覆盖，也不永久遮挡界面
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => clearToast(), 6000);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  const [changelogBanner, setChangelogBanner] = useState(false);
  // C-6 / P3-02：未读只显示不遮挡的轻量提示条；仅在用户点击「我知道了」后才写已读标记
  useEffect(() => {
    if (!username) return;
    const seen = localStorage.getItem(`nexusrag_changelog_seen_${username}`);
    if (seen !== CHANGELOG_VERSION) setChangelogBanner(true);
    const onOpenChangelog = () => setChangelogOpen(true);
    window.addEventListener("nexusrag:open-changelog", onOpenChangelog);
    return () => window.removeEventListener("nexusrag:open-changelog", onOpenChangelog);
  }, [username]);

  function handleAckChangelog() {
    if (username) {
      localStorage.setItem(`nexusrag_changelog_seen_${username}`, CHANGELOG_VERSION);
    }
    setChangelogBanner(false);
    setChangelogOpen(false);
  }

  const themeBg = darkMode ? "bg-zinc-950 text-zinc-100" : "bg-zinc-50 text-zinc-900";

  const toastStyles: Record<string, string> = {
    error: "bg-rose-600 text-white",
    success: "bg-emerald-600 text-white",
    info: "bg-blue-600 text-white",
  };

  if (!username && restoringSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-100">
        <div className="flex items-center gap-2 text-xs opacity-80">
          <span className="inline-block w-4 h-4 rounded-full border-2 border-zinc-700 border-t-zinc-200 animate-spin" aria-hidden="true" />
          正在恢复登录状态...
        </div>
      </div>
    );
  }

  const tr = (text: string) => translateText(language, text);

  return (
    <div className={`h-[100dvh] flex overflow-hidden transition-colors duration-200 ${themeBg}`}>
      {username ? (
        <>
          <Sidebar />
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto">
            {tenantRole === "VIEWER" && (
              <div
                role="status"
                className="shrink-0 px-4 py-2 text-[11px] font-medium flex items-center gap-2 bg-[#D97706]/12 text-[#B45309] dark:text-[#FBBF24] border-b border-[#D97706]/30"
              >
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />
                <span>{tr("只读成员（VIEWER）：可正常提问、对自己消息点赞点踩并管理本人会话（重命名/置顶/文件夹/标签/删除），但不能修改知识库/文档、分享链接、团队成员、共享评估、工具配置或 API Key。")}</span>
              </div>
            )}
            {changelogBanner && !changelogOpen && (
              <div
                role="status"
                data-changelog-banner="true"
                className={`shrink-0 mx-3 mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 rounded-xl border ${
                  darkMode ? "bg-[#111827] border-slate-700 text-slate-100" : "bg-white border-slate-200 text-slate-900"
                }`}
              >
                <span className="text-xs leading-snug min-w-0 flex-1">
                  {/* P1-04：横幅文案与 CHANGELOG_VERSION 保持一致（此前硬编码 v2.9.0 与弹窗内 v2.10.0 冲突） */}
                  {tr("已更新至 v2.10.0：API Key 最小权限、只读成员、评测口径统一与界面优化")}
                </span>
                <div className="flex items-center gap-2 ml-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setChangelogOpen(true)}
                    className="text-xs text-[#2563EB] font-medium shrink-0 hover:underline px-1 py-0.5"
                  >
                    {tr("查看详情")}
                  </button>
                  <button
                    type="button"
                    onClick={handleAckChangelog}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs shrink-0"
                  >
                    {tr("我知道了")}
                  </button>
                </div>
              </div>
            )}
            {children}
          </main>
        </>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <div className="flex items-center gap-2 text-xs opacity-80">
            <span className="inline-block w-4 h-4 rounded-full border-2 border-zinc-700 border-t-zinc-200 animate-spin" aria-hidden="true" />
            正在跳转登录页...
          </div>
        </div>
      )}
      <RateLimitBanner />
      {slowNetwork && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500/95 text-amber-950 text-xs font-medium shadow-lg max-w-[92vw]"
        >
          <span className="inline-block w-3 h-3 rounded-full border-2 border-amber-950/40 border-t-amber-950 animate-spin shrink-0" aria-hidden="true" />
          <span>{tr("云端服务器正在唤醒，请稍候")}（{tr("免费云实例休眠后首次唤醒约需 2–4 分钟")}）</span>
        </div>
      )}
      {toast && (
        <div
          role="alert"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg max-w-sm ${
            toastStyles[toast.type] ?? toastStyles.error
          }`}
        >
          <span className="flex-1 min-w-0">{toast.message}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-white/80 hover:text-white shrink-0"
            aria-label="关闭提示"
          >
            ✕
          </button>
        </div>
      )}
      <AutoTranslate />
      {changelogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={() => setChangelogOpen(false)}>
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={tr("版本更新公告")}
          onClick={(e) => e.stopPropagation()}
          className={`w-full max-w-lg rounded-2xl border p-5 space-y-3 shadow-2xl max-h-[85dvh] flex flex-col ${
            darkMode ? "bg-[#111827] border-slate-800 text-slate-100" : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          <div className="flex items-center justify-between border-b border-inherit pb-2.5 shrink-0">
            <h2 className="text-sm font-semibold">{tr("版本更新公告")} {CHANGELOG_VERSION}</h2>
            <button
              type="button"
              onClick={() => setChangelogOpen(false)}
              className="text-xs opacity-70 hover:opacity-100"
              aria-label="关闭公告"
            >
              ✕
            </button>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed">
            {CHANGELOG_USER_ITEMS.map((n) => (
              <li key={n} className="flex gap-2">
                <span className="text-[#2563EB]">•</span>
                <span>{tr(n)}</span>
              </li>
            ))}
          </ul>
          <details className="text-xs border-t border-inherit pt-2">
            <summary className="cursor-pointer text-slate-500 dark:text-slate-400 select-none">{tr("查看技术发布说明")}</summary>
            <div className="mt-2 space-y-3 max-h-[40vh] overflow-y-auto pr-1">
              {CHANGELOG_ITEMS.map((item) => (
                <div key={item.version} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#2563EB]">
                    <span>{item.version}</span>
                    <span className="opacity-70 font-normal">{item.date}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-xs opacity-85 leading-relaxed">
                    {item.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
          <div className="flex justify-end gap-2 pt-1 shrink-0">
            <button
              type="button"
              onClick={() => setChangelogOpen(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
            >
              {tr("稍后提醒")}
            </button>
            <button
              type="button"
              onClick={handleAckChangelog}
              className="px-4 py-1.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium transition-colors"
            >
              {tr("我知道了")}
            </button>
          </div>
        </aside>
        </div>
      )}
    </div>
  );
}
