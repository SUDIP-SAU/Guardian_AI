import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT } from "../config/env.js";

const SEED_DIR = path.join(PROJECT_ROOT, "seed_data");

export function loadJson(filename) {
  const filePath = path.join(SEED_DIR, filename);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function getBrandRules() {
  return loadJson("brand_rules.json");
}

export function getPricing() {
  return loadJson("pricing_v2.json");
}

