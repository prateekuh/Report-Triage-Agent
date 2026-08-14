package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * Captures a thumbs up/down on each root-cause verdict and turns the running total into
 * a visible accuracy score - a trust signal for the agent, not tied to any one run.
 */
@RestController
public class FeedbackController {

    private static final Path FILE = Path.of("saved", "feedback.json");
    private final ObjectMapper mapper = new ObjectMapper();

    private synchronized ArrayNode load() {
        try {
            if (!Files.exists(FILE)) return mapper.createArrayNode();
            JsonNode n = mapper.readTree(Files.readString(FILE));
            return n.isArray() ? (ArrayNode) n : mapper.createArrayNode();
        } catch (Exception e) {
            return mapper.createArrayNode();
        }
    }

    private synchronized void save(ArrayNode arr) {
        try {
            Files.createDirectories(FILE.getParent());
            Files.writeString(FILE, mapper.writeValueAsString(arr));
        } catch (Exception ignored) {
        }
    }

    private ObjectNode summarize(ArrayNode arr) {
        int up = 0, total = 0;
        for (JsonNode n : arr) {
            total++;
            if ("up".equals(n.path("vote").asText())) up++;
        }
        ObjectNode out = mapper.createObjectNode();
        out.put("total", total);
        out.put("accuracyPct", total == 0 ? -1 : Math.round(up * 1000.0 / total) / 10.0);
        return out;
    }

    @PostMapping(value = "/api/feedback",
            consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public String submit(@RequestBody Map<String, String> body) {
        String signature = body.getOrDefault("signature", "").trim();
        String vote = body.getOrDefault("vote", "");
        if (signature.isEmpty() || !(vote.equals("up") || vote.equals("down"))) {
            ObjectNode out = mapper.createObjectNode();
            out.put("ok", false);
            return out.toString();
        }

        ArrayNode arr = load();
        ObjectNode entry = mapper.createObjectNode();
        entry.put("signature", signature);
        entry.put("vote", vote);
        entry.put("category", body.getOrDefault("category", ""));
        entry.put("confidence", body.getOrDefault("confidence", ""));
        entry.put("at", System.currentTimeMillis());
        arr.add(entry);
        save(arr);

        ObjectNode out = summarize(arr);
        out.put("ok", true);
        return out.toString();
    }

    @GetMapping(value = "/api/feedback/stats", produces = MediaType.APPLICATION_JSON_VALUE)
    public String stats() {
        return summarize(load()).toString();
    }
}