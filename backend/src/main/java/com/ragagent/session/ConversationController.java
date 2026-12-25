package com.ragagent.session;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/conversations")
@RequiredArgsConstructor
public class ConversationController {

    private final ConversationService conversationService;
    private final ObjectMapper objectMapper;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ragagent.observability.AuditService auditService;

    @Data
    public static class CreateConversationReq {
        private Long kbId;
        private String title;
    }

    @GetMapping
    public ApiResponse<List<Conversation>> list() {
        return ApiResponse.ok(conversationService.listConversations(
                TenantContext.getTenantId(),
                TenantContext.getUserId()
        ));
    }

    @PostMapping
    public ApiResponse<Conversation> create(@RequestBody(required = false) CreateConversationReq req) {
        Long kbId = req != null ? req.getKbId() : null;
        String title = req != null ? req.getTitle() : null;
        return ApiResponse.ok(conversationService.createConversation(
                TenantContext.getTenantId(),
                TenantContext.getUserId(),
                kbId,
                title
        ));
    }

    @Data
    @AllArgsConstructor
    public static class MessageItem {
        private Long id;
        private Long conversationId;
        private String role;
        private String content;
        private List<HybridSearchService.RetrievedChunk> citations;
        private List<Map<String, Object>> toolCalls;
        /** 回答反馈：like / dislike / null */
        private String feedback;
        private LocalDateTime createdAt;
    }

    @GetMapping("/{id}/messages")
    public ApiResponse<List<MessageItem>> listMessages(@PathVariable Long id) {
        List<Message> messages = conversationService.listMessages(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId()
        );
        List<MessageItem> items = messages.stream()
                .map(m -> new MessageItem(
                        m.getId(),
                        m.getConversationId(),
                        m.getRole(),
                        m.getContent(),
                        parseCitations(m.getCitations()),
                        parseToolCalls(m.getToolCalls()),
                        m.getFeedback(),
                        m.getCreatedAt()
                ))
                .toList();
        return ApiResponse.ok(items);
    }

    @Data
    public static class FeedbackReq {
        /** like / dislike；传空清除反馈 */
        private String feedback;
    }

    /** 回答反馈闭环：对会话内的助手消息点赞/点踩 */
    @PostMapping("/{id}/messages/{messageId}/feedback")
    public ApiResponse<Map<String, Object>> setMessageFeedback(@PathVariable Long id,
                                                               @PathVariable Long messageId,
                                                               @RequestBody(required = false) FeedbackReq req) {
        // 会话归属校验（租户 + 用户），防止横向越权
        conversationService.getConversation(id, TenantContext.getTenantId(), TenantContext.getUserId());
        String feedback = req != null && req.getFeedback() != null && !req.getFeedback().isBlank()
                ? req.getFeedback().trim().toLowerCase() : null;
        if (feedback != null && !"like".equals(feedback) && !"dislike".equals(feedback)) {
            throw new com.ragagent.common.BizException(400, "feedback 仅支持 like / dislike / 空");
        }
        int updated = jdbcTemplate.update(
                "UPDATE message SET feedback = ? WHERE id = ? AND conversation_id = ?",
                feedback, messageId, id);
        if (updated == 0) {
            throw new com.ragagent.common.BizException(404, "消息不存在或不属于当前会话");
        }
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("messageId", messageId);
        data.put("feedback", feedback);
        return ApiResponse.ok(data);
    }

