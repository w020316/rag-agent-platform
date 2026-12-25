package com.ragagent.agent;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ChatControllerSanitizeAndCodeTest {

    @Test
    void sanitizeAssistantTextShouldStripThinkTagsMarkersKbIdAndEnglishCot() {
        assertEquals("最终答案", ChatController.sanitizeAssistantText("<think>让我思考一下内部逻辑</think>最终答案"));
        assertEquals("", ChatController.sanitizeAssistantText("<think>还没闭合的思维链内容"));
        assertEquals("好的", ChatController.sanitizeAssistantText("</think>好的"));
        assertEquals("知识库（当前知识库）参数正常", ChatController.sanitizeAssistantText("知识库（kbId=55）参数正常"));
        assertEquals("参数为 当前知识库", ChatController.sanitizeAssistantText("参数为 kbId: 42"));
        assertEquals("保修期为两年", ChatController.sanitizeAssistantText("The user is asking about warranty. 保修期为两年"));
        assertEquals("", ChatController.sanitizeAssistantText("Let me analyze the question carefully"));
        assertEquals("答案如下", ChatController.sanitizeAssistantText("[参考资料]答案如下"));
    }

    @Test
    void safeEmitEndShouldHoldBackPartialTagsMarkersAndKbIdAssignment() {
        assertEquals(2, ChatController.safeEmitEnd("正文<thi"));
        assertEquals(2, ChatController.safeEmitEnd("正文[参考资料"));
        assertEquals(2, ChatController.safeEmitEnd("正文kbId="));
        assertEquals(2, ChatController.safeEmitEnd("正文kbId=12"));
        assertEquals(4, ChatController.safeEmitEnd("正文内容"));
    }

    @Test
    void exactCodeMatchingShouldDelegateToSharedRetrievalRules() {
        assertTrue(ChatController.hasExactCodeMatch("POLAR-771 的报错原因", "型号 polar-771 出现 ERR500"));
        assertTrue(ChatController.hasExactCodeMatch("设备 ERR500 怎么处理", "遇到 err500 时重启"));
        assertFalse(ChatController.hasExactCodeMatch("保修政策是什么", "本产品保修期为两年"));
        List<String> tokens = ChatController.extractCodeTokens("请问 POLAR-771 和 X-2000 的区别");
        assertEquals(List.of("polar-771", "x-2000"), tokens);
    }

    @Test
    void persistenceDecisionShouldCoverAbortTimeoutAndUpstreamFailure() {
        assertFalse(ChatController.shouldPersistAssistant(false, false, false, ""));
        assertFalse(ChatController.shouldPersistAssistant(false, false, false, "好"));
        assertTrue(ChatController.shouldPersistAssistant(false, false, false, "已发出的回答前缀"));
        assertFalse(ChatController.shouldPersistAssistant(false, false, true, "重新生成中断的内容"));
        assertFalse(ChatController.shouldPersistAssistant(false, true, false, "上游异常前的半截内容"));
    }
}
