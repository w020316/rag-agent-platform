package com.ragagent.config;

import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.RemoteIpValve;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ForwardHeadersConfigTest {

    @Test
    void applicationYamlShouldEnableNativeForwardHeadersStrategy() throws Exception {
        List<PropertySource<?>> sources = new YamlPropertySourceLoader()
                .load("application", new ClassPathResource("application.yml"));
        Object value = null;
        for (PropertySource<?> ps : sources) {
            if (ps.containsProperty("server.forward-headers-strategy")) {
                value = ps.getProperty("server.forward-headers-strategy");
            }
        }
        assertEquals("native", value, "application.yml 必须配置 server.forward-headers-strategy: native");
    }

    @Test
    void remoteIpValveShouldTrustLoopbackProxyXffButRejectSpoofedPublicPeerXff() throws Exception {
        RemoteIpValve valve = new RemoteIpValve();
        valve.setNext(mock(org.apache.catalina.Valve.class));
        org.apache.catalina.connector.Connector connector = mock(org.apache.catalina.connector.Connector.class);
        when(connector.getEnableLookups()).thenReturn(false);

        // 场景 1：来自本机/内网反代（127.0.0.1）的 XFF 应还原真实客户端 IP
        Request trustedReq = mock(Request.class);
        when(trustedReq.getConnector()).thenReturn(connector);
        org.apache.coyote.Request trustedCoyote = new org.apache.coyote.Request();
        trustedCoyote.getMimeHeaders().setValue("X-Forwarded-For").setString("203.0.113.55");
        when(trustedReq.getCoyoteRequest()).thenReturn(trustedCoyote);
        when(trustedReq.getRemoteAddr()).thenReturn("127.0.0.1");
        when(trustedReq.getHeader("X-Forwarded-For")).thenReturn("203.0.113.55");
        when(trustedReq.getHeaders(anyString())).thenAnswer(inv -> "X-Forwarded-For".equals(inv.getArgument(0))
                ? java.util.Collections.enumeration(java.util.List.of("203.0.113.55"))
                : java.util.Collections.emptyEnumeration());
        valve.invoke(trustedReq, mock(Response.class));
        verify(trustedReq, atLeastOnce()).setRemoteAddr("203.0.113.55");

        // 场景 2：公网直连对端（非 internal-proxies）伪造 XFF 不应被采信
        Request untrustedReq = mock(Request.class);
        when(untrustedReq.getConnector()).thenReturn(connector);
        org.apache.coyote.Request untrustedCoyote = new org.apache.coyote.Request();
        untrustedCoyote.getMimeHeaders().setValue("X-Forwarded-For").setString("1.2.3.4");
        when(untrustedReq.getCoyoteRequest()).thenReturn(untrustedCoyote);
        when(untrustedReq.getRemoteAddr()).thenReturn("198.51.100.77");
        when(untrustedReq.getHeader("X-Forwarded-For")).thenReturn("1.2.3.4");
        when(untrustedReq.getHeaders(anyString())).thenAnswer(inv -> "X-Forwarded-For".equals(inv.getArgument(0))
                ? java.util.Collections.enumeration(java.util.List.of("1.2.3.4"))
                : java.util.Collections.emptyEnumeration());
        valve.invoke(untrustedReq, mock(Response.class));
        verify(untrustedReq, never()).setRemoteAddr("1.2.3.4");
    }
}
