package com.avo.triage_agent;

import com.fasterxml.jackson.core.json.JsonReadFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
public class TriageEngine {

    private static final int MIN_CANDIDATES = 60;
    private static final int HARD_CAP = 120;

    private final GroqClient groq;
    private final RunAnalyzer analyzer;
    private final ObjectMapper mapper = JsonMapper.builder()
            .enable(JsonReadFeature.ALLOW_UNESCAPED_CONTROL_CHARS)
            .build();

    public TriageEngine(GroqClient groq, RunAnalyzer analyzer) {
        this.groq = groq;
        this.analyzer = analyzer;
    }

    public ObjectNode facts(List<CanonicalRun> runs) {
        return analyzer.analyse(runs);
    }

    public String triage(List<CanonicalRun> runs) throws Exception {
        long tAnalyse = System.currentTimeMillis();
        ObjectNode analysis = analyzer.analyse(runs);
        System.out.println("[TIMING] analyse took " + (System.currentTimeMillis() - tAnalyse)
                + "ms  candidates=" + analysis.path("candidates").size());

        if (analysis.path("facts").path("failedSteps").asInt() == 0) {
            return mapper.writeValueAsString(allPassed(analysis));
        }

        long tSlim = System.currentTimeMillis();
        ObjectNode slimmed = slim(analysis);
        String payload = mapper.writeValueAsString(slimmed);
        int clusterCount = slimmed.path("candidates").size();
        System.out.println("[TIMING] slim took " + (System.currentTimeMillis() - tSlim)
                + "ms  payloadChars=" + payload.length());

        String prompt = """
            You are a senior test automation engineer triaging one or more Avo Assure execution
            reports. You did not write these tests and you know nothing about the application
            under test beyond what the data shows.

            You are given JSON with two parts:
              facts      - counts and per-report figures computed from the data by code.
                           These are authoritative. Never contradict them or state other numbers.
              candidates - groupings of failed steps already detected by code. Each has a
                           candidateId, a pattern, and sample member steps.

            Your job is judgement, not counting.

            HOW TO READ THE PATTERNS
              RUN_BLOCKER          a browser or navigation step failed. Nothing after it could run,
                                   so later failures in that report are consequences, not causes.
              CASCADE_IN_GROUP     several similar failures inside one group. Usually one thing broke
                                   and the rest are symptoms. Name the earliest step as the origin.
              REPEATED_TARGET      the same target failed across several groups. That is ONE cause,
                                   commonly a screen that did not load or a list that never populated.
              SAME_ERROR_SIGNATURE failures share an error shape. Judge whether one cause explains all.
              SAME_KEYWORD         failures share an Avo keyword. Often a capability is broken or its
                                   inputs are wrong.
              ISOLATED             a lone failure. Judge it on its own evidence.

            CLASSIFY each cluster as exactly one of:
              APP_BUG      the application behaved wrongly. Assertion and comparison failures, or a
                           control that exists but is in the wrong state, point here.
              TEST_ISSUE   the test or its element definitions are wrong. Missing locators, invalid
                           element definitions, wrong parameters or wrong format strings point here.
              ENVIRONMENT  infrastructure, deployment or connectivity. Failed navigation, unreachable
                           hosts, or a screen that never renders point here.
              TEST_DATA    data was missing, stale or malformed.

            JUDGEMENT RULES
              - A step that could not find its target is not proof of an application bug. Decide
                between TEST_ISSUE and ENVIRONMENT from the surrounding evidence.
              - If a target exists but is disabled or in a wrong state, that is a state problem.
              - If an error names an invalid input, format or parameter, examine the step description
                and say precisely what is malformed.
              - CONTROLLED CONTRAST: if a candidate carries a contrast array, the identical Avo keyword
                succeeded elsewhere with different input. The capability therefore works and only the
                input differs. Quote the passing and failing inputs side by side and name the exact
                character-level difference. This is strong evidence for TEST_DATA or TEST_ISSUE and
                rules out a broken product capability.
              - NEGATIVE TESTING: group or test case names carrying markers such as -ve, neg, negative,
                invalid or error usually mean failures are deliberately provoked. When that naming
                appears, or a contrast exists, say plainly that these look like intended negative cases
                and that the real defect may be that the test fails on the error instead of asserting
                it. Do not report intended behaviour as a bug.
              - Failures following a RUN_BLOCKER in the same report are consequences of it.
              - Elapsed time shows cost. Long waits mean timeouts; sub-second failures mean the step
                rejected its input immediately.
                - SKIPPED STEPS: a skipped step did not run because something before it failed. Skips
                are never failures and never faults of their own. What matters is the cost. Use
                blockedStepsDownstream on a candidate, and skippedSteps, skippedPercentOfRun and
                testCasesNeverExecuted in the facts. A failure that blocks many downstream steps, or
                leaves whole test cases never executed, is far more severe than one that blocks
                nothing. When a large share of the run was skipped, lead with that in the headline -
                a single failure that costs most of the run is the story, not the failure itself.
              - SCOPE OF MERGING: candidates in different test cases, or against different screens,
                are usually different causes even when their error text looks alike. Merge only when
                the evidence shows one shared origin.

            DIAGNOSE, DO NOT CATALOGUE - this is the most important instruction here.
              Naming where failures happened is not triage. A QA lead already knows where they
              happened; they need to know what it means and what to do differently.
              - Before writing clusters, look across ALL candidates and ask what single situation
                would explain this shape of run. Widespread failures of the same kind, across many
                unrelated screens, with long timeouts, usually mean one condition upstream - the
                application did not load, a session expired, a screen never rendered, a permission
                was missing, a deployment was mid-flight. Say that, and say why the evidence
                supports it, rather than reporting each screen separately.
              - Read what the failing steps have in common that the passing steps do not. If every
                failure sits after a particular point, or on a particular area of the application,
                or shares a duration, that is the finding.
              - Timeout duration is evidence. Failures that each burn 30 seconds or more waiting mean
                the element never appeared at all - a rendering or availability problem. Failures
                that reject in under a second mean the element was found and something else was wrong.
              - Titles must state the diagnosis, not the location. "Application did not render after
                login" is a diagnosis; "Element not found errors in group X" is a location.
              - Recommended actions must differ from each other and be specific enough to act on
                today. If two clusters would receive the same generic advice, they are either one
                cluster or you have not diagnosed them yet. Never write "review the element
                definitions" as the action for more than one cluster.
              - Confidence must reflect real uncertainty. If the data cannot distinguish between an
                environment failure and stale locators, say MEDIUM or LOW and name what evidence
                would settle it.

            EVIDENCE RULES
              - Quote exact error text and step labels. Never write filler such as "suggests an issue".
              - Your category must agree with your own reasoning.
              - Only produce a jiraDraft when category is APP_BUG. Otherwise leave both fields "".
              - Use only names, steps and errors present in the given data. Invent nothing.
              - You may merge candidates sharing one cause by listing their candidateIds, but never
                invent membership and never drop a candidate silently.
              - Prefer several precise clusters over one vague cluster. Only merge when the evidence
                genuinely shows a single shared cause.
              - If facts contains failuresNotInCandidates, that many failures were minor and isolated
                and are not represented below. Mention them briefly in the summary rather than
                ignoring them, and never claim your clusters account for every failure.

            OUTPUT SIZE: identify at most 10 distinct clusters. If evidence supports more, cover the
              most significant ones (by member count) in full and summarise the rest briefly in the
              summary field rather than writing a full entry for every one. Keep each reasoning to
              2-3 sentences and each recommendedAction to 1-2 sentences - precise, not padded.
              Do not stop generating until every opened object and array is closed and the JSON is
              complete. An incomplete response is worse than a shorter one - if running low on room,
              shorten remaining fields rather than cutting off mid-field.

            Respond with ONLY valid JSON, no markdown, in exactly this shape:
            {
              "headline": "one sentence a QA lead could read out in a standup",
              "summary": "two or three sentences on what happened, using the given numbers",
              "runBlockerNote": "if a run blocker exists, what it blocked and what it cost, else \\"\\"",
              "selfHealNote": "if steps passed only via self-heal, what that implies about repository drift, else \\"\\"",
              "earlyAbortAdvice": "the step after which the run produced no further information and the time saved, else \\"\\"",
              "blockedNote": "if steps or whole test cases never ran because of a failure, say how many and which failure caused it, else \\"\\"",
              "clusters": [
                {
                  "candidateIds": ["C1"],
                  "title": "short plain-language name for this root cause",
                  "category": "APP_BUG | TEST_ISSUE | ENVIRONMENT | TEST_DATA",
                  "confidence": "HIGH | MEDIUM | LOW",
                  "rootCauseStep": "the earliest step where this began, quoted from the data",
                  "reasoning": "two or three sentences quoting exact evidence",
                  "recommendedAction": "the next concrete action for a human",
                  "jiraDraft": { "title": "", "description": "" }
                }
              ]
            }

            ANALYSIS INPUT:
            """ + payload;

        long tLlm = System.currentTimeMillis();
        int dynamicMaxTokens = Math.min(3600, Math.max(1200, 500 + clusterCount * 200));
        String raw = groq.ask(prompt, dynamicMaxTokens);
        System.out.println("[TIMING] llm took " + (System.currentTimeMillis() - tLlm)
                + "ms  promptChars=" + prompt.length()
                + "  responseChars=" + raw.length()
                + "  maxTokens=" + dynamicMaxTokens);

        ObjectNode result;
        try {
            result = (ObjectNode) mapper.readTree(clean(raw));
        } catch (Exception parseFailure) {
            int retryMaxTokens = Math.min(4200, dynamicMaxTokens + 1000);
            System.out.println("[TRIAGE] Response failed to parse (" + parseFailure.getMessage()
                    + ") - retrying once with maxTokens=" + retryMaxTokens);
            raw = groq.ask(prompt, retryMaxTokens);
            result = (ObjectNode) mapper.readTree(clean(raw));
        }
        result.set("facts", analysis.get("facts"));
        result.set("candidates", analysis.get("candidates"));
        return mapper.writeValueAsString(result);
    }

