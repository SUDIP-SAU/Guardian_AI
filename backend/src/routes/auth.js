import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import { getCurrentUser } from "../auth/middleware.js";
import {
  createAccessToken,
  hashPassword,
  verifyPassword,
} from "../auth/security.js";
import { User } from "../db/models.js";

const router = express.Router();

const registerSchema = z.object({
  username: z.string().min(3).max(100),
  email: z.string().min(1),
  password: z.string().min(8),
});

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

router.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        detail: parsed.error.issues[0]?.message || "Invalid registration data",
      });
    }

    const { username, email, password } = parsed.data;

    const existing = await User.findOne({
      $or: [{ username }, { email }],
    });

    if (existing) {
      return res
        .status(409)
        .json({ detail: "Username or email already exists" });
    }

    const user = await User.create({
      id: crypto.randomUUID(),
      username,
      email,
      hashed_password: await hashPassword(password),
      role: "creator",
      is_active: true,
    });

    return res.json({
      message: "Registration successful",
      user_id: user.id,
      role: user.role,
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        detail: "Username and password are required",
      });
    }

    const { username, password } = parsed.data;
    const user = await User.findOne({ username });

    if (!user || !(await verifyPassword(password, user.hashed_password))) {
      return res
        .status(401)
        .json({ detail: "Invalid username or password" });
    }

    if (!user.is_active) {
      return res.status(403).json({ detail: "Account inactive" });
    }

    const token = createAccessToken({
      sub: user.id,
      role: user.role,
    });

    return res.json({
      access_token: token,
      token_type: "bearer",
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/me", getCurrentUser, (req, res) => {
  const u = req.user;
  return res.json({
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
  });
});

router.post("/logout", (_req, res) => {
  return res.json({ message: "Logged out" });
});

export default router;

