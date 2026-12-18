package com.ragagent.ai;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.StreamingResponseHandler;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.chat.StreamingChatLanguageModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.chat.response.StreamingChatResponseHandler;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.*;

class FailoverModelsTest {

    private static AiProviderRuntime runtime(String name, String role,
                                             ChatLanguageModel chat,
                                             StreamingChatLanguageModel streaming,
                                             EmbeddingModel embedding) {
        return new AiProviderRuntime(
                new ProviderSpec(name, "http://" + name + "/v1", "k", "chat-model", "embed-model"),
                role, chat, streaming, embedding);
    }

    private static ChatLanguageModel okChat(String reply) {
        return new ChatLanguageModel() {
            @Override
            public ChatResponse chat(ChatRequest request) {
                return ChatResponse.builder().aiMessage(AiMessage.from(reply)).build();
            }

            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                return Response.from(AiMessage.from(reply));
            }
        };
    }

    private static ChatLanguageModel failingChat(String message) {
        return new ChatLanguageModel() {
            @Override
            public ChatResponse chat(ChatRequest request) {
                throw new RuntimeException(message);
            }

            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                throw new RuntimeException(message);
            }
        };
    }

    private static StreamingChatLanguageModel streaming(Function<StreamingChatResponseHandler, Boolean> behavior) {
        return new StreamingChatLanguageModel() {
            @Override
            public void chat(ChatRequest request, StreamingChatResponseHandler handler) {
                behavior.apply(handler);
            }

            @Override
            public void generate(List<ChatMessage> messages, StreamingResponseHandler<AiMessage> handler) {
                throw new UnsupportedOperationException();
            }
        };
    }

    private static EmbeddingModel embedding(Function<Integer, List<Embedding>> behavior) {
        return new EmbeddingModel() {
            private int calls = 0;

            @Override
            public Response<List<Embedding>> embedAll(List<TextSegment> segments) {
                calls++;
                return Response.from(behavior.apply(calls));
            }
        };
    }

    @Test
    void chat_shouldFailoverOn429AndCoolDownPrimary() {
        long[] now = {10_000L};
        AiProviderRuntime primary = runtime("primary", "primary",
                failingChat("OpenAiHttpException: 429 Too Many Requests"), null, null);
        AiProviderRuntime backup = runtime("freeai", "fallback", okChat("backup answer"), null, null);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backup), 60_000L, 300_000L, () -> now[0]);

        FailoverChatLanguageModel model = new FailoverChatLanguageModel(router);
        ChatResponse response = model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build());
        assertEquals("backup answer", response.aiMessage().text());

        // 主通道进入冷却，下次直接选中备用通道
        assertEquals(AiProviderRuntime.Status.COOLING, primary.currentStatus(now[0]));
        assertTrue(primary.cooldownRemainingSec(now[0]) > 0);
        List<AiProviderRuntime> candidates = router.chatCandidates();
        assertEquals(1, candidates.size());
        assertEquals("freeai", candidates.get(0).name());
    }

    @Test
    void chat_shouldNotFailoverOnNonRetryableError() {
        AiProviderRuntime primary = runtime("primary", "primary",
                failingChat("400 Bad Request: invalid parameter"), null, null);
        AtomicBoolean backupInvoked = new AtomicBoolean(false);
        ChatLanguageModel backupChat = new ChatLanguageModel() {
            @Override
            public ChatResponse chat(ChatRequest request) {
                backupInvoked.set(true);
                return ChatResponse.builder().aiMessage(AiMessage.from("nope")).build();
            }

            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                return Response.from(AiMessage.from("nope"));
            }
        };
        AiProviderRuntime backup = runtime("freeai", "fallback", backupChat, null, null);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backup), 60_000L, 300_000L, () -> 1L);
        FailoverChatLanguageModel model = new FailoverChatLanguageModel(router);
        assertThrows(RuntimeException.class,
                () -> model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build()));
        assertFalse(backupInvoked.get(), "参数类错误不应切换通道");
        assertEquals(AiProviderRuntime.Status.UP, primary.currentStatus(1L));
    }

    @Test
    void chat_allFailed_shouldExposeFriendlyMessageWithChannelCount() {
        AiProviderRuntime primary = runtime("primary", "primary", failingChat("429 RPM limit exceeded"), null, null);
        AiProviderRuntime backup = runtime("freeai", "fallback",
                failingChat("503 Service Unavailable"), null, null);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backup), 60_000L, 300_000L, () -> 1L);
        FailoverChatLanguageModel model = new FailoverChatLanguageModel(router);

        AiRoutingException ex = assertThrows(AiRoutingException.class,
                () -> model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build()));
        assertTrue(ex.getFriendlyMessage().contains("2 个模型通道"), ex.getFriendlyMessage());
        assertTrue(ex.getFriendlyMessage().contains("primary"));
        assertTrue(ex.getFriendlyMessage().contains("freeai"));
        // ModelErrorMessages 直接透出路由层的友好文案，不包含 Java 异常类名/裸 JSON
        String friendly = com.ragagent.common.ModelErrorMessages.friendly(ex);
        assertTrue(friendly.contains("模型通道"));
        assertFalse(friendly.contains("OpenAiHttpException"));
    }

    @Test
    void streaming_shouldSwitchProviderBeforeFirstToken() {
        AtomicBoolean backupInvoked = new AtomicBoolean(false);
        StreamingChatLanguageModel failingBeforeToken = streaming(handler -> {
            handler.onError(new RuntimeException("429 rate limit"));
            return true;
        });
        StreamingChatLanguageModel healthy = streaming(handler -> {
            backupInvoked.set(true);
            handler.onPartialResponse("hello ");
            handler.onPartialResponse("world");
            handler.onCompleteResponse(ChatResponse.builder().aiMessage(AiMessage.from("hello world")).build());
            return true;
        });
        AiProviderRuntime primary = runtime("primary", "primary", null, failingBeforeToken, null);
        AiProviderRuntime backup = runtime("freeai", "fallback", null, healthy, null);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backup), 60_000L, 300_000L, () -> 1L);
        FailoverStreamingChatLanguageModel model = new FailoverStreamingChatLanguageModel(router);

        List<String> tokens = new ArrayList<>();
        AtomicReference<ChatResponse> completed = new AtomicReference<>();
        AtomicReference<Throwable> error = new AtomicReference<>();
        model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build(), new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                tokens.add(partialResponse);
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
                completed.set(completeResponse);
            }

            @Override
            public void onError(Throwable t) {
                error.set(t);
            }
        });

        assertNull(error.get());
        assertTrue(backupInvoked.get(), "首个 token 前失败应切换到备用通道");
        assertEquals(List.of("hello ", "world"), tokens);
        assertNotNull(completed.get());
        assertEquals("hello world", completed.get().aiMessage().text());
        assertEquals(AiProviderRuntime.Status.COOLING, primary.currentStatus(1L));
    }

    @Test
    void streaming_shouldNotSwitchAfterTokenEmitted() {
        AtomicBoolean backupInvoked = new AtomicBoolean(false);
        StreamingChatLanguageModel failingAfterToken = streaming(handler -> {
            handler.onPartialResponse("partial ");
            handler.onError(new RuntimeException("503 Service Unavailable"));
            return true;
        });
        StreamingChatLanguageModel backup = streaming(handler -> {
            backupInvoked.set(true);
            handler.onCompleteResponse(ChatResponse.builder().aiMessage(AiMessage.from("backup")).build());
            return true;
        });
        AiProviderRuntime primary = runtime("primary", "primary", null, failingAfterToken, null);
        AiProviderRuntime backupRuntime = runtime("freeai", "fallback", null, backup, null);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backupRuntime), 60_000L, 300_000L, () -> 1L);
        FailoverStreamingChatLanguageModel model = new FailoverStreamingChatLanguageModel(router);

        List<String> tokens = new ArrayList<>();
        AtomicReference<Throwable> error = new AtomicReference<>();
        model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build(), new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                tokens.add(partialResponse);
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
                fail("已输出 token 后报错不应静默切换并完成");
            }

            @Override
            public void onError(Throwable t) {
                error.set(t);
            }
        });

        assertFalse(backupInvoked.get(), "已输出 token 后不得切换通道");
        assertEquals(List.of("partial "), tokens);
        assertNotNull(error.get(), "已输出 token 后应把错误交给调用方");
    }

    @Test
    void streaming_allFailedBeforeToken_shouldReportRoutingException() {
        StreamingChatLanguageModel failing = streaming(handler -> {
            handler.onError(new RuntimeException("429 Too Many Requests"));
            return true;
        });
        AiProviderRouter router = new AiProviderRouter(
                List.of(runtime("primary", "primary", null, failing, null),
                        runtime("freeai", "fallback", null, failing, null)),
                60_000L, 300_000L, () -> 1L);
        FailoverStreamingChatLanguageModel model = new FailoverStreamingChatLanguageModel(router);

        AtomicReference<Throwable> error = new AtomicReference<>();
        model.chat(ChatRequest.builder().messages(List.of(UserMessage.from("hi"))).build(), new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
            }

            @Override
            public void onError(Throwable t) {
                error.set(t);
            }
        });
        assertInstanceOf(AiRoutingException.class, error.get());
        assertTrue(error.get().getMessage().contains("2 个模型通道"), error.get().getMessage());
    }

    @Test
    void embedding_shouldFailoverAndReportChannelCountWhenAllFail() {
        List<Embedding> vector = List.of(Embedding.from(new float[]{0.1f, 0.2f}));
        EmbeddingModel failing = embedding(calls -> {
            throw new RuntimeException("429 rate limit");
        });
        EmbeddingModel healthy = embedding(calls -> vector);
        AiProviderRuntime primary = runtime("primary", "primary", null, null, failing);
        AiProviderRuntime backup = runtime("freeai", "fallback", null, null, healthy);
        AiProviderRouter router = new AiProviderRouter(List.of(primary, backup), 60_000L, 300_000L, () -> 1L);
        FailoverEmbeddingModel model = new FailoverEmbeddingModel(router);

        Response<List<Embedding>> response = model.embedAll(List.of(TextSegment.from("hello")));
        assertEquals(1, response.content().size());
        assertEquals(AiProviderRuntime.Status.COOLING, primary.currentStatus(1L));

        // 全部失败（备用通道也失败）时抛出含通道数的路由异常
        AiProviderRouter allFailRouter = new AiProviderRouter(
                List.of(runtime("primary", "primary", null, null, failing),
                        runtime("freeai", "fallback", null, null, failing)),
                60_000L, 300_000L, () -> 1L);
        FailoverEmbeddingModel failingModel = new FailoverEmbeddingModel(allFailRouter);
        AiRoutingException ex = assertThrows(AiRoutingException.class,
                () -> failingModel.embedAll(List.of(TextSegment.from("hello"))));
        assertTrue(ex.getFriendlyMessage().contains("2 个模型通道"), ex.getFriendlyMessage());
        assertTrue(ex.getFriendlyMessage().contains("向量化"));
    }
}
