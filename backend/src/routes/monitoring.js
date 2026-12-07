import express from "express";
import { requireRole } from "../auth/middleware.js";
import { Alert, Claim, Draft, Review } from "../db/models.js";
import { runMonitoring } from "../rules/monitoring.js";

const router = express.Router();

router.post("/run", requireRole("admin"), async (_req, res) => {
  try {
    const result = await runMonitoring();
    return res.json(result);
  } catch (err) {
    return res.status(500).json({
      detail: `Monitoring failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

router.get(
  "/alerts",
  requireRole("admin", "reviewer"),
  async (req, res, next) => {
    try {
      const status =
        req.query.status === undefined ? "open" : String(req.query.status);
      const filter = status ? { status } : {};

      const alerts = await Alert.find(filter).sort({ created_at: -1 }).lean();

      return res.json({
        total: alerts.length,
        alerts: alerts.map((alert) => ({
          id: alert.id,
          claim_id: alert.claim_id,
          fact_id: alert.fact_id,
          message: alert.message,
          status: alert.status,
          created_at: alert.created_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/alerts/:alertId/reopen",
  requireRole("admin", "reviewer"),
  async (req, res, next) => {
    try {
      const alert = await Alert.findOne({ id: req.params.alertId });
      if (!alert) {
        return res.status(404).json({ detail: "Alert not found" });
      }

      const claim = await Claim.findOne({ id: alert.claim_id });
      if (!claim) {
        return res.status(404).json({ detail: "Claim not found" });
      }

      const review = await Review.findOne({ id: claim.review_id });
      if (!review) {
        return res.status(404).json({ detail: "Review not found" });
      }

      const draft = await Draft.findOne({ id: review.draft_id });
      if (!draft) {
        return res.status(404).json({ detail: "Draft not found" });
      }

      review.status = "pending";
      await review.save();

      draft.status = "in_review";
      await draft.save();

      claim.status = "stale";
      await claim.save();

      return res.json({
        message: "Review reopened successfully",
        alert_id: alert.id,
        claim_id: claim.id,
        review_id: review.id,
        draft_id: draft.id,
        review_status: review.status,
        draft_status: draft.status,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;

