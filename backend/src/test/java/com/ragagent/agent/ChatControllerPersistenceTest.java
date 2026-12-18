package com.ragagent.agent;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/**
 * v2.8.1（QA 返工）回归：助手回答持久化策略必须区分
 * 正常完成 / 上游报错 / 用户中途停止 / 重新生成中止 / 首 token 前停止。
 */
class ChatControllerPersistenceTest {

    @Test
    void normalCompletion_shouldPersistNonEmptyContent() {
        assertTrue(ChatController.shouldPersistAssistant(true, false, false, "完整回答"));
        assertTrue(ChatController.shouldPersistAssistant(true, false, true, "重新生成的完整回答"));
        // 正常完成但内容为空不落库
        assertFalse(ChatController.shouldPersistAssistant(true, false, false, ""));
        assertFalse(ChatController.shouldPersistAssistant(true, false, false, null));
    }

    @Test
    void upstreamError_shouldNotPersistHalfResponse() {
        // 上游 429/5xx/流异常：即使已经输出了若干 token，也不得把半截回答保存为普通助手消息
        assertFalse(ChatController.shouldPersistAssistant(false, true, false, "已输出的半截回答内容"));
        // 重新生成场景遇到上游报错：同样不得覆盖原回答
        assertFalse(ChatController.shouldPersistAssistant(false, true, true, "已输出的半截回答内容"));
    }

    @Test
    void userStop_shouldKeepVisibleContentButDropTinyResidual() {
        // 用户中途停止：已输出可见内容保留既有行为
        assertTrue(ChatController.shouldPersistAssistant(false, false, false, "已经输出的回答内容"));
        // 首 token 前停止：空内容 / 1 字符残余不落库
        assertFalse(ChatController.shouldPersistAssistant(false, false, false, ""));
        assertFalse(ChatController.shouldPersistAssistant(false, false, false, "好"));
        assertFalse(ChatController.shouldPersistAssistant(false, false, false, "  a "));
    }

    @Test
    void regenerateStopped_shouldNotOverwriteOriginalAnswer() {
        // 重新生成被用户中止（非上游报错）：保留原回答，不保存半截
        assertFalse(ChatController.shouldPersistAssistant(false, false, true, "重新生成到一半的回答"));
    }
}
