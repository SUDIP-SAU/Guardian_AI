export function detectFactChange(ledgerEntry, claim, fact) {
  const issues = [];

  if (ledgerEntry.status === "stale" || claim.status === "stale") {
    issues.push({
      type: "FACT_CHANGED",
      reason: `Fact '${fact.name}' was updated or the approved claim was marked stale.`,
      claim_id: claim.id,
      fact_id: fact.id,
    });
  }

  return issues;
}

export function detectOutdatedEvidence(fact, source, passageExists) {
  const issues = [];

  if (!source) {
    return [
      {
        type: "SOURCE_MISSING",
        reason: "The fact's supporting source could not be found.",
        fact_id: fact.id,
      },
    ];
  }

  if (source.status !== "active") {
    issues.push({
      type: "SOURCE_NOT_ACTIVE",
      reason: `Supporting source '${source.filename}' is currently '${source.status}'.`,
      fact_id: fact.id,
    });
  }

  if (fact.source_version !== source.version) {
    issues.push({
      type: "EVIDENCE_OUTDATED",
      reason: `Fact uses source version ${fact.source_version}, but the current source version is ${source.version}.`,
      fact_id: fact.id,
    });
  }

  if (!passageExists) {
    issues.push({
      type: "EVIDENCE_MISSING",
      reason: `No stored passage exists for source '${source.filename}' version ${fact.source_version}.`,
      fact_id: fact.id,
    });
  }

  return issues;
}