    private ObjectNode allPassed(ObjectNode analysis) {
        JsonNode f = analysis.path("facts");
        int passed = f.path("passedSteps").asInt();
        int healed = f.path("stepsPassedOnlyViaSelfHeal").asInt();
        double pct = f.path("selfHealPercentOfPasses").asDouble();
        int reports = f.path("reportsUploaded").asInt();

        ObjectNode out = mapper.createObjectNode();
        out.put("clean", true);
        out.put("headline", "No failures. " + passed + " steps passed across "
                + reports + " report" + (reports == 1 ? "" : "s") + ".");

        if (healed > 0) {
            out.put("summary", "Every step passed, but " + healed + " of them (" + pct
                    + "% of all passes) only succeeded because self-heal found the element by an "
                    + "alternative locator. A green run is hiding drift between the element "
                    + "repository and the application.");
            out.put("selfHealNote", healed + " step" + (healed == 1 ? "" : "s")
                    + " passed only via self-heal. Each one is a locator that no longer matches the "
                    + "application. They will fail the moment self-heal cannot find an alternative, "
                    + "so the suite is passing on borrowed time. Refresh these element definitions "
                    + "before the drift turns into a mass failure.");
        } else {
            out.put("summary", "Every step passed and no step needed self-heal. "
                    + "Nothing in this run requires attention.");
            out.put("selfHealNote", "");
        }

        out.put("runBlockerNote", "");
        out.put("earlyAbortAdvice", "");
        out.set("clusters", mapper.createArrayNode());
        out.set("facts", analysis.get("facts"));
        out.set("candidates", analysis.get("candidates"));
        return out;
    }

