import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { ENV, getJwtSecret } from "../config/env.js";

const BCRYPT_ROUNDS = 10;

export async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password, hashedPassword) {
  if (!hashedPassword) return false;
  return bcrypt.compare(password, hashedPassword);
}

export function createAccessToken(data) {
  const secret = getJwtSecret();
  const minutes = Number(
    process.env.ACCESS_TOKEN_EXPIRE_MINUTES || ENV.ACCESS_TOKEN_EXPIRE_MINUTES || 30
  );
  return jwt.sign({ ...data }, secret, {
    algorithm: "HS256",
    expiresIn: `${minutes}m`,
  });
}

export function decodeAccessToken(token) {
  const secret = getJwtSecret();
  return jwt.verify(token, secret, { algorithms: ["HS256"] });
}

