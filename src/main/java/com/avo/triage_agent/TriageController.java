package com.avo.triage_agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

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
            save(runs, result);
            return result;
        } catch (Exception e) {
            return err(e);
        }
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