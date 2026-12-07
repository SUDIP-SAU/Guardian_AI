export function normalizeText(text) {
  if (!text) return "";
  let str = String(text);
  const replacements = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u2212": "-",
    "\u00a0": " ",
  };
  for (const [oldChar, newChar] of Object.entries(replacements)) {
    str = str.split(oldChar).join(newChar);
  }
  return str.replace(/\s+/g, " ").trim();
}

export function normalizeForComparison(text) {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s₹$€£.%+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function evidenceText(evidence) {
  if (evidence == null) return "";
  if (typeof evidence === "string") return evidence;
  if (typeof evidence === "object") {
    return String(
      evidence.evidence_text ||
        evidence.text ||
        evidence.document ||
        evidence.content ||
        ""
    );
  }
  return "";
}

function evidenceId(evidence) {
  if (evidence && typeof evidence === "object") {
    const val = evidence.passage_id ?? evidence.id ?? evidence.chunk_id;
    if (val != null) return String(val);
  }
  return null;
}

function validEvidenceItems(evidence = []) {
  return evidence
    .map((item) => {
      if (item && typeof item === "object") {
        return {
          passage_id: evidenceId(item),
          evidence_text: evidenceText(item),
          source: item.source || "Unknown",
          source_version: item.source_version || item.version || "v1",
        };
      }
      return {
        passage_id: evidenceId(item),
        evidence_text: evidenceText(item),
        source: "Unknown",
        source_version: "v1",
      };
    })
    .filter((item) => Boolean(item.evidence_text));
}

function claimMatchesEvidence(claim, text) {
  const claimNorm = normalizeForComparison(claim);
  const textNorm = normalizeForComparison(text);
  if (!claimNorm || !textNorm) return false;
  return textNorm.includes(claimNorm);
}

function findMatchingEvidence(claim, evidence) {
  return validEvidenceItems(evidence).filter((item) =>
    claimMatchesEvidence(claim, item.evidence_text)
  );
}

// ============================================================
// PRODUCT NAME
// ============================================================
export function extractProductName(text) {
  const normalized = normalizeText(text);
  const patterns = [
    /\bproduct\s+name\s*:\s*([A-Za-z0-9][A-Za-z0-9 ._-]{1,80})/i,
    /\bproduct\s+is\s+([A-Za-z0-9][A-Za-z0-9 ._-]{1,80})/i,
    /\bproduct\s+called\s+([A-Za-z0-9][A-Za-z0-9 ._-]{1,80})/i,
    /\bmeet\s+(?:the\s+)?([A-Za-z]+(?:\s+[A-Za-z0-9-]+)*)/i,
    /\bcalled\s+the\s+([A-Za-z]+(?:\s+[A-Za-z0-9-]+)*)/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) {
      let value = match[1].trim();
      value = value.split(
        /\s+(?:is|offers|provides|has|with|and|our|the)\b/i
      )[0];
      value = value.replace(/^[ .,;:]+|[ .,;:]+$/g, "");
      if (value) return value;
    }
  }
  return null;
}

export function isProductNameClaim(claim) {
  const lower = normalizeText(claim).toLowerCase();
  return (
    lower.includes("product name") ||
    lower.includes("product is") ||
    lower.includes("product called") ||
    lower.includes("meet the ") ||
    lower.startsWith("meet ") ||
    lower.includes("called the ")
  );
}

