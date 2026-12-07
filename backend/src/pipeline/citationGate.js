export function verifyCitation(passageId, citedQuote, evidenceItems = []) {
  const matchedItem = (evidenceItems || []).find(
    (item) => String(item?.passage_id) === String(passageId)
  );

  if (!matchedItem) {
    return {
      valid: false,
      reason: "Passage ID does not exist in the retrieved evidence.",
      passage_id: passageId,
    };
  }

  const originalText = String(matchedItem.evidence_text || "");
  const quote = String(citedQuote || "");

  if (!quote.trim()) {
    return {
      valid: false,
      reason: "Cited quote is empty.",
      passage_id: passageId,
    };
  }

  if (!originalText.includes(quote)) {
    return {
      valid: false,
      reason: "Cited quote does not match the original passage.",
      passage_id: passageId,
    };
  }

  return {
    valid: true,
    reason: "Citation verified successfully.",
    passage_id: passageId,
    source: matchedItem.source || "Unknown",
    source_version: matchedItem.source_version || "v1",
    cited_evidence: quote,
  };
}