    private List<HybridSearchService.RetrievedChunk> parseCitations(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    /** M-1：历史消息恢复工具调用过程 */
    private List<Map<String, Object>> parseToolCalls(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    @Data
    public static class RenameConversationReq {
        @NotBlank(message = "对话标题不能为空")
        private String title;
    }

    @PatchMapping("/{id}")
    public ApiResponse<Conversation> rename(@PathVariable Long id,
                                            @Valid @RequestBody RenameConversationReq req) {
        return ApiResponse.ok(conversationService.renameConversation(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId(),
                req.getTitle()
        ));
    }

    @Data
    public static class UpdateKbReq {
        /** 会话绑定的知识库 ID；传 null 表示不使用知识库 */
        private Long kbId;
    }

    /** 更新会话绑定的知识库（P0-1）：刷新/重进会话后选择器与实际检索口径保持一致 */
    @PatchMapping("/{id}/kb")
    public ApiResponse<Conversation> updateKb(@PathVariable Long id,
                                              @RequestBody(required = false) UpdateKbReq req) {
        Conversation conversation = conversationService.getConversation(
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        Long kbId = req != null ? req.getKbId() : null;
        if (kbId != null) {
            Long exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM knowledge_base WHERE id = ? AND tenant_id = ?",
                    Long.class, kbId, TenantContext.getTenantId());
            if (exists == null || exists == 0) {
                throw new com.ragagent.common.BizException(404, "知识库不存在或无权限");
            }
        }
        jdbcTemplate.update("UPDATE conversation SET kb_id = ? WHERE id = ? AND tenant_id = ? AND user_id = ?",
                kbId, id, TenantContext.getTenantId(), TenantContext.getUserId());
        conversation.setKbId(kbId);
        return ApiResponse.ok(conversation);
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id,
                                    @RequestParam(required = false, defaultValue = "false") boolean deleteTraces) {
        conversationService.deleteConversation(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId(),
                deleteTraces
        );
        return ApiResponse.ok(null);
    }

    /* ---------------- 团队会话合规治理（仅元数据，不开放正文） ---------------- */

    private TenantContext.UserPrincipal requireTenantManager() {
        TenantContext.UserPrincipal principal = TenantContext.get();
        if (principal == null || !principal.isTenantManager()) {
            throw new com.ragagent.common.BizException(403, "需要团队所有者或管理员权限");
        }
        return principal;
    }

    @GetMapping("/governance/list")
    public ApiResponse<List<Map<String, Object>>> governanceList(
            @RequestParam(required = false) Long userId,
            @RequestParam(required = false, defaultValue = "100") int limit) {
        requireTenantManager();
        Long tenantId = TenantContext.getTenantId();
        int safeLimit = Math.min(Math.max(limit, 1), 500);
        String where = "c.tenant_id = ?" + (userId != null ? " AND c.user_id = ?" : "");
        List<Object> args = new java.util.ArrayList<>();
        args.add(tenantId);
        if (userId != null) args.add(userId);
        args.add(safeLimit);
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT c.id, c.user_id, u.username, c.title, c.kb_id, c.created_at, "
                        + "(SELECT COUNT(*) FROM message m WHERE m.conversation_id = c.id) AS msg_count "
                        + "FROM conversation c LEFT JOIN sys_user u ON u.id = c.user_id "
                        + "WHERE " + where + " ORDER BY c.id DESC LIMIT ?",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("userId", rs.getObject("user_id"));
                    m.put("username", rs.getString("username"));
                    m.put("title", rs.getString("title"));
                    m.put("kbId", rs.getObject("kb_id"));
                    m.put("messageCount", rs.getLong("msg_count"));
                    String created = rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null;
                    m.put("createdAt", created);
                    m.put("updatedAt", created);
                    return m;
                }, args.toArray());
        return ApiResponse.ok(rows);
    }

    @DeleteMapping("/governance/{id}")
    public ApiResponse<Map<String, Object>> governanceDelete(
            @PathVariable Long id,
            @RequestParam(required = false, defaultValue = "false") boolean deleteTraces) {
        TenantContext.UserPrincipal manager = requireTenantManager();
        Conversation deleted = conversationService.adminDeleteConversation(
                id, manager.getTenantId(), deleteTraces);
        if (auditService != null) {
            auditService.log("CONVERSATION_ADMIN_DELETE", "CONVERSATION", id,
                    "管理员删除会话「" + deleted.getTitle() + "」（归属用户ID：" + deleted.getUserId() + "）");
        }
        return ApiResponse.ok(Map.of("deleted", true, "id", id));
    }

    @Data
    public static class PinReq {
        private Boolean pinned;
    }

    /** 置顶/取消置顶（M-9） */
    @PatchMapping("/{id}/pin")
    public ApiResponse<Conversation> pin(@PathVariable Long id, @RequestBody PinReq req) {
        return ApiResponse.ok(conversationService.setPinned(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId(),
                req.getPinned() != null && req.getPinned()
        ));
    }

    /** 清空全部历史对话（M-9） */
    @DeleteMapping
    public ApiResponse<Void> deleteAll(@RequestParam(required = false, defaultValue = "false") boolean deleteTraces) {
        conversationService.deleteAllConversations(
                TenantContext.getTenantId(),
                TenantContext.getUserId(),
                deleteTraces
        );
        return ApiResponse.ok(null);
    }

    @Data
    public static class ShareReq {
        /** 有效期（小时）：null 保持原有效期不变，0 表示永久有效，1~8760 为小时数 */
        private Integer expiresInHours;
        /** 访问密码（4-32 位），为空表示不设密码 */
        private String password;
    }

    /** 开启 / 更新会话分享（有效期、访问密码） */
    @PostMapping("/{id}/share")
    public ApiResponse<Map<String, Object>> share(@PathVariable Long id,
                                                  @RequestBody(required = false) ShareReq req) {
        Conversation conversation = conversationService.enableShare(
                id, TenantContext.getTenantId(), TenantContext.getUserId(),
                req != null ? req.getExpiresInHours() : null,
                req != null ? req.getPassword() : null);
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("token", conversation.getShareToken());
        data.put("expiresAt", conversation.getShareExpiresAt() != null
                ? conversation.getShareExpiresAt().toString() : null);
        data.put("hasPassword", conversation.getSharePasswordHash() != null
                && !conversation.getSharePasswordHash().isBlank());
        data.put("viewCount", conversation.getShareViewCount() != null ? conversation.getShareViewCount() : 0);
        data.put("lastViewedAt", conversation.getShareLastViewedAt() != null
                ? conversation.getShareLastViewedAt().toString() : null);
        return ApiResponse.ok(data);
    }

