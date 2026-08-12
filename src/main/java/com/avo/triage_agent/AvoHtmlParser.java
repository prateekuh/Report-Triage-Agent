package com.avo.triage_agent;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class AvoHtmlParser {

    public List<CanonicalRun> parse(String html, String source) {
        Document doc = Jsoup.parse(html);
        List<CanonicalRun> runs = new ArrayList<>();

        CanonicalRun run = new CanonicalRun();
        run.source = source;
        run.testCase = doc.title() == null || doc.title().isBlank() ? source : doc.title().trim();

        int index = 0;
        String group = "";

        for (Element table : doc.select("table")) {
            List<String> headers = headers(table);
            if (headers.isEmpty()) continue;

            int cStatus = find(headers, "status", "result", "run result", "outcome");
            int cStep = find(headers, "step", "sl", "no", "#");
            int cDesc = find(headers, "step details", "details", "description", "action", "message", "test step");
            int cError = find(headers, "error details", "error", "exception", "failure", "reason");
            int cTime = find(headers, "time ellapsed", "elapsed", "duration", "time");
            int cFound = find(headers, "recovered by", "healed", "located by", "found by");
            int cKey = find(headers, "keyword", "command", "operation");
            int cGroup = find(headers, "group", "suite", "section", "module", "feature");
            if (cStatus < 0 && cDesc < 0) continue;

            for (Element tr : table.select("tr")) {
                Elements tds = tr.select("td");
                if (tds.isEmpty()) continue;

                String rowText = tr.text().trim();
                if (rowText.toLowerCase().contains("testgroup name")) {
                    int c = rowText.indexOf(':');
                    group = c >= 0 ? rowText.substring(c + 1).trim() : rowText;
                    continue;
                }

                String status = norm(cell(tds, cStatus));
                String desc = cell(tds, cDesc);
                if (status.isBlank() && desc.isBlank()) continue;
                if (status.isBlank()) continue;

                CanonicalStep s = new CanonicalStep();
                s.index = ++index;
                s.group = cGroup >= 0 && !cell(tds, cGroup).isBlank() ? cell(tds, cGroup) : group;
                s.stepLabel = cStep >= 0 && !cell(tds, cStep).isBlank() ? cell(tds, cStep) : "step" + index;
                s.status = status;
                s.description = Redactor.redact(desc);
                s.error = cell(tds, cError);
                s.foundBy = cell(tds, cFound);
                s.keyword = cKey >= 0 ? cell(tds, cKey) : keyword(desc);
                s.elapsedSeconds = seconds(cell(tds, cTime));
                if (run.environment.isBlank()) run.environment = url(desc);
                run.steps.add(s);
            }
        }

        if (run.steps.isEmpty()) {
            throw new IllegalArgumentException(
                    "no result table found - this HTML does not look like a test report");
        }
        run.overallStatus = run.failed() > 0 ? "FAIL" : "PASS";
        runs.add(run);
        return runs;
    }

    private List<String> headers(Element table) {
        List<String> h = new ArrayList<>();
        Elements th = table.select("tr").first() == null ? new Elements() : table.select("tr th");
        if (th.isEmpty()) {
            Element first = table.select("tr").first();
            if (first != null) for (Element td : first.select("td")) h.add(td.text().trim().toLowerCase());
        } else {
            for (Element e : th) h.add(e.text().trim().toLowerCase());
        }
        return h;
    }

    private int find(List<String> headers, String... names) {
        for (String n : names) {
            for (int i = 0; i < headers.size(); i++) {
                if (headers.get(i).equals(n)) return i;
            }
        }
        for (String n : names) {
            for (int i = 0; i < headers.size(); i++) {
                if (headers.get(i).contains(n)) return i;
            }
        }
        return -1;
    }

    private String cell(Elements tds, int i) {
        return i >= 0 && i < tds.size() ? tds.get(i).text().trim() : "";
    }

    private String norm(String s) {
        String t = s == null ? "" : s.trim().toUpperCase();
        if (t.startsWith("PASS") || t.startsWith("SUCCESS") || t.startsWith("OK")) return "PASS";
        if (t.startsWith("FAIL") || t.startsWith("ERROR")) return "FAIL";
        if (t.startsWith("TERMIN") || t.startsWith("ABORT")) return "TERMINATE";
        if (t.startsWith("SKIP")) return "SKIPPED";
        return t.isBlank() ? "" : t;
    }

    private String keyword(String d) {
        String s = d.toLowerCase();
        if (s.contains("navigate to url")) return "navigateToURL";
        if (s.startsWith("enter text") || s.startsWith("enter value")) return "setText";
        if (s.startsWith("click")) return "click";
        if (s.startsWith("verify")) return "verify";
        if (s.contains("open") && s.contains("browser")) return "openBrowser";
        return "";
    }

    private String url(String s) {
        Matcher m = Pattern.compile("(https?://[^'\"\\s]+)").matcher(s == null ? "" : s);
        return m.find() ? m.group(1) : "";
    }

    private double seconds(String e) {
        if (e == null || e.isBlank()) return 0;
        try {
            String t = e.trim();
            if (t.contains(":")) {
                String[] p = t.split(":");
                if (p.length == 3) return Integer.parseInt(p[0]) * 3600 + Integer.parseInt(p[1]) * 60 + Double.parseDouble(p[2]);
                if (p.length == 2) return Integer.parseInt(p[0]) * 60 + Double.parseDouble(p[1]);
            }
            return Double.parseDouble(t.replaceAll("[^0-9.]", ""));
        } catch (Exception ex) { return 0; }
    }
}