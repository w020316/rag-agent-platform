package com.ragagent.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Component
public class JwtTokenProvider {

    private final SecretKey key;
    private final long expirationMs;

    public JwtTokenProvider(
            @Value("${jwt.secret}") String secret,
            @Value("${jwt.expiration-ms}") long expirationMs) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.expirationMs = expirationMs;
    }

    public String generateToken(Long userId, Long tenantId, String username, String role) {
        return generateToken(userId, tenantId, username, role, "OWNER");
    }

    public String generateToken(Long userId, Long tenantId, String username, String role, String tenantRole) {
        Date now = new Date();
        Date expiry = new Date(now.getTime() + expirationMs);
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("tenantId", tenantId)
                .claim("username", username)
                .claim("role", role != null ? role : "user")
                .claim("tenantRole", tenantRole != null ? tenantRole : "MEMBER")
                .issuedAt(now)
                .expiration(expiry)
                .signWith(key)
                .compact();
    }

    public String generateToken(Long userId, Long tenantId, String username) {
        return generateToken(userId, tenantId, username, "user");
    }

    public TenantContext.UserPrincipal parseToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
        Long userId = Long.parseLong(claims.getSubject());
        Long tenantId = claims.get("tenantId", Long.class);
        String username = claims.get("username", String.class);
        String role = claims.get("role", String.class);
        String tenantRole = claims.get("tenantRole", String.class);
        return new TenantContext.UserPrincipal(userId, tenantId, username,
                role != null ? role : "user", tenantRole != null ? tenantRole : "OWNER");
    }
}
