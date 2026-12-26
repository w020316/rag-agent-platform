package com.ragagent.controller;

import com.ragagent.auth.SysUser;
import com.ragagent.auth.SysUserMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.AuditService;
import com.ragagent.security.TenantContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 管理员控制台（缺失功能 M-1）：用户管理、全局用量统计、重置用户密码。
 * 仅 role=admin 的账号可访问，其余请求一律 403。
 */
@Tag(name = "管理控制台", description = "仅平台管理员（role=admin）可访问的用户治理、配置与健康监控接口")
@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {

    private final SysUserMapper userMapper;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;
    private final com.ragagent.observability.MetricsService metricsService;
    private final com.ragagent.config.RuntimeConfigService runtimeConfig;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.service.DataIntegrityService dataIntegrityService;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.auth.PasswordResetMailer passwordResetMailer;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.rag.RerankService rerankService;

    @org.springframework.beans.factory.annotation.Value("${spring.mail.host:}")
    private String mailHost;

    @org.springframework.beans.factory.annotation.Value("${langchain4j.open-ai.chat-model.model-name:}")
    private String chatModelName;

    @org.springframework.beans.factory.annotation.Value("${langchain4j.open-ai.embedding-model.model-name:}")
    private String embeddingModelName;

    private void requireAdmin() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || !principal.isAdmin()) {
            throw new BizException(403, "需要管理员权限");
        }
    }

    /**
     * 用户列表（P1-N2）：支持关键字搜索（用户名/邮箱）、角色筛选、服务端分页，
     * 并补充创建时间与最后登录时间，避免用户量增大后无法运维。
     */
    @GetMapping("/users")
    public ApiResponse<Map<String, Object>> users(@RequestParam(required = false) String q,
                                                  @RequestParam(required = false) String role,
                                                  @RequestParam(required = false) Integer page,
                                                  @RequestParam(required = false) Integer size) {
        requireAdmin();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        String keyword = q != null ? q.trim() : "";
        String roleFilter = role != null ? role.trim() : "";

        com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SysUser> wrapper =
                new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<>();
        if (!keyword.isEmpty()) {
            wrapper.and(w -> w.like(SysUser::getUsername, keyword).or().like(SysUser::getEmail, keyword));
        }
        if (!roleFilter.isEmpty()) {
            wrapper.eq(SysUser::getRole, roleFilter);
        }
        Long total = userMapper.selectCount(wrapper);
        wrapper.orderByAsc(SysUser::getId)
                .last("LIMIT " + pageSize + " OFFSET " + ((long) (currentPage - 1) * pageSize));
        List<Map<String, Object>> items = userMapper.selectList(wrapper).stream().map(u -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", u.getId());
            m.put("username", u.getUsername());
            m.put("email", u.getEmail());
            m.put("role", u.getRole());
            m.put("tenantRole", u.getTenantRole());
            m.put("disabled", Boolean.TRUE.equals(u.getDisabled()));
            m.put("tenantId", u.getTenantId());
            m.put("lastLoginAt", u.getLastLoginAt() != null ? u.getLastLoginAt().toString() : null);
            m.put("createdAt", u.getCreatedAt());
            return m;
        }).toList();

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    /**
     * 全局用量统计（P1-N3）：累计指标 + 所选时间范围（7d/30d/all）内的新增指标，
     * 便于判断增长趋势；range 仅接受白名单值，避免 SQL 注入。
     */
    @GetMapping("/stats")
    public ApiResponse<Map<String, Object>> stats(@RequestParam(required = false) String range) {
        requireAdmin();
        String normalizedRange = range != null ? range.trim().toLowerCase() : "all";
        if (normalizedRange.isEmpty()) normalizedRange = "all";
        if (!List.of("all", "7d", "30d").contains(normalizedRange)) {
            throw new BizException(400, "range 仅支持 all/7d/30d");
        }
        String interval = switch (normalizedRange) {
            case "7d" -> "7 days";
            case "30d" -> "30 days";
            default -> null;
        };
        String rangeLabel = switch (normalizedRange) {
            case "7d" -> "近 7 天";
            case "30d" -> "近 30 天";
            default -> "全部时间";
        };
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("userCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sys_user", Long.class));
        stats.put("tenantCount", jdbcTemplate.queryForObject("SELECT COUNT(DISTINCT tenant_id) FROM sys_user", Long.class));
        stats.put("kbCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM knowledge_base", Long.class));
        stats.put("docCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document", Long.class));
        stats.put("readyDocCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document WHERE status = 'READY'", Long.class));
        stats.put("chunkCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_chunk", Long.class));
        stats.put("conversationCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM conversation", Long.class));
        stats.put("messageCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM message", Long.class));
        stats.put("traceCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rag_trace", Long.class));
        stats.put("mcpToolCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM mcp_tool", Long.class));

        // 时间维度新增量：range=all 时与累计值一致
        stats.put("range", normalizedRange);
        stats.put("rangeLabel", rangeLabel);
        stats.put("generatedAt", java.time.LocalDateTime.now().toString());
        String where = interval != null ? " WHERE created_at >= NOW() - INTERVAL '" + interval + "'" : "";
        stats.put("rangeNewUserCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sys_user" + where, Long.class));
        stats.put("rangeDocCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM kb_document" + where, Long.class));
        stats.put("rangeConversationCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM conversation" + where, Long.class));
        stats.put("rangeMessageCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM message" + where, Long.class));
        stats.put("rangeTraceCount", jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rag_trace" + where, Long.class));

        // 回答反馈沉淀：点赞/点踩计数（反馈闭环数据入口）
        stats.put("likeCount", jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM message WHERE feedback = 'like'", Long.class));
        stats.put("dislikeCount", jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM message WHERE feedback = 'dislike'", Long.class));
        return ApiResponse.ok(stats);
    }

    /** 用量趋势（运维治理）：按天返回近 N 天新增量，N 仅接受 7 / 30 */
    @GetMapping("/stats/trend")
    public ApiResponse<List<Map<String, Object>>> trend(@RequestParam(required = false) Integer days) {
        requireAdmin();
        if (days != null && days != 7 && days != 30) {
            throw new BizException(400, "days 仅支持 7 或 30");
        }
        int totalDays = days != null && days == 30 ? 30 : 7;
        List<Map<String, Object>> series = new java.util.ArrayList<>();
        java.time.LocalDate today = java.time.LocalDate.now();
        for (int i = totalDays - 1; i >= 0; i--) {
            java.time.LocalDate day = today.minusDays(i);
            String from = day + " 00:00:00";
            String to = day.plusDays(1) + " 00:00:00";
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", day.toString());
            row.put("users", countBetween("sys_user", from, to));
            row.put("docs", countBetween("kb_document", from, to));
            row.put("conversations", countBetween("conversation", from, to));
            row.put("messages", countBetween("message", from, to));
            row.put("traces", countBetween("rag_trace", from, to));
            series.add(row);
        }
        return ApiResponse.ok(series);
    }

    private Long countBetween(String table, String from, String to) {
        // 表名来自内部白名单常量，不接收外部输入
        return jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM " + table + " WHERE created_at >= ?::timestamp AND created_at < ?::timestamp",
                Long.class, from, to);
    }

    /** 审计日志列表：支持动作、关键字、时间范围筛选与分页 */
    @GetMapping("/audit-logs")
    public ApiResponse<Map<String, Object>> auditLogs(@RequestParam(required = false) String action,
                                                      @RequestParam(required = false) String q,
                                                      @RequestParam(required = false) String from,
                                                      @RequestParam(required = false) String to,
                                                      @RequestParam(required = false) Integer page,
                                                      @RequestParam(required = false) Integer size) {
        requireAdmin();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 500);
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new java.util.ArrayList<>();
        if (action != null && !action.isBlank()) {
            where.append(" AND action = ?");
            args.add(action.trim());
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (actor_name ILIKE ? OR detail ILIKE ? OR target_id ILIKE ?)");
            String like = "%" + q.trim() + "%";
            args.add(like);
            args.add(like);
            args.add(like);
        }
        String fromDate = com.ragagent.common.DateParamUtils.validate(from);
        String toDate = com.ragagent.common.DateParamUtils.validate(to);
        if (fromDate != null) {
            where.append(" AND created_at >= ?::timestamp");
            args.add(fromDate);
        }
        if (toDate != null) {
            where.append(" AND created_at < (?::timestamp + INTERVAL '1 day')");
            args.add(toDate);
        }
        Long total = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM audit_log" + where, Long.class, args.toArray());
        List<Object> queryArgs = new java.util.ArrayList<>(args);
        queryArgs.add(pageSize);
        queryArgs.add((currentPage - 1) * pageSize);
        List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT id, tenant_id, actor_name, action, target_type, target_id, detail, created_at FROM audit_log"
                        + where + " ORDER BY id DESC LIMIT ? OFFSET ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("tenantId", rs.getLong("tenant_id"));
                    m.put("actorName", rs.getString("actor_name"));
                    m.put("action", rs.getString("action"));
                    m.put("targetType", rs.getString("target_type"));
                    m.put("targetId", rs.getString("target_id"));
                    m.put("detail", rs.getString("detail"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, queryArgs.toArray());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total != null ? total : 0L);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    /** 租户维度视图：成员数、知识库/文档/会话量与最近活跃时间 */
    @GetMapping("/tenants")
    public ApiResponse<Map<String, Object>> tenants(@RequestParam(required = false) String q,
                                                    @RequestParam(required = false) Integer page,
                                                    @RequestParam(required = false) Integer size) {
        requireAdmin();
        int currentPage = page == null || page < 1 ? 1 : page;
        int pageSize = size == null ? 20 : Math.min(Math.max(size, 1), 100);
        String keyword = q != null ? q.trim() : "";
        String having = "";
        List<Object> args = new java.util.ArrayList<>();
        if (!keyword.isEmpty()) {
            having = " HAVING CAST(u.tenant_id AS TEXT) LIKE ? OR MAX(u.username) ILIKE ?";
            args.add("%" + keyword + "%");
            args.add("%" + keyword + "%");
        }
        String base = "SELECT u.tenant_id, COUNT(*) AS members, "
                + "(SELECT o.username FROM sys_user o WHERE o.tenant_id = u.tenant_id AND o.tenant_role = 'OWNER' "
                + " ORDER BY o.id ASC LIMIT 1) AS owner_name, "
                + "(SELECT COUNT(*) FROM knowledge_base k WHERE k.tenant_id = u.tenant_id) AS kb_count, "
                + "(SELECT COUNT(*) FROM kb_document d WHERE d.tenant_id = u.tenant_id) AS doc_count, "
                + "(SELECT COUNT(*) FROM conversation c WHERE c.tenant_id = u.tenant_id) AS conversation_count, "
                + "MAX(u.last_login_at) AS last_active "
                + "FROM sys_user u GROUP BY u.tenant_id" + having + " ORDER BY members DESC, u.tenant_id ASC";
        Long total = (long) jdbcTemplate.query(base, (rs, rowNum) -> 1, args.toArray()).size();
        List<Object> pageArgs = new java.util.ArrayList<>(args);
        pageArgs.add(pageSize);
        pageArgs.add((currentPage - 1) * pageSize);
        List<Map<String, Object>> items = jdbcTemplate.query(base + " LIMIT ? OFFSET ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("tenantId", rs.getLong("tenant_id"));
                    m.put("ownerName", rs.getString("owner_name"));
                    m.put("members", rs.getLong("members"));
                    m.put("kbCount", rs.getLong("kb_count"));
                    m.put("docCount", rs.getLong("doc_count"));
                    m.put("conversationCount", rs.getLong("conversation_count"));
                    m.put("lastActiveAt", rs.getTimestamp("last_active") != null
                            ? rs.getTimestamp("last_active").toLocalDateTime().toString() : null);
                    return m;
                }, pageArgs.toArray());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total);
        data.put("page", currentPage);
        data.put("size", pageSize);
        return ApiResponse.ok(data);
    }

    /* ---------------- 运行时配置与健康监控 ---------------- */

    @GetMapping("/config")
    public ApiResponse<Map<String, Object>> config() {
        requireAdmin();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("minScore", runtimeConfig.getMinScore());
        data.put("rateLimitPerMinute", runtimeConfig.getRateLimitPerMinute());
        data.put("traceRetentionDays", runtimeConfig.getTraceRetentionDays());
        data.put("chatModel", chatModelName);
        data.put("embeddingModel", embeddingModelName);
        return ApiResponse.ok(data);
    }

    @Data
    public static class ConfigReq {
        /** 数值字段声明为 Object 以手动校验 JSON 类型，禁止 Jackson 将字符串 "0.5" 静默强转为数值（P3-9） */
        private Object minScore;
        private Object rateLimitPerMinute;
        private Object traceRetentionDays;
    }

    @Operation(summary = "更新运行时配置", description = "数值字段仅接受 JSON Number（如 0.5），字符串形式返回 400")
    @PutMapping("/config")
    @Transactional
    public ApiResponse<Map<String, Object>> updateConfig(@RequestBody ConfigReq req) {
        requireAdmin();
        if (req == null) {
            throw new BizException(400, "缺少配置参数");
        }
        Double rawScore = strictDouble(req.getMinScore(), "相关性阈值 minScore");
        Integer rawLimit = strictInteger(req.getRateLimitPerMinute(), "每分钟请求上限 rateLimitPerMinute");
        Integer rawRetention = strictInteger(req.getTraceRetentionDays(), "Trace 保留天数 traceRetentionDays");
        if (rawScore != null) {
            if (rawScore < 0 || rawScore > 1) {
                throw new BizException(400, "相关性阈值需在 0 到 1 之间，当前值：" + rawScore);
            }
        }
        if (rawLimit != null && (rawLimit < 1 || rawLimit > 600)) {
            throw new BizException(400, "每分钟请求上限需在 1 到 600 之间，当前值：" + rawLimit);
        }
        if (rawRetention != null && (rawRetention < 1 || rawRetention > 365)) {
            throw new BizException(400, "Trace 保留天数需在 1 到 365 之间");
        }
        if (rawRetention != null) {
            runtimeConfig.set(com.ragagent.config.RuntimeConfigService.KEY_TRACE_RETENTION,
                    String.valueOf(rawRetention));
            auditService.log("SYSTEM_CONFIG", "CONFIG", "trace-retention",
                    "Trace 保留天数调整为 " + rawRetention);
        }
        if (rawScore != null) {
            runtimeConfig.set(com.ragagent.config.RuntimeConfigService.KEY_MIN_SCORE, String.valueOf(rawScore));
            auditService.log("SYSTEM_CONFIG", "CONFIG", "min-score", "相关性阈值调整为 " + rawScore);
        }
        if (rawLimit != null) {
            runtimeConfig.set(com.ragagent.config.RuntimeConfigService.KEY_RATE_LIMIT, String.valueOf(rawLimit));
            auditService.log("SYSTEM_CONFIG", "CONFIG", "rate-limit", "每分钟请求上限调整为 " + rawLimit);
        }
        return config();
    }

    private Double strictDouble(Object value, String label) {
        if (value == null) return null;
        if (!(value instanceof Number num)) {
            throw new BizException(400, label + " 必须为数值（JSON Number），不能传字符串");
        }
        double d = num.doubleValue();
        if (Double.isNaN(d) || Double.isInfinite(d)) {
            throw new BizException(400, label + " 数值无效");
        }
        return d;
    }

    private Integer strictInteger(Object value, String label) {
        if (value == null) return null;
        if (!(value instanceof Number num)) {
            throw new BizException(400, label + " 必须为整数（JSON Number），不能传字符串");
        }
        double d = num.doubleValue();
        if (Double.isNaN(d) || Double.isInfinite(d) || d != Math.rint(d)
                || d < Integer.MIN_VALUE || d > Integer.MAX_VALUE) {
            throw new BizException(400, label + " 必须为有效整数");
        }
        return (int) d;
    }

    /** 系统健康与失败率监控（进程内指标 + 最近 24h 检索耗时） */
    @GetMapping("/health")
    public ApiResponse<Map<String, Object>> health() {
        requireAdmin();
        Map<String, Object> data = new LinkedHashMap<>(metricsService.snapshot());
        boolean dbUp;
        try {
            jdbcTemplate.queryForObject("SELECT 1", Integer.class);
            dbUp = true;
        } catch (Exception e) {
            dbUp = false;
        }
        data.put("dbUp", dbUp);
        try {
            Map<String, Object> trace = jdbcTemplate.queryForMap(
                    "SELECT COUNT(*) AS cnt, COALESCE(AVG(latency_ms), 0) AS avg_latency FROM rag_trace "
                            + "WHERE created_at >= NOW() - INTERVAL '24 hours'");
            data.put("traceCount24h", trace.get("cnt"));
            data.put("avgLatencyMs24h", ((Number) trace.get("avg_latency")).longValue());
        } catch (Exception e) {
            data.put("traceCount24h", 0);
            data.put("avgLatencyMs24h", 0);
        }
        long total = ((Number) data.getOrDefault("totalRequests", 0L)).longValue();
        long failed = ((Number) data.getOrDefault("failedRequests", 0L)).longValue();
        data.put("failureRate", total > 0 ? (double) failed / total : 0.0);
        return ApiResponse.ok(data);
    }

    /* ---------------- MF-8：新建用户、批量导入与用户详情 ---------------- */

    @Data
    public static class CreateUserReq {
        private String username;
        private String password;
        private String email;
        /** 全局角色：user（默认）或 admin */
        private String role;
        /** 可选：加入已有租户 ID；不传则创建个人租户并成为 OWNER */
        private Long tenantId;
    }

    @Data
    public static class BatchImportUsersReq {
        private List<CreateUserReq> users;
    }

    @Operation(summary = "管理员新建用户", description = "创建新账号，校验用户名白名单、唯一性、密码强度与邮箱格式")
    @PostMapping("/users")
    public ApiResponse<Map<String, Object>> createUser(@RequestBody CreateUserReq req) {
        requireAdmin();
        if (req == null) {
            throw new BizException(400, "缺少用户参数");
        }
        SysUser created = insertNewUser(req.getUsername(), req.getPassword(), req.getEmail(),
                req.getRole(), req.getTenantId());
        auditService.log("USER_CREATE", "USER", created.getId(),
                "管理员新建用户「" + created.getUsername() + "」（角色 " + created.getRole()
                        + "，租户 " + created.getTenantId() + "）");
        return ApiResponse.ok(userSummary(created));
    }

    @Operation(summary = "管理员批量导入用户", description = "单批最多 200 人；逐行独立创建，失败不影响已成功项，并写审计日志")
    @PostMapping("/users/batch-import")
    public ApiResponse<Map<String, Object>> batchImportUsers(@RequestBody BatchImportUsersReq req) {
        requireAdmin();
        if (req == null || req.getUsers() == null || req.getUsers().isEmpty()) {
            throw new BizException(400, "导入用户列表不能为空");
        }
        if (req.getUsers().size() > 200) {
            throw new BizException(400, "单批导入用户数量不能超过 200");
        }
        int created = 0;
        List<Map<String, String>> failed = new java.util.ArrayList<>();
        for (CreateUserReq item : req.getUsers()) {
            String rawName = item != null && item.getUsername() != null ? item.getUsername() : "";
            try {
                if (item == null) {
                    throw new BizException(400, "用户条目为空");
                }
                SysUser u = insertNewUser(item.getUsername(), item.getPassword(), item.getEmail(),
                        item.getRole(), item.getTenantId());
                created++;
                auditService.log("USER_CREATE", "USER", u.getId(),
                        "批量导入创建用户「" + u.getUsername() + "」");
            } catch (BizException e) {
                Map<String, String> f = new LinkedHashMap<>();
                f.put("username", rawName);
                f.put("reason", e.getMessage() != null ? e.getMessage() : "参数不合法");
                failed.add(f);
            } catch (org.springframework.dao.DuplicateKeyException e) {
                Map<String, String> f = new LinkedHashMap<>();
                f.put("username", rawName);
                f.put("reason", "用户名已存在（用户名不区分大小写）");
                failed.add(f);
            } catch (Exception e) {
                Map<String, String> f = new LinkedHashMap<>();
                f.put("username", rawName);
                f.put("reason", "创建失败，请检查数据格式与约束");
                failed.add(f);
            }
        }
        auditService.log("USER_BATCH_IMPORT", "USER", "batch-import",
                "批量导入用户：成功 " + created + " 个，失败 " + failed.size() + " 个");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("created", created);
        data.put("failed", failed);
        return ApiResponse.ok(data);
    }

    private SysUser insertNewUser(String rawUsername, String password, String email,
                                 String role, Long tenantId) {
        String username = rawUsername != null ? rawUsername.trim() : "";
        com.ragagent.auth.AuthController.validateUsername(username);
        com.ragagent.auth.AuthController.validatePasswordStrength(password);
        String normalizedEmail = null;
        if (email != null && !email.isBlank()) {
            normalizedEmail = email.trim();
            com.ragagent.auth.AuthController.validateEmail(normalizedEmail);
        }
        String normalizedRole = (role == null || role.isBlank()) ? "user" : role.trim().toLowerCase();
        if (!"user".equals(normalizedRole) && !"admin".equals(normalizedRole)) {
            throw new BizException(400, "角色仅支持 user 或 admin");
        }
        Long resolvedTenantId = null;
        if (tenantId != null && tenantId > 0) {
            Long members = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
            if (members == null || members == 0) {
                throw new BizException(400, "指定的 tenantId 不存在对应团队：" + tenantId);
            }
            resolvedTenantId = tenantId;
        }
        Long exists = userMapper.selectCount(
                new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SysUser>()
                        .apply("LOWER(username) = LOWER({0})", username));
        if (exists != null && exists > 0) {
            throw new BizException(409, "用户名已存在（用户名不区分大小写）");
        }
        SysUser user = new SysUser();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setEmail(normalizedEmail);
        user.setRole(normalizedRole);
        user.setDisabled(false);
        user.setTenantId(resolvedTenantId != null ? resolvedTenantId : 0L);
        user.setTenantRole(resolvedTenantId != null ? "MEMBER" : "OWNER");
        try {
            userMapper.insert(user);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw new BizException(409, "用户名已存在（用户名不区分大小写）");
        }
        if (resolvedTenantId == null) {
            resolvedTenantId = user.getId();
            jdbcTemplate.update("UPDATE sys_user SET tenant_id = ? WHERE id = ?", resolvedTenantId, user.getId());
        }
        user.setTenantId(resolvedTenantId);
        return user;
    }

    private Map<String, Object> userSummary(SysUser u) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", u.getId());
        m.put("username", u.getUsername());
        m.put("nickname", u.getNickname());
        m.put("avatar", u.getAvatar());
        m.put("email", u.getEmail());
        m.put("role", u.getRole());
        m.put("tenantRole", u.getTenantRole());
        m.put("tenantId", u.getTenantId());
        m.put("disabled", Boolean.TRUE.equals(u.getDisabled()));
        m.put("department", u.getDepartment());
        m.put("note", u.getNote());
        m.put("lastLoginAt", u.getLastLoginAt() != null ? u.getLastLoginAt().toString() : null);
        m.put("createdAt", u.getCreatedAt() != null ? u.getCreatedAt().toString() : null);
        return m;
    }

    @Operation(summary = "用户详情与统计", description = "返回用户基本信息（平铺与 user 字段）、stats 统计及 recentActivities 最近活动")
    @GetMapping("/users/{id}")
    public ApiResponse<Map<String, Object>> userDetail(@PathVariable Long id) {
        requireAdmin();
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        Map<String, Object> summary = userSummary(target);
        Map<String, Object> data = new LinkedHashMap<>(summary);
        data.put("user", summary);

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("conversationCount", countSafe("SELECT COUNT(*) FROM conversation WHERE user_id = ?", id));
        stats.put("messageCount", countSafe(
                "SELECT COUNT(*) FROM message m JOIN conversation c ON c.id = m.conversation_id WHERE c.user_id = ?", id));
        stats.put("apiKeyCount", countSafe("SELECT COUNT(*) FROM api_key WHERE user_id = ?", id));
        stats.put("activeApiKeyCount", countSafe(
                "SELECT COUNT(*) FROM api_key WHERE user_id = ? AND revoked = FALSE", id));
        stats.put("activeSessionCount", countSafe(
                "SELECT COUNT(*) FROM sys_session WHERE user_id = ? AND revoked = FALSE", id));
        data.put("stats", stats);

        List<Map<String, Object>> activities = new java.util.ArrayList<>();
        try {
            activities = jdbcTemplate.query(
                    "SELECT action, detail, created_at FROM audit_log WHERE actor_id = ? ORDER BY id DESC LIMIT 10",
                    (rs, rowNum) -> {
                        Map<String, Object> row = new LinkedHashMap<String, Object>();
                        row.put("action", rs.getString("action"));
                        row.put("detail", rs.getString("detail"));
                        row.put("createdAt", rs.getTimestamp("created_at") != null
                                ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                        return row;
                    }, id);
        } catch (Exception ignored) {
            // 审计表未就绪时不影响用户详情主信息
        }
        data.put("recentActivities", activities);
        return ApiResponse.ok(data);
    }

    private long countSafe(String sql, Object... args) {
        try {
            Long n = jdbcTemplate.queryForObject(sql, Long.class, args);
            return n != null ? n : 0L;
        } catch (Exception e) {
            return 0L;
        }
    }

    /* ---------------- 用户批量治理 ---------------- */

    @Data
    public static class BatchUserReq {
        /** disable / enable / delete */
        private String action;
        private List<Long> ids;
    }

    @PostMapping("/users/batch")
    public ApiResponse<Map<String, Object>> batchUsers(@RequestBody BatchUserReq req) {
        requireAdmin();
        if (req == null || req.getAction() == null || req.getIds() == null || req.getIds().isEmpty()) {
            throw new BizException(400, "请选择操作与用户");
        }
        String action = req.getAction().trim().toLowerCase();
        if (!List.of("disable", "enable", "delete").contains(action)) {
            throw new BizException(400, "不支持的批量操作");
        }
        int affected = 0;
        List<String> skipped = new java.util.ArrayList<>();
        List<Long> affectedIds = new java.util.ArrayList<>();
        List<String> affectedNames = new java.util.ArrayList<>();
        String actionLabel = switch (action) {
            case "delete" -> "删除账号";
            case "disable" -> "禁用账号";
            default -> "启用账号";
        };
        for (Long id : req.getIds()) {
            if (id == null) continue;
            SysUser target = userMapper.selectById(id);
            if (target == null) {
                skipped.add("ID " + id + "：不存在");
                continue;
            }
            if (id.equals(TenantContext.getUserId())) {
                skipped.add(target.getUsername() + "：不能操作当前账号");
                continue;
            }
            try {
                if ("delete".equals(action)) {
                    if ("admin".equalsIgnoreCase(target.getRole())) {
                        skipped.add(target.getUsername() + "：管理员需先降级");
                        continue;
                    }
                    Long memberCount = jdbcTemplate.queryForObject(
                            "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, target.getTenantId());
                    boolean lastMember = memberCount == null || memberCount <= 1;
                    if (!lastMember && "OWNER".equalsIgnoreCase(target.getTenantRole())) {
                        skipped.add(target.getUsername() + "：租户所有者");
                        continue;
                    }
                    jdbcTemplate.update("DELETE FROM message WHERE conversation_id IN "
                            + "(SELECT id FROM conversation WHERE user_id = ?)", id);
                    jdbcTemplate.update("DELETE FROM conversation WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM api_key WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM rag_eval WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM rag_trace WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM sys_session WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM password_reset_token WHERE user_id = ?", id);
                    jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                            + "(SELECT id FROM rag_eval_batch WHERE user_id = ?)", id);
                    jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE user_id = ?", id);
                    if (lastMember) {
                        Long tenantId = target.getTenantId();
                        jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
                        jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
                        jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ?", tenantId);
                        jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
                        jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
                    }
                    userMapper.deleteById(id);
                    auditService.log("USER_DELETE", "USER", id,
                            "批量删除用户「" + target.getUsername() + "」（租户 " + target.getTenantId()
                                    + (lastMember ? "，并清理租户数据）" : "，保留团队数据）"));
                } else {
                    boolean disabled = "disable".equals(action);
                    if (disabled && "OWNER".equalsIgnoreCase(target.getTenantRole())) {
                        skipped.add(target.getUsername() + "：租户所有者");
                        continue;
                    }
                    if (disabled && "admin".equalsIgnoreCase(target.getRole()) && enabledAdminCount() <= 1) {
                        skipped.add(target.getUsername() + "：至少保留一个启用管理员");
                        continue;
                    }
                    SysUser update = new SysUser();
                    update.setId(id);
                    update.setDisabled(disabled);
                    userMapper.updateById(update);
                    auditService.log(disabled ? "USER_DISABLE" : "USER_ENABLE", "USER", id,
                            "批量" + (disabled ? "禁用" : "启用") + "用户「" + target.getUsername() + "」");
                }
                affected++;
                affectedIds.add(id);
                affectedNames.add(target.getUsername());
            } catch (Exception e) {
                skipped.add(target.getUsername() + "：" + e.getMessage());
            }
        }
        String affectedIdText = affectedIds.isEmpty() ? "0"
                : affectedIds.stream().limit(20).map(String::valueOf)
                        .collect(java.util.stream.Collectors.joining(","));
        String summary = "批量" + actionLabel + "：成功 " + affected + "，跳过 " + skipped.size()
                + (affectedNames.isEmpty() ? "" : "（成功对象：" + String.join("、", affectedNames) + "）");
        auditService.log("USER_BATCH", "USER", affectedIdText, summary);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("affected", affected);
        data.put("skipped", skipped);
        return ApiResponse.ok(data);
    }

    @Data
    public static class ToggleStatusReq {
        private Boolean disabled;
    }

    /** 禁用 / 启用账号：禁用后禁止登录且现有 Token 立即失效 */
    @PatchMapping("/users/{id}/status")
    public ApiResponse<Map<String, Object>> updateStatus(@PathVariable Long id,
                                                         @RequestBody ToggleStatusReq req) {
        requireAdmin();
        if (req == null || req.getDisabled() == null) {
            throw new BizException(400, "缺少 disabled 参数");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if (id.equals(TenantContext.getUserId()) && req.getDisabled()) {
            throw new BizException(400, "不能禁用当前登录的管理员账号");
        }
        if (req.getDisabled() && "OWNER".equalsIgnoreCase(target.getTenantRole())) {
            throw new BizException(400, "该账号是租户所有者，禁用将导致团队无人可管理，不能直接禁用");
        }
        if (req.getDisabled() && "admin".equalsIgnoreCase(target.getRole()) && enabledAdminCount() <= 1) {
            throw new BizException(400, "至少需要保留一个启用状态的管理员账号");
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setDisabled(req.getDisabled());
        userMapper.updateById(update);
        auditService.log(req.getDisabled() ? "USER_DISABLE" : "USER_ENABLE", "USER", id,
                "用户「" + target.getUsername() + "」" + (req.getDisabled() ? "被禁用" : "被启用"));
        return ApiResponse.ok(Map.of("id", id, "disabled", req.getDisabled()));
    }

    @Data
    public static class UpdateRoleReq {
        private String role;
    }

    /** 变更全局角色 user / admin：保证至少保留一个启用管理员 */
    @PatchMapping("/users/{id}/role")
    public ApiResponse<Map<String, Object>> updateRole(@PathVariable Long id,
                                                       @RequestBody UpdateRoleReq req) {
        requireAdmin();
        String role = req != null && req.getRole() != null ? req.getRole().trim() : "";
        if (!"user".equals(role) && !"admin".equals(role)) {
            throw new BizException(400, "角色仅支持 user 或 admin");
        }
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if ("admin".equalsIgnoreCase(target.getRole()) && "user".equals(role) && enabledAdminCount() <= 1) {
            throw new BizException(400, "至少需要保留一个启用状态的管理员账号");
        }
        if (id.equals(TenantContext.getUserId()) && "user".equals(role)) {
            throw new BizException(400, "不能降级当前登录的管理员账号，请由其他管理员操作");
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setRole(role);
        userMapper.updateById(update);
        auditService.log("USER_ROLE_CHANGE", "USER", id,
                "用户「" + target.getUsername() + "」角色变更为 " + role);
        return ApiResponse.ok(Map.of("id", id, "role", role));
    }

    private long enabledAdminCount() {
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE role = 'admin' AND disabled = FALSE", Long.class);
        return count != null ? count : 0L;
    }

    /**
     * 删除账号：管理员账号不允许在列表删除；租户最后一名成员删除时清理租户数据，
     * 多成员租户仅删除该用户自己的会话/密钥/评估等个人数据，保留团队知识库。
     */
    @DeleteMapping("/users/{id}")
    @Transactional
    public ApiResponse<Void> deleteUser(@PathVariable Long id) {
        requireAdmin();
        SysUser target = userMapper.selectById(id);
        if (target == null) {
            throw new BizException(404, "用户不存在");
        }
        if (id.equals(TenantContext.getUserId())) {
            throw new BizException(400, "不能删除当前登录账号");
        }
        if ("admin".equalsIgnoreCase(target.getRole())) {
            throw new BizException(400, "管理员账号不允许在用户列表中删除，请先降级为普通用户");
        }
        Long memberCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, target.getTenantId());
        boolean lastMember = memberCount == null || memberCount <= 1;
        if (!lastMember && "OWNER".equalsIgnoreCase(target.getTenantRole())) {
            throw new BizException(400, "该用户是租户所有者，请先在团队页转移所有权后再删除");
        }
        String detail = "删除用户「" + target.getUsername() + "」（租户 " + target.getTenantId()
                + (lastMember ? "，并清理租户数据）" : "，保留团队数据）");
        auditService.log("USER_DELETE", "USER", id, detail);

        jdbcTemplate.update(
                "DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE user_id = ?)", id);
        jdbcTemplate.update("DELETE FROM conversation WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM api_key WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM rag_eval WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM rag_trace WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM sys_session WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM password_reset_token WHERE user_id = ?", id);
        jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                + "(SELECT id FROM rag_eval_batch WHERE user_id = ?)", id);
        jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE user_id = ?", id);
        if (lastMember) {
            Long tenantId = target.getTenantId();
            jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
            jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
        }
        userMapper.deleteById(id);
        return ApiResponse.ok(null);
    }

    /** 删除租户及其全部数据（清理测试租户/残留账号），当前管理员所属租户不可删除 */
    @DeleteMapping("/tenants/{tenantId}")
    @Transactional
    public ApiResponse<Map<String, Object>> deleteTenant(@PathVariable Long tenantId) {
        requireAdmin();
        if (tenantId == null || tenantId <= 0) {
            throw new BizException(400, "租户 ID 无效");
        }
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal != null && tenantId.equals(principal.getTenantId())) {
            throw new BizException(400, "不能删除当前登录账号所属租户");
        }
        Long members = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
        if (members == null || members == 0) {
            // 仍清理可能残留的数据
        }
        Long adminCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE tenant_id = ? AND LOWER(role) = 'admin'", Long.class, tenantId);
        if (adminCount != null && adminCount > 0) {
            throw new BizException(400, "该租户内存在全局管理员账号，请先调整其角色后再删除租户");
        }
        String ownerName = null;
        try {
            ownerName = jdbcTemplate.queryForObject(
                    "SELECT username FROM sys_user WHERE tenant_id = ? ORDER BY id ASC LIMIT 1", String.class, tenantId);
        } catch (Exception ignored) {
        }
        List<Long> userIds = jdbcTemplate.queryForList(
                "SELECT id FROM sys_user WHERE tenant_id = ?", Long.class, tenantId);
        int deletedUsers = userIds.size();
        jdbcTemplate.update("DELETE FROM message WHERE conversation_id IN "
                + "(SELECT id FROM conversation WHERE tenant_id = ?)", tenantId);
        jdbcTemplate.update("DELETE FROM conversation WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM chat_message WHERE session_id IN "
                + "(SELECT id FROM chat_session WHERE tenant_id = ?)", tenantId);
        jdbcTemplate.update("DELETE FROM chat_session WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM conversation_folder WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM kb_chunk WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM kb_document WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM kb_upload_session WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM knowledge_base WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM mcp_tool WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM tenant_invite WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch_item WHERE batch_id IN "
                + "(SELECT id FROM rag_eval_batch WHERE tenant_id = ?)", tenantId);
        jdbcTemplate.update("DELETE FROM rag_eval_batch WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM rag_eval WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM rag_trace WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM api_key WHERE tenant_id = ?", tenantId);
        if (!userIds.isEmpty()) {
            String placeholders = userIds.stream().map(x -> "?").collect(java.util.stream.Collectors.joining(","));
            jdbcTemplate.update("DELETE FROM sys_session WHERE user_id IN (" + placeholders + ")", userIds.toArray());
            jdbcTemplate.update("DELETE FROM password_reset_token WHERE user_id IN (" + placeholders + ")", userIds.toArray());
        }
        jdbcTemplate.update("DELETE FROM audit_log WHERE tenant_id = ?", tenantId);
        jdbcTemplate.update("DELETE FROM sys_user WHERE tenant_id = ?", tenantId);
        auditService.log("TENANT_DELETE", "TENANT", tenantId,
                "删除租户 " + tenantId + (ownerName != null ? "（原用户：" + ownerName + "）" : "")
                        + "，共清理 " + deletedUsers + " 个账号及全部租户数据");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("tenantId", tenantId);
        data.put("deletedUsers", deletedUsers);
        return ApiResponse.ok(data);
    }

    @Data
    public static class ResetPasswordReq {
        /** 可选：管理员自定义新密码；留空则生成一次性临时密码 */
        private String password;
    }

    /** 重置用户密码：支持管理员指定新密码，留空则生成含字母与数字的随机临时密码 */
    @PostMapping("/users/{id}/reset-password")
    public ApiResponse<Map<String, Object>> resetPassword(@PathVariable Long id,
                                                          @RequestBody(required = false) ResetPasswordReq req) {
        requireAdmin();
        SysUser user = userMapper.selectById(id);
        if (user == null) {
            throw new BizException(404, "用户不存在");
        }
        boolean custom = req != null && req.getPassword() != null && !req.getPassword().isBlank();
        String newPassword;
        if (custom) {
            com.ragagent.auth.AuthController.validatePasswordStrength(req.getPassword());
            newPassword = req.getPassword();
        } else {
            newPassword = "Nxr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 7) + "9";
        }
        SysUser update = new SysUser();
        update.setId(id);
        update.setPasswordHash(passwordEncoder.encode(newPassword));
        userMapper.updateById(update);
        jdbcTemplate.update("UPDATE sys_session SET revoked = TRUE WHERE user_id = ?", id);
        auditService.log("USER_RESET_PASSWORD", "USER", id,
                (custom ? "按管理员指定密码重置用户「" : "重置用户「") + user.getUsername() + "」的密码");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("username", user.getUsername());
        data.put("tempPassword", custom ? null : newPassword);
        data.put("custom", custom);
        return ApiResponse.ok(data);
    }

    /* ---------------- 数据完整性治理与运维状态 ---------------- */

    @GetMapping("/data-integrity/orphans")
    public ApiResponse<Map<String, Object>> scanOrphans() {
        requireAdmin();
        if (dataIntegrityService == null) throw new BizException(503, "数据完整性服务未就绪");
        return ApiResponse.ok(dataIntegrityService.scanOrphans());
    }

    @PostMapping("/data-integrity/cleanup")
    public ApiResponse<Map<String, Integer>> cleanupOrphans() {
        requireAdmin();
        if (dataIntegrityService == null) throw new BizException(503, "数据完整性服务未就绪");
        Map<String, Integer> result = dataIntegrityService.cleanupOrphans();
        auditService.log("DATA_ORPHAN_CLEANUP", "SYSTEM", "orphans",
                "清理孤儿数据（" + result + "）");
        return ApiResponse.ok(result);
    }

    @GetMapping("/ops-status")
    public ApiResponse<Map<String, Object>> opsStatus() {
        requireAdmin();
        Map<String, Object> mail = new LinkedHashMap<>();
        boolean configured = mailHost != null && !mailHost.isBlank();
        mail.put("configured", configured);
        mail.put("available", com.ragagent.auth.MailAvailability.isUsable(configured));
        mail.put("cooldownRemainingSec", com.ragagent.auth.MailAvailability.cooldownRemainingSeconds());

        Map<String, Object> rerank = new LinkedHashMap<>();
        boolean external = rerankService != null && rerankService.isExternalRerankEnabled();
        rerank.put("externalEnabled", external);
        rerank.put("mode", external ? "external" : "lexicalFallback");
        rerank.put("model", rerankService != null ? rerankService.getRerankModelName() : "");

        Map<String, Object> instance = new LinkedHashMap<>();
        instance.put("uptimeSeconds", java.lang.management.ManagementFactory.getRuntimeMXBean().getUptime() / 1000);
        instance.put("note", "免费实例可能休眠，未配置外部保活时不保证常驻");

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("mail", mail);
        data.put("rerank", rerank);
        data.put("instance", instance);
        return ApiResponse.ok(data);
    }

    @PostMapping("/mail/reset")
    public ApiResponse<Map<String, Object>> resetMailCircuit() {
        requireAdmin();
        com.ragagent.auth.MailAvailability.reset();
        auditService.log("MAIL_CIRCUIT_RESET", "SYSTEM", "mail", "重置邮件通道熔断状态");
        return opsStatus();
    }

    @PostMapping("/mail/test")
    public ApiResponse<Map<String, Object>> testMail() {
        requireAdmin();
        SysUser admin = userMapper.selectById(TenantContext.getUserId());
        String email = admin != null ? admin.getEmail() : null;
        if (email == null || email.isBlank()) {
            throw new BizException(400, "当前管理员账号未绑定邮箱，无法发送测试邮件");
        }
        if (mailHost == null || mailHost.isBlank()) {
            throw new BizException(400, "未配置 SMTP（MAIL_HOST 为空）");
        }
        boolean sent = passwordResetMailer != null && passwordResetMailer.sendTestMailNow(email);
        auditService.log("MAIL_TEST", "SYSTEM", "mail", "发送测试邮件");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sent", sent);
        result.put("message", sent ? "测试邮件已发送，请查收" : "测试邮件发送失败，请检查 SMTP 连接与鉴权配置");
        return ApiResponse.ok(result);
    }
}
