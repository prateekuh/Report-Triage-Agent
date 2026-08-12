package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class AvoJsonParser {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern URL = Pattern.compile("(https?://[^'\"\\s]+)");
    private static final Pattern STEP_LABEL = Pattern.compile("^step\\s*\\d+$", Pattern.CASE_INSENSITIVE);

    public List<CanonicalRun> parseAll(String json, String sourceName) throws Exception {
        JsonNode root;
        try {
            root = MAPPER.readTree(json);
        } catch (Exception e) {
            throw new IllegalArgumentException("this file is not valid JSON");
        }

        if (root.path("testCases").isArray() && root.path("testCases").size() > 0) {
            return parseSuite(root, sourceName);
        }
        if (root.has("testCaseData") || root.has("testStepsData")) {
            List<CanonicalRun> one = new ArrayList<>();
            one.add(parseSingle(root, sourceName));
            return one;
        }
        throw new IllegalArgumentException(
                "not an Avo execution report (no testCases, testCaseData or testStepsData found)");
    }

    public CanonicalRun parse(String json, String sourceName) throws Exception {
        return parseAll(json, sourceName).get(0);
    }

    private List<CanonicalRun> parseSuite(JsonNode root, String source) {
        List<CanonicalRun> runs = new ArrayList<>();

        String project = text(root, "projectName");
        String browser = text(root, "browser");
        String executed = text(root, "executedThrough");
        String start = text(root, "startDateTime");
        String end = text(root, "endDateTime");

        for (JsonNode tc : root.path("testCases")) {
            CanonicalRun run = new CanonicalRun();
            run.source = source;
            run.project = project;
            run.browser = browser;
            run.executedThrough = executed;
            run.testCase = text(tc, "name");
            run.overallStatus = normaliseStatus(text(tc, "status"));
            run.startTime = firstNonBlank(text(tc, "startTime"), start);
            run.endTime = firstNonBlank(text(tc, "endTime"), end);

            int[] i = {0};
            readTree(tc.path("testSteps"), "", run, i);

            if (run.testCase == null || run.testCase.isBlank()) run.testCase = source;
            if (run.overallStatus.isBlank()) run.overallStatus = run.failed() > 0 ? "FAIL" : "PASS";
            if (!run.steps.isEmpty()) runs.add(run);
        }

        if (runs.isEmpty()) {
            throw new IllegalArgumentException("no test steps found in this report");
        }
        return runs;
    }

    private void readTree(JsonNode nodes, String group, CanonicalRun run, int[] i) {
        for (JsonNode n : nodes) {
            String status = normaliseStatus(text(n, "status"));
            String label = text(n, "step");
            String desc = text(n, "stepDescription");
            boolean hasChildren = n.path("children").isArray() && n.path("children").size() > 0;

            String childGroup = group;
            if (desc.toLowerCase().contains("testgroup name")) {
                childGroup = groupName(desc);
            } else if (hasChildren && !status.isBlank() && label.isBlank()) {
                childGroup = desc.isBlank() ? group : desc;
            }

            if (isRealStep(label, status)) {
                run.steps.add(toStep(n, group, ++i[0], run));
            }

            if (hasChildren) readTree(n.path("children"), childGroup, run, i);
        }
    }

    private boolean isRealStep(String label, String status) {
        if (status.isBlank()) return false;
        if (!("PASS".equals(status) || "FAIL".equals(status)
                || "SKIPPED".equals(status) || "TERMINATE".equals(status))) return false;
        return STEP_LABEL.matcher(label.trim()).matches();
    }

    private CanonicalRun parseSingle(JsonNode root, String sourceName) {
        JsonNode meta = root.path("testCaseData");

        CanonicalRun run = new CanonicalRun();
        run.source = sourceName;
        run.project = text(meta, "project");
        run.testCase = text(meta, "name");
        run.overallStatus = normaliseStatus(text(meta, "status"));
        run.startTime = text(meta, "startTime");
        run.endTime = text(meta, "endTime");
        run.browser = text(meta, "browser");
        run.executedThrough = text(meta, "executedThrough");

        JsonNode flat = root.path("testStepsData");
        if (flat.isArray() && flat.size() > 0) {
            readFlat(flat, run);
        } else {
            readNested(meta.path("stepsStatus").path("testStepsData"), run);
        }

        if (run.steps.isEmpty()) {
            throw new IllegalArgumentException(
                    "no test steps found - the report is empty or in an unexpected format");
        }
        if (run.testCase == null || run.testCase.isBlank()) run.testCase = sourceName;
        if (run.overallStatus.isBlank()) run.overallStatus = run.failed() > 0 ? "FAIL" : "PASS";
        return run;
    }

    private void readFlat(JsonNode rows, CanonicalRun run) {
        String currentGroup = "";
        int i = 0;
        for (JsonNode row : rows) {
            String keyword = text(row, "Keyword");
            if ("TestGroup Name".equalsIgnoreCase(keyword)) {
                currentGroup = groupName(text(row, "stepDescription"));
                continue;
            }
            String status = normaliseStatus(text(row, "status"));
            if (status.isBlank()) continue;
            run.steps.add(toStep(row, currentGroup, ++i, run));
        }
    }

    private void readNested(JsonNode groups, CanonicalRun run) {
        int i = 0;
        for (JsonNode g : groups) {
            String name = groupName(text(g, "stepDescription"));
            for (JsonNode child : g.path("children")) {
                String status = normaliseStatus(text(child, "status"));
                if (status.isBlank()) continue;
                run.steps.add(toStep(child, name, ++i, run));
            }
        }
    }

    private CanonicalStep toStep(JsonNode row, String group, int index, CanonicalRun run) {
        CanonicalStep s = new CanonicalStep();
        s.index = index;
        s.group = group;
        s.stepLabel = text(row, "step");
        s.keyword = text(row, "Keyword");
        s.description = Redactor.redact(text(row, "stepDescription"));
        s.status = normaliseStatus(text(row, "status"));

        String err = firstNonBlank(text(row, "comments"), text(row, "remark"), text(row, "error"));
        s.error = "SKIPPED".equals(s.status) ? "" : err;

        s.foundBy = firstNonBlank(text(row, "elementFoundBy"), text(row, "recoveredBy"));
        s.elapsedSeconds = seconds(firstNonBlank(text(row, "elapsedTime"), text(row, "ellapsedTime")));

        if (run.environment.isBlank()) {
            Matcher m = URL.matcher(s.description);
            if (m.find()) run.environment = m.group(1);
        }
        return s;
    }

    private String normaliseStatus(String raw) {
        String s = raw == null ? "" : raw.trim().toUpperCase();
        if (s.isEmpty()) return "";
        if (s.startsWith("PASS")) return "PASS";
        if (s.startsWith("FAIL")) return "FAIL";
        if (s.startsWith("SKIP")) return "SKIPPED";
        if (s.startsWith("TERMIN")) return "TERMINATE";
        return "";
    }

    private String groupName(String desc) {
        int c = desc.indexOf(':');
        return c >= 0 ? desc.substring(c + 1).trim() : desc.trim();
    }

    private double seconds(String elapsed) {
        try {
            String[] p = elapsed.split(":");
            if (p.length != 3) return 0;
            return Integer.parseInt(p[0].trim()) * 3600
                 + Integer.parseInt(p[1].trim()) * 60
                 + Double.parseDouble(p[2].trim());
        } catch (Exception e) { return 0; }
    }

    private String text(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isNull() || v.isMissingNode() ? "" : v.asText("");
    }

    private String firstNonBlank(String... values) {
        for (String v : values) if (v != null && !v.isBlank()) return v;
        return "";
    }
}