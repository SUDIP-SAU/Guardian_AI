import { checkAccessibility } from "./accessibility.js";
import { analyzeDraftRules } from "./ruleEngine.js";

export function runRuleChecks(content, images = []) {
  const result = analyzeDraftRules(content);
  const accessibilityIssues = checkAccessibility(images || []);
  const allIssues = [...result.issues, ...accessibilityIssues];

  return {
    issues: allIssues,
    total_issues: allIssues.length,
    execution_time_ms: result.execution_time_ms,
  };
}