function verifyProductNameClaim(claimId, claim, evidence) {
  const claimedName = extractProductName(claim);
  if (!claimedName) {
    return {
      claim_id: claimId,
      status: "UNVERIFIED",
      confidence: 0.4,
      explanation:
        "The claim appears to describe a product name, but no clear product name could be extracted.",
      evidence_passage_ids: [],
    };
  }

  const claimedNorm = normalizeForComparison(claimedName);
  const matches = validEvidenceItems(evidence).filter((item) =>
    normalizeForComparison(item.evidence_text).includes(claimedNorm)
  );

  if (matches.length > 0) {
    return {
      claim_id: claimId,
      status: "SUPPORTED",
      confidence: 0.98,
      explanation: `The claimed product name '${claimedName}' matches the approved evidence.`,
      evidence_passage_ids: matches
        .map((m) => m.passage_id)
        .filter(Boolean),
    };
  }

  return {
    claim_id: claimId,
    status: "CONTRADICTED",
    confidence: 0.95,
    explanation: `The claimed product name '${claimedName}' was not found in the approved evidence.`,
    evidence_passage_ids: [],
  };
}

// ============================================================
// BATTERY
// ============================================================
export function extractBatteryDays(text) {
  const normalized = normalizeText(text);
  const patterns = [
    /\b(?:up to\s+)?(\d+)\s+days?\b.*?\bbattery\b/i,
    /\bbattery\b.*?\b(?:up to\s+)?(\d+)\s+days?\b/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) return Number.parseInt(match[1], 10);
  }
  return null;
}

