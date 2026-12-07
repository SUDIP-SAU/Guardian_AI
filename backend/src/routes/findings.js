import express from "express";
import { z } from "zod";
import { requireRole } from "../auth/middleware.js";
import {
  Claim,
  ClaimLedger,
  Draft,
  Fact,
  Finding,
  Review,
  Source,
  SourcePassage,
  User,
} from "../db/models.js";
import { recordAudit } from "../services/audit.js";

const router = express.Router();

const reviewerAssignmentSchema = z.object({
  reviewer_id: z.string().min(1),
});

const findingVerificationSchema = z.object({
  verification_status: z.string().min(1),
});

const factAssociationSchema = z.object({
  fact_id: z.string().min(1),
  passage_id: z.string().min(1),
});

router.patch(
  "/:findingId/assign",
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const parsed = reviewerAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(422)
          .json({ detail: "reviewer_id is required" });
      }

      const finding = await Finding.findOne({ id: req.params.findingId });
      if (!finding) {
        return res.status(404).json({ detail: "Finding not found" });
      }

      const reviewer = await User.findOne({ id: parsed.data.reviewer_id });
      if (!reviewer) {
        return res.status(404).json({ detail: "Reviewer not found" });
      }

      if (!reviewer.is_active || reviewer.role !== "reviewer") {
        return res
          .status(400)
          .json({ detail: "User must be an active reviewer" });
      }

      const oldValue = { assigned_reviewer_id: finding.assigned_reviewer_id };
      finding.assigned_reviewer_id = reviewer.id;
      await finding.save();

      await recordAudit({
        actorUserId: req.user.id,
        action: "finding.assigned",
        entityType: "finding",
        entityId: finding.id,
        oldValue,
        newValue: { assigned_reviewer_id: reviewer.id },
      });

      return res.json({
        message: "Reviewer assigned successfully",
        finding_id: finding.id,
        reviewer_id: reviewer.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  "/:findingId/verify",
  requireRole("admin", "reviewer"),
  async (req, res, next) => {
    try {
      const parsed = findingVerificationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(422)
          .json({ detail: "verification_status is required" });
      }

      const allowed = ["verified", "unverified", "rejected"];
      if (!allowed.includes(parsed.data.verification_status)) {
        return res
          .status(400)
          .json({ detail: "Invalid verification status" });
      }

      const finding = await Finding.findOne({ id: req.params.findingId });
      if (!finding) {
        return res.status(404).json({ detail: "Finding not found" });
      }

      if (
        req.user.role === "reviewer" &&
        finding.assigned_reviewer_id !== req.user.id
      ) {
        return res
          .status(403)
          .json({ detail: "Finding is not assigned to you" });
      }

      const oldValue = { verification_status: finding.verification_status };
      finding.verification_status = parsed.data.verification_status;
      await finding.save();

      await recordAudit({
        actorUserId: req.user.id,
        action: "finding.verified",
        entityType: "finding",
        entityId: finding.id,
        oldValue,
        newValue: { verification_status: parsed.data.verification_status },
      });

      return res.json({
        message: "Finding verification status updated",
        finding_id: finding.id,
        verification_status: finding.verification_status,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  "/:findingId/associate-fact",
  requireRole("admin", "reviewer"),
  async (req, res, next) => {
    try {
      const parsed = factAssociationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(422)
          .json({ detail: "fact_id and passage_id are required" });
      }

      const { fact_id, passage_id } = parsed.data;

      const finding = await Finding.findOne({ id: req.params.findingId });
      if (!finding) {
        return res.status(404).json({ detail: "Finding not found" });
      }

      if (
        req.user.role === "reviewer" &&
        finding.assigned_reviewer_id !== req.user.id
      ) {
        return res
          .status(403)
          .json({ detail: "Finding is not assigned to you" });
      }

      const fact = await Fact.findOne({ id: fact_id });
      if (!fact) {
        return res.status(404).json({ detail: "Fact not found" });
      }

      const source = await Source.findOne({ id: fact.source_id });
      if (!source || source.status !== "active") {
        return res
          .status(400)
          .json({ detail: "Fact must belong to an active source" });
      }

      const passage = await SourcePassage.findOne({ id: passage_id });
      if (!passage) {
        return res
          .status(404)
          .json({ detail: "Evidence passage not found" });
      }

      if (passage.source_id !== fact.source_id) {
        return res.status(400).json({
          detail: "Evidence passage does not belong to the fact's source",
        });
      }

      if (passage.source_version !== fact.source_version) {
        return res.status(400).json({
          detail: "Evidence passage version does not match fact version",
        });
      }

      const evidenceItems = finding.evidence || [];
      if (!Array.isArray(evidenceItems)) {
        return res
          .status(400)
          .json({ detail: "Finding evidence has an invalid format" });
      }

      const matchingItem = evidenceItems.find(
        (item) =>
          item && typeof item === "object" && item.passage_id === passage_id
      );

      if (!matchingItem) {
        return res.status(400).json({
          detail: "Selected passage is not attached to this finding",
        });
      }

      const citedQuote = matchingItem.cited_evidence;
      if (
        typeof citedQuote !== "string" ||
        !citedQuote.trim() ||
        !passage.content.includes(citedQuote)
      ) {
        return res.status(400).json({
          detail: "Cited quotation does not match the selected passage",
        });
      }

      const oldFactId = matchingItem.fact_id ?? null;
      const updatedEvidence = evidenceItems.map((item) => {
        if (item && item.passage_id === passage_id) {
          return {
            ...item,
            fact_id: fact.id,
            source_id: source.id,
          };
        }
        return { ...item };
      });

      finding.evidence = updatedEvidence;
      finding.markModified("evidence");
      await finding.save();

      await recordAudit({
        actorUserId: req.user.id,
        action: "finding.fact_associated",
        entityType: "finding",
        entityId: finding.id,
        oldValue: { fact_id: oldFactId, passage_id },
        newValue: {
          fact_id: fact.id,
          passage_id: passage.id,
          source_id: source.id,
          source_version: passage.source_version,
        },
      });

      return res.json({
        message: "Fact successfully associated with finding",
        debug_saved_evidence: finding.evidence,
        finding_id: finding.id,
        fact_id: fact.id,
        passage_id: passage.id,
        source_id: source.id,
        source_version: passage.source_version,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get(
  "/draft/:draftId",
  requireRole("admin", "reviewer", "creator"),
  async (req, res, next) => {
    try {
      const draft = await Draft.findOne({ id: req.params.draftId }).lean();
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found" });
      }

      const reviews = await Review.find({ draft_id: draft.id }).lean();
      const reviewIds = reviews.map((r) => r.id);
      const findings = await Finding.find({
        review_id: { $in: reviewIds },
      }).lean();

      const claimIds = findings.map((f) => f.claim_id).filter(Boolean);
      const claims = await Claim.find({ id: { $in: claimIds } }).lean();
      const claimMap = new Map(claims.map((c) => [c.id, c]));

      const passageIds = [];
      for (const f of findings) {
        for (const item of f.evidence || []) {
          if (item?.passage_id) passageIds.push(item.passage_id);
        }
      }
      const passages = await SourcePassage.find({
        id: { $in: passageIds },
      }).lean();
      const passageMap = new Map(passages.map((p) => [p.id, p]));

      const results = findings.map((finding) => {
        const evidenceResults = (finding.evidence || []).map((item) => {
          const passage = passageMap.get(item?.passage_id);
          return {
            passage_id: item?.passage_id ?? null,
            source_id: item?.source_id ?? null,
            source_version: item?.source_version ?? null,
            cited_evidence: item?.cited_evidence ?? null,
            fact_id: item?.fact_id ?? null,
            passage_content: passage ? passage.content : null,
            database_passage_version: passage ? passage.source_version : null,
            database_passage_source_id: passage ? passage.source_id : null,
          };
        });

        const claim = finding.claim_id ? claimMap.get(finding.claim_id) : null;
        return {
          finding_id: finding.id,
          claim_id: finding.claim_id,
          claim_text: claim ? claim.claim_text : null,
          review_id: finding.review_id,
          finding_type: finding.finding_type,
          verification_status: finding.verification_status,
          explanation: finding.explanation,
          evidence: evidenceResults,
        };
      });

      return res.json({
        draft_id: draft.id,
        draft_status: draft.status,
        draft_content: draft.content,
        reviews: reviews.map((r) => ({
          review_id: r.id,
          review_status: r.status,
        })),
        total_findings: results.length,
        findings: results,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/draft/:draftId/sync-ledger",
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const draft = await Draft.findOne({ id: req.params.draftId });
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found." });
      }

      if (draft.status !== "approved") {
        return res
          .status(409)
          .json({ detail: "Only approved drafts can be synced." });
      }

      const reviews = await Review.find({
        draft_id: draft.id,
        status: "approved",
      }).lean();

      if (reviews.length === 0) {
        return res
          .status(409)
          .json({ detail: "No approved review exists for this draft." });
      }

      let inserted = 0;
      let duplicates = 0;
      const skipped = [];

      for (const review of reviews) {
        const findings = await Finding.find({ review_id: review.id }).lean();

        for (const finding of findings) {
          if (!finding.claim_id) continue;

          const claim = await Claim.findOne({
            id: finding.claim_id,
            review_id: review.id,
          }).lean();

          if (!claim) {
            skipped.push({
              finding_id: finding.id,
              reason: "Claim missing or belongs to another review.",
            });
            continue;
          }

          for (const item of finding.evidence || []) {
            const factId = item?.fact_id;
            if (!factId) continue;

            const fact = await Fact.findOne({ id: factId }).lean();
            if (!fact) {
              skipped.push({
                finding_id: finding.id,
                reason: "Associated fact not found.",
              });
              continue;
            }

            const source = await Source.findOne({ id: fact.source_id }).lean();
            const passage = item?.passage_id
              ? await SourcePassage.findOne({ id: item.passage_id }).lean()
              : null;
            const citedEvidence = String(item?.cited_evidence || "").trim();

            const valid =
              source !== null &&
              source.status === "active" &&
              source.version === fact.source_version &&
              passage !== null &&
              passage.source_id === fact.source_id &&
              passage.source_version === fact.source_version &&
              Boolean(citedEvidence) &&
              passage.content.includes(citedEvidence) &&
              (!item?.source_id || item.source_id === fact.source_id);

            if (!valid) {
              skipped.push({
                finding_id: finding.id,
                fact_id: factId,
                reason:
                  "Source, passage, version, or citation validation failed.",
              });
              continue;
            }

            const existing = await ClaimLedger.findOne({
              claim_id: claim.id,
              fact_id: fact.id,
            }).lean();

            if (existing) {
              duplicates += 1;
              continue;
            }

            await ClaimLedger.create({
              claim_id: claim.id,
              fact_id: fact.id,
              status: "approved",
            });
            inserted += 1;
          }
        }
      }

      await recordAudit({
        actorUserId: req.user.id,
        action: "ledger.backfilled",
        entityType: "draft",
        entityId: draft.id,
        newValue: {
          inserted,
          duplicates,
          skipped: skipped.length,
        },
      });

      return res.json({
        draft_id: draft.id,
        status: "completed",
        inserted,
        duplicates,
        skipped_count: skipped.length,
        skipped,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;