    private ObjectNode slim(ObjectNode analysis) {
        ObjectNode out = mapper.createObjectNode();
        ObjectNode facts = analysis.get("facts").deepCopy();
        facts.remove("perReport");
        out.set("facts", facts);

        ArrayNode cands = mapper.createArrayNode();

        List<JsonNode> sorted = new ArrayList<>();
        analysis.path("candidates").forEach(sorted::add);
        sorted.sort((a, b) -> b.path("memberCount").asInt() - a.path("memberCount").asInt());

        int cap = Math.min(HARD_CAP, Math.max(MIN_CANDIDATES, sorted.size()));
        List<JsonNode> keep = sorted.size() > cap ? sorted.subList(0, cap) : sorted;

        int shown = 0;
        for (JsonNode c : keep) shown += c.path("memberCount").asInt();
        int totalFailures = facts.path("failedSteps").asInt();
        if (shown < totalFailures) {
            facts.put("failuresNotInCandidates", totalFailures - shown);
        }

        int stepSamples = keep.size() > 40 ? 1 : (keep.size() > 20 ? 2 : 3);

        for (JsonNode c : keep) {
            ObjectNode s = mapper.createObjectNode();
            s.put("candidateId", c.path("candidateId").asText());
            s.put("pattern", c.path("pattern").asText());
            s.put("memberCount", c.path("memberCount").asInt());
            s.set("groups", c.path("groups"));
            s.set("testCases", c.path("testCases"));

            ArrayNode steps = mapper.createArrayNode();
            int n = 0;
            for (JsonNode st : c.path("steps")) {
                if (n++ >= stepSamples) break;
                ObjectNode t = mapper.createObjectNode();
                t.put("group", st.path("group").asText());
                t.put("step", st.path("step").asText());
                t.put("keyword", st.path("keyword").asText());
                t.put("error", cut(st.path("error").asText(), 90));
                t.put("description", cut(st.path("description").asText(), 90));
                t.put("elapsedSeconds", st.path("elapsedSeconds").asDouble());
                steps.add(t);
            }
            s.set("steps", steps);

            if (c.has("sameKeywordPassedInAnotherGroup")) {
                ArrayNode con = mapper.createArrayNode();
                int m = 0;
                for (JsonNode k : c.path("sameKeywordPassedInAnotherGroup")) {
                    if (m++ >= 1) break;
                    ObjectNode t = mapper.createObjectNode();
                    t.put("keyword", k.path("keyword").asText());
                    t.put("failing", cut(k.path("failingDescription").asText(), 80));
                    t.put("passing", cut(k.path("passingDescription").asText(), 80));
                    con.add(t);
                }
                s.set("contrast", con);
            }
            cands.add(s);
        }
        out.set("candidates", cands);
        return out;
    }

    private String cut(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    private String clean(String s) {
        String t = s.trim();
        if (t.startsWith("```")) {
            t = t.replaceAll("(?s)^```[a-zA-Z]*\\s*", "").replaceAll("(?s)```\\s*$", "").trim();
        }
        int a = t.indexOf('{');
        int b = t.lastIndexOf('}');
        if (a >= 0 && b > a) t = t.substring(a, b + 1);
        return t;
    }
}