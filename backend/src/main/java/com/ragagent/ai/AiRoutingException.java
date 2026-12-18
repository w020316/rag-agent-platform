package com.ragagent.ai;

/**
 * 多通道故障转移失败异常：message 已是面向用户的友好文案（含已尝试通道数），
 * ModelErrorMessages 会直接透出该文案而不再二次映射。
 */
public class AiRoutingException extends RuntimeException {

    private final String friendlyMessage;

    public AiRoutingException(String friendlyMessage) {
        super(friendlyMessage);
        this.friendlyMessage = friendlyMessage;
    }

    public String getFriendlyMessage() {
        return friendlyMessage;
    }
}
