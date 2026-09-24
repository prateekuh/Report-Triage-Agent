package com.avo.triage_agent;

import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

@Service
public class ReportIngestor {

    public static class Result {
        public List<CanonicalRun> runs = new ArrayList<>();
        public List<String> problems = new ArrayList<>();
    }

    private final AvoJsonParser json;
    private final AvoPdfParser pdf;
    private final AvoHtmlParser html;

    public ReportIngestor(AvoJsonParser json, AvoPdfParser pdf, AvoHtmlParser html) {
        this.json = json; this.pdf = pdf; this.html = html;
    }

    public Result ingest(MultipartFile[] files) {
        Result out = new Result();
        if (files == null) return out;

        for (MultipartFile f : files) {
            String name = f.getOriginalFilename() == null ? "report" : f.getOriginalFilename();
            String lower = name.toLowerCase();
            long t0 = System.currentTimeMillis();
            try {
                List<CanonicalRun> got;
                if (lower.endsWith(".json")) {
                    got = json.parseAll(new String(f.getBytes(), StandardCharsets.UTF_8), name);
                } else if (lower.endsWith(".pdf")) {
                    got = pdf.parse(f.getBytes(), name);
                } else if (lower.endsWith(".html") || lower.endsWith(".htm")) {
                    got = html.parse(new String(f.getBytes(), StandardCharsets.UTF_8), name);
                } else {
                    out.problems.add(name + ": unsupported file type");
                    continue;
                }

                int steps = 0;
                for (CanonicalRun r : got) steps += r.steps.size();
                System.out.println("[TIMING] parse " + name
                        + "  size=" + (f.getSize() / 1024) + "KB"
                        + "  runs=" + got.size()
                        + "  steps=" + steps
                        + "  took=" + (System.currentTimeMillis() - t0) + "ms");

                if (got.isEmpty()) {
                    out.problems.add(name + ": no test steps could be read from this file");
                } else {
                    out.runs.addAll(got);
                }
            } catch (IllegalArgumentException e) {
                System.out.println("[TIMING] parse " + name + " FAILED after "
                        + (System.currentTimeMillis() - t0) + "ms");
                out.problems.add(name + ": " + e.getMessage());
            } catch (Exception e) {
                System.out.println("[TIMING] parse " + name + " FAILED after "
                        + (System.currentTimeMillis() - t0) + "ms");
                out.problems.add(name + ": could not be read (" + e.getMessage() + ")");
            }
        }
        return out;
    }
}

