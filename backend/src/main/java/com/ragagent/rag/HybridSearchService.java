package com.ragagent.rag;

import com.ragagent.common.BizException;
import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.model.embedding.EmbeddingModel;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class HybridSearchService {

    private final EmbeddingModel embeddingModel;
    private final JdbcTemplate jdbcTemplate;

    /** 嵌入模型名（检索调试回显生效配置用） */
    @org.springframework.beans.factory.annotation.Value("${langchain4j.open-ai.embedding-model.model-name:BAAI/bge-m3}")
    private String embeddingModelName;

    private static final int RRF_K = 60;

    /** 当前嵌入模型名 */
    public String getEmbeddingModelName() {
        return embeddingModelName;
    }

    /** 当前嵌入向量维度；模型不可用时返回 -1（仅用于配置回显） */
    public int getEmbeddingDimension() {
        try {
            return embeddingModel.dimension();
        } catch (Exception e) {
            log.warn("Unable to resolve embedding dimension: {}", e.getMessage());
            return -1;
        }
    }

    /** 向量通道命中：分块 ID + 真实余弦相似度（包级可见以便测试构造） */
    record VectorHit(long id, double similarity) {}

    @Data
    public static class RetrievedChunk {
        private Long chunkId;
        private Long docId;
        /** 文档内分块序号（从 0 开始），用于面向用户的友好展示（B-8） */
        private Integer chunkIndex;
        private String fileName;
        private String content;
        private double score;
        private Double vectorScore;
        private Double fulltextScore;

        public RetrievedChunk() {
        }

        public RetrievedChunk(Long chunkId, Long docId, String content, double score) {
            this(chunkId, docId, content, score, null, null);
        }

        public RetrievedChunk(Long chunkId, Long docId, String content, double score, Double vectorScore, Double fulltextScore) {
            this.chunkId = chunkId;
            this.docId = docId;
            this.content = content;
            this.score = score;
            this.vectorScore = vectorScore;
            this.fulltextScore = fulltextScore;
        }
    }

    /**
     * 全库/文档概览检索：不依赖问题相似度，按文档均匀抽取代表性分块，
     * 用于「总结知识库核心内容」「介绍某文档」等总结型问题。
     */
    public List<RetrievedChunk> overview(Long kbId, Long tenantId, String fileNameKeyword, int limit) {
        StringBuilder sql = new StringBuilder(
                "SELECT id, doc_id, chunk_index, content, file_name FROM ("
                        + "SELECT c.id, c.doc_id, c.chunk_index, c.content, d.file_name, "
                        + "ROW_NUMBER() OVER (PARTITION BY c.doc_id ORDER BY c.chunk_index ASC) AS rn "
                        + "FROM kb_chunk c JOIN kb_document d ON d.id = c.doc_id "
                        + "WHERE c.kb_id = ? AND c.tenant_id = ?");
        List<Object> params = new ArrayList<>(List.of(kbId, tenantId));
        if (fileNameKeyword != null && !fileNameKeyword.isBlank()) {
            sql.append(" AND d.file_name ILIKE ?");
            params.add("%" + fileNameKeyword + "%");
        }
        sql.append(") t WHERE rn <= 3 ORDER BY doc_id ASC, chunk_index ASC LIMIT ?");
        params.add(Math.max(1, Math.min(limit, 60)));
        return jdbcTemplate.query(sql.toString(), (rs, rowNum) -> {
            RetrievedChunk chunk = new RetrievedChunk(
                    rs.getLong("id"),
                    rs.getLong("doc_id"),
                    rs.getString("content"),
                    1.0,
                    null,
                    null);
            chunk.setChunkIndex(rs.getInt("chunk_index"));
            chunk.setFileName(rs.getString("file_name"));
            return chunk;
        }, params.toArray());
    }

    /** 从问题中识别被明确提到的文档名（用于文档级总结） */
    public String findMentionedFile(Long kbId, Long tenantId, String question) {
        if (question == null || question.isBlank()) {
            return null;
        }
        String lower = question.toLowerCase(Locale.ROOT);
        List<String> names = jdbcTemplate.query(
                "SELECT file_name FROM kb_document WHERE kb_id = ? AND tenant_id = ? AND status = 'READY'",
                (rs, rowNum) -> rs.getString("file_name"), kbId, tenantId);
        for (String name : names) {
            if (name == null || name.isBlank()) continue;
            String base = name.contains(".") ? name.substring(0, name.lastIndexOf('.')) : name;
            if (lower.contains(name.toLowerCase(Locale.ROOT)) || lower.contains(base.toLowerCase(Locale.ROOT))) {
                return name;
            }
        }
        return null;
    }

    public List<RetrievedChunk> search(Long kbId, Long tenantId, String query, int topK) {
        Embedding queryEmbedding = embedQueryWithRetry(query);
        String vectorLiteral = toPgVectorLiteral(queryEmbedding.vector());
        List<String> ftsTerms = extractSearchTerms(query);

        // 1. 向量检索 Top 2*topK（同时取真实余弦相似度，而非排名分）
        List<VectorHit> vectorHits = jdbcTemplate.query(
                "SELECT id, 1 - (embedding <=> ?::vector) AS similarity FROM kb_chunk " +
                        "WHERE kb_id = ? AND tenant_id = ? ORDER BY embedding <=> ?::vector LIMIT ?",
                (rs, rowNum) -> new VectorHit(rs.getLong("id"), rs.getDouble("similarity")),
                vectorLiteral, kbId, tenantId, vectorLiteral, topK * 2
        );

        // 2. 全文检索 Top 2*topK；中文（无分词器）退化为子串匹配兜底通道
        //    兜底匹配按 CJK bigram / 英数词元拆分后多词 OR 匹配（整句子串几乎不可能命中，会导致全文分恒为 0）
        List<Long> ftsIds = new ArrayList<>(jdbcTemplate.query(
                "SELECT id FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND content_tsv @@ plainto_tsquery('simple', ?) " +
                        "ORDER BY ts_rank(content_tsv, plainto_tsquery('simple', ?)) DESC LIMIT ?",
                (rs, rowNum) -> rs.getLong("id"),
                kbId, tenantId, query, query, topK * 2
        ));
        if (!ftsTerms.isEmpty()) {
            Set<Long> seen = new HashSet<>(ftsIds);
            String likeClause = String.join(" OR ", Collections.nCopies(ftsTerms.size(), "content ILIKE ?"));
            Object[] likeParams = new Object[3 + ftsTerms.size()];
            likeParams[0] = kbId;
            likeParams[1] = tenantId;
            for (int i = 0; i < ftsTerms.size(); i++) {
                likeParams[2 + i] = "%" + ftsTerms.get(i) + "%";
            }
            likeParams[2 + ftsTerms.size()] = topK * 2;
            jdbcTemplate.query(
                    "SELECT id FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND (" + likeClause + ") LIMIT ?",
                    rs -> {
                        long id = rs.getLong("id");
                        if (seen.add(id)) {
                            ftsIds.add(id);
                        }
                    },
                    likeParams
            );
        }

        // 2.5 精确代号补充候选：在 RRF topK 截断之前，把按完整词边界包含精确代号的分块独立召回并入候选池。
        //     使用 Postgres 大小写不敏感正则 ~*（边界用 (^|[^A-Za-z0-9]) 表达，避免 POSIX 不支持 lookbehind），
        //     防止 P3 被 P301/P311 的子串命中稀释，同时严格绑定 kb_id + tenant_id 保证租户隔离。
        List<String> exactCodes = extractExactCodes(query);
        LinkedHashSet<Long> codeHitIds = new LinkedHashSet<>();
        for (String code : exactCodes) {
            if (codeHitIds.size() >= 30) break;
            try {
                String regex = "(^|[^A-Za-z0-9])" + escapePosixRegex(code) + "($|[^A-Za-z0-9])";
                List<Long> matched = jdbcTemplate.query(
                        "SELECT id FROM kb_chunk WHERE kb_id = ? AND tenant_id = ? AND content ~* ? LIMIT 30",
                        (rs, rowNum) -> rs.getLong("id"), kbId, tenantId, regex);
                if (matched != null) {
                    for (Long id : matched) {
                        if (id != null && codeHitIds.size() < 30) codeHitIds.add(id);
                    }
                }
            } catch (Exception e) {
                log.warn("Exact code candidate query failed for code {}: {}", code, e.getMessage());
            }
        }

        // 3. RRF 融合排序
        Map<Long, Double> rrfScores = new HashMap<>();
        Map<Long, Double> vectorRankScores = new HashMap<>();
        Set<Long> ftsHitIds = new HashSet<>(ftsIds);
        for (int i = 0; i < vectorHits.size(); i++) {
            VectorHit hit = vectorHits.get(i);
            long id = hit.id();
            rrfScores.merge(id, 1.0 / (RRF_K + i + 1), Double::sum);
            vectorRankScores.putIfAbsent(id, hit.similarity());
        }

        LinkedHashSet<Long> mergedIds = new LinkedHashSet<>(codeHitIds);
        rrfScores.entrySet().stream()
                .sorted(Map.Entry.<Long, Double>comparingByValue().reversed())
                .limit(topK)
                .map(Map.Entry::getKey)
                .forEach(mergedIds::add);
        List<Long> topIds = new ArrayList<>(mergedIds);

        if (topIds.isEmpty()) {
            return List.of();
        }

        String placeholders = String.join(",", Collections.nCopies(topIds.size(), "?"));
        String sql = "SELECT c.id, c.doc_id, c.chunk_index, c.content, d.file_name FROM kb_chunk c " +
                "LEFT JOIN kb_document d ON d.id = c.doc_id " +
                "WHERE c.id IN (" + placeholders + ") AND c.tenant_id = ?";
        List<Object> params = new ArrayList<>(topIds);
        params.add(tenantId);
        double topRrfFloor = 1.0 / (RRF_K + 1);
        List<RetrievedChunk> chunks = jdbcTemplate.query(sql, (rs, rowNum) -> {
            long id = rs.getLong("id");
            String content = rs.getString("content");
            // 全文通道得分：查询词元在原文中的覆盖率（0~1），仅对全文命中的分块计算
            Double fulltextScore = ftsHitIds.contains(id) ? termCoverage(ftsTerms, content) : 0.0;
            // 仅通过代号补充召回的分块没有向量相似度记录时保留 null，由代号豁免规则判断（不伪造 0 分）
            Double vectorScore = vectorRankScores.get(id);
            double baseScore = rrfScores.getOrDefault(id, 0.0);
            if (codeHitIds.contains(id)) {
                baseScore = Math.max(baseScore, topRrfFloor);
            }
            RetrievedChunk chunk = new RetrievedChunk(
                    id,
                    rs.getLong("doc_id"),
                    content,
                    baseScore,
                    vectorScore,
                    fulltextScore
            );
            chunk.setChunkIndex(rs.getInt("chunk_index"));
            chunk.setFileName(rs.getString("file_name"));
            return chunk;
        }, params.toArray());

        chunks.sort(Comparator.comparingDouble(RetrievedChunk::getScore).reversed());
        return chunks;
    }

    /**
     * 查询嵌入带重试与友好错误（严重 #1 修复）：
     * 上游 Embedding API（SiliconFlow 免费档）存在 RPM 限流，瞬时 429 会直接抛 OpenAiHttpException，
     * 旧实现无重试且异常落入兜底处理器变成裸 500。这里做 3 次退避重试，最终失败抛 BizException(503)。
     */
    private Embedding embedQueryWithRetry(String query) {
        RuntimeException lastError = null;
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                return embeddingModel.embed(query).content();
            } catch (RuntimeException e) {
                lastError = e;
                boolean retryable = com.ragagent.ai.UpstreamFailure.isRetryable(e)
                        || e instanceof com.ragagent.ai.AiRoutingException;
                log.warn("Query embedding attempt {}/3 failed (retryable={}): {}", attempt, retryable, e.getMessage());
                if (!retryable) {
                    break;
                }
                if (attempt < 3) {
                    long retryAfter = com.ragagent.ai.UpstreamFailure.retryAfterMillis(e);
                    long delay = retryAfter > 0 ? Math.min(retryAfter, 20_000L) : Math.min(2000L * attempt, 20_000L);
                    try {
                        Thread.sleep(delay);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        throw new BizException(503, com.ragagent.common.ModelErrorMessages.friendly(lastError));
    }

    /** 拆分检索词元：英数按连续词元，中文按 CJK 双字 bigram（长度 ≤2 的中文段整段保留） */    static List<String> extractSearchTerms(String query) {
        if (query == null || query.isBlank()) {
            return List.of();
        }
        String lower = query.toLowerCase(Locale.ROOT);
        LinkedHashSet<String> terms = new LinkedHashSet<>();
        StringBuilder latinRun = new StringBuilder();
        StringBuilder cjkRun = new StringBuilder();

        Runnable flushLatin = () -> {
            if (latinRun.length() > 0) {
                terms.add(latinRun.toString());
                latinRun.setLength(0);
            }
        };
        Runnable flushCjk = () -> {
            int n = cjkRun.length();
            if (n > 0) {
                if (n <= 2) {
                    terms.add(cjkRun.toString());
                } else {
                    for (int i = 0; i + 2 <= n; i++) {
                        terms.add(cjkRun.substring(i, i + 2));
                    }
                }
                cjkRun.setLength(0);
            }
        };

        for (int i = 0; i < lower.length(); i++) {
            char ch = lower.charAt(i);
            if (Character.UnicodeScript.of(ch) == Character.UnicodeScript.HAN) {
                flushLatin.run();
                cjkRun.append(ch);
            } else if (Character.isLetterOrDigit(ch)) {
                flushCjk.run();
                latinRun.append(ch);
            } else {
                flushLatin.run();
                flushCjk.run();
            }
        }
        flushLatin.run();
        flushCjk.run();
        // 过滤无意义单字符（如“的”单独成段已被 ≤2 规则保留，这里只过滤 1 字符英文碎片）
        terms.removeIf(t -> t.length() == 1 && !isCjkTerm(t));
        return new ArrayList<>(terms);
    }

    private static boolean isCjkTerm(String term) {
        return term.chars().anyMatch(c -> Character.UnicodeScript.of(c) == Character.UnicodeScript.HAN);
    }

    /** 计算词元在文本中的覆盖率（命中词元数 / 总词元数），用于全文通道得分 */
    static double termCoverage(List<String> terms, String content) {
        if (terms.isEmpty() || content == null || content.isBlank()) {
            return 0.0;
        }
        String lower = content.toLowerCase(Locale.ROOT);
        long matched = terms.stream().filter(lower::contains).count();
        return (double) matched / terms.size();
    }

    /**
     * 提取高置信精确代号（型号/短编号/代号）：同时含字母与数字、长度 2~40 的独立词元（如 P3、P5、X900），
     * 或带连字符/下划线且含字母与数字的组合（如 POLAR-771）。纯中文词、纯英文单词与纯数字不提取。
     */
    public static List<String> extractExactCodes(String query) {
        if (query == null || query.isBlank()) return List.of();
        LinkedHashSet<String> codes = new LinkedHashSet<>();
        java.util.regex.Matcher hyphenMatcher = java.util.regex.Pattern
                .compile("(?<![A-Za-z0-9])[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+(?![A-Za-z0-9])")
                .matcher(query);
        while (hyphenMatcher.find() && codes.size() < 5) {
            String token = hyphenMatcher.group();
            if (isLetterDigitCode(token, 3, 40)) codes.add(token);
        }
        if (codes.size() < 5) {
            java.util.regex.Matcher tokenMatcher = java.util.regex.Pattern
                    .compile("(?<![A-Za-z0-9])[A-Za-z0-9]{2,40}(?![A-Za-z0-9])")
                    .matcher(query);
            while (tokenMatcher.find() && codes.size() < 5) {
                String token = tokenMatcher.group();
                if (isLetterDigitCode(token, 2, 40)) codes.add(token);
            }
        }
        return new ArrayList<>(codes).subList(0, Math.min(codes.size(), 5));
    }

    private static boolean isLetterDigitCode(String token, int minLen, int maxLen) {
        if (token == null || token.length() < minLen || token.length() > maxLen) return false;
        boolean hasLetter = false;
        boolean hasDigit = false;
        for (int i = 0; i < token.length(); i++) {
            char c = token.charAt(i);
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')) hasLetter = true;
            else if (c >= '0' && c <= '9') hasDigit = true;
        }
        return hasLetter && hasDigit;
    }

    /** 完整词边界精确匹配：中文紧邻可匹配，但 P3 不会命中 P301/P311 */
    public static java.util.regex.Pattern exactCodePattern(String code) {
        return java.util.regex.Pattern.compile(
                "(?<![A-Za-z0-9])" + java.util.regex.Pattern.quote(code) + "(?![A-Za-z0-9])",
                java.util.regex.Pattern.CASE_INSENSITIVE);
    }

    public static boolean containsExactCode(String content, String code) {
        if (content == null || code == null || code.isEmpty()) return false;
        return exactCodePattern(code).matcher(content).find();
    }

    /** 转义 Postgres POSIX 正则特殊字符（供 content ~* 词边界匹配使用） */
    private static String escapePosixRegex(String code) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < code.length(); i++) {
            char c = code.charAt(i);
            if ("\\.^$|?*+()[]{}".indexOf(c) >= 0) sb.append('\\');
            sb.append(c);
        }
        return sb.toString();
    }

    private String toPgVectorLiteral(float[] vector) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < vector.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(vector[i]);
        }
        sb.append("]");
        return sb.toString();
    }
}
