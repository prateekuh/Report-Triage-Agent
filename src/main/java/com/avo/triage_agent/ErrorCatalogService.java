package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Matches a real execution error against the curated Generic + Web error catalog
 * (Avo Assure's own documented Error / Description / Solution reference), so common
 * failures get an instant, accurate answer with no network call - the live GitBook
 * ask() lookup in DocsClient is only used as a fallback when nothing here matches.
 */
@Service
public class ErrorCatalogService {

    public static final String GENERIC_URL =
            "https://docs.avoautomation.com/avo-assure/error-logs/errors/action/generic-actions";
    public static final String WEB_URL =
            "https://docs.avoautomation.com/avo-assure/error-logs/errors/action/web-actions";

    private static final Set<String> STOP = Set.of(
            "a", "an", "the", "is", "are", "to", "of", "in", "on", "for", "with", "by",
            "and", "or", "this", "that", "was", "were", "be");
    private static final Pattern WORD = Pattern.compile("[a-z']+");

    public record Entry(String id, String category, List<String> keywords,
                         String error, String description, String solution) {}

    public record Match(Entry entry, int score, String via) {}

    private final List<Entry> catalog = new ArrayList<>();
    private final Map<String, Set<String>> titleWordsCache = new HashMap<>();

    public ErrorCatalogService() {
        try (InputStream in = new ClassPathResource("error-catalog.json").getInputStream()) {
            ObjectMapper mapper = new ObjectMapper();
            JsonNode root = mapper.readTree(in);
            for (JsonNode n : root) {
                List<String> kws = new ArrayList<>();
                for (JsonNode k : n.path("keywords")) kws.add(k.asText());
                Entry e = new Entry(
                        n.path("id").asText(), n.path("category").asText(), kws,
                        n.path("error").asText(), n.path("description").asText(),
                        n.path("solution").asText());
                catalog.add(e);
                titleWordsCache.put(e.id(), significantWords(e.error()));
            }
        } catch (Exception e) {
            System.out.println("[ErrorCatalogService] failed to load error-catalog.json: " + e.getMessage());
        }
    }

    private Set<String> significantWords(String text) {
        Set<String> out = new HashSet<>();
        Matcher m = WORD.matcher(text.toLowerCase());
        while (m.find()) {
            String w = m.group();
            if (w.length() >= 4 && !STOP.contains(w)) out.add(w);
        }
        return out;
    }

    /**
     * Two-stage lookup:
     *   1) Substring stage - every keyword in an entry must literally appear in the error
     *      text. This is exact and precise; the entry with the most matched keyword
     *      characters wins, WEB breaking ties over GENERIC.
     *   2) Fuzzy fallback - only runs if stage 1 found nothing. Compares significant
     *      words (length >= 4, common stop-words removed) between the error text and
     *      each catalog entry's title. Requires at least 2 shared meaningful words and
     *      a minimum overlap ratio, so a single generic shared word can never trigger a
     *      match on its own - this was tuned against real execution data to avoid
     *      confidently mislabeling an error with the wrong category.
     */
    public Match match(String errorText) {
        if (errorText == null || errorText.isBlank()) return null;
        String text = errorText.toLowerCase();

        Entry best = null;
        int bestScore = -1;
        for (Entry e : catalog) {
            boolean allPresent = true;
            int score = 0;
            for (String kw : e.keywords()) {
                if (!text.contains(kw)) { allPresent = false; break; }
                score += kw.length();
            }
            if (!allPresent) continue;
            if (score > bestScore || (score == bestScore && "WEB".equals(e.category())
                    && best != null && "GENERIC".equals(best.category()))) {
                best = e;
                bestScore = score;
            }
        }
        if (best != null) return new Match(best, bestScore, "substring");

        Set<String> wa = significantWords(errorText);
        if (wa.size() < 2) return null;

        Entry fBest = null;
        int fSharedCount = 0;
        double fRatio = 0;
        for (Entry e : catalog) {
            Set<String> wt = titleWordsCache.get(e.id());
            if (wt == null || wt.size() < 2) continue;
            Set<String> shared = new HashSet<>(wa);
            shared.retainAll(wt);
            if (shared.size() < 2) continue;
            double ratio = (double) shared.size() / Math.min(wa.size(), wt.size());
            if (ratio < 0.4) continue;
            if (shared.size() > fSharedCount || (shared.size() == fSharedCount && ratio > fRatio)) {
                fBest = e;
                fSharedCount = shared.size();
                fRatio = ratio;
            }
        }
        return fBest == null ? null : new Match(fBest, fSharedCount, "fuzzy");
    }

    public static String docUrlFor(String category) {
        return "WEB".equals(category) ? WEB_URL : GENERIC_URL;
    }
}