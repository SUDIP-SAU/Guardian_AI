import {
  Alert,
  Claim,
  ClaimLedger,
  Draft,
  Fact,
  Review,
  Source,
  SourcePassage,
} from "../db/models.js";
import { detectFactChange, detectOutdatedEvidence } from "./changeDetector.js";

export async function runMonitoring() {
  const entries = await ClaimLedger.find({
    status: { $in: ["approved", "stale"] },
  });

  let checked = 0;
  let alertsCreated = 0;
  let unchanged = 0;
  const results = [];

  for (const entry of entries) {
    const claim = await Claim.findOne({ id: entry.claim_id });
    const fact = await Fact.findOne({ id: entry.fact_id });

    if (!claim || !fact) continue;
    if (claim.status !== "approved" && claim.status !== "stale") continue;

    checked += 1;

    const issues = detectFactChange(entry, claim, fact);
    const source = await Source.findOne({ id: fact.source_id });

    let passageExists = false;
    if (source) {
      passageExists = Boolean(
        await SourcePassage.exists({
          source_id: source.id,
          source_version: fact.source_version,
        })
      );
    }

    issues.push(...detectOutdatedEvidence(fact, source, passageExists));

    if (issues.length === 0) {
      unchanged += 1;
      continue;
    }

    const existingAlert = await Alert.findOne({
      claim_id: claim.id,
      fact_id: fact.id,
      status: "open",
    });

    if (existingAlert) {
      results.push({
        claim_id: claim.id,
        fact_id: fact.id,
        alert_id: existingAlert.id,
        status: "existing_alert",
        issues: issues.map((i) => i.type),
      });
      continue;
    }

    const reasons = issues.map((i) => i.reason).join("; ");

    await Alert.create({
      claim_id: claim.id,
      fact_id: fact.id,
      message: reasons,
      status: "open",
    });

    claim.status = "stale";
    await claim.save();

    entry.status = "stale";
    await entry.save();

    const review = await Review.findOne({ id: claim.review_id });
    if (review) {
      await Draft.updateOne({ id: review.draft_id }, { $set: { status: "stale" } });
    }

    alertsCreated += 1;
    results.push({
      claim_id: claim.id,
      fact_id: fact.id,
      status: "alert_created",
      issues: issues.map((i) => i.type),
      reason: reasons,
    });
  }

  return {
    message: "Monitoring completed successfully",
    claims_checked: checked,
    alerts_created: alertsCreated,
    unchanged_claims: unchanged,
    results,
  };
}

