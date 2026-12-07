import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import { Claim, Draft, Finding, Review } from "../db/models.js";
import { verifyCitation } from "../pipeline/citationGate.js";
import { extractClaims } from "../pipeline/claimExtractor.js";
import { retrieveEvidence } from "../pipeline/retriever.js";
import { verifyClaim } from "../pipeline/verifier.js";
import { runRuleChecks } from "../rules/integration.js";

const router = express.Router();

const analyzeSchema = z.object({
  content: z.string().min(1).max(50000),
  has_image: z.boolean().optional().default(false),
  images: z
    .array(
      z.object({
        filename: z.string().min(1).max(255),
        alt: z.string().nullable().optional(),
      })
    )
    .optional()
    .default([]),
});

router.post("/api/review/analyze", async (req, res) => {
  try {
    const parsed = analyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        detail: parsed.error.issues[0]?.message || "Invalid analyze request",
      });
    }

    const { content, images } = parsed.data;

    // Step 1: Extract factual claims
    const extraction = await extractClaims(content);
    if (!extraction || !Array.isArray(extraction.claims)) {
      throw new Error("Claim extraction returned no result.");
    }
    const claims = extraction.claims;

    // Step 1.5: Deterministic rule checks
    const ruleResult = runRuleChecks(content, images);
    const issues = [...ruleResult.issues];

    const statusMap = {
      supported: "SUPPORTED",
      contradicted: "CONTRADICTED",
      unverified: "UNVERIFIED",
    };
    const severityMap = {
      supported: "NONE",
      contradicted: "HIGH",
      unverified: "MEDIUM",
    };

    // Step 2: Retrieve + verify each claim
    for (const claim of claims) {
      let evidenceItems = [];
      let verification;

      try {
        evidenceItems = await retrieveEvidence(claim.claim_text, 3);
        verification = verifyClaim(
          claim.claim_id,
          claim.claim_text,
          evidenceItems
        );
      } catch (err) {
        console.error(`Verification failed for claim ${claim.claim_id}:`, err);
        issues.push({
          id: `issue-${crypto.randomUUID()}`,
          claim_id: claim.claim_id,
          status: "UNVERIFIED",
          severity: "MEDIUM",
          category: "FACTUAL_CLAIM",
          check_type: "AI",
          flagged_text: claim.claim_text,
          passage_id: "NO_VERIFIED_CITATION",
          source_version: "unknown",
          cited_evidence: "Verification could not be completed.",
          explanation:
            "Automatic verification is temporarily unavailable. Please review this claim manually.",
          suggested_fix: null,
          confidence: 0.0,
          needs_human_decision: true,
          fact_id: null,
        });
        continue;
      }

      // Step 3: Validate verifier passage IDs against retrieved evidence
      const evidenceById = new Map(
        evidenceItems.map((item) => [String(item.passage_id), item])
      );
      const verifierPassageIds = Array.isArray(verification.evidence_passage_ids)
        ? verification.evidence_passage_ids
        : [];
      const verifiedEvidence = [];

      for (const rawPid of verifierPassageIds) {
        const pid = String(rawPid);
        const item = evidenceById.get(pid);
        if (!item) continue;

        const citationResult = verifyCitation(
          pid,
          item.evidence_text || "",
          evidenceItems
        );
        if (citationResult.valid) {
          verifiedEvidence.push(citationResult);
        }
      }

      const citation = verifiedEvidence[0] || null;

      let finalStatus = String(verification.status || "unverified").toLowerCase();
      if (!["supported", "contradicted", "unverified"].includes(finalStatus)) {
        finalStatus = "unverified";
      }

      const status = statusMap[finalStatus] || "UNVERIFIED";
      const severity = severityMap[finalStatus] || "MEDIUM";

      let passageId;
      let sourceVersion;
      let citedEvidence;

      if (citation) {
        passageId = citation.passage_id || "NO_VERIFIED_CITATION";
        sourceVersion = citation.source_version || "v1";
        citedEvidence = citation.cited_evidence || "";
      } else {
        const selectedPassageId =
          verifierPassageIds.length > 0 ? String(verifierPassageIds[0]) : null;
        const selectedItem = selectedPassageId
          ? evidenceById.get(selectedPassageId)
          : null;

        if (selectedItem) {
          passageId = selectedPassageId;
          sourceVersion = selectedItem.source_version || "v1";
          citedEvidence = selectedItem.evidence_text || "";
        } else {
          passageId = "NO_VERIFIED_CITATION";
          sourceVersion = "unknown";
          citedEvidence = "No approved evidence was selected.";
        }
      }

      const sourceId =
        passageId !== "NO_VERIFIED_CITATION"
          ? evidenceById.get(String(passageId))?.source_id ?? null
          : null;

      let confidence = Number(verification.confidence ?? 0.0);
      if (!Number.isFinite(confidence)) confidence = 0.0;
      confidence = Math.max(0.0, Math.min(1.0, confidence));

      const needsHumanDecision =
        Boolean(verification.needs_human_decision) ||
        finalStatus !== "supported";

      issues.push({
        id: `issue-${crypto.randomUUID()}`,
        claim_id: claim.claim_id,
        status,
        severity,
        category: "FACTUAL_CLAIM",
        check_type: "AI",
        flagged_text: claim.claim_text,
        passage_id: passageId,
        source_id: sourceId,
        source_version: sourceVersion,
        cited_evidence: citedEvidence,
        explanation:
          verification.explanation || "Verification could not be completed.",
        suggested_fix: verification.suggested_fix ?? null,
        confidence,
        needs_human_decision: needsHumanDecision,
        fact_id: null,
      });
    }

    // Step 10-12: Persist Draft, Review, Claims, Findings
    const draftId = `draft-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const reviewId = `review-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

    const claimIdMap = new Map();
    for (const c of claims) {
      claimIdMap.set(c.claim_id, crypto.randomUUID());
    }

    await Draft.create({
      id: draftId,
      content,
      status: "in_review",
    });

    await Review.create({
      id: reviewId,
      draft_id: draftId,
      submitted_text: content,
      status: "pending",
    });

    const claimDocs = claims.map((c) => ({
      id: claimIdMap.get(c.claim_id),
      review_id: reviewId,
      claim_text: c.claim_text,
      status: "pending",
      source_version: 1,
    }));

    for (const issue of issues) {
      const originalClaimId = issue.claim_id;
      const dbClaimId = originalClaimId
        ? claimIdMap.get(originalClaimId) ?? null
        : null;
      issue.claim_id = dbClaimId;

      if (dbClaimId) {
        const claimStatus =
          issue.status === "SUPPORTED"
            ? "supported"
            : issue.status === "CONTRADICTED"
              ? "contradicted"
              : "unverified";
        const target = claimDocs.find((d) => d.id === dbClaimId);
        if (target) target.status = claimStatus;
      }
    }

    if (claimDocs.length > 0) {
      await Claim.insertMany(claimDocs);
    }

    const findingDocs = issues.map((issue) => ({
      id: issue.id,
      review_id: reviewId,
      claim_id: issue.claim_id,
      finding_type: issue.category,
      severity: issue.severity,
      explanation: issue.explanation,
      evidence: [
        {
          passage_id: issue.passage_id,
          source_id: issue.source_id ?? null,
          source_version: issue.source_version,
          cited_evidence: issue.cited_evidence,
        },
      ],
      suggested_edit: issue.suggested_fix ?? null,
      confidence: issue.confidence,
      verification_status:
        issue.status === "SUPPORTED"
          ? "supported"
          : issue.status === "CONTRADICTED"
            ? "contradicted"
            : "unverified",
    }));

    if (findingDocs.length > 0) {
      await Finding.insertMany(findingDocs);
    }

    return res.json({
      draft_id: draftId,
      content,
      status: "in_review",
      issues,
    });
  } catch (err) {
    console.error("Draft analysis failed:", err);
    return res.status(500).json({
      detail: "Draft analysis failed. Check the backend terminal for details.",
    });
  }
});

export default router;

