package com.ragagent.agent;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class QueryRewriterTest {

    @Test
    void followUpWithPronoun_shouldIncludePreviousQuestion() {
        String rewritten = QueryRewriter.buildRetrievalQuery(
                "那它的保修呢", List.of("iPhone 15 的保修政策是什么？"));
        assertTrue(rewritten.contains("iPhone 15 的保修政策是什么？"));
        assertTrue(rewritten.contains("那它的保修呢"));
        assertTrue(rewritten.startsWith("iPhone 15"));
    }

    @Test
    void standaloneLongQuestion_shouldStayUnchanged() {
        String q = "请介绍一下差旅报销标准以及需要提交哪些发票材料";
        assertEquals(q, QueryRewriter.buildRetrievalQuery(q, List.of("入职流程是什么？")));
    }

    @Test
    void followUpChain_shouldWalkBackToSubstantiveQuestion() {
        String rewritten = QueryRewriter.buildRetrievalQuery(
                "那它的保修呢", List.of("iPhone 15 的屏幕是什么材质？", "那它的电池呢"));
        assertTrue(rewritten.contains("iPhone 15 的屏幕是什么材质？"));
        assertTrue(rewritten.contains("那它的电池呢"));
        assertTrue(rewritten.contains("那它的保修呢"));
    }

    @Test
    void noHistory_shouldReturnOriginalQuestion() {
        assertEquals("那它的保修呢", QueryRewriter.buildRetrievalQuery("那它的保修呢", List.of()));
        assertEquals("那它的保修呢", QueryRewriter.buildRetrievalQuery("那它的保修呢", null));
    }

    @Test
    void regenerateDuplicateQuestion_shouldNotRepeatItself() {
        String rewritten = QueryRewriter.buildRetrievalQuery(
                "那它的保修呢", List.of("iPhone 15 的保修政策是什么？", "那它的保修呢"));
        assertEquals("iPhone 15 的保修政策是什么？ 那它的保修呢", rewritten);
    }

    @Test
    void englishFollowUp_shouldBeRewritten() {
        String rewritten = QueryRewriter.buildRetrievalQuery(
                "What about its warranty?", List.of("What is the iPhone 15 warranty policy?"));
        assertTrue(rewritten.contains("What is the iPhone 15 warranty policy?"));
        assertTrue(rewritten.contains("What about its warranty?"));
    }

    @Test
    void englishStandaloneQuestion_shouldStayUnchanged() {
        String q = "Please explain the travel reimbursement policy in detail";
        assertEquals(q, QueryRewriter.buildRetrievalQuery(q, List.of("What is the onboarding process?")));
    }
}
