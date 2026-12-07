package com.ragagent.observability;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.security.TenantContext;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.List;

@RestController
@RequestMapping("/api/traces")
@RequiredArgsConstructor
public class TraceController {

    private final TraceService traceService;
    private final ObjectMapper objectMapper;

    @Data
    @AllArgsConstructor
    public static class TraceItem {
        private Long id;
        private Long conversationId;
        private Long kbId;
        private String query;
        private List<Long> chunkIds;
        private Long latencyMs;
        private Integer tokenUsage;
        private LocalDateTime createdAt;
    }

    @GetMapping
    public ApiResponse<List<TraceItem>> list(@RequestParam(defaultValue = "20") int limit) {
        Long tenantId = TenantContext.getTenantId();
        List<RagTrace> traces = traceService.listTraces(tenantId, limit);
        List<TraceItem> items = traces.stream().map(t -> new TraceItem(
                t.getId(),
                t.getConversationId(),
                t.getKbId(),
                t.getQuery(),
                parseChunkIds(t.getRetrievedChunkIds()),
                t.getLatencyMs(),
                t.getTokenUsage(),
                t.getCreatedAt()
        )).toList();
        return ApiResponse.ok(items);
    }

    private List<Long> parseChunkIds(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }
}
