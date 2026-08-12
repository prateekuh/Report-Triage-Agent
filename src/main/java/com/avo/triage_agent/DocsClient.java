package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Calls Avo Automation's public GitBook documentation site to get a doc-grounded
 * explanation of a failure error, instead of relying purely on the LLM's own
 * (unverified) reasoning. Falls back gracefully to a link-only response if the
 * docs site cannot be reached.
 */
@Service
public class DocsClient {

    private static final String DOC_PAGE = "https://docs.avoautomation.com/avo-assure/error-logs";
    private static final String DOC_QUERY = "https://docs.avoautomation.com/avo-assure/error-logs.md";
    private static final String GOAL = "help a QA engineer understand and fix a failed Avo Assure test step";

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15))
            .build();

    // avoid re-querying the same error text twice in one session
    private final Map<String, DocAnswer> cache = new ConcurrentHashMap<>();

    public record DocAnswer(String answer, String docUrl, boolean fromDocs) {}

    public DocAnswer explain(String errorText) {
        String key = errorText == null ? "" : errorText.trim().toLowerCase();
        if (key.isBlank()) {
            return new DocAnswer("No error text was recorded for this step.", DOC_PAGE, false);
        }

        DocAnswer cached = cache.get(key);
        if (cached != null) return cached;

        DocAnswer result;
        try {
            String question = "What does this Avo Assure error mean and how do I fix it: " + errorText;
            String url = DOC_QUERY
                    + "?ask=" + URLEncoder.encode(question, StandardCharsets.UTF_8)
                    + "&goal=" + URLEncoder.encode(GOAL, StandardCharsets.UTF_8);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(20))
                    .header("Accept", "text/markdown, text/plain, application/json")
                    .GET()
                    .build();

            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200 && response.body() != null && !response.body().isBlank()) {
                result = new DocAnswer(extractAnswer(response.body()), DOC_PAGE, true);
            } else {
                result = new DocAnswer(
                        "Avo's documentation service didn't return an answer for this error. "
                      + "See the general Error Logs guide for how to read execution errors.",
                        DOC_PAGE, false);
            }
        } catch (Exception e) {
            result = new DocAnswer(
                    "Could not reach Avo's documentation site right now. "
                  + "See the general Error Logs guide for how to read execution errors.",
                    DOC_PAGE, false);
        }

        cache.put(key, result);
        return result;
    }

    /**
     * GitBook's ask endpoint may return plain markdown, or a JSON object containing the
     * answer under one of a few likely field names. Handle both without assuming a schema.
     */
    private String extractAnswer(String body) {
        try {
            JsonNode node = mapper.readTree(body);
            for (String field : new String[]{"answer", "response", "text", "content", "result", "message"}) {
                JsonNode v = node.path(field);
                if (v.isTextual() && !v.asText().isBlank()) return clean(v.asText());
            }
        } catch (Exception notJson) {
            // fall through - treat body as plain markdown/text
        }
        return clean(body);
    }

    private String clean(String s) {
        if (s == null) return "";
        String t = s.trim();
        if (t.length() > 1400) t = t.substring(0, 1400) + "...";
        return t;
    }
}