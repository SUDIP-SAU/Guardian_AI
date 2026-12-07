import express from "express";
import { requireRole } from "../auth/middleware.js";
import { AuditLog } from "../db/models.js";

const router = express.Router();

router.get("/", requireRole("admin"), async (_req, res, next) => {
  try {
    const logs = await AuditLog.find()
      .sort({ created_at: -1, id: -1 })
      .limit(100)
      .lean();

    return res.json(
      logs.map((log) => ({
        id: log.id,
        actor_user_id: log.actor_user_id ?? null,
        action: log.action,
        entity_type: log.entity_type,
        entity_id: log.entity_id,
        old_value: log.old_value ?? null,
        new_value: log.new_value ?? null,
        evidence: log.evidence ?? null,
        created_at: log.created_at
          ? new Date(log.created_at).toISOString()
          : null,
      }))
    );
  } catch (err) {
    return next(err);
  }
});

export default router;

