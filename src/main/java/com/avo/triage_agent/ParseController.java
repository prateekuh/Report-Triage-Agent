package com.avo.triage_agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class ParseController {

    private final ReportIngestor ingestor;
    private final ObjectMapper mapper = new ObjectMapper();

    public ParseController(ReportIngestor ingestor) {
        this.ingestor = ingestor;
    }

    @PostMapping(value = "/api/parse", produces = MediaType.APPLICATION_JSON_VALUE)
    public String parse(@RequestParam("files") MultipartFile[] files) {
        try {
            ReportIngestor.Result r = ingestor.ingest(files);
            var out = mapper.createObjectNode();
            out.set("runs", mapper.valueToTree(r.runs));
            out.set("problems", mapper.valueToTree(r.problems));
            return mapper.writeValueAsString(out);
        } catch (Exception e) {
            return "{\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
        }
    }
}