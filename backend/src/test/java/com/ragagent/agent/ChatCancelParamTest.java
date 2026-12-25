package com.ragagent.agent;

import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.observability.TraceService;
import com.ragagent.rag.HybridSearchService;
import com.ragagent.rag.RerankService;
import com.ragagent.security.TenantContext;
import com.ragagent.session.ConversationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ChatCancelParamTest {

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private ChatController controller(ConversationService conversationService) {
        return new ChatController(
                mock(com.ragagent.config.RuntimeConfigService.class),
                null,
                mock(HybridSearchService.class),
                mock(RerankService.class),
                conversationService,
                mock(TraceService.class),
                mock(AgentTools.class),
                mock(JdbcTemplate.class)
        );
    }

    @Test
    void cancelChatRejectsNonNumericConversationIdInsteadOfCancellingAll() {
        TenantContext.set(new TenantContext.UserPrincipal(1L, 42L, "u", "user"));
        ConversationService conversationService = mock(ConversationService.class);
        ChatController controller = controller(conversationService);

        for (Object invalid : new Object[]{"abc", "12abc", "-5", true, Map.of("id", 1)}) {
            BizException ex = assertThrows(BizException.class,
                    () -> controller.cancelChat(Map.of("conversationId", invalid)));
            assertEquals(400, ex.getCode());
            assertEquals("conversationId 必须是数字", ex.getMessage());
        }
        verifyNoInteractions(conversationService);

        // 纯数字字符串正常解析为会话 ID 查询（不存在时不走全量取消分支）
        ApiResponse<Map<String, Object>> resp = controller.cancelChat(Map.of("conversationId", "123"));
        assertNotNull(resp);
        verify(conversationService).getConversation(123L, 42L, 1L);
        assertEquals(Boolean.FALSE, resp.getData().get("cancelled"));
    }
}