    /** 分享设置详情（v2.8.0：弹窗回填当前有效期/是否已设密码；绝不返回密码） */
    @GetMapping("/{id}/share")
    public ApiResponse<Map<String, Object>> shareInfo(@PathVariable Long id) {
        return ApiResponse.ok(conversationService.getShareInfo(
                id, TenantContext.getTenantId(), TenantContext.getUserId()));
    }

    /** 我的分享列表（含访问统计） */
    @GetMapping("/shares")
    public ApiResponse<List<Map<String, Object>>> shares() {
        List<Conversation> list = conversationService.listShares(
                TenantContext.getTenantId(), TenantContext.getUserId());
        List<Map<String, Object>> items = list.stream().map(c -> {
            Map<String, Object> m = new java.util.LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("title", c.getTitle());
            m.put("shareToken", c.getShareToken());
            m.put("shareExpiresAt", c.getShareExpiresAt() != null ? c.getShareExpiresAt().toString() : null);
            m.put("shareViewCount", c.getShareViewCount() != null ? c.getShareViewCount() : 0);
            m.put("shareLastViewedAt", c.getShareLastViewedAt() != null ? c.getShareLastViewedAt().toString() : null);
            m.put("hasPassword", c.getSharePasswordHash() != null && !c.getSharePasswordHash().isBlank());
            m.put("createdAt", c.getCreatedAt() != null ? c.getCreatedAt().toString() : null);
            return m;
        }).toList();
        return ApiResponse.ok(items);
    }

    /** 取消分享：旧分享链接立即失效 */
    @DeleteMapping("/{id}/share")
    public ApiResponse<Void> unshare(@PathVariable Long id) {
        conversationService.disableShare(id, TenantContext.getTenantId(), TenantContext.getUserId());
        return ApiResponse.ok(null);
    }

    /* ---------------- 会话文件夹 / 标签 / 消息搜索 ---------------- */

    @Data
    public static class FolderReq {
        private String name;
    }

    @GetMapping("/folders")
    public ApiResponse<List<Map<String, Object>>> folders() {
        List<Map<String, Object>> items = jdbcTemplate.query(
                "SELECT f.id, f.name, f.created_at, "
                        + "(SELECT COUNT(*) FROM conversation c WHERE c.folder_id = f.id AND c.user_id = f.user_id) AS cnt "
                        + "FROM conversation_folder f WHERE f.tenant_id = ? AND f.user_id = ? ORDER BY f.id ASC",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("name", rs.getString("name"));
                    m.put("conversationCount", rs.getLong("cnt"));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId(), TenantContext.getUserId());
        return ApiResponse.ok(items);
    }

