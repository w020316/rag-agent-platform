package com.ragagent.agent;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * 多轮追问检索查询改写（B7）：追问句（"那它的保修呢"）本身缺少主语，直接用原文检索会漏召。
 * 纯启发式、零额外模型调用：识别追问后把最近几轮用户问题拼接成自包含的检索查询，
 * 仅用于向量/全文检索与重排；展示给模型和用户的仍是原始问题。
 */
public final class QueryRewriter {

    private static final int SHORT_FOLLOW_UP_MAX_CHARS = 14;
    private static final int SHORT_FOLLOW_UP_MAX_WORDS = 5;
    private static final int MAX_CONTEXT_TURNS = 2;
    private static final int MAX_PREV_CHARS = 200;
    private static final int MAX_QUERY_CHARS = 300;

    /** 以承接/转折词开头，通常是追问（这些词后直接跟中文正文，不能用 \b） */
    private static final Pattern CONTINUATION_PREFIX = Pattern.compile(
            "^(那么|那|还有|另外|然后|所以|但是|可是|不过|如果|继续|换一个|以及|同时)");

    private static final Pattern EN_CONTINUATION_PREFIX = Pattern.compile(
            "^(and|so|what about|how about|what else|also|then|but|more|next)\\b",
            Pattern.CASE_INSENSITIVE);

    /** 明确的回指词：长问题只有以指示词开头或含回指短语才视为追问，避免误伤普通长问题 */
    private static final Pattern ANAPHORA = Pattern.compile(
            "^(它|它们|其|该|此|这|那|上述|前面|刚才|上面)|它的|它们的|上述|刚才|前面提到的|上面的");

    private static final Pattern EN_ANAPHORA = Pattern.compile(
            "\\b(it|its|they|them|their|this|that|these|those|such|above|former|latter)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern CJK = Pattern.compile("[\\u4e00-\\u9fff]");

    private QueryRewriter() {
    }

    /**
     * @param question          本轮用户问题（原文）
     * @param priorUserMessages 历史用户消息，按时间升序（不含本轮）
     * @return 自包含的检索查询；非追问或无历史时原样返回
     */
    public static String buildRetrievalQuery(String question, List<String> priorUserMessages) {
        if (question == null) return "";
        String q = question.trim();
        if (q.isEmpty() || priorUserMessages == null || priorUserMessages.isEmpty()) return q;
        if (!isFollowUp(q)) return q;

        List<String> picked = new ArrayList<>();
        boolean hasSubstantive = false;
        for (int i = priorUserMessages.size() - 1; i >= 0 && picked.size() < MAX_CONTEXT_TURNS + 1; i--) {
            String prev = priorUserMessages.get(i);
            if (prev == null) continue;
            prev = prev.trim();
            if (prev.isEmpty() || prev.equals(q)) continue;
            String clipped = prev.length() > MAX_PREV_CHARS ? prev.substring(0, MAX_PREV_CHARS) : prev;
            picked.add(0, clipped);
            if (!isFollowUp(prev)) hasSubstantive = true;
            if (hasSubstantive && picked.size() >= MAX_CONTEXT_TURNS) break;
        }
        if (picked.isEmpty()) return q;

        String rewritten = (String.join(" ", picked) + " " + q).trim();
        return rewritten.length() > MAX_QUERY_CHARS ? rewritten.substring(0, MAX_QUERY_CHARS) : rewritten;
    }

    /** 是否像追问/省略主语的短句 */
    public static boolean isFollowUp(String question) {
        if (question == null) return false;
        String t = question.trim();
        if (t.isEmpty()) return false;
        boolean hasCjk = CJK.matcher(t).find();
        if (hasCjk) {
            if (t.length() <= SHORT_FOLLOW_UP_MAX_CHARS) return true;
            if (CONTINUATION_PREFIX.matcher(t).find()) return true;
            return ANAPHORA.matcher(t).find();
        }
        if (t.split("\\s+").length <= SHORT_FOLLOW_UP_MAX_WORDS) return true;
        if (EN_CONTINUATION_PREFIX.matcher(t).find()) return true;
        return EN_ANAPHORA.matcher(t).find();
    }
}
