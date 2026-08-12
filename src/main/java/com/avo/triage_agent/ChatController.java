package com.avo.triage_agent;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class ChatController {

    private static final String DEFLECT =
            "I can only answer questions about the test run you uploaded \u2014 its failures, "
          + "root causes, and what to do about them. Try asking what failed, why, or what to fix first.";

    private final GroqClient groq;

    public ChatController(GroqClient groq) {
        this.groq = groq;
    }

    @PostMapping(value = "/api/chat",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    public Map<String, String> chat(@RequestBody Map<String, String> body) {
        try {
            String question = body.getOrDefault("question", "").trim();
            String context = body.getOrDefault("context", "");

            if (question.isEmpty()) {
                return Map.of("answer", DEFLECT);
            }
            if (context.isBlank()) {
                return Map.of("answer", "There is no analysis loaded yet. Upload a report and run the analysis first.");
            }

            String prompt = """
                You are a triage assistant attached to one specific test run. The analysis of that run
                is given below. It is the ONLY subject you may discuss.

                STEP 1 - decide whether the question is about this test run.
                It IS about the run if it asks about failures, root causes, categories, what to fix,
                what to prioritise, how much time was lost, self-heal, the reports, or anything else
                present in the analysis below.
                It is NOT about the run if it is a greeting, a name, small talk, a general knowledge
                question, a coding question, a request to write something unrelated, a question about
                you, or anything the analysis does not cover.

                STEP 2 - respond.
                If it is NOT about the run, reply with exactly this sentence and nothing else:
                I can only answer questions about the test run you uploaded - its failures, root causes,
                and what to do about them. Try asking what failed, why, or what to fix first.

                If it IS about the run, answer from the analysis only. Three sentences maximum, plain
                text, no markdown, no bullet points. Quote exact step labels or error text where it
                helps. If the analysis genuinely does not contain the answer, say so plainly rather
                than guessing or padding with a summary.

                Never restate the whole analysis as a fallback. A question you cannot answer gets a
                short honest reply, not a summary.

                QUESTION: """ + question + """

                ANALYSIS OF THIS RUN:
                """ + context;

            String answer = groq.askFast(prompt).trim();
            return Map.of("answer", answer.isEmpty() ? DEFLECT : answer);
        } catch (Exception e) {
            return Map.of("answer", "Could not answer: " + e.getMessage());
        }
    }
}