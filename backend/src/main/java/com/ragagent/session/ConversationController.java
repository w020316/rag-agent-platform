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
                        m.getCreatedAt()
                ))
                .toList();
        return ApiResponse.ok(items);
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

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        conversationService.deleteConversation(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId()
        );
        return ApiResponse.ok(null);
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
    public ApiResponse<Void> deleteAll() {
        conversationService.deleteAllConversations(
                TenantContext.getTenantId(),
                TenantContext.getUserId()
        );
        return ApiResponse.ok(null);
    }

    /** 开启 / 获取会话分享链接（只读公开页） */
    @PostMapping("/{id}/share")
    public ApiResponse<Map<String, Object>> share(@PathVariable Long id) {
        String token = conversationService.enableShare(
                id, TenantContext.getTenantId(), TenantContext.getUserId());
        return ApiResponse.ok(Map.of("token", token));
    }

    /** 取消分享：旧分享链接立即失效 */
    @DeleteMapping("/{id}/share")
    public ApiResponse<Void> unshare(@PathVariable Long id) {
        conversationService.disableShare(id, TenantContext.getTenantId(), TenantContext.getUserId());
        return ApiResponse.ok(null);
    }
}
