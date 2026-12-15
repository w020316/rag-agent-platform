package com.ragagent.session;

import com.ragagent.common.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 会话公开分享（免登录只读）：
 * 通过随机 token 访问，不暴露租户、用户与内部 ID；取消分享后 token 立即失效。
 */
@RestController
@RequestMapping("/api/share")
@RequiredArgsConstructor
public class ShareController {

    private final ConversationService conversationService;

    @GetMapping("/{token}")
    public ApiResponse<Map<String, Object>> getShared(@PathVariable String token,
                                                      @RequestParam(required = false) String password) {
        return ApiResponse.ok(conversationService.getSharedConversation(token, password));
    }

    /** 访问密码通过请求体提交，避免出现在 URL 查询串与访问日志中 */
    @PostMapping("/{token}/access")
    public ApiResponse<Map<String, Object>> accessShared(@PathVariable String token,
                                                         @RequestBody(required = false) Map<String, Object> body) {
        String password = body != null && body.get("password") != null ? String.valueOf(body.get("password")) : null;
        return ApiResponse.ok(conversationService.getSharedConversation(token, password));
    }
}
