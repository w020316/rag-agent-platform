package com.ragagent.session;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class ConversationService {

    private final ConversationMapper conversationMapper;
    private final MessageMapper messageMapper;
    private final ObjectMapper objectMapper;

    public Conversation createConversation(Long tenantId, Long userId, Long kbId, String title) {
        Conversation conversation = new Conversation();
        conversation.setTenantId(tenantId);
        conversation.setUserId(userId);
        conversation.setKbId(kbId);
        conversation.setTitle(title != null && !title.isBlank() ? title.trim() : "新对话");
        conversation.setCreatedAt(java.time.LocalDateTime.now());
        conversationMapper.insert(conversation);
        return conversation;
    }

    public List<Conversation> listConversations(Long tenantId, Long userId) {
        return conversationMapper.selectList(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId)
                .orderByDesc(Conversation::getPinned)
                .orderByDesc(Conversation::getId));
    }

    /** 置顶/取消置顶（M-9） */
    public Conversation setPinned(Long conversationId, Long tenantId, Long userId, boolean pinned) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        conversation.setPinned(pinned);
        conversationMapper.updateById(conversation);
        return conversation;
    }

    /** 清空全部历史对话（M-9） */
    public void deleteAllConversations(Long tenantId, Long userId) {
        List<Long> ids = conversationMapper.selectList(new LambdaQueryWrapper<Conversation>()
                        .eq(Conversation::getTenantId, tenantId)
                        .eq(Conversation::getUserId, userId)
                        .select(Conversation::getId))
                .stream().map(Conversation::getId).toList();
        if (!ids.isEmpty()) {
            messageMapper.delete(new LambdaQueryWrapper<Message>()
                    .in(Message::getConversationId, ids));
            conversationMapper.delete(new LambdaQueryWrapper<Conversation>()
                    .eq(Conversation::getTenantId, tenantId)
                    .eq(Conversation::getUserId, userId));
        }
    }

    public Conversation getConversation(Long conversationId, Long tenantId, Long userId) {
        Conversation conversation = conversationMapper.selectOne(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId));
        if (conversation == null) {
            throw new BizException(404, "对话不存在或无权限");
        }
        return conversation;
    }

    public List<Message> loadRecentMessages(Long conversationId, int limit) {
        if (conversationId == null || limit <= 0) {
            return List.of();
        }
        List<Message> recentDesc = messageMapper.selectList(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId)
                .orderByDesc(Message::getId)
                .last("LIMIT " + limit));
        Collections.reverse(recentDesc);
        return recentDesc;
    }

    public List<Message> listMessages(Long conversationId, Long tenantId, Long userId) {
        getConversation(conversationId, tenantId, userId);
        return messageMapper.selectList(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId)
                .orderByAsc(Message::getId));
    }

    public Message saveUserMessage(Long conversationId, String content) {
        Message message = new Message();
        message.setConversationId(conversationId);
        message.setRole("user");
        message.setContent(content);
        messageMapper.insert(message);
        return message;
    }

    public Message saveAssistantMessage(Long conversationId, String content, Object citations) {
        return saveAssistantMessage(conversationId, content, citations, null);
    }

    public Message saveAssistantMessage(Long conversationId, String content, Object citations, Object toolCalls) {
        Message message = new Message();
        message.setConversationId(conversationId);
        message.setRole("assistant");
        message.setContent(content != null ? content : "");
        if (citations != null) {
            try {
                message.setCitations(objectMapper.writeValueAsString(citations));
            } catch (JsonProcessingException e) {
                log.warn("Failed to serialize citations for conversationId={}", conversationId, e);
            }
        }
        if (toolCalls != null) {
            try {
                // 空列表不落库，避免历史消息出现空 tool_calls
                if (toolCalls instanceof List<?> list && list.isEmpty()) {
                    // skip
                } else {
                    message.setToolCalls(objectMapper.writeValueAsString(toolCalls));
                }
            } catch (JsonProcessingException e) {
                log.warn("Failed to serialize toolCalls for conversationId={}", conversationId, e);
            }
        }
        messageMapper.insert(message);
        return message;
    }

    public Conversation renameConversation(Long conversationId, Long tenantId, Long userId, String title) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        if (title == null || title.isBlank()) {
            throw new BizException(400, "对话标题不能为空");
        }
        conversation.setTitle(title.trim());
        conversationMapper.updateById(conversation);
        return conversation;
    }

    /** 生成 / 复用会话公开分享 token（分享只读链接） */
    public String enableShare(Long conversationId, Long tenantId, Long userId) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        String token = conversation.getShareToken();
        if (token == null || token.isBlank()) {
            token = randomToken();
            Conversation update = new Conversation();
            update.setId(conversationId);
            update.setShareToken(token);
            conversationMapper.updateById(update);
        }
        return token;
    }

    /** 取消分享：清空 token 后旧链接立即失效 */
    public void disableShare(Long conversationId, Long tenantId, Long userId) {
        getConversation(conversationId, tenantId, userId);
        conversationMapper.update(null, new LambdaUpdateWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId)
                .set(Conversation::getShareToken, null));
    }

    /** 公开分享内容：仅返回标题与消息，不暴露租户、用户与内部 ID */
    public Map<String, Object> getSharedConversation(String token) {
        if (token == null || token.isBlank()) {
            throw new BizException(404, "分享链接无效或已取消");
        }
        Conversation conversation = conversationMapper.selectOne(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getShareToken, token));
        if (conversation == null) {
            throw new BizException(404, "分享链接无效或已取消");
        }
        List<Message> messages = messageMapper.selectList(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversation.getId())
                .orderByAsc(Message::getId));
        List<Map<String, Object>> items = messages.stream().map(m -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("role", m.getRole());
            item.put("content", m.getContent());
            item.put("citations", parseJsonArray(m.getCitations()));
            item.put("createdAt", m.getCreatedAt() != null ? m.getCreatedAt().toString() : null);
            return item;
        }).toList();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("title", conversation.getTitle());
        data.put("createdAt", conversation.getCreatedAt() != null ? conversation.getCreatedAt().toString() : null);
        data.put("messages", items);
        return data;
    }

    private List<Object> parseJsonArray(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private String randomToken() {
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder(32);
        for (int i = 0; i < 32; i++) {
            sb.append("0123456789abcdef".charAt(random.nextInt(16)));
        }
        return sb.toString();
    }

    public void deleteConversation(Long conversationId, Long tenantId, Long userId) {
        getConversation(conversationId, tenantId, userId);
        messageMapper.delete(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId));
        conversationMapper.delete(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId));
    }
}
