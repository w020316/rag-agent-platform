package com.ragagent.auth;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ragagent.common.ApiResponse;
import com.ragagent.common.BizException;
import com.ragagent.security.JwtTokenProvider;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final SysUserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final LoginAttemptService loginAttemptService;

    @Data
    public static class AuthRequest {
        @NotBlank(message = "用户名不能为空")
        @Size(min = 2, max = 64, message = "用户名长度需在 2 到 64 个字符之间")
        private String username;
        @NotBlank(message = "密码不能为空")
        @Size(min = 4, max = 128, message = "密码长度需在 4 到 128 个字符之间")
        private String password;
        private String email;
    }

    @PostMapping("/register")
    public ApiResponse<Map<String, Object>> register(@Valid @RequestBody AuthRequest req) {
        String username = req.getUsername().trim();
        Long count = userMapper.selectCount(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, username));
        if (count > 0) {
            throw new BizException(409, "用户名已存在");
        }
        SysUser user = new SysUser();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(req.getPassword()));
        user.setEmail(req.getEmail());
        user.setTenantId(0L);
        userMapper.insert(user);
        user.setTenantId(user.getId());
        userMapper.updateById(user);

        String token = jwtTokenProvider.generateToken(user.getId(), user.getTenantId(), user.getUsername());
        return ApiResponse.ok(Map.of("token", token, "username", user.getUsername(), "tenantId", user.getTenantId()));
    }

    @PostMapping("/login")
    public ApiResponse<Map<String, Object>> login(@Valid @RequestBody AuthRequest req) {
        String username = req.getUsername().trim();
        long now = System.currentTimeMillis();
        long lockMinutes = loginAttemptService.getRemainingLockMinutes(username, now);
        if (lockMinutes > 0) {
            throw new BizException(429, "登录失败次数过多，请 " + lockMinutes + " 分钟后再试");
        }

        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, username));
        if (user == null || !passwordEncoder.matches(req.getPassword(), user.getPasswordHash())) {
            int remaining = loginAttemptService.recordFailure(username, now);
            if (remaining <= 0) {
                throw new BizException(429, "连续登录失败次数过多，账号已临时锁定 15 分钟");
            }
            throw new BizException(401, "用户名或密码错误（还可尝试 " + remaining + " 次）");
        }
        loginAttemptService.recordSuccess(username);
        String token = jwtTokenProvider.generateToken(user.getId(), user.getTenantId(), user.getUsername());
        return ApiResponse.ok(Map.of("token", token, "username", user.getUsername(), "tenantId", user.getTenantId()));
    }
}
