package com.avo.triage_agent;

import java.util.ArrayList;
import java.util.List;

public class CanonicalRun {
    public String source = "";
    public String project = "";
    public String testCase = "";
    public String overallStatus = "";
    public String startTime = "";
    public String endTime = "";
    public String browser = "";
    public String executedThrough = "";
    public String environment = "";
    public List<CanonicalStep> steps = new ArrayList<>();

    public long failed() {
        return steps.stream().filter(CanonicalStep::isFailure).count();
    }

    public long passed() {
        return steps.stream().filter(s -> "PASS".equals(s.status)).count();
    }

    public long healedPasses() {
        return steps.stream().filter(s -> "PASS".equals(s.status) && s.healed()).count();
    }
}