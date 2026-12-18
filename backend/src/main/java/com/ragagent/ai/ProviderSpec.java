package com.ragagent.ai;

/**
 * 单个模型通道声明（主通道或 AI_FALLBACKS 解析出的备用通道）。
 * embeddingModel 可为空表示该通道只提供对话能力。
 */
public record ProviderSpec(String name, String baseUrl, String apiKey, String chatModel, String embeddingModel) {

    public boolean hasChat() {
        return chatModel != null && !chatModel.isBlank();
    }

    public boolean hasEmbedding() {
        return embeddingModel != null && !embeddingModel.isBlank();
    }
}
