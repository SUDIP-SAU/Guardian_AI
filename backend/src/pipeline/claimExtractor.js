import { GoogleGenAI } from "@google/genai";
import { ENV } from "../config/env.js";

const CANDIDATE_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

const CLAIM_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim_id: { type: "string" },
          claim_text: { type: "string" },
        },
        required: ["claim_id", "claim_text"],
      },
    },
  },
  required: ["claims"],
};

export function fallbackExtractClaims(text) {
  const sentences = text.trim().split(/(?<=[.!?\n])\s+/);
  const claims = [];
  let idx = 1;

  for (const s of sentences) {
    const clean = s.trim();
    if (clean.split(/\s+/).filter(Boolean).length < 3) {
      continue;
    }
    claims.push({ claim_id: `clm_${idx}`, claim_text: clean });
    idx += 1;
  }

  if (claims.length === 0 && text.trim()) {
    claims.push({ claim_id: "clm_1", claim_text: text.trim() });
  }

  return { claims };
}

export async function extractClaims(text) {
  const prompt = `
    You are an expert factual claim extractor.

    Extract individual factual claims from the given content.

    Rules:
    1. Extract each factual claim separately.
    2. Ignore greetings and introductory sentences.
    3. Do not invent information.
    4. Preserve the original meaning.
    5. Assign unique claim IDs starting from clm_1.

    Content:
    ${text}
  `;

  const apiKey = process.env.GEMINI_API_KEY || ENV.GEMINI_API_KEY;
  if (!apiKey) {
    return fallbackExtractClaims(text);
  }

  let ai;
  try {
    ai = new GoogleGenAI({ apiKey });
  } catch {
    return fallbackExtractClaims(text);
  }

  for (const modelName of CANDIDATE_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: CLAIM_RESPONSE_SCHEMA,
        },
      });

      const rawText = response?.text;
      if (rawText) {
        const parsed = JSON.parse(rawText);
        if (parsed && Array.isArray(parsed.claims)) {
          return parsed;
        }
      }
    } catch {
      continue;
    }
  }

  return fallbackExtractClaims(text);
}

