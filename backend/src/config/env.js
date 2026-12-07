import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..");

// Load root .env while allowing already-set process.env variables to win.
dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });

export const ENV = {
  PORT: Number(process.env.PORT || 8000),
  MONGODB_URI:
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/guardian_ai",
  JWT_SECRET_KEY: process.env.JWT_SECRET_KEY || "",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  ACCESS_TOKEN_EXPIRE_MINUTES: Number(
    process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 30
  ),
  FRONTEND_ORIGINS: process.env.FRONTEND_ORIGINS || "",
};

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET_KEY || ENV.JWT_SECRET_KEY;
  if (!secret) {
    throw new Error("JWT_SECRET_KEY is missing from environment");
  }
  return secret;
}

