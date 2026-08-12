package com.avo.triage_agent;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

@RestController
public class SampleController {

    private static final Path DIR = Path.of("saved");

    @GetMapping(value = "/api/saved/list", produces = MediaType.APPLICATION_JSON_VALUE)
    public String list() {
        try {
            if (!Files.isDirectory(DIR)) return "{\"available\":false}";
            boolean parse = Files.exists(DIR.resolve("parse.json"));
            boolean triage = Files.exists(DIR.resolve("triage.json"));
            return "{\"available\":" + (parse && triage) + "}";
        } catch (Exception e) {
            return "{\"available\":false}";
        }
    }

    @GetMapping(value = "/api/saved/parse", produces = MediaType.APPLICATION_JSON_VALUE)
    public String parse() { return read("parse.json"); }

    @GetMapping(value = "/api/saved/triage", produces = MediaType.APPLICATION_JSON_VALUE)
    public String triage() { return read("triage.json"); }

    private String read(String name) {
        try {
            return Files.readString(DIR.resolve(name), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "{\"error\":\"No saved analysis found. Run a live analysis first.\"}";
        }
    }
}