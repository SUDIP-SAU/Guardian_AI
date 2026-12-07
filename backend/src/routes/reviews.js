import express from "express";
import { z } from "zod";
import { requireRole } from "../auth/middleware.js";
import {
  AuditLog,
  Claim,
  ClaimLedger,
  Draft,
  Fact,
  Finding,
  Review,
  User,
} from "../db/models.js";
import { recordAudit } from "../services/audit.js";

const router = express.Router();

const reviewerAssignmentSchema = z.object({
  reviewer_id: z.string().min(1),
});

const claimDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected", "needs_revision"]),
});

const findingDecisionSchema = z.object({
  decision: z.string().min(1),
  content: z.string().nullable().optional(),
});

const approveDraftSchema = z.object({
  content: z.string(),
});

router.patch(
  "/api/reviews/:reviewId/assign",
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const parsed = reviewerAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ detail: "reviewer_id is required" });
      }

      const review = await Review.findOne({ id: req.params.reviewId });
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      const reviewer = await User.findOne({ id: parsed.data.reviewer_id });
      if (!reviewer) {
        return res.status(404).json({ detail: "Reviewer not found" });
      }

      if (!reviewer.is_active) {
        return res.status(400).json({ detail: "Reviewer is inactive" });
      }

      if (reviewer.role !== "reviewer") {
        return res
          .status(400)
          .json({ detail: "User does not have reviewer role" });
      }

      const oldValue = { assigned_reviewer_id: review.assigned_reviewer_id };
      review.assigned_reviewer_id = reviewer.id;
      await review.save();

      await recordAudit({
        actorUserId: req.user.id,
        action: "review.assigned",
        entityType: "review",
        entityId: review.id,
        oldValue,
        newValue: { assigned_reviewer_id: reviewer.id },
      });

      return res.json({
        message: "Reviewer assigned successfully",
        review_id: review.id,
        reviewer_id: reviewer.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  "/api/reviews/:reviewId/claims/:claimId/decision",
  requireRole("admin", "reviewer"),
  async (req, res, next) => {
    try {
      const parsed = claimDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({
          detail: "decision must be approved, rejected, or needs_revision",
        });
      }

      const review = await Review.findOne({ id: req.params.reviewId });
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      if (
        req.user.role === "reviewer" &&
        review.assigned_reviewer_id !== req.user.id
      ) {
        return res
          .status(403)
          .json({ detail: "Review is not assigned to you" });
      }

      const claim = await Claim.findOne({
        id: req.params.claimId,
        review_id: req.params.reviewId,
      });
      if (!claim) {
        return res.status(404).json({ detail: "Claim not found" });
      }

      const oldValue = { status: claim.status };
      claim.status = parsed.data.decision;
      await claim.save();

      await recordAudit({
        actorUserId: req.user.id,
        action: "claim.decision",
        entityType: "claim",
        entityId: claim.id,
        oldValue,
        newValue: { status: parsed.data.decision },
      });

      return res.json({
        message: "Claim decision recorded successfully",
        claim_id: claim.id,
        status: claim.status,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/api/review/findings/:findingId/decision",
  requireRole("admin", "creator"),
  async (req, res, next) => {
    try {
      const parsed = findingDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ detail: "decision is required" });
      }

      const decision = parsed.data.decision.toLowerCase();
      if (decision !== "applied" && decision !== "dismissed") {
        return res
          .status(400)
          .json({ detail: "Decision must be applied or dismissed" });
      }
      if (
        decision === "applied" &&
        (parsed.data.content === undefined || parsed.data.content === null)
      ) {
        return res.status(400).json({
          detail: "Updated draft content is required when applying a fix",
        });
      }

      const finding = await Finding.findOne({ id: req.params.findingId });
      if (!finding) {
        return res.status(404).json({ detail: "Finding not found" });
      }

      const review = await Review.findOne({ id: finding.review_id });
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      const draft = await Draft.findOne({ id: review.draft_id });
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found" });
      }

      if (draft.status === "approved") {
        return res.json({
          finding_id: finding.id,
          decision,
          saved: true,
          message: "Draft is already approved.",
        });
      }

      if (draft.status !== "in_review") {
        return res
          .status(409)
          .json({ detail: "Draft is not awaiting review" });
      }

      await recordAudit({
        actorUserId: req.user.id,
        action: `finding.${decision}`,
        entityType: "finding",
        entityId: finding.id,
        newValue: { decision },
      });

      return res.json({
        finding_id: finding.id,
        decision,
        saved: true,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get(
  "/api/review/:draftId/decisions",
  requireRole("admin", "creator"),
  async (req, res, next) => {
    try {
      const { draftId } = req.params;
      const draft = await Draft.findOne({ id: draftId }).lean();
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found" });
      }

      const review = await Review.findOne({ draft_id: draftId })
        .sort({ created_at: -1 })
        .lean();
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      const findings = await Finding.find({ review_id: review.id }).lean();
      const result = {};

      for (const finding of findings) {
        const audit = await AuditLog.findOne({
          entity_type: "finding",
          entity_id: finding.id,
          action: { $in: ["finding.applied", "finding.dismissed"] },
        })
          .sort({ id: -1 })
          .lean();

        result[finding.id] = audit?.new_value?.decision ?? null;
      }

      return res.json({
        draft_id: draftId,
        decisions: result,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/api/review/:draftId/approve",
  requireRole("admin", "creator"),
  async (req, res, next) => {
    try {
      const parsed = approveDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ detail: "content is required" });
      }

      const { draftId } = req.params;
      const draft = await Draft.findOne({ id: draftId });
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found" });
      }

      if (draft.status === "approved") {
        return res.json({
          draft_id: draft.id,
          status: "approved",
          message: "Draft is already approved.",
        });
      }

      if (draft.status !== "in_review") {
        return res
          .status(409)
          .json({ detail: "Draft is not awaiting approval" });
      }

      const review = await Review.findOne({ draft_id: draftId }).sort({
        created_at: -1,
      });
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      const findings = await Finding.find({ review_id: review.id }).lean();

      for (const finding of findings) {
        if (finding.severity === "SUPPORTED") continue;

        const audit = await AuditLog.findOne({
          entity_type: "finding",
          entity_id: finding.id,
          action: { $in: ["finding.applied", "finding.dismissed"] },
        })
          .sort({ id: -1 })
          .lean();

        if (!audit) {
          if (finding.severity === "HIGH") {
            return res.status(409).json({
              detail: `High-risk finding '${finding.finding_type}' requires a decision before approval`,
            });
          }

          await recordAudit({
            actorUserId: req.user.id,
            action: "finding.dismissed",
            entityType: "finding",
            entityId: finding.id,
            newValue: {
              decision: "dismissed",
              note: "Auto-cleared upon approval",
            },
          });
        }
      }

      draft.content = parsed.data.content;
      draft.status = "approved";
      await draft.save();

      review.status = "approved";
      await review.save();

      for (const finding of findings) {
        for (const item of finding.evidence || []) {
          const factId = item?.fact_id;
          if (!finding.claim_id || !factId) continue;

          const fact = await Fact.findOne({ id: factId }).lean();
          if (!fact) continue;

          const existing = await ClaimLedger.findOne({
            claim_id: finding.claim_id,
            fact_id: fact.id,
          }).lean();

          if (!existing) {
            await ClaimLedger.create({
              claim_id: finding.claim_id,
              fact_id: fact.id,
              status: "approved",
            });
          }
        }
      }

      await recordAudit({
        actorUserId: req.user.id,
        action: "draft.approved",
        entityType: "draft",
        entityId: draft.id,
        newValue: { status: "approved" },
      });

      return res.json({
        draft_id: draft.id,
        status: "approved",
        review_id: review.id,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;

