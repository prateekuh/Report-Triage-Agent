package com.avo.triage_agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class SimplifyController {

    private final GroqClient groq;
    private final ObjectMapper mapper = new ObjectMapper();

    public SimplifyController(GroqClient groq) {
        this.groq = groq;
    }

    @PostMapping(value = "/api/simplify",
            consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public String simplify(@RequestBody Map<String, String> body) {
        String reasoning = body.getOrDefault("reasoning", "");
        String action = body.getOrDefault("recommendedAction", "");
        String category = body.getOrDefault("category", "");

        ObjectNode out = mapper.createObjectNode();
        try {
            String prompt =
                  "Rewrite this QA test-failure finding in 1-2 short, plain-English sentences for a "
                + "non-technical manager who has never used test automation tools. No jargon, no step "
                + "numbers, no keyword names, no test case IDs. Just what went wrong in plain terms and "
                + "what it means. Return only the rewritten sentences, nothing else - no preamble, no "
                + "quotes around it.\n\n"
                + "Category: " + category + "\n"
                + "Technical finding: " + reasoning + "\n"
                + "Recommended action: " + action;

            String answer = groq.askFast(prompt).trim();
            out.put("ok", true);
            out.put("simplified", answer);
        } catch (Exception e) {
            out.put("ok", false);
            out.put("error", e.getMessage());
        }
        return out.toString();
    }
}