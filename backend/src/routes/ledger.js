import express from "express";
import { requireRole } from "../auth/middleware.js";
import {
  Claim,
  ClaimLedger,
  Draft,
  Fact,
  Finding,
  Review,
  Source,
} from "../db/models.js";

const router = express.Router();

router.get(
  "/",
  requireRole("admin", "reviewer", "creator"),
  async (_req, res, next) => {
    try {
      const approvedDrafts = await Draft.find({ status: "approved" }).lean();
      const draftMap = new Map(approvedDrafts.map((d) => [d.id, d]));
      const draftIds = approvedDrafts.map((d) => d.id);

      const reviews = await Review.find({
        draft_id: { $in: draftIds },
      }).lean();
      const reviewMap = new Map(reviews.map((r) => [r.id, r]));
      const reviewIds = reviews.map((r) => r.id);

      const claims = await Claim.find({ review_id: { $in: reviewIds } })
        .sort({ created_at: -1 })
        .lean();

      const claimIds = claims.map((c) => c.id);
      const [findings, ledgerEntries, allFacts, allSources] = await Promise.all(
        [
          Finding.find({
            claim_id: { $in: claimIds },
            review_id: { $in: reviewIds },
          }).lean(),
          ClaimLedger.find({ claim_id: { $in: claimIds } }).lean(),
          Fact.find().sort({ updated_at: -1 }).lean(),
          Source.find().lean(),
        ]
      );

      const findingByClaimReview = new Map(
        findings.map((f) => [`${f.claim_id}::${f.review_id}`, f])
      );
      const ledgerByClaim = new Map(ledgerEntries.map((l) => [l.claim_id, l]));
      const factMap = new Map(allFacts.map((f) => [f.id, f]));
      const sourceMap = new Map(allSources.map((s) => [s.id, s]));

      const entries = claims.map((claim) => {
        const review = reviewMap.get(claim.review_id);
        const draft = review ? draftMap.get(review.draft_id) : null;
        const finding = findingByClaimReview.get(
          `${claim.id}::${claim.review_id}`
        );
        const ledgerEntry = ledgerByClaim.get(claim.id) || null;
        const fact = ledgerEntry ? factMap.get(ledgerEntry.fact_id) : null;
        const source = fact ? sourceMap.get(fact.source_id) : null;

        const findingStatus = finding?.verification_status
          ? finding.verification_status.toLowerCase()
          : "unverified";

        let status;
        if (ledgerEntry && ledgerEntry.status === "stale") {
          status = "stale";
        } else if (findingStatus === "contradicted") {
          status = "contradicted";
        } else if (findingStatus === "supported") {
          status = "current";
        } else {
          status = "unverified";
        }

        return {
          id: ledgerEntry ? String(ledgerEntry.id) : `unlinked-${claim.id}`,
          claim_id: claim.id,
          draft_id: draft?.id ?? null,
          review_id: review?.id ?? claim.review_id,
          title: `Approved draft ${(draft?.id || "").slice(0, 8)}`,
          text: claim.claim_text,
          draft_content: draft?.content ?? "",
          claim_status: claim.status,
          finding_status: findingStatus,
          status,
          ledger_status: ledgerEntry ? ledgerEntry.status : null,
          fact: fact
            ? {
                id: fact.id,
                name: fact.name,
                value: fact.value,
                source_id: fact.source_id,
                source_name: source ? source.filename : null,
                source_version: fact.source_version,
              }
            : null,
          created_at: claim.created_at
            ? new Date(claim.created_at).toISOString()
            : null,
        };
      });

      const facts = allFacts.map((fact) => {
        const source = sourceMap.get(fact.source_id);
        return {
          id: fact.id,
          label: fact.name,
          value: fact.value,
          version: fact.source_version,
          source_id: fact.source_id,
          source_name: source ? source.filename : null,
        };
      });

      return res.json({
        total: entries.length,
        entries,
        facts,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;

