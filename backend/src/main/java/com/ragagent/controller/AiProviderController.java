package com.ragagent.controller;

import com.ragagent.ai.AiProviderRouter;
import com.ragagent.common.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 模型通道状态（v2.8.0，需登录）：
 * 只暴露 name / role / model / status(UP|COOLING|DOWN) / cooldownRemainingSec / lastError，
 * 不返回 baseUrl、apiKey 等敏感配置。
 */
@RestController
@RequestMapping("/api/ai")
@RequiredArgsConstructor
public class AiProviderController {

    private final AiProviderRouter aiProviderRouter;

    @GetMapping("/providers")
    public ApiResponse<List<Map<String, Object>>> providers() {
        return ApiResponse.ok(aiProviderRouter.snapshot());
    }
}
