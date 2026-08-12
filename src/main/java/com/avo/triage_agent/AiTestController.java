package com.avo.triage_agent;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class AiTestController {

    private final GroqClient groq;

    public AiTestController(GroqClient groq) {
        this.groq = groq;
    }

    @GetMapping("/ai-test")
    public Map<String, String> aiTest() {
        try {
            return Map.of("groq", groq.ask("Reply with exactly one word: WORKING"));
        } catch (Exception e) {
            return Map.of("error", String.valueOf(e.getMessage()));
        }
    }
}
