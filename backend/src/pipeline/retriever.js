import { Source, SourcePassage } from "../db/models.js";
import { embedQuery } from "./embeddings.js";

export function cosineDistance(vectorA, vectorB) {
  if (!Array.isArray(vectorA) || !Array.isArray(vectorB)) return 1.0;
  if (vectorA.length !== vectorB.length || vectorA.length === 0) return 1.0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vectorA.length; i += 1) {
    const a = vectorA[i];
    const b = vectorB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 1.0;
  return 1.0 - dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export async function retrieveEvidence(claimText, topK = 3) {
  if (topK <= 0) return [];

  const activeSources = await Source.find({ status: "active" }).lean();
  if (activeSources.length === 0) {
    return [];
  }

  const sourceMap = new Map();
  const versionFilters = [];
  for (const src of activeSources) {
    sourceMap.set(src.id, src);
    versionFilters.push({
      source_id: src.id,
      source_version: src.version,
    });
  }

  const passages = await SourcePassage.find({ $or: versionFilters }).lean();
  if (passages.length === 0) {
    return [];
  }

  const queryVector = await embedQuery(claimText);
  if (!Array.isArray(queryVector) || queryVector.length !== 768) {
    throw new Error("Query embedding must contain 768 dimensions.");
  }

  const ranked = passages.map((passage) => {
    const source = sourceMap.get(passage.source_id);
    const distance = cosineDistance(queryVector, passage.embedding);
    return {
      distance,
      passage,
      source,
    };
  });

  ranked.sort((a, b) => a.distance - b.distance);

  return ranked.slice(0, topK).map(({ distance, passage, source }) => ({
    passage_id: passage.id,
    source_id: source?.id || passage.source_id,
    evidence_text: passage.content,
    source: source?.filename || "Unknown",
    source_version: `v${passage.source_version}`,
    source_version_number: passage.source_version,
    page_number: passage.page_number ?? null,
    distance,
  }));
}

