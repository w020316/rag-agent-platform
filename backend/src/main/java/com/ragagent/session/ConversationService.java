package com.ragagent.session;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ragagent.common.BizException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.ArrayList;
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
    private final PasswordEncoder passwordEncoder;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    public Conversation createConversation(Long tenantId, Long userId, Long kbId, String title) {
        String cleanTitle = title != null && !title.isBlank() ? title.trim() : "新对话";
        if (cleanTitle.length() > 128) {
            throw new BizException(400, "对话标题不能超过 128 个字符");
        }
        if (cleanTitle.contains("<") || cleanTitle.contains(">")) {
            throw new BizException(400, "对话标题不能包含 < 或 > 尖括号");
        }
        validateKbOwnership(kbId, tenantId);
        Conversation conversation = new Conversation();
        conversation.setTenantId(tenantId);
        conversation.setUserId(userId);
        conversation.setKbId(kbId);
        conversation.setTitle(cleanTitle);
        conversation.setCreatedAt(java.time.LocalDateTime.now());
        conversationMapper.insert(conversation);
        return conversation;
    }

    private void validateKbOwnership(Long kbId, Long tenantId) {
        if (kbId != null && jdbcTemplate != null) {
            Long count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM knowledge_base WHERE id = ? AND tenant_id = ?",
                    Long.class, kbId, tenantId);
            if (count == null || count == 0) {
                throw new BizException(404, "知识库不存在或已被删除");
            }
        }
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

    /** 清空全部历史对话（M-9），默认解绑 Trace 但保留链路记录 */
    public void deleteAllConversations(Long tenantId, Long userId) {
        deleteAllConversations(tenantId, userId, false);
    }

    public void deleteAllConversations(Long tenantId, Long userId, boolean deleteTraces) {
        List<Long> ids = conversationMapper.selectList(new LambdaQueryWrapper<Conversation>()
                        .eq(Conversation::getTenantId, tenantId)
                        .eq(Conversation::getUserId, userId)
                        .select(Conversation::getId))
                .stream().map(Conversation::getId).toList();
        if (!ids.isEmpty()) {
            if (jdbcTemplate != null) {
                if (deleteTraces) {
                    jdbcTemplate.update("DELETE FROM rag_trace WHERE tenant_id = ? AND user_id = ? AND conversation_id IN "
                            + "(SELECT id FROM conversation WHERE tenant_id = ? AND user_id = ?)", tenantId, userId, tenantId, userId);
                } else {
                    jdbcTemplate.update("UPDATE rag_trace SET conversation_id = NULL WHERE tenant_id = ? AND user_id = ? "
                                    + "AND conversation_id IN (SELECT id FROM conversation WHERE tenant_id = ? AND user_id = ?)",
                            tenantId, userId, tenantId, userId);
                }
            }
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
        return saveAssistantMessage(conversationId, content, citations, toolCalls, false);
    }

    /**
     * 重新生成时（replaceLast=true）：若会话最后一条消息是助手消息则原地替换，
     * 避免历史记录出现重复回答；否则退化为新增。
     */
    public Message saveAssistantMessage(Long conversationId, String content, Object citations, Object toolCalls,
                                        boolean replaceLast) {
        Message message = new Message();
        if (replaceLast) {
            List<Message> tail = messageMapper.selectList(new LambdaQueryWrapper<Message>()
                    .eq(Message::getConversationId, conversationId)
                    .orderByDesc(Message::getId)
                    .last("LIMIT 1"));
            if (!tail.isEmpty() && "assistant".equals(tail.get(0).getRole())) {
                message = tail.get(0);
            } else {
                message = new Message();
            }
        }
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
        if (message.getId() != null) {
            messageMapper.updateById(message);
        } else {
            messageMapper.insert(message);
        }
        return message;
    }

    public Conversation renameConversation(Long conversationId, Long tenantId, Long userId, String title) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        if (title == null || title.isBlank()) {
            throw new BizException(400, "对话标题不能为空");
        }
        if (title.trim().length() > 128) {
            throw new BizException(400, "对话标题不能超过 128 个字符");
        }
        if (title.contains("<") || title.contains(">")) {
            throw new BizException(400, "对话标题不能包含 < 或 > 尖括号");
        }
        conversation.setTitle(title.trim());
        conversationMapper.updateById(conversation);
        return conversation;
    }

    /** 生成 / 复用会话公开分享 token（分享只读链接） */
    public Conversation enableShare(Long conversationId, Long tenantId, Long userId) {
        return enableShare(conversationId, tenantId, userId, null, null);
    }

    /**
     * 分享增强：可设置有效期与访问密码。
     * 重复开启时保留原 token（已发出的链接继续有效）。
     * v2.8.0 部分更新语义（修复「直接保存会静默改配置」）：
     * - expiresInHours 为 null：保持当前有效期不变；0：改为永久有效；>0：按小时数重设；
     * - password 为 null/空：保持当前访问密码不变（绝不返回明文哈希给前端）。
     */
    public Conversation enableShare(Long conversationId, Long tenantId, Long userId,
                                    Integer expiresInHours, String password) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        String token = conversation.getShareToken();
        if (token == null || token.isBlank()) {
            token = randomToken();
        }
        LocalDateTime newExpiresAt = conversation.getShareExpiresAt();
        if (expiresInHours != null) {
            if (expiresInHours < 0 || expiresInHours > 8760) {
                throw new BizException(400, "有效期需为 0（永久）或 1~8760 小时，超过一年请分次续期");
            }
            newExpiresAt = expiresInHours == 0 ? null : LocalDateTime.now().plusHours(expiresInHours);
        }
        String newPasswordHash = conversation.getSharePasswordHash();
        if (password != null && !password.isBlank()) {
            if (password.length() < 4 || password.length() > 32) {
                throw new BizException(400, "访问密码长度需在 4 到 32 个字符之间");
            }
            newPasswordHash = passwordEncoder.encode(password);
        }
        conversationMapper.update(null, new LambdaUpdateWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId)
                .set(Conversation::getShareToken, token)
                .set(Conversation::getShareExpiresAt, newExpiresAt)
                .set(Conversation::getSharePasswordHash, newPasswordHash));
        conversation.setShareToken(token);
        conversation.setShareExpiresAt(newExpiresAt);
        conversation.setSharePasswordHash(newPasswordHash);
        return conversation;
    }

    /** 当前会话的分享设置（不含密码/密码哈希，前端弹窗回填用） */
    public Map<String, Object> getShareInfo(Long conversationId, Long tenantId, Long userId) {
        Conversation conversation = getConversation(conversationId, tenantId, userId);
        boolean shared = conversation.getShareToken() != null && !conversation.getShareToken().isBlank();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("shared", shared);
        data.put("token", shared ? conversation.getShareToken() : null);
        data.put("expiresAt", conversation.getShareExpiresAt() != null
                ? conversation.getShareExpiresAt().toString() : null);
        data.put("hasPassword", conversation.getSharePasswordHash() != null
                && !conversation.getSharePasswordHash().isBlank());
        data.put("viewCount", conversation.getShareViewCount() != null ? conversation.getShareViewCount() : 0);
        data.put("lastViewedAt", conversation.getShareLastViewedAt() != null
                ? conversation.getShareLastViewedAt().toString() : null);
        return data;
    }

    /** 当前用户已开启分享的会话列表（含访问统计） */
    public List<Conversation> listShares(Long tenantId, Long userId) {
        return conversationMapper.selectList(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId)
                .isNotNull(Conversation::getShareToken)
                .orderByDesc(Conversation::getId));
    }

    /** 取消分享：清空 token 后旧链接立即失效 */
    public void disableShare(Long conversationId, Long tenantId, Long userId) {
        getConversation(conversationId, tenantId, userId);
        conversationMapper.update(null, new LambdaUpdateWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId)
                .set(Conversation::getShareToken, null)
                .set(Conversation::getShareExpiresAt, null)
                .set(Conversation::getSharePasswordHash, null)
                .set(Conversation::getShareViewCount, 0)
                .set(Conversation::getShareLastViewedAt, null));
    }

    /** 公开分享内容：校验有效期与访问密码，成功后累计访问次数；不暴露租户、用户与内部 ID */
    public Map<String, Object> getSharedConversation(String token) {
        return getSharedConversation(token, null);
    }

    public Map<String, Object> getSharedConversation(String token, String password) {
        if (token == null || token.isBlank()) {
            throw new BizException(404, "分享链接无效或已取消");
        }
        Conversation conversation = conversationMapper.selectOne(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getShareToken, token));
        if (conversation == null) {
            throw new BizException(404, "分享链接无效或已取消");
        }
        if (conversation.getShareExpiresAt() != null
                && conversation.getShareExpiresAt().isBefore(LocalDateTime.now())) {
            throw new BizException(410, "分享链接已过期，请联系分享者重新生成");
        }
        if (conversation.getSharePasswordHash() != null && !conversation.getSharePasswordHash().isBlank()) {
            if (password == null || password.isBlank()) {
                throw new BizException(401, "该分享已设置访问密码");
            }
            if (!passwordEncoder.matches(password, conversation.getSharePasswordHash())) {
                throw new BizException(401, "访问密码不正确");
            }
        }
        List<Message> messages = messageMapper.selectList(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversation.getId())
                .orderByAsc(Message::getId));
        List<Map<String, Object>> items = messages.stream().map(m -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("role", m.getRole());
            item.put("content", m.getContent());
            item.put("citations", parseJsonArray(m.getCitations()));
            item.put("toolCalls", parseJsonArray(m.getToolCalls()));
            item.put("createdAt", m.getCreatedAt() != null ? m.getCreatedAt().toString() : null);
            return item;
        }).toList();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("title", conversation.getTitle());
        data.put("createdAt", conversation.getCreatedAt() != null ? conversation.getCreatedAt().toString() : null);
        data.put("expiresAt", conversation.getShareExpiresAt() != null
                ? conversation.getShareExpiresAt().toString() : null);
        data.put("messages", items);
        // 成功访问后累计统计（失败/未通过密码不计数）
        conversationMapper.update(null, new LambdaUpdateWrapper<Conversation>()
                .eq(Conversation::getId, conversation.getId())
                .setSql("share_view_count = COALESCE(share_view_count, 0) + 1")
                .set(Conversation::getShareLastViewedAt, LocalDateTime.now()));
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
        deleteConversation(conversationId, tenantId, userId, false);
    }

    public void deleteConversation(Long conversationId, Long tenantId, Long userId, boolean deleteTraces) {
        getConversation(conversationId, tenantId, userId);
        unlinkOrDeleteTraces(conversationId, tenantId, userId, deleteTraces);
        messageMapper.delete(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId));
        conversationMapper.delete(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .eq(Conversation::getUserId, userId));
    }

    /** 管理员治理：仅按租户元数据删除任意成员会话，不开放正文读取 */
    public Conversation adminDeleteConversation(Long conversationId, Long tenantId, boolean deleteTraces) {
        List<Conversation> found = conversationMapper.selectList(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (found.isEmpty()) {
            throw new BizException(404, "会话不存在");
        }
        Conversation target = found.get(0);
        unlinkOrDeleteTraces(conversationId, tenantId, target.getUserId(), deleteTraces);
        messageMapper.delete(new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId));
        conversationMapper.delete(new LambdaQueryWrapper<Conversation>()
                .eq(Conversation::getId, conversationId)
                .eq(Conversation::getTenantId, tenantId));
        return target;
    }

    private void unlinkOrDeleteTraces(Long conversationId, Long tenantId, Long ownerUserId, boolean deleteTraces) {
        if (jdbcTemplate != null) {
            if (deleteTraces) {
                jdbcTemplate.update("DELETE FROM rag_trace WHERE conversation_id = ? AND tenant_id = ?",
                        conversationId, tenantId);
            } else {
                jdbcTemplate.update("UPDATE rag_trace SET conversation_id = NULL WHERE conversation_id = ? AND tenant_id = ?",
                        conversationId, tenantId);
            }
        }
    }
}
