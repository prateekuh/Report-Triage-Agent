package com.avo.triage_agent;

public class CanonicalStep {
    public int index;
    public String group = "";
    public String stepLabel = "";
    public String keyword = "";
    public String description = "";
    public String status = "";
    public String error = "";
    public String foundBy = "";
    public double elapsedSeconds;

    public boolean isFailure() {
        return "FAIL".equals(status) || "TERMINATE".equals(status);
    }

    public boolean isSkipped() {
        return "SKIPPED".equals(status);
    }

    public boolean healed() {
        return foundBy != null && !foundBy.isBlank();
    }
}