function verifyBatteryClaim(claimId, claim, evidence) {
  const claimedDays = extractBatteryDays(claim);
  if (claimedDays === null) return null;

  const items = validEvidenceItems(evidence);
  for (const item of items) {
    const evidenceDays = extractBatteryDays(item.evidence_text);
    if (evidenceDays === null) continue;
    if (claimedDays === evidenceDays) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.98,
        explanation: `The claim states ${claimedDays} days of battery life, matching the approved evidence.`,
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  for (const item of items) {
    const evidenceDays = extractBatteryDays(item.evidence_text);
    if (evidenceDays === null) continue;
    return {
      claim_id: claimId,
      status: "CONTRADICTED",
      confidence: 0.98,
      explanation: `The claim states ${claimedDays} days of battery life, but the approved evidence states ${evidenceDays} days.`,
      evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
    };
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "Battery-life information could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// PRICE
// ============================================================
const PRICE_PATTERNS = [
  /₹\s*([\d][\d,]*)/i,
  /\bINR\s*([\d][\d,]*)/i,
  /\bRs\.?\s*([\d][\d,]*)/i,
  /\bpriced?\s+at\s+₹?\s*([\d][\d,]*)/i,
  /\$\s*([\d][\d,]*(?:\.\d+)?)/i,
];

function parsePriceNumber(raw) {
  const cleaned = String(raw).replace(/,/g, "");
  if (cleaned.includes(".")) {
    const val = Number.parseFloat(cleaned);
    return Number.isFinite(val) ? Math.trunc(val) : null;
  }
  const val = Number.parseInt(cleaned, 10);
  return Number.isFinite(val) ? val : null;
}

export function extractPrice(text) {
  const normalized = normalizeText(text);
  for (const pattern of PRICE_PATTERNS) {
    const match = normalized.match(pattern);
    if (match) {
      const parsed = parsePriceNumber(match[1]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

export function extractAllPrices(text) {
  const normalized = normalizeText(text);
  const prices = [];
  for (const pattern of PRICE_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, "gi");
    for (const match of normalized.matchAll(globalPattern)) {
      const parsed = parsePriceNumber(match[1]);
      if (parsed !== null && !prices.includes(parsed)) {
        prices.push(parsed);
      }
    }
  }
  return prices;
}

const PRICE_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "at",
  "of",
  "in",
  "for",
  "and",
  "or",
  "to",
  "costs",
  "cost",
  "price",
  "priced",
  "starts",
  "start",
  "per",
  "month",
  "year",
  "india",
  "official",
  "rs",
  "₹",
  "$",
]);

function claimKeywords(claim) {
  const stripped = claim.replace(
    /(₹|\$|Rs\.?|INR)\s*[\d][\d,]*(?:\.\d+)?|[\d]{1,3}(?:,[\d]{2,3})+/gi,
    " "
  );
  const words = stripped.toLowerCase().match(/[a-z0-9]+/g) || [];
  return new Set(
    words.filter(
      (w) =>
        (w.length > 2 && !PRICE_STOPWORDS.has(w)) ||
        (/^\d+$/.test(w) && w.length >= 2)
    )
  );
}

function formatNumberCommas(n) {
  return Number(n).toLocaleString("en-US");
}

function verifyPriceClaim(claimId, claim, evidence) {
  const claimedPrice = extractPrice(claim);
  if (claimedPrice === null) return null;

  const items = validEvidenceItems(evidence);
  const keywords = claimKeywords(claim);
  const matchedPrices = [];
  const fallbackPrices = [];

  for (const item of items) {
    const sentences = item.evidence_text.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const sentenceWords = new Set(
        sentence.toLowerCase().match(/[a-z0-9]+/g) || []
      );
      const prices = extractAllPrices(sentence);
      if (prices.length === 0) continue;

      for (const price of prices) {
        fallbackPrices.push([price, item]);
        let overlapCount = 0;
        for (const kw of keywords) {
          if (sentenceWords.has(kw)) overlapCount += 1;
        }
        const needed = Math.min(2, keywords.size);
        if (overlapCount >= needed) {
          matchedPrices.push([price, item]);
        }
      }
    }
  }

  const candidates = matchedPrices.length > 0 ? matchedPrices : fallbackPrices;

  for (const [price, item] of candidates) {
    if (claimedPrice === price) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.98,
        explanation: `The claimed price of ₹${formatNumberCommas(claimedPrice)} matches the approved evidence.`,
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  if (candidates.length > 0) {
    const [price, item] = candidates[0];
    return {
      claim_id: claimId,
      status: "CONTRADICTED",
      confidence: 0.98,
      explanation: `The claim states a price of ₹${formatNumberCommas(claimedPrice)}, but the approved evidence states ₹${formatNumberCommas(price)}.`,
      evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
    };
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "The claimed price could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// COLOURS
// ============================================================
export function extractColours(text) {
  const normalized = normalizeText(text);
  let match = normalized.match(/(?:available\s+colou?rs?|colou?rs?)\s*:\s*(.+)/i);
  if (!match) {
    match = normalized.match(/available\s+in\s+(.+?)(?:\.|$)/i);
  }
  if (!match) return null;

  let colourText = match[1];
  colourText = colourText.split(/\.\s+|\bVisit\b|\bwith\b/i)[0];
  colourText = colourText.replace(/ and /gi, ",");

  const colours = [];
  for (let part of colourText.split(",")) {
    part = part.replace(/^[ .:;|-]+|[ .:;|-]+$/g, "");
    if (!part) continue;
    part = part.replace(/\bcolou?rs?\b/gi, "").trim();
    if (part) colours.push(part.toLowerCase());
  }

  return colours.length > 0 ? colours : null;
}

function verifyColourClaim(claimId, claim, evidence) {
  const claimedColours = extractColours(claim);
  if (!claimedColours) return null;

  const items = validEvidenceItems(evidence);
  for (const item of items) {
    const evidenceColours = extractColours(item.evidence_text);
    if (!evidenceColours) continue;

    const claimedSet = new Set(claimedColours.map((c) => c.toLowerCase()));
    const evidenceSet = new Set(evidenceColours.map((c) => c.toLowerCase()));

    const equal =
      claimedSet.size === evidenceSet.size &&
      [...claimedSet].every((c) => evidenceSet.has(c));

    if (equal) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.98,
        explanation:
          "The claimed available colours exactly match the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }

    return {
      claim_id: claimId,
      status: "CONTRADICTED",
      confidence: 0.97,
      explanation: `The claimed available colours do not match the approved evidence. Claimed: ${claimedColours.join(", ")}. Approved: ${evidenceColours.join(", ")}.`,
      evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
    };
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "Colour information could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// DISPLAY
// ============================================================
function extractDisplaySize(text) {
  const normalized = normalizeText(text);
  const match = normalized.match(/\b(\d+(?:\.\d+)?)\s*[- ]?inch\b/i);
  return match ? Number.parseFloat(match[1]) : null;
}

function isDisplayClaim(claim) {
  const lower = claim.toLowerCase();
  return (
    lower.includes("display") ||
    lower.includes("screen") ||
    lower.includes("amoled") ||
    lower.includes("oled")
  );
}

function verifyDisplayClaim(claimId, claim, evidence) {
  if (!isDisplayClaim(claim)) return null;
  const claimedSize = extractDisplaySize(claim);

  for (const item of validEvidenceItems(evidence)) {
    const original = item.evidence_text;
    const originalLower = original.toLowerCase();
    if (!originalLower.includes("display") && !originalLower.includes("screen")) {
      continue;
    }

    const evidenceSize = extractDisplaySize(original);
    if (claimedSize !== null && evidenceSize !== null) {
      if (claimedSize === evidenceSize) {
        return {
          claim_id: claimId,
          status: "SUPPORTED",
          confidence: 0.97,
          explanation: "The claimed display size matches the approved evidence.",
          evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
        };
      }
      return {
        claim_id: claimId,
        status: "CONTRADICTED",
        confidence: 0.97,
        explanation: `The claim states a ${claimedSize}-inch display, while the approved evidence states a ${evidenceSize}-inch display.`,
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }

    if (claimMatchesEvidence(claim, original)) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.9,
        explanation: "The display claim matches the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "The display claim could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// GPS
// ============================================================
function verifyGpsClaim(claimId, claim, evidence) {
  if (!/\bGPS\b/i.test(claim)) return null;

  for (const item of validEvidenceItems(evidence)) {
    const original = item.evidence_text;
    if (!/\bGPS\b/i.test(original)) continue;

    if (
      claim.toLowerCase().includes("gps") &&
      original.toLowerCase().includes("gps")
    ) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.96,
        explanation: "The GPS capability is supported by the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "GPS information could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// WATER RESISTANCE
// ============================================================
function extractWaterResistance(text) {
  const normalized = normalizeText(text);
  const patterns = [
    /water-resistant\s+up\s+to\s+(\d+)\s*metres?/i,
    /water resistant\s+up\s+to\s+(\d+)\s*metres?/i,
    /up\s+to\s+(\d+)\s*metres?.*water/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) return Number.parseInt(match[1], 10);
  }
  return null;
}

function isWaterClaim(claim) {
  const lower = claim.toLowerCase();
  return (
    lower.includes("water-resistant") ||
    lower.includes("water resistant") ||
    lower.includes("water resistance") ||
    lower.includes("waterproof")
  );
}

function verifyWaterResistanceClaim(claimId, claim, evidence) {
  if (!isWaterClaim(claim)) return null;
  const claimedMeters = extractWaterResistance(claim);

  for (const item of validEvidenceItems(evidence)) {
    const evidenceMeters = extractWaterResistance(item.evidence_text);
    if (evidenceMeters === null) continue;

    if (claimedMeters !== null && claimedMeters === evidenceMeters) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.97,
        explanation:
          "The claimed water-resistance rating matches the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }

    if (claimedMeters !== null && claimedMeters !== evidenceMeters) {
      return {
        claim_id: claimId,
        status: "CONTRADICTED",
        confidence: 0.97,
        explanation: `The claim states water resistance up to ${claimedMeters} metres, while the approved evidence states ${evidenceMeters} metres.`,
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }

    if (claimMatchesEvidence(claim, item.evidence_text)) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.9,
        explanation:
          "The water-resistance claim matches the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "Water-resistance information could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// HEART RATE
// ============================================================
function isHeartRateClaim(claim) {
  const lower = claim.toLowerCase();
  return (
    lower.includes("heart-rate") ||
    lower.includes("heart rate") ||
    lower.includes("heart monitoring") ||
    lower.includes("heart-rate monitoring")
  );
}

function verifyHeartRateClaim(claimId, claim, evidence) {
  if (!isHeartRateClaim(claim)) return null;

  for (const item of validEvidenceItems(evidence)) {
    const originalLower = item.evidence_text.toLowerCase();
    if (
      !originalLower.includes("heart-rate") &&
      !originalLower.includes("heart rate")
    ) {
      continue;
    }

    const claimHasContinuous = claim.toLowerCase().includes("continuous");
    const evidenceHasContinuous = originalLower.includes("continuous");

    if (claimHasContinuous && evidenceHasContinuous) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.97,
        explanation:
          "Continuous heart-rate monitoring is supported by the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }

    if (!claimHasContinuous) {
      return {
        claim_id: claimId,
        status: "SUPPORTED",
        confidence: 0.95,
        explanation:
          "Heart-rate monitoring is supported by the approved evidence.",
        evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
      };
    }
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.45,
    explanation:
      "Heart-rate monitoring information could not be verified against the retrieved evidence.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// GENERIC VERIFICATION
// ============================================================
function verifyGenericClaim(claimId, claim, evidence) {
  const matches = findMatchingEvidence(claim, evidence);
  if (matches.length > 0) {
    return {
      claim_id: claimId,
      status: "SUPPORTED",
      confidence: 0.92,
      explanation: "The claim matches the approved evidence.",
      evidence_passage_ids: matches
        .map((m) => m.passage_id)
        .filter(Boolean),
    };
  }

  const claimNumbers = claim.match(/\d+(?:\.\d+)?/g) || [];
  if (claimNumbers.length > 0) {
    const claimKw = new Set(normalizeForComparison(claim).split(/\s+/));

    for (const item of validEvidenceItems(evidence)) {
      const evText = item.evidence_text;
      const evKw = new Set(normalizeForComparison(evText).split(/\s+/));
      let overlapCount = 0;
      for (const kw of claimKw) {
        if (evKw.has(kw)) overlapCount += 1;
      }

      if (overlapCount >= 3) {
        const evNumbers = evText.match(/\d+(?:\.\d+)?/g) || [];
        if (
          evNumbers.length > 0 &&
          claimNumbers.some((n) => !evNumbers.includes(n))
        ) {
          return {
            claim_id: claimId,
            status: "CONTRADICTED",
            confidence: 0.8,
            explanation:
              "The claim contains factual values that do not match the related approved evidence.",
            evidence_passage_ids: item.passage_id ? [item.passage_id] : [],
          };
        }
      }
    }
  }

  return {
    claim_id: claimId,
    status: "UNVERIFIED",
    confidence: 0.4,
    explanation: "No sufficient matching evidence was found to verify this claim.",
    evidence_passage_ids: [],
  };
}

// ============================================================
// MAIN CLAIM VERIFIER
// ============================================================
export function verifyClaim(claimId, claimText, evidence = []) {
  const claim = normalizeText(claimText);
  if (!claim) {
    return {
      claim_id: claimId,
      status: "UNVERIFIED",
      confidence: 0.0,
      explanation: "Empty claim.",
      evidence_passage_ids: [],
    };
  }

  const safeEvidence = evidence || [];

  if (isProductNameClaim(claim)) {
    return verifyProductNameClaim(claimId, claim, safeEvidence);
  }

  return (
    verifyBatteryClaim(claimId, claim, safeEvidence) ||
    verifyPriceClaim(claimId, claim, safeEvidence) ||
    verifyColourClaim(claimId, claim, safeEvidence) ||
    verifyDisplayClaim(claimId, claim, safeEvidence) ||
    verifyGpsClaim(claimId, claim, safeEvidence) ||
    verifyWaterResistanceClaim(claimId, claim, safeEvidence) ||
    verifyHeartRateClaim(claimId, claim, safeEvidence) ||
    verifyGenericClaim(claimId, claim, safeEvidence)
  );
}

