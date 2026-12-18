package com.ragagent.ai;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;

import java.util.ArrayList;
import java.util.List;

/**
 * 向量模型（Embedding）的多通道故障转移包装：
 * 文档入库的批量 embedding 与查询 embedding 均受益；429/5xx/超时/连接失败时切换下一个配置了 embeddingModel 的通道。
 */
public class FailoverEmbeddingModel implements EmbeddingModel {

    private final AiProviderRouter router;

    public FailoverEmbeddingModel(AiProviderRouter router) {
        this.router = router;
    }

    @Override
    public Response<List<Embedding>> embedAll(List<TextSegment> segments) {
        List<AiProviderRuntime> candidates = router.embeddingCandidates();
        if (candidates.isEmpty()) {
            throw new AiRoutingException(
                    "当前未配置可用的向量模型通道，请检查 AI_EMBEDDING_BASE_URL / AI_EMBEDDING_API_KEY / AI_EMBEDDING_MODEL 配置");
        }
        List<String> tried = new ArrayList<>();
        Throwable lastError = null;
        for (AiProviderRuntime provider : candidates) {
            try {
                Response<List<Embedding>> response = provider.embeddingModel().embedAll(segments);
                router.recordSuccess(provider);
                return response;
            } catch (RuntimeException e) {
                lastError = e;
                tried.add(provider.name());
                if (UpstreamFailure.isRetryable(e)) {
                    router.recordFailure(provider, e);
                    continue;
                }
                throw e;
            }
        }
        throw new AiRoutingException(router.allFailedMessage("向量化", tried, lastError));
    }

    @Override
    public int dimension() {
        List<AiProviderRuntime> candidates = router.embeddingCandidates();
        if (candidates.isEmpty()) {
            return -1;
        }
        return candidates.get(0).embeddingModel().dimension();
    }
}
