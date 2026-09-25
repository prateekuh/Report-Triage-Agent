package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class GroqClient {

    static {
    if (System.getProperty("os.name", "").toLowerCase().contains("win")) {
        System.setProperty("javax.net.ssl.trustStoreType", "Windows-ROOT");
    }
}

    private static final String URL = "https://api.groq.com/openai/v1/chat/completions";
    private static final String MODEL = "openai/gpt-oss-120b";
    private static final String FAST_MODEL = "openai/gpt-oss-20b";
    private static final Pattern RETRY_AFTER = Pattern.compile("try again in ([0-9.]+)s");

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(30))
            .build();

    public String ask(String prompt) throws Exception {
        return ask(prompt, MODEL, 2600);
    }

    public String ask(String prompt, int maxTokens) throws Exception {
        return ask(prompt, MODEL, maxTokens);
    }

    public String askFast(String prompt) throws Exception {
        return ask(prompt, FAST_MODEL, 800);
    }

    public String ask(String prompt, String model) throws Exception {
        return ask(prompt, model, 2600);
    }

    public String ask(String prompt, String model, int maxTokens) throws Exception {
        try {
            return attempt(prompt, model, maxTokens);
        } catch (RateLimitException e) {
            long waitMs = Math.round(e.retryAfterSeconds * 1000) + 1500;
            System.out.println("[GROQ] Rate limited - waiting " + (waitMs / 1000.0)
                    + "s then retrying once...");
            Thread.sleep(waitMs);
            return attempt(prompt, model, maxTokens);
        }
    }

    private String attempt(String prompt, String model, int maxTokens) throws Exception {
        String apiKey = System.getenv("GROQ_API_KEY");
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("GROQ_API_KEY is not set - run env.bat in this terminal first");
        }

        ObjectNode message = mapper.createObjectNode();
        message.put("role", "user");
        message.put("content", prompt);

        ArrayNode messages = mapper.createArrayNode();
        messages.add(message);

        ObjectNode payload = mapper.createObjectNode();
        payload.put("model", model);
        payload.put("temperature", 0.1);
        payload.put("max_tokens", maxTokens);
        payload.set("messages", messages);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(URL))
                .header("Authorization", "Bearer " + apiKey)
                .header("Content-Type", "application/json")
                .timeout(Duration.ofSeconds(120))
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)))
                .build();

        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        String rawBody = response.body() == null ? "" : response.body();

        if (response.statusCode() == 429) {
            throw new RateLimitException(parseRetryAfter(rawBody), "Groq 429: " + sanitize(rawBody));
        }
        if (response.statusCode() != 200) {
            throw new RuntimeException("Groq " + response.statusCode() + ": " + sanitize(rawBody));
        }

        JsonNode root = mapper.readTree(rawBody);
        return root.path("choices").get(0).path("message").path("content").asText();
    }

    private double parseRetryAfter(String body) {
        Matcher m = RETRY_AFTER.matcher(body);
        if (m.find()) {
            try {
                return Double.parseDouble(m.group(1));
            } catch (NumberFormatException ignored) { }
        }
        return 18.0;
    }

    private String sanitize(String body) {
        String s = body.replaceAll("[\\r\\n\\t]", " ").replaceAll("\\s+", " ").replace("\"", "'");
        return s.length() > 300 ? s.substring(0, 300) : s;
    }

    private static class RateLimitException extends RuntimeException {
        final double retryAfterSeconds;
        RateLimitException(double retryAfterSeconds, String message) {
            super(message);
            this.retryAfterSeconds = retryAfterSeconds;
        }
    }
}