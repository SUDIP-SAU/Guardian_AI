import assert from "node:assert/strict";
import test from "node:test";
import { checkAccessibility } from "../src/rules/accessibility.js";
import { runRuleChecks } from "../src/rules/integration.js";
import { analyzeDraftRules } from "../src/rules/ruleEngine.js";

test("ruleEngine: detects pricing drift and missing disclaimer", () => {
  const res = analyzeDraftRules("Get Orbit Pro for just $69 per month.");
  assert.ok(res.total_issues >= 1);
  const categories = res.issues.map((i) => i.category);
  assert.ok(categories.includes("INCORRECT_PRICING"));
  const pricingIssue = res.issues.find((i) => i.category === "INCORRECT_PRICING");
  assert.equal(pricingIssue.severity, "HIGH");
  assert.ok(pricingIssue.suggested_fix.includes("$49"));
});

test("accessibility: flags missing alt text on images", () => {
  const issues = checkAccessibility([{ filename: "hero.png", alt: "" }]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].category, "MISSING_ALT_TEXT");
  assert.equal(issues[0].severity, "ACCESSIBILITY");

  const ok = checkAccessibility([{ filename: "hero.png", alt: "Orbit hero" }]);
  assert.equal(ok.length, 0);
});

test("runRuleChecks combines rule and accessibility issues", () => {
  const combined = runRuleChecks("Orbit Pro costs $69 per month.", [
    { filename: "banner.png", alt: "" },
  ]);
  assert.ok(combined.issues.some((i) => i.category === "MISSING_ALT_TEXT"));
  assert.ok(combined.issues.some((i) => i.category === "INCORRECT_PRICING"));
});

