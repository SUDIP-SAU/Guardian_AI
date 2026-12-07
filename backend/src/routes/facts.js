import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import { requireRole } from "../auth/middleware.js";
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
import { recordAudit } from "../services/audit.js";

const router = express.Router();

const factCreateSchema = z.object({
  name: z.string().min(1).max(255),
  value: z.string().min(1),
  source_id: z.string().min(1),
});

const factUpdateSchema = z.object({
  value: z.string().min(1),
  name: z.string().nullable().optional(),
});

router.post("/", requireRole("admin"), async (req, res, next) => {
  try {
    const parsed = factCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        detail: parsed.error.issues[0]?.message || "Invalid fact payload",
      });
    }

    const { name, value, source_id } = parsed.data;
    const source = await Source.findOne({ id: source_id });

    if (!source) {
      return res.status(404).json({ detail: "Source not found" });
    }

    if (source.status !== "active") {
      return res.status(409).json({
        detail: "Only approved active sources can be used to register facts",
      });
    }

    const passageCount = await SourcePassage.countDocuments({
      source_id: source.id,
      source_version: source.version,
    });

    if (passageCount === 0) {
      return res.status(409).json({
        detail: "No evidence passages exist for the current source version",
      });
    }

    const cleanName = name.trim();
    const cleanValue = value.trim();
    if (!cleanName || !cleanValue) {
      return res
        .status(400)
        .json({ detail: "Fact name and value cannot be empty" });
    }

    const fact = await Fact.create({
      id: crypto.randomUUID(),
      name: cleanName,
      value: cleanValue,
      source_id: source.id,
      source_version: source.version,
    });

    await recordAudit({
      actorUserId: req.user.id,
      action: "fact.created",
      entityType: "fact",
      entityId: fact.id,
      newValue: {
        name: fact.name,
        value: fact.value,
        source_id: fact.source_id,
        source_version: fact.source_version,
      },
    });

    return res.status(201).json({
      message: "Fact registered successfully",
      fact: {
        id: fact.id,
        name: fact.name,
        value: fact.value,
        source_id: fact.source_id,
        source_name: source.filename,
        source_version: fact.source_version,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get(
  "/",
  requireRole("admin", "reviewer", "creator"),
  async (_req, res, next) => {
    try {
      const facts = await Fact.find().sort({ updated_at: -1 }).lean();
      const sourceIds = [...new Set(facts.map((f) => f.source_id))];
      const sources = await Source.find({ id: { $in: sourceIds } }).lean();
      const sourceMap = new Map(sources.map((s) => [s.id, s]));

      const results = facts.map((fact) => {
        const source = sourceMap.get(fact.source_id);
        return {
          id: fact.id,
          name: fact.name,
          value: fact.value,
          source_id: fact.source_id,
          source_name: source ? source.filename : null,
          source_version: fact.source_version,
          source_status: source ? source.status : null,
          updated_at: fact.updated_at,
        };
      });

      return res.json({
        total: results.length,
        facts: results,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch("/:factId", requireRole("admin"), async (req, res, next) => {
  try {
    const parsed = factUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        detail: parsed.error.issues[0]?.message || "Invalid fact update payload",
      });
    }

    const fact = await Fact.findOne({ id: req.params.factId });
    if (!fact) {
      return res.status(404).json({ detail: "Fact not found" });
    }

    const oldValue = {
      name: fact.name,
      value: fact.value,
      source_version: fact.source_version,
    };

    fact.value = parsed.data.value.trim();
    if (parsed.data.name !== undefined && parsed.data.name !== null) {
      fact.name = parsed.data.name.trim();
    }

    if (!fact.value || !fact.name) {
      return res
        .status(400)
        .json({ detail: "Fact name and value cannot be empty" });
    }

    await fact.save();

    const staleClaimIds = [];
    const staleDraftIds = [];
    let alertsCreated = 0;

    const entries = await ClaimLedger.find({
      fact_id: fact.id,
      status: "approved",
    });

    for (const entry of entries) {
      const claim = await Claim.findOne({ id: entry.claim_id });
      if (!claim) continue;

      claim.status = "stale";
      await claim.save();

      entry.status = "stale";
      await entry.save();

      staleClaimIds.push(claim.id);

      const review = await Review.findOne({ id: claim.review_id });
      if (review) {
        const draft = await Draft.findOne({ id: review.draft_id });
        if (draft && !staleDraftIds.includes(draft.id)) {
          draft.status = "stale";
          await draft.save();
          staleDraftIds.push(draft.id);
        }
      }

      await Alert.create({
        id: crypto.randomUUID(),
        claim_id: claim.id,
        fact_id: fact.id,
        message: `Fact '${fact.name}' was updated. Claim requires re-verification.`,
        status: "open",
      });

      alertsCreated += 1;
    }

    const newValue = {
      name: fact.name,
      value: fact.value,
      source_version: fact.source_version,
    };

    await recordAudit({
      actorUserId: req.user.id,
      action: "fact.updated",
      entityType: "fact",
      entityId: fact.id,
      oldValue,
      newValue,
      evidence: {
        stale_claim_ids: staleClaimIds,
        stale_draft_ids: staleDraftIds,
      },
    });

    return res.json({
      message: "Fact updated successfully",
      fact_id: fact.id,
      old_value: oldValue,
      new_value: newValue,
      stale_claim_ids: staleClaimIds,
      stale_draft_ids: staleDraftIds,
      alerts_created: alertsCreated,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;

