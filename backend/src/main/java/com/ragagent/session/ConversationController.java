package com.ragagent.session;

import com.ragagent.common.ApiResponse;
import com.ragagent.security.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/conversations")
@RequiredArgsConstructor
public class ConversationController {

    private final ConversationService conversationService;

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

    @GetMapping("/{id}/messages")
    public ApiResponse<List<Message>> listMessages(@PathVariable Long id) {
        return ApiResponse.ok(conversationService.listMessages(
                id,
                TenantContext.getTenantId(),
                TenantContext.getUserId()
        ));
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
}
