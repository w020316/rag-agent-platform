package com.ragagent.observability;

import com.ragagent.common.ApiResponse;
import com.ragagent.security.TenantContext;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/traces")
@RequiredArgsConstructor
public class TraceController {

    private final TraceService traceService;

    @GetMapping
    public ApiResponse<List<RagTrace>> list(@RequestParam(defaultValue = "20") int limit) {
        Long tenantId = TenantContext.getTenantId();
        return ApiResponse.ok(traceService.listTraces(tenantId, limit));
    }
}
