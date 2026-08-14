package com.avo.triage_agent;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class AvoPdfParser {

    private static final Pattern STEP = Pattern.compile(
            "^\\s*(?:\\d+\\s+)*\\w?tep\\s*(\\d+)\\s+(PASS|FAIL|TERMINATE|WARNING|SKIPPED|SKIP)?\\s*"
          + "(\\d+:\\d{2}:\\d{2}(?:\\.\\d+)?)?\\s*(.*)$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern CASE_MARKER = Pattern.compile(
            "TestCase\\s+Name\\s*:\\s*(.+)$", Pattern.CASE_INSENSITIVE);

    private static final Pattern GROUP_MARKER = Pattern.compile(
            "TestGroup\\s+Name\\s*:\\s*(.+)$", Pattern.CASE_INSENSITIVE);

    private static final Pattern CASE_ROW = Pattern.compile(
            "^\\s*\\d+\\s+(PASS|FAIL|TERMINATE|WARNING)\\s+\\d+:\\d{2}:\\d{2}\\s+(.+)$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern META = Pattern.compile("^\\s*([A-Za-z &]+?)\\s*:\\s*(.+)$");

    private static final Pattern NOISE = Pattern.compile(
            "^(#|##|Avo Assure Execution Report|Report Generated|Result Summary|"
          + "Step Status Elapsed|Recovered|Defect|By|ID|PASS:|FAIL:|TERMINATE:)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern ERROR_TAIL = Pattern.compile(
            "((?:[^'\"]{1,120}?)\\s(?:element not found|element is not visible|is disabled|"
          + "is not clickable|is readonly|element not present))"
          + "|(Delay Timeout Exceeded.*)|(No valid locator found.*)|(Navigation failed.*)"
          + "|(Comparison check failed.*)|(Invalid\\s+[Ii]nput.*)|(Invalid input.*)"
          + "|(Error\\s+[Oo]ccurred.*)|(Error occurred.*)|(The current operation cannot.*)"
          + "|(Action click not recognized.*)|(Unable to .*)|(SetText failed.*)",
            Pattern.CASE_INSENSITIVE);

    private static final String[] LOCATORS = {
            "Classname Attribute", "Partial Link Text", "Absolute X-Path", "Relative XPath",
            "Relative X-Path", "Name Attribute", "CSS Selector", "ID Attribute",
            "Link Text", "Tag Name", "Label"};

    public List<CanonicalRun> parse(byte[] bytes, String source) throws Exception {
        String text;
        try (PDDocument doc = Loader.loadPDF(bytes)) {
            PDFTextStripper s = new PDFTextStripper();
            s.setSortByPosition(true);
            text = s.getText(doc);
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException("this PDF could not be opened or contains no text");
        }
        return fromText(text, source);
    }

    List<CanonicalRun> fromText(String text, String source) {
        List<Block> blocks = collectBlocks(text);

        List<CanonicalRun> runs = new ArrayList<>();
        Meta meta = readMeta(text);

        CanonicalRun current = null;
        String group = "";
        int index = 0;

        for (Block block : blocks) {
            if (block.type == Type.CASE) {
                if (current != null && !current.steps.isEmpty()) runs.add(current);
                current = newRun(source, meta);
                current.testCase = block.text;
                group = "";
                index = 0;
                continue;
            }
            if (block.type == Type.GROUP) {
                group = block.text;
                continue;
            }
            if (current == null) current = newRun(source, meta);
            CanonicalStep s = toStep(block, group, ++index, current);
            if (s != null) current.steps.add(s);
        }

        if (current != null && !current.steps.isEmpty()) runs.add(current);
        runs.removeIf(r -> r.steps.isEmpty());

        if (runs.isEmpty()) {
            throw new IllegalArgumentException(
                    "no test steps found - this PDF does not look like an execution report");
        }

        for (CanonicalRun r : runs) {
            if (r.testCase == null || r.testCase.isBlank()) r.testCase = source;
            if (r.overallStatus == null || r.overallStatus.isBlank()) {
                r.overallStatus = r.failed() > 0 ? "FAIL" : "PASS";
            }
        }
        return runs;
    }

    private enum Type { CASE, GROUP, STEP }

    private static class Block {
        Type type;
        String text = "";
        String label = "";
        String status = "";
        String elapsed = "";
        Block(Type t) { this.type = t; }
    }

    private List<Block> collectBlocks(String text) {
        List<Block> out = new ArrayList<>();
        Block open = null;
        StringBuilder buf = new StringBuilder();

        for (String raw : text.split("\\R")) {
            String line = raw.replace('\u00a0', ' ').trim();
            if (line.isEmpty()) continue;

            Matcher caseM = CASE_MARKER.matcher(line);
            Matcher groupM = GROUP_MARKER.matcher(line);
            Matcher stepM = STEP.matcher(line);

            boolean isCase = caseM.find();
            boolean isGroup = !isCase && groupM.find();
            boolean isStep = !isCase && !isGroup && stepM.find() && stepM.group(2) != null;

            if (isCase || isGroup || isStep) {
                if (open != null) { open.text = clean(buf.toString()); out.add(open); }
                buf.setLength(0);

                if (isCase) {
                    open = new Block(Type.CASE);
                    buf.append(caseM.group(1));
                } else if (isGroup) {
                    open = new Block(Type.GROUP);
                    buf.append(groupM.group(1));
                } else {
                    open = new Block(Type.STEP);
                    open.label = "step" + stepM.group(1);
                    open.status = StatusNormalizer.normalise(stepM.group(2));
                    open.elapsed = stepM.group(3) == null ? "" : stepM.group(3);
                    buf.append(stepM.group(4) == null ? "" : stepM.group(4));
                }
                continue;
            }

            if (open != null && !NOISE.matcher(line).find() && line.length() < 400) {
                buf.append(' ').append(line);
            }
        }
        if (open != null) { open.text = clean(buf.toString()); out.add(open); }
        return out;
    }

    private CanonicalStep toStep(Block block, String group, int index, CanonicalRun run) {
        CanonicalStep s = new CanonicalStep();
        s.index = index;
        s.group = group;
        s.stepLabel = block.label;
        s.status = block.status;
        s.elapsedSeconds = seconds(block.elapsed);

        String rest = block.text;

        String found = extractLocator(rest);
        if (found != null) {
            s.foundBy = found;
            rest = removeLast(rest, found);
        }

        if (!"PASS".equals(s.status)) {
            Matcher em = ERROR_TAIL.matcher(rest);
            int last = -1;
            String err = "";
            while (em.find()) { last = em.start(); err = rest.substring(em.start()).trim(); }
            if (last > 0) {
                s.error = clean(err);
                rest = rest.substring(0, last).trim();
            }
        }

        s.description = Redactor.redact(clean(rest));
        s.keyword = keyword(s.description);
        if (run.environment.isBlank()) run.environment = url(s.description);
        return s;
    }

    private String extractLocator(String s) {
        if (s == null || s.isBlank()) return null;
        String lower = s.toLowerCase();
        String best = null;
        int bestAt = -1;
        for (String l : LOCATORS) {
            int at = lower.lastIndexOf(l.toLowerCase());
            if (at > bestAt) { bestAt = at; best = l; }
        }
        if (best == null || bestAt < 0) return null;
        String after = s.substring(bestAt + best.length()).trim();
        if (after.length() > 60) return null;
        return best;
    }

    private String removeLast(String s, String frag) {
        int at = s.toLowerCase().lastIndexOf(frag.toLowerCase());
        if (at < 0) return s;
        return (s.substring(0, at) + " " + s.substring(at + frag.length())).replaceAll("\\s+", " ").trim();
    }

    private static class Meta {
        String project = "", browser = "", start = "", end = "", executed = "", status = "";
    }

    private Meta readMeta(String text) {
        Meta m = new Meta();
        int n = 0;
        for (String raw : text.split("\\R")) {
            if (++n > 40) break;
            String line = raw.trim();
            Matcher mt = META.matcher(line);
            if (!mt.find() || line.length() > 160) continue;
            String k = mt.group(1).trim().toLowerCase();
            String v = mt.group(2).trim();
            if (k.startsWith("project") && m.project.isEmpty()) m.project = v;
            else if (k.startsWith("browser") && m.browser.isEmpty()) m.browser = v;
            else if (k.startsWith("start") && m.start.isEmpty()) m.start = v;
            else if (k.startsWith("end") && m.end.isEmpty()) m.end = v;
            else if (k.startsWith("executed through") && m.executed.isEmpty()) m.executed = v;
            else if (k.startsWith("overall status") && m.status.isEmpty()) m.status = v.toUpperCase();
        }
        return m;
    }

    private CanonicalRun newRun(String source, Meta m) {
        CanonicalRun r = new CanonicalRun();
        r.source = source;
        r.project = m.project;
        r.browser = m.browser;
        r.startTime = m.start;
        r.endTime = m.end;
        r.executedThrough = m.executed;
        return r;
    }

    private String clean(String s) {
        if (s == null) return "";
        return s.replaceAll("\\s+", " ").trim();
    }

    private String keyword(String d) {
        String s = d.toLowerCase();
        if (s.startsWith("open") && s.contains("browser")) return "openBrowser";
        if (s.contains("navigate to url")) return "navigateToURL";
        if (s.startsWith("navigate back")) return "navigateBack";
        if (s.startsWith("enter text") || s.startsWith("enter value")) return "setText";
        if (s.startsWith("clear text")) return "clearText";
        if (s.startsWith("double click")) return "doubleClick";
        if (s.startsWith("click on") || s.startsWith("press on")) return "click";
        if (s.startsWith("verify")) return "verify";
        if (s.startsWith("wait until")) return "waitUntilVisible";
        if (s.startsWith("wait for")) return "wait";
        if (s.startsWith("select") || s.startsWith("unselect")) return "select";
        if (s.startsWith("perform drag")) return "drag";
        if (s.startsWith("perform drop")) return "drop";
        if (s.contains("close the browser")) return "closeBrowser";
        if (s.startsWith("upload")) return "uploadFile";
        if (s.startsWith("move mouse")) return "mouseOver";
        if (s.startsWith("get ")) return "getValue";
        if (s.startsWith("press ")) return "sendKeys";
        if (s.startsWith("refresh")) return "refresh";
        return "";
    }

    private String url(String s) {
        Matcher m = Pattern.compile("(https?://[^'\"\\s]+)").matcher(s);
        return m.find() ? m.group(1) : "";
    }

    private double seconds(String e) {
        if (e == null || e.isBlank()) return 0;
        try {
            String[] p = e.split(":");
            return Integer.parseInt(p[0]) * 3600 + Integer.parseInt(p[1]) * 60 + Double.parseDouble(p[2]);
        } catch (Exception ex) { return 0; }
    }
}