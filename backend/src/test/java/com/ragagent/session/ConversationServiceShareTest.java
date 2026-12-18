package com.ragagent.session;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;

/**
 * v2.8.0 / P2-5 分享回填与部分更新语义回归：
 * - expiresInHours 为 null 保持原有效期；0 改永久；&gt;0 从当前时刻重设；
 * - password 为 null/空保持原密码；非空则重新哈希；
 * - 分享信息接口不返回密码哈希。
 */
@ExtendWith(MockitoExtension.class)
class ConversationServiceShareTest {

    @Mock
    private ConversationMapper conversationMapper;
    @Mock
    private MessageMapper messageMapper;
    @Mock
    private PasswordEncoder passwordEncoder;

    private ConversationService service;

    /** LambdaUpdateWrapper 需要实体列缓存（纯单测无 MyBatis 上下文，手动初始化 TableInfo） */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, Conversation.class);
        TableInfoHelper.initTableInfo(assistant, Message.class);
    }

    @BeforeEach
    void setUp() {
        service = new ConversationService(conversationMapper, messageMapper, new ObjectMapper(), passwordEncoder);
    }

    private Conversation existingShare() {
        Conversation c = new Conversation();
        c.setId(5L);
        c.setTenantId(1L);
        c.setUserId(2L);
        c.setShareToken("tok-existing");
        c.setShareExpiresAt(LocalDateTime.now().plusDays(3));
        c.setSharePasswordHash("HASH-OLD");
        return c;
    }

    @Test
    void enableShare_withoutFields_shouldKeepExpiryAndPassword() {
        Conversation conversation = existingShare();
        LocalDateTime originalExpiry = conversation.getShareExpiresAt();
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        Conversation result = service.enableShare(5L, 1L, 2L, null, null);

        assertEquals("tok-existing", result.getShareToken());
        assertEquals(originalExpiry, result.getShareExpiresAt());
        assertEquals("HASH-OLD", result.getSharePasswordHash());
        verify(passwordEncoder, never()).encode(anyString());
        verify(conversationMapper).update(isNull(), any());
    }

    @Test
    void enableShare_zeroExpiry_shouldBecomePermanentWithoutTouchingPassword() {
        Conversation conversation = existingShare();
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        Conversation result = service.enableShare(5L, 1L, 2L, 0, "   ");

        assertNull(result.getShareExpiresAt());
        assertEquals("HASH-OLD", result.getSharePasswordHash());
        verify(passwordEncoder, never()).encode(anyString());
    }

    @Test
    void enableShare_positiveExpiry_shouldResetFromNow() {
        Conversation conversation = existingShare();
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        LocalDateTime before = LocalDateTime.now().plusHours(24).minusSeconds(5);
        Conversation result = service.enableShare(5L, 1L, 2L, 24, null);
        LocalDateTime after = LocalDateTime.now().plusHours(24).plusSeconds(5);

        assertTrue(result.getShareExpiresAt().isAfter(before));
        assertTrue(result.getShareExpiresAt().isBefore(after));
        assertEquals("HASH-OLD", result.getSharePasswordHash());
    }

    @Test
    void enableShare_newPassword_shouldReencodeWithoutChangingExpiry() {
        Conversation conversation = existingShare();
        LocalDateTime originalExpiry = conversation.getShareExpiresAt();
        when(conversationMapper.selectOne(any())).thenReturn(conversation);
        when(passwordEncoder.encode("abcd")).thenReturn("HASH-NEW");

        Conversation result = service.enableShare(5L, 1L, 2L, null, "abcd");

        assertEquals("HASH-NEW", result.getSharePasswordHash());
        assertEquals(originalExpiry, result.getShareExpiresAt());
    }

    @Test
    void enableShare_shortPassword_shouldReject400AndNotUpdate() {
        when(conversationMapper.selectOne(any())).thenReturn(existingShare());

        BizException ex = assertThrows(BizException.class,
                () -> service.enableShare(5L, 1L, 2L, null, "abc"));
        assertEquals(400, ex.getCode());
        verify(conversationMapper, never()).update(any(), any());
    }

    @Test
    void enableShare_shouldKeepExistingToken() {
        Conversation conversation = existingShare();
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        Conversation result = service.enableShare(5L, 1L, 2L, null, null);
        assertEquals("tok-existing", result.getShareToken());
    }

    @Test
    void getShareInfo_shouldReturnBackfillFieldsWithoutPasswordHash() {
        Conversation conversation = existingShare();
        conversation.setShareViewCount(7);
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        Map<String, Object> info = service.getShareInfo(5L, 1L, 2L);

        assertEquals(Boolean.TRUE, info.get("shared"));
        assertEquals("tok-existing", info.get("token"));
        assertEquals(Boolean.TRUE, info.get("hasPassword"));
        assertEquals(7, info.get("viewCount"));
        assertNotNull(info.get("expiresAt"));
        assertFalse(info.containsKey("sharePasswordHash"));
        assertFalse(info.containsKey("password"));
        info.values().forEach(v -> assertNotEquals("HASH-OLD", String.valueOf(v)));
    }

    @Test
    void getShareInfo_notShared_shouldReturnSharedFalseAndNullToken() {
        Conversation conversation = new Conversation();
        conversation.setId(6L);
        conversation.setTenantId(1L);
        conversation.setUserId(2L);
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        Map<String, Object> info = service.getShareInfo(6L, 1L, 2L);

        assertEquals(Boolean.FALSE, info.get("shared"));
        assertNull(info.get("token"));
        assertNull(info.get("expiresAt"));
        assertEquals(Boolean.FALSE, info.get("hasPassword"));
    }

    /** 到期时间接近边界（已过期）时，分享访问应返回 410 而不是可读内容（回归 404/410 语义） */
    @Test
    void getSharedConversation_expired_shouldReturn410() {
        Conversation conversation = existingShare();
        conversation.setShareExpiresAt(LocalDateTime.now().minus(Duration.ofMinutes(1)));
        when(conversationMapper.selectOne(any())).thenReturn(conversation);

        BizException ex = assertThrows(BizException.class,
                () -> service.getSharedConversation("tok-existing", null));
        assertEquals(410, ex.getCode());
    }
}
