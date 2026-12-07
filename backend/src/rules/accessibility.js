import crypto from "node:crypto";

export function checkAccessibility(images = []) {
  const issues = [];

  for (const image of images) {
    const filename = image?.filename || "unknown-image";
    const altText = image?.alt;

    if (typeof altText !== "string" || !altText.trim()) {
      issues.push({
        id: `iss_${crypto.randomBytes(4).toString("hex")}`,
        claim_id: null,
        status: "CONTRADICTED",
        severity: "ACCESSIBILITY",
        category: "MISSING_ALT_TEXT",
        check_type: "RULE",
        flagged_text: filename,
        passage_id: "WCAG_1_1_1",
        source_version: "v1",
        cited_evidence: "Images need a text alternative.",
        explanation: `Image '${filename}' has missing or empty alt text.`,
        suggested_fix: "Add a meaningful description of the image.",
        confidence: 1.0,
        needs_human_decision: false,
        fact_id: null,
      });
    }
  }

  return issues;
}

