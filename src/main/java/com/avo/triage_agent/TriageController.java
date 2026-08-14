package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@RestController
public class TriageController {

    private final ReportIngestor ingestor;
    private final TriageEngine engine;
    private final ObjectMapper mapper = new ObjectMapper();

    public TriageController(ReportIngestor ingestor, TriageEngine engine) {
        this.ingestor = ingestor;
        this.engine = engine;
    }

    private List<CanonicalRun> read(MultipartFile[] files) {
        return ingestor.ingest(files).runs;
    }

    @PostMapping(value = "/api/facts", produces = MediaType.APPLICATION_JSON_VALUE)
    public String facts(@RequestParam("files") MultipartFile[] files) {
        try {
            return mapper.writeValueAsString(engine.facts(read(files)));
        } catch (Exception e) {
            return err(e);
        }
    }

    @PostMapping(value = "/api/triage", produces = MediaType.APPLICATION_JSON_VALUE)
    public String triage(@RequestParam("files") MultipartFile[] files) {
        try {
            List<CanonicalRun> runs = read(files);
            if (runs.isEmpty()) {
                return "{\"error\":\"No readable test steps were found in the uploaded file(s).\"}";
            }
            String result = engine.triage(runs);
            result = withRunDiff(result);
            save(runs, result);
            return result;
        } catch (Exception e) {
            return err(e);
        }
    }

    /**
     * Compares this run's failure signatures against whatever triage.json currently
     * holds (the previous run), before it gets overwritten - so "new since last run" /
     * "resolved since last run" works off the existing single saved slot, with no
     * separate historical persistence layer needed.
     */
    private String withRunDiff(String currentResultJson) throws Exception {
        JsonNode cur = mapper.readTree(currentResultJson);
        Set<String> curSigs = failureSignatures(cur);

        ObjectNode diff = mapper.createObjectNode();
        JsonNode prev = readPreviousTriage();
        if (prev == null) {
            diff.put("hasPrevious", false);
        } else {
            Set<String> prevSigs = failureSignatures(prev);
            Set<String> added = new HashSet<>(curSigs);
            added.removeAll(prevSigs);
            Set<String> resolved = new HashSet<>(prevSigs);
            resolved.removeAll(curSigs);
            Set<String> unchanged = new HashSet<>(curSigs);
            unchanged.retainAll(prevSigs);

            diff.put("hasPrevious", true);
            diff.put("newCount", added.size());
            diff.put("resolvedCount", resolved.size());
            diff.put("unchangedCount", unchanged.size());
        }

        ((ObjectNode) cur).set("runDiff", diff);
        return mapper.writeValueAsString(cur);
    }

    private JsonNode readPreviousTriage() {
        try {
            Path p = Path.of("saved", "triage.json");
            if (!Files.exists(p)) return null;
            return mapper.readTree(Files.readString(p));
        } catch (Exception e) {
            return null;
        }
    }

    private Set<String> failureSignatures(JsonNode triageNode) {
        Set<String> out = new HashSet<>();
        if (triageNode == null) return out;
        for (JsonNode c : triageNode.path("candidates")) {
            for (JsonNode s : c.path("steps")) {
                String err = s.path("error").asText("");
                if (!err.isBlank()) out.add(signature(err));
            }
        }
        return out;
    }

    private String signature(String error) {
        String s = error.toLowerCase();
        s = s.replaceAll("'[^']*'", "'X'");
        s = s.replaceAll("\\d+", "N");
        s = s.replaceAll("\\s+", " ");
        return s.trim();
    }

    private void save(List<CanonicalRun> runs, String triageJson) {
        try {
            Path dir = Path.of("saved");
            Files.createDirectories(dir);
            var parse = mapper.createObjectNode();
            parse.set("runs", mapper.valueToTree(runs));
            parse.set("problems", mapper.createArrayNode());
            Files.writeString(dir.resolve("parse.json"),
                    mapper.writeValueAsString(parse), StandardCharsets.UTF_8);
            Files.writeString(dir.resolve("triage.json"), triageJson, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
        }
    }

    private String err(Exception e) {
        return "{\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
    }
}