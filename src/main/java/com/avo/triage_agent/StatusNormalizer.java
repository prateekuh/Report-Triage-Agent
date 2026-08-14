package com.avo.triage_agent;

/**
 * Single source of truth for turning a parser's raw status text into one of the four
 * canonical statuses (PASS, FAIL, SKIPPED, TERMINATE) used everywhere downstream -
 * facts, candidate detection, and every color/badge rule in the UI. All three report
 * parsers (JSON, HTML, PDF) call this, so a step never reads differently depending on
 * which file format it came from.
 */
public final class StatusNormalizer {
    private StatusNormalizer() {}

    public static String normalise(String raw) {
        String s = (raw == null ? "" : raw).trim().toUpperCase();
        if (s.isEmpty()) return "";
        if (s.startsWith("PASS") || s.startsWith("SUCCESS") || s.startsWith("OK")) return "PASS";
        if (s.startsWith("FAIL") || s.startsWith("ERROR")) return "FAIL";
        if (s.startsWith("TERMIN") || s.startsWith("ABORT")) return "TERMINATE";
        if (s.startsWith("SKIP")) return "SKIPPED";
        return "";
    }
}