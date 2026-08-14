package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

/**
 * Lets a user mark a recurring finding (identified by a normalized error signature,
 * the same one RunAnalyzer already uses to group SAME_ERROR_SIGNATURE candidates) as a
 * known/already-tracked issue, so it can be flagged as such on this and future runs
 * instead of resurfacing as fresh noise every time. Persisted to a small JSON file -
 * same "read fresh from disk" pattern SampleController already uses.
 */
@RestController
public class KnownIssuesController {

    private static final Path FILE = Path.of("saved", "known-issues.json");
    private final ObjectMapper mapper = new ObjectMapper();

    private synchronized Map<String, ObjectNode> load() {
        Map<String, ObjectNode> out = new HashMap<>();
        try {
            if (!Files.exists(FILE)) return out;
            JsonNode root = mapper.readTree(Files.readString(FILE));
            for (JsonNode n : root) {
                out.put(n.path("signature").asText(), (ObjectNode) n);
            }
        } catch (Exception ignored) { }
        return out;
    }

    private synchronized void save(Map<String, ObjectNode> map) {
        try {
            Files.createDirectories(FILE.getParent());
            ArrayNode arr = mapper.createArrayNode();
            map.values().forEach(arr::add);
            Files.writeString(FILE, mapper.writeValueAsString(arr));
        } catch (Exception ignored) { }
    }

    @GetMapping(value = "/api/known-issues", produces = MediaType.APPLICATION_JSON_VALUE)
    public String list() {
        ArrayNode arr = mapper.createArrayNode();
        load().values().forEach(arr::add);
        return arr.toString();
    }

    @PostMapping(value = "/api/known-issues",
            consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public String mark(@RequestBody Map<String, String> body) {
        String signature = body.getOrDefault("signature", "").trim();
        ObjectNode out = mapper.createObjectNode();
        if (signature.isEmpty()) {
            out.put("ok", false);
            out.put("error", "missing signature");
            return out.toString();
        }
        Map<String, ObjectNode> map = load();
        ObjectNode entry = mapper.createObjectNode();
        entry.put("signature", signature);
        entry.put("note", body.getOrDefault("note", ""));
        entry.put("title", body.getOrDefault("title", ""));
        entry.put("markedAt", System.currentTimeMillis());
        map.put(signature, entry);
        save(map);
        out.put("ok", true);
        return out.toString();
    }

    @DeleteMapping(value = "/api/known-issues", produces = MediaType.APPLICATION_JSON_VALUE)
    public String unmark(@RequestParam("signature") String signature) {
        Map<String, ObjectNode> map = load();
        map.remove(signature);
        save(map);
        ObjectNode out = mapper.createObjectNode();
        out.put("ok", true);
        return out.toString();
    }
}