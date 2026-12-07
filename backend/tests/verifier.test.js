import assert from "node:assert/strict";
import test from "node:test";
import { verifyCitation } from "../src/pipeline/citationGate.js";
import { fallbackExtractClaims } from "../src/pipeline/claimExtractor.js";
import { cosineDistance } from "../src/pipeline/retriever.js";
import { verifyClaim } from "../src/pipeline/verifier.js";

const orbitEvidence = [
  {
    passage_id: "orbit_001",
    source: "Orbit X1 Test Specification",
    source_version: "v1",
    evidence_text:
      "Product name: Orbit X1. Battery life: Up to 10 days on a single charge. Display: 1.8-inch AMOLED display. GPS: Built-in GPS is supported. Water resistance: Water-resistant up to 50 metres. Heart-rate monitoring: Continuous heart-rate monitoring is supported. Price: ₹5,499. Available colours: Black and Blue.",
  },
];

test("verifier: Orbit X1 product name, battery, price, colours, display, GPS, water, HR", () => {
  assert.equal(
    verifyClaim("c1", "Meet the Orbit X1, our latest smart fitness watch.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c2", "The Orbit X1 offers up to 14 days of battery life on a single charge.", orbitEvidence).status,
    "CONTRADICTED"
  );
  assert.equal(
    verifyClaim("c3", "The Orbit X1 offers up to 10 days of battery life on a single charge.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c4", "The Orbit X1 is priced at ₹4,999.", orbitEvidence).status,
    "CONTRADICTED"
  );
  assert.equal(
    verifyClaim("c5", "The Orbit X1 is priced at ₹5,499.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c6", "The Orbit X1 is available in three colours: Black, Blue, and Silver.", orbitEvidence).status,
    "CONTRADICTED"
  );
  assert.equal(
    verifyClaim("c7", "The Orbit X1 is available in Black and Blue.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c8", "The Orbit X1 has built-in GPS.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c9", "The Orbit X1 has a 1.8-inch AMOLED display.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c10", "The Orbit X1 is water-resistant up to 50 metres.", orbitEvidence).status,
    "SUPPORTED"
  );
  assert.equal(
    verifyClaim("c11", "The Orbit X1 supports continuous heart-rate monitoring.", orbitEvidence).status,
    "SUPPORTED"
  );
});

test("citationGate: validates exact passage & quote match", () => {
  const ok = verifyCitation(
    "orbit_001",
    "Battery life: Up to 10 days on a single charge.",
    orbitEvidence
  );
  assert.equal(ok.valid, true);

  const badQuote = verifyCitation("orbit_001", "Battery life: 99 days.", orbitEvidence);
  assert.equal(badQuote.valid, false);

  const missingPassage = verifyCitation("missing", "Orbit X1", orbitEvidence);
  assert.equal(missingPassage.valid, false);
});

test("cosineDistance and fallbackExtractClaims behave deterministically", () => {
  assert.equal(cosineDistance([1, 0], [1, 0]), 0);
  assert.equal(cosineDistance([1, 0], [0, 1]), 1);

  const res = fallbackExtractClaims(
    "Meet Orbit. Our app is 3x faster than any competitor. Plans start at $29."
  );
  assert.equal(res.claims.length, 2);
  assert.equal(res.claims[0].claim_id, "clm_1");
});