    @PostMapping("/folders")
    public ApiResponse<Map<String, Object>> createFolder(@RequestBody FolderReq req) {
        String name = req != null && req.getName() != null ? req.getName().trim() : "";
        validateFolderName(name);
        Long exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM conversation_folder WHERE tenant_id = ? AND user_id = ? AND LOWER(name) = LOWER(?)",
                Long.class, TenantContext.getTenantId(), TenantContext.getUserId(), name);
        if (exists != null && exists > 0) {
            throw new com.ragagent.common.BizException(409, "已存在同名文件夹");
        }
        Long id = jdbcTemplate.queryForObject(
                "INSERT INTO conversation_folder (tenant_id, user_id, name) VALUES (?, ?, ?) RETURNING id",
                Long.class, TenantContext.getTenantId(), TenantContext.getUserId(), name);
        return ApiResponse.ok(Map.of("id", id, "name", name, "conversationCount", 0));
    }

    @PatchMapping("/folders/{id}")
    public ApiResponse<Map<String, Object>> renameFolder(@PathVariable Long id, @RequestBody FolderReq req) {
        String name = req != null && req.getName() != null ? req.getName().trim() : "";
        validateFolderName(name);
        int updated = jdbcTemplate.update(
                "UPDATE conversation_folder SET name = ? WHERE id = ? AND tenant_id = ? AND user_id = ?",
                name, id, TenantContext.getTenantId(), TenantContext.getUserId());
        if (updated == 0) {
            throw new com.ragagent.common.BizException(404, "文件夹不存在");
        }
        return ApiResponse.ok(Map.of("id", id, "name", name));
    }

    @DeleteMapping("/folders/{id}")
    public ApiResponse<Void> deleteFolder(@PathVariable Long id) {
        int deleted = jdbcTemplate.update(
                "DELETE FROM conversation_folder WHERE id = ? AND tenant_id = ? AND user_id = ?",
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        if (deleted == 0) {
            throw new com.ragagent.common.BizException(404, "文件夹不存在");
        }
        jdbcTemplate.update("UPDATE conversation SET folder_id = NULL WHERE folder_id = ? AND tenant_id = ? AND user_id = ?",
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        return ApiResponse.ok(null);
    }

    @Data
    public static class FolderAssignReq {
        private Long folderId;
    }

    /** 移动会话到文件夹；folderId 为空表示移出文件夹 */
    @PatchMapping("/{id}/folder")
    public ApiResponse<Conversation> moveToFolder(@PathVariable Long id, @RequestBody FolderAssignReq req) {
        Conversation conversation = conversationService.getConversation(
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        Long folderId = req != null ? req.getFolderId() : null;
        if (folderId != null) {
            Long exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM conversation_folder WHERE id = ? AND tenant_id = ? AND user_id = ?",
                    Long.class, folderId, TenantContext.getTenantId(), TenantContext.getUserId());
            if (exists == null || exists == 0) {
                throw new com.ragagent.common.BizException(404, "文件夹不存在");
            }
        }
        jdbcTemplate.update("UPDATE conversation SET folder_id = ? WHERE id = ? AND tenant_id = ? AND user_id = ?",
                folderId, id, TenantContext.getTenantId(), TenantContext.getUserId());
        conversation.setFolderId(folderId);
        return ApiResponse.ok(conversation);
    }

    @Data
    public static class TagReq {
        private String tag;
    }

    /** 设置会话标签（最多 16 个字符，空表示清除） */
    @PatchMapping("/{id}/tag")
    public ApiResponse<Conversation> setTag(@PathVariable Long id, @RequestBody TagReq req) {
        Conversation conversation = conversationService.getConversation(
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        String tag = req != null && req.getTag() != null ? req.getTag().trim() : "";
        if (tag.length() > 16) {
            throw new com.ragagent.common.BizException(400, "标签不能超过 16 个字符");
        }
        if (tag.contains("<") || tag.contains(">")) {
            throw new com.ragagent.common.BizException(400, "标签不能包含 < 或 > 尖括号");
        }
        jdbcTemplate.update("UPDATE conversation SET tag = ? WHERE id = ? AND tenant_id = ? AND user_id = ?",
                tag.isEmpty() ? null : tag, id, TenantContext.getTenantId(), TenantContext.getUserId());
        conversation.setTag(tag.isEmpty() ? null : tag);
        return ApiResponse.ok(conversation);
    }

    /** 消息内容级全文搜索：返回命中的会话与上下文片段 */
    @GetMapping("/search")
    public ApiResponse<List<Map<String, Object>>> searchMessages(@RequestParam String q) {
        String keyword = q == null ? "" : q.trim();
        if (keyword.length() < 1) {
            return ApiResponse.ok(List.of());
        }
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT m.id, m.conversation_id, c.title, m.content, m.created_at FROM message m "
                        + "JOIN conversation c ON c.id = m.conversation_id "
                        + "WHERE c.tenant_id = ? AND c.user_id = ? AND m.content ILIKE ? "
                        + "ORDER BY m.id DESC LIMIT 50",
                (rs, rowNum) -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("messageId", rs.getLong("id"));
                    m.put("conversationId", rs.getLong("conversation_id"));
                    m.put("title", rs.getString("title"));
                    m.put("snippet", snippet(rs.getString("content"), keyword));
                    m.put("createdAt", rs.getTimestamp("created_at") != null
                            ? rs.getTimestamp("created_at").toLocalDateTime().toString() : null);
                    return m;
                }, TenantContext.getTenantId(), TenantContext.getUserId(), "%" + keyword + "%");
        return ApiResponse.ok(rows);
    }

    private void validateFolderName(String name) {
        if (name.isEmpty() || name.length() > 64) {
            throw new com.ragagent.common.BizException(400, "文件夹名称需为 1-64 个字符");
        }
        if (name.contains("<") || name.contains(">")) {
            throw new com.ragagent.common.BizException(400, "名称不能包含 < 或 > 尖括号");
        }
    }

    private String snippet(String content, String keyword) {
        if (content == null) return "";
        int idx = content.toLowerCase().indexOf(keyword.toLowerCase());
        if (idx < 0) {
            return content.length() > 80 ? content.substring(0, 80) + "…" : content;
        }
        int start = Math.max(0, idx - 30);
        int end = Math.min(content.length(), idx + keyword.length() + 50);
        return (start > 0 ? "…" : "") + content.substring(start, end) + (end < content.length() ? "…" : "");
    }
}
