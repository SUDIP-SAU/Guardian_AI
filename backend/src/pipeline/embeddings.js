import { GoogleGenAI } from "@google/genai";
import { ENV } from "../config/env.js";

export const EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_BATCH_SIZE = 16;

let client = null;

export function getGeminiClient() {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY || ENV.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is not configured.");
    }
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

export function formatDocument(text, title = null) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Document text cannot be empty.");
  }
  const cleanTitle = (title || "none").trim();
  return `title: ${cleanTitle} | text: ${text.trim()}`;
}

export function formatQuery(claim) {
  if (typeof claim !== "string" || !claim.trim()) {
    throw new Error("Claim cannot be empty.");
  }
  return `task: fact checking | query: ${claim.trim()}`;
}

async function embedFormattedTexts(texts, batchSize = DEFAULT_BATCH_SIZE) {
  if (batchSize < 1) {
    throw new Error("batchSize must be at least 1.");
  }
  if (!texts || texts.length === 0) {
    return [];
  }

  const ai = getGeminiClient();
  const allEmbeddings = [];

  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);
    const contents = batch.map((text) => ({ parts: [{ text }] }));

    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });

    const returned = response?.embeddings || [];
    if (returned.length !== batch.length) {
      throw new Error("Gemini returned an unexpected number of embeddings.");
    }

    for (const item of returned) {
      if (!item?.values) {
        throw new Error("Gemini returned an empty embedding.");
      }

      const vector = item.values.map((v) => Number(v));
      if (vector.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Expected ${EMBEDDING_DIMENSIONS} dimensions, received ${vector.length}.`
        );
      }
      if (!vector.every((v) => Number.isFinite(v))) {
        throw new Error("Embedding contains non-finite values.");
      }

      allEmbeddings.push(vector);
    }
  }

  return allEmbeddings;
}

export async function embedDocuments(
  texts,
  titles = null,
  batchSize = DEFAULT_BATCH_SIZE
) {
  const effectiveTitles = titles ?? new Array(texts.length).fill(null);
  if (effectiveTitles.length !== texts.length) {
    throw new Error("The number of titles must match the number of documents.");
  }

  const formatted = texts.map((text, idx) =>
    formatDocument(text, effectiveTitles[idx])
  );
  return embedFormattedTexts(formatted, batchSize);
}

export async function embedQueries(claims, batchSize = DEFAULT_BATCH_SIZE) {
  const formatted = claims.map((c) => formatQuery(c));
  return embedFormattedTexts(formatted, batchSize);
}

export async function embedQuery(claim) {
  const result = await embedQueries([claim]);
  return result[0];
}

