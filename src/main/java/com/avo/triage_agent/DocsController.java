package com.avo.triage_agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class DocsController {

    private final DocsClient docs;
    private final ErrorCatalogService catalog;
    private final ObjectMapper mapper = new ObjectMapper();

    public DocsController(DocsClient docs, ErrorCatalogService catalog) {
        this.docs = docs;
        this.catalog = catalog;
    }

    @GetMapping(value = "/api/docs/explain", produces = MediaType.APPLICATION_JSON_VALUE)
    public String explain(@RequestParam("error") String error) {
        ObjectNode out = mapper.createObjectNode();

        ErrorCatalogService.Match m = catalog.match(error);
        if (m != null) {
            ErrorCatalogService.Entry e = m.entry();
            out.put("source", "catalog");
            out.put("via", m.via());
            out.put("category", e.category());
            out.put("matchedError", e.error());
            out.put("answer", e.description() + " " + e.solution());
            out.put("docUrl", ErrorCatalogService.docUrlFor(e.category()));
            out.put("fromDocs", true);
            return out.toString();
        }

        DocsClient.DocAnswer a = docs.explain(error);
        out.put("source", "live");
        out.put("category", (String) null);
        out.put("matchedError", (String) null);
        out.put("answer", a.answer());
        out.put("docUrl", a.docUrl());
        out.put("fromDocs", a.fromDocs());
        return out.toString();
    }

    /**
     * Batch-checks a list of failure error strings against the local catalog only
     * (no live network call - this only ever needs to be fast). Works identically for
     * any report format, since by this point everything has already gone through
     * ReportIngestor into plain error-text strings, regardless of whether the source
     * was a JSON, PDF or HTML report.
     */
    @PostMapping(value = "/api/docs/coverage",
            consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public String coverage(@RequestBody List<String> errors) {
        ObjectNode out = mapper.createObjectNode();
        ArrayNode results = mapper.createArrayNode();
        int matched = 0;

        for (String err : errors) {
            ErrorCatalogService.Match m = catalog.match(err);
            ObjectNode row = mapper.createObjectNode();
            row.put("error", err);
            if (m != null) {
                matched++;
                row.put("matched", true);
                row.put("category", m.entry().category());
            } else {
                row.put("matched", false);
                row.put("category", (String) null);
            }
            results.add(row);
        }

        out.put("total", errors.size());
        out.put("matched", matched);
        out.set("results", results);
        return out.toString();
    }
}