package com.ragagent.session;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ConversationServiceTest {

    @Mock
    private ConversationMapper conversationMapper;
    @Mock
    private MessageMapper messageMapper;
    @Mock
    private org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;

    private ConversationService conversationService;

    @BeforeEach
    void setUp() {
        conversationService = new ConversationService(conversationMapper, messageMapper, new ObjectMapper(), passwordEncoder);
    }

    @Test
    void createConversation_shouldDefaultBlankTitleAndInsert() {
        Conversation result = conversationService.createConversation(1L, 2L, 3L, "   ");

        assertEquals(1L, result.getTenantId());
        assertEquals(2L, result.getUserId());
        assertEquals(3L, result.getKbId());
        assertEquals("新对话", result.getTitle());
        verify(conversationMapper).insert(any(Conversation.class));
    }

    @Test
    void saveUserAndAssistantMessages_shouldPersistWithCitations() {
        Message userMsg = conversationService.saveUserMessage(10L, "你好");
        assertEquals("user", userMsg.getRole());
        assertEquals("你好", userMsg.getContent());

        Message assistantMsg = conversationService.saveAssistantMessage(10L, "回答内容", List.of("doc1"));
        assertEquals("assistant", assistantMsg.getRole());
        assertEquals("回答内容", assistantMsg.getContent());
        assertEquals("[\"doc1\"]", assistantMsg.getCitations());

        verify(messageMapper, times(2)).insert(any(Message.class));
    }

    @Test
    void loadRecentMessages_shouldReverseDescOrderToChronological() {
        Message m2 = new Message();
        m2.setId(2L);
        m2.setContent("second");
        Message m1 = new Message();
        m1.setId(1L);
        m1.setContent("first");

        when(messageMapper.selectList(any(LambdaQueryWrapper.class)))
                .thenReturn(new ArrayList<>(List.of(m2, m1)));

        List<Message> loaded = conversationService.loadRecentMessages(10L, 5);
        assertEquals(2, loaded.size());
        assertEquals(1L, loaded.get(0).getId());
        assertEquals(2L, loaded.get(1).getId());
    }

    @Test
    void getConversation_shouldThrow404WhenNotFound() {
        when(conversationMapper.selectOne(any(LambdaQueryWrapper.class))).thenReturn(null);
        BizException ex = assertThrows(BizException.class,
                () -> conversationService.getConversation(99L, 1L, 2L));
        assertEquals(404, ex.getCode());
    }
}
