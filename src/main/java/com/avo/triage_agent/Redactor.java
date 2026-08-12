package com.avo.triage_agent;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class Redactor {

    private static final List<String> SENSITIVE = List.of(
            "password", "passwd", "pwd", "secret", "token", "otp",
            "cvv", "pin", "card", "ssn", "apikey", "credential");

    private static final Pattern QUOTED = Pattern.compile("(['\"])(.*?)\\1");

    private Redactor() {}

    public static String redact(String description) {
        if (description == null || description.isBlank()) return "";

        List<int[]> spans = new ArrayList<>();
        List<String> values = new ArrayList<>();
        Matcher m = QUOTED.matcher(description);
        while (m.find()) {
            spans.add(new int[]{m.start(2), m.end(2)});
            values.add(m.group(2));
        }
        if (spans.isEmpty()) return description;

        String label = values.get(values.size() - 1);
        String outside = QUOTED.matcher(description).replaceAll(" ");
        if (!sensitive(label) && !sensitive(outside)) return description;

        StringBuilder sb = new StringBuilder(description);
        for (int i = spans.size() - 2; i >= 0; i--) {
            int[] s = spans.get(i);
            sb.replace(s[0], s[1], "***REDACTED***");
        }
        return sb.toString();
    }

    public static boolean sensitive(String s) {
        if (s == null) return false;
        String lower = s.toLowerCase();
        for (String k : SENSITIVE) if (lower.contains(k)) return true;
        return false;
    }
}