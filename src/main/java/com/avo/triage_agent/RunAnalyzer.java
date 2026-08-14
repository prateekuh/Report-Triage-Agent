package com.avo.triage_agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class RunAnalyzer {

    private final ObjectMapper mapper = new ObjectMapper();

    private static final Pattern ELEMENT = Pattern.compile(
            "^(.*?)\\s+(?:element not found|element is not visible|is disabled|not found)",
            Pattern.CASE_INSENSITIVE);

    private static final Set<String> BLOCKER = Set.of("navigatetourl", "openbrowser");

    private record Fail(CanonicalRun run, CanonicalStep step) {
        String key() { return run.source + "::" + run.testCase + "#" + step.index; }
    }

    public ObjectNode analyse(List<CanonicalRun> runs) {
        ObjectNode out = mapper.createObjectNode();
        ObjectNode facts = mapper.createObjectNode();

        int total = 0, passed = 0, failed = 0, terminated = 0, healed = 0, skipped = 0;
        double wasted = 0;
        ArrayNode perRun = mapper.createArrayNode();

        for (CanonicalRun r : runs) {
            int rp = 0, rf = 0, rh = 0, rs = 0;
            double rw = 0;
            String firstFail = "";
            Set<String> groups = new LinkedHashSet<>();

            for (CanonicalStep s : r.steps) {
                total++;
                groups.add(s.group);
                if ("PASS".equals(s.status)) {
                    passed++; rp++;
                    if (s.healed()) { healed++; rh++; }
                } else if (s.isSkipped()) {
                    skipped++; rs++;
                } else if (s.isFailure()) {
                    failed++; rf++;
                    wasted += s.elapsedSeconds;
                    rw += s.elapsedSeconds;
                    if ("TERMINATE".equals(s.status)) terminated++;
                    if (firstFail.isEmpty()) {
                        firstFail = s.group + " / " + s.stepLabel + " : " + s.error;
                    }
                }
            }

            ObjectNode rn = mapper.createObjectNode();
            rn.put("source", r.source);
            rn.put("testCase", r.testCase);
            rn.put("project", r.project);
            rn.put("startTime", r.startTime);
            rn.put("browser", r.browser);
            rn.put("environment", r.environment);
            rn.put("overallStatus", r.overallStatus);
            rn.put("groupCount", groups.size());
            rn.put("passed", rp);
            rn.put("failed", rf);
            rn.put("skipped", rs);
            rn.put("neverExecuted", rp == 0 && rf == 0 && rs > 0);
            rn.put("passedOnlyViaSelfHeal", rh);
            rn.put("secondsLostOnFailures", Math.round(rw));
            rn.put("firstFailingStep", firstFail);
            ArrayNode gs = mapper.createArrayNode();
            groups.forEach(gs::add);
            rn.set("groups", gs);
            perRun.add(rn);
        }

        int blockedTestCases = 0;
        for (JsonNode rn : perRun) if (rn.path("neverExecuted").asBoolean()) blockedTestCases++;

        Set<String> sources = new LinkedHashSet<>();
        for (CanonicalRun r : runs) sources.add(r.source);
        facts.put("reportsUploaded", sources.size());
        facts.put("testCasesAnalysed", runs.size());
        facts.put("totalSteps", total);
        facts.put("passedSteps", passed);
        facts.put("failedSteps", failed);
        facts.put("skippedSteps", skipped);
        facts.put("skippedPercentOfRun", total == 0 ? 0 : Math.round(skipped * 1000.0 / total) / 10.0);
        facts.put("testCasesNeverExecuted", blockedTestCases);
        facts.put("terminatedSteps", terminated);
        facts.put("stepsPassedOnlyViaSelfHeal", healed);
        facts.put("selfHealPercentOfPasses", passed == 0 ? 0 : Math.round(healed * 1000.0 / passed) / 10.0);
        facts.put("minutesLostOnFailures", Math.round(wasted / 60.0));
        facts.put("secondsLostOnFailures", Math.round(wasted));
        facts.set("perReport", perRun);

        List<Fail> fails = new ArrayList<>();
        for (CanonicalRun r : runs) {
            for (CanonicalStep s : r.steps) {
                if (s.isFailure()) fails.add(new Fail(r, s));
            }
        }

        Set<String> taken = new HashSet<>();
        ArrayNode candidates = mapper.createArrayNode();
        int[] seq = {0};

        for (CanonicalRun r : runs) {
            List<Fail> blockers = new ArrayList<>();
            for (Fail f : fails) {
                if (f.run() == r && !taken.contains(f.key())
                        && BLOCKER.contains(f.step().keyword.toLowerCase())) {
                    blockers.add(f);
                }
            }
            if (!blockers.isEmpty()) {
                emit(candidates, seq, "RUN_BLOCKER",
                     "a browser or navigation step failed, so nothing after it could execute",
                     blockers, taken);
            }
        }

        Map<String, List<Fail>> byElement = new LinkedHashMap<>();
        for (Fail f : fails) {
            if (taken.contains(f.key())) continue;
            String el = element(f.step().error);
            if (el != null) byElement.computeIfAbsent(el, k -> new ArrayList<>()).add(f);
        }
        for (Map.Entry<String, List<Fail>> e : byElement.entrySet()) {
            long distinctGroups = e.getValue().stream()
                    .map(f -> f.run().source + "::" + f.step().group).distinct().count();
            if (distinctGroups > 1) {
                emit(candidates, seq, "REPEATED_TARGET",
                     "the same target failed in " + distinctGroups + " different groups",
                     e.getValue(), taken);
            }
        }

        Map<String, List<Fail>> byGroup = new LinkedHashMap<>();
        for (Fail f : fails) {
            if (taken.contains(f.key())) continue;
            byGroup.computeIfAbsent(f.run().source + "::" + f.step().group, k -> new ArrayList<>()).add(f);
        }
        for (List<Fail> group : byGroup.values()) {
            if (group.size() >= 3 && looksLikeCascade(group)) {
                emit(candidates, seq, "CASCADE_IN_GROUP",
                     "repeated similar failures after the first failure in one group",
                     group, taken);
            }
        }

        Map<String, List<Fail>> bySignature = new LinkedHashMap<>();
        for (Fail f : fails) {
            if (taken.contains(f.key())) continue;
            bySignature.computeIfAbsent(signature(f.step().error), k -> new ArrayList<>()).add(f);
        }
        for (List<Fail> sig : bySignature.values()) {
            if (sig.size() >= 2) {
                emit(candidates, seq, "SAME_ERROR_SIGNATURE",
                     "failures share the same error shape",
                     sig, taken);
            }
        }

        Map<String, List<Fail>> byKeyword = new LinkedHashMap<>();
        for (Fail f : fails) {
            if (taken.contains(f.key())) continue;
            byKeyword.computeIfAbsent(f.step().keyword.toLowerCase(), k -> new ArrayList<>()).add(f);
        }
        for (List<Fail> kw : byKeyword.values()) {
            if (kw.size() >= 2) {
                emit(candidates, seq, "SAME_KEYWORD",
                     "failures share the same Avo keyword",
                     kw, taken);
            }
        }

        for (Fail f : fails) {
            if (taken.contains(f.key())) continue;
            emit(candidates, seq, "ISOLATED", "a single unrelated failure",
                 List.of(f), taken);
        }

        addContrast(candidates, runs);
        addBlockedCounts(candidates, runs);
        out.set("facts", facts);
        out.set("candidates", candidates);
        return out;
    }

    private void emit(ArrayNode arr, int[] seq, String pattern, String hint,
                      List<Fail> members, Set<String> taken) {
        ObjectNode c = mapper.createObjectNode();
        c.put("candidateId", "C" + (++seq[0]));
        c.put("pattern", pattern);
        c.put("evidenceHint", hint);
        c.put("memberCount", members.size());

        Set<String> groups = new LinkedHashSet<>();
        Set<String> cases = new LinkedHashSet<>();
        ArrayNode steps = mapper.createArrayNode();

        for (Fail f : members) {
            taken.add(f.key());
            groups.add(f.step().group);
            cases.add(f.run().testCase);
            ObjectNode s = mapper.createObjectNode();
            s.put("stepKey", f.key());
            s.put("testCase", f.run().testCase);
            s.put("group", f.step().group);
            s.put("step", f.step().stepLabel);
            s.put("keyword", f.step().keyword);
            s.put("status", f.step().status);
            s.put("description", f.step().description);
            s.put("error", f.step().error);
            s.put("elapsedSeconds", Math.round(f.step().elapsedSeconds * 10) / 10.0);
            steps.add(s);
        }

        ArrayNode gs = mapper.createArrayNode();
        groups.forEach(gs::add);
        ArrayNode cs = mapper.createArrayNode();
        cases.forEach(cs::add);
        c.set("groups", gs);
        c.set("testCases", cs);
        c.set("steps", steps);
        arr.add(c);
    }

    private void addBlockedCounts(ArrayNode candidates, List<CanonicalRun> runs) {
        Map<String, Integer> blocked = new HashMap<>();

        for (CanonicalRun r : runs) {
            String owner = null;
            int count = 0;
            for (CanonicalStep s : r.steps) {
                if (s.isFailure()) {
                    if (owner != null && count > 0) blocked.merge(owner, count, Integer::sum);
                    owner = r.source + "::" + r.testCase + "#" + s.index;
                    count = 0;
                } else if (s.isSkipped() && owner != null) {
                    count++;
                }
            }
            if (owner != null && count > 0) blocked.merge(owner, count, Integer::sum);
        }

        for (JsonNode c : candidates) {
            int sum = 0;
            for (JsonNode s : c.path("steps")) {
                Integer b = blocked.get(s.path("stepKey").asText());
                if (b != null) sum += b;
            }
            if (sum > 0) ((ObjectNode) c).put("blockedStepsDownstream", sum);
        }
    }

    private boolean looksLikeCascade(List<Fail> group) {
        long distinctSignatures = group.stream()
                .map(f -> signature(f.step().error)).distinct().count();
        long distinctKeywords = group.stream()
                .map(f -> f.step().keyword.toLowerCase()).distinct().count();
        return distinctSignatures <= 2 || distinctKeywords <= 2;
    }

    private void addContrast(ArrayNode candidates, List<CanonicalRun> runs) {
        for (JsonNode c : candidates) {
            ObjectNode cand = (ObjectNode) c;
            ArrayNode passedElsewhere = mapper.createArrayNode();
            Set<String> seen = new LinkedHashSet<>();

            for (JsonNode s : cand.path("steps")) {
                String keyword = s.path("keyword").asText("");
                String testCase = s.path("testCase").asText("");
                String failingGroup = s.path("group").asText("");
                String failingDescription = s.path("description").asText("");
                if (keyword.isBlank() || !seen.add(keyword + "|" + testCase)) continue;

                for (CanonicalRun r : runs) {
                    if (!r.testCase.equals(testCase)) continue;
                    for (CanonicalStep st : r.steps) {
                        if ("PASS".equals(st.status)
                                && st.keyword.equalsIgnoreCase(keyword)
                                && !st.group.equals(failingGroup)) {
                            ObjectNode hit = mapper.createObjectNode();
                            hit.put("keyword", keyword);
                            hit.put("failedInGroup", failingGroup);
                            hit.put("failingDescription", failingDescription);
                            hit.put("passedInGroup", st.group);
                            hit.put("passingDescription", st.description);
                            passedElsewhere.add(hit);
                            break;
                        }
                    }
                }
            }
            if (passedElsewhere.size() > 0) {
                cand.set("sameKeywordPassedInAnotherGroup", passedElsewhere);
            }
        }
    }

    private String element(String error) {
        if (error == null || error.isBlank()) return null;
        Matcher m = ELEMENT.matcher(error.trim());
        return m.find() ? m.group(1).trim() : null;
    }

    private String signature(String error) {
        if (error == null) return "";
        return error.toLowerCase()
                .replaceAll("'[^']*'", "'X'")
                .replaceAll("\\d+", "N")
                .replaceAll("\\s+", " ")
                .trim();
    }
}