import crypto from "node:crypto";
import { getBrandRules, getPricing } from "./config.js";

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function createIssue({
  category,
  severity,
  flagged_text,
  explanation,
  suggested_fix = null,
  passage_id = "BRAND_RULES_V2",
  evidence = "",
}) {
  return {
    id: `iss_${crypto.randomBytes(4).toString("hex")}`,
    claim_id: null,
    status: "CONTRADICTED",
    severity,
    category,
    check_type: "RULE",
    flagged_text,
    passage_id,
    source_version: "v2",
    cited_evidence: evidence,
    explanation,
    suggested_fix,
    confidence: 1.0,
    needs_human_decision: false,
    fact_id: null,
  };
}

export function checkBannedWords(text, rules) {
  const issues = [];
  for (const word of rules.banned_words || []) {
    const pattern = new RegExp(
      `(?<!\\w)${escapeRegex(word)}(?!\\w)`,
      "gi"
    );
    for (const match of text.matchAll(pattern)) {
      issues.push(
        createIssue({
          category: "BANNED_TERM",
          severity: "HIGH",
          flagged_text: match[0],
          explanation: `'${word}' is a prohibited brand term.`,
          evidence: `Brand policy prohibits: ${word}`,
        })
      );
    }
  }
  return issues;
}

export function checkCompetitors(text, rules) {
  const issues = [];
  for (const competitor of rules.competitors || []) {
    const pattern = new RegExp(
      `(?<!\\w)${escapeRegex(competitor)}(?!\\w)`,
      "gi"
    );
    for (const match of text.matchAll(pattern)) {
      issues.push(
        createIssue({
          category: "COMPETITOR_MENTION",
          severity: "MEDIUM",
          flagged_text: match[0],
          explanation: `Competitor reference '${competitor}' requires brand review.`,
          evidence: `Restricted competitor: ${competitor}`,
        })
      );
    }
  }
  return issues;
}

export function checkPricing(text, pricingData) {
  const issues = [];
  const sentences = text.split(/(?<=[.!?])\s+/);

  for (const product of pricingData.products || []) {
    const name = product.name;
    const approvedPrice = product.price;
    const approvedPriceText = String(Number(approvedPrice));
    const namePattern = new RegExp(`\\b${escapeRegex(name)}\\b`, "i");

    for (const sentence of sentences) {
      const cleanSentence = sentence.trim();
      if (!namePattern.test(cleanSentence)) continue;

      const pricePattern = /(\$|USD\s*)\s*(\d+(?:\.\d{1,2})?)/gi;
      for (const match of cleanSentence.matchAll(pricePattern)) {
        const mentionedPrice = Number.parseFloat(match[2]);
        if (mentionedPrice !== Number(approvedPrice)) {
          const currency = match[1];
          const start = match.index ?? 0;
          const end = start + match[0].length;
          const correctedSentence =
            cleanSentence.slice(0, start) +
            currency +
            approvedPriceText +
            cleanSentence.slice(end);

          issues.push(
            createIssue({
              category: "INCORRECT_PRICING",
              severity: "HIGH",
              flagged_text: cleanSentence,
              explanation: `${name} price is incorrect. Approved price is $${approvedPrice}.`,
              suggested_fix: correctedSentence,
              passage_id: "PRICING_V2",
              evidence: `${name}: $${approvedPrice}/${product.billing_period} according to Pricing Sheet v2.`,
            })
          );
        }
      }
    }
  }

  return issues;
}

export function checkRequiredDisclaimers(text, rules) {
  const issues = [];
  for (const disclaimer of rules.required_disclaimers || []) {
    const pattern = new RegExp(escapeRegex(disclaimer), "i");
    if (!pattern.test(text)) {
      issues.push(
        createIssue({
          category: "MISSING_DISCLAIMER",
          severity: "MEDIUM",
          flagged_text: text.slice(0, 120),
          explanation: `Required disclaimer is missing: ${disclaimer}`,
          suggested_fix: `Add: ${disclaimer}`,
          evidence: `Required disclaimer: ${disclaimer}`,
        })
      );
    }
  }
  return issues;
}

export function analyzeDraftRules(text) {
  const startNs = process.hrtime.bigint();

  const rules = getBrandRules();
  const pricing = getPricing();

  const issues = [
    ...checkBannedWords(text, rules),
    ...checkCompetitors(text, rules),
    ...checkPricing(text, pricing),
    ...checkRequiredDisclaimers(text, rules),
  ];

  const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;

  return {
    issues,
    execution_time_ms: Number(elapsedMs.toFixed(3)),
    total_issues: issues.length,
  };
}

