import cors from "cors";
import express from "express";
import mongoose from "mongoose";
import { ENV } from "./config/env.js";
import analyzeRouter from "./routes/analyze.js";
import auditRouter from "./routes/audit.js";
import authRouter from "./routes/auth.js";
import factsRouter from "./routes/facts.js";
import findingsRouter from "./routes/findings.js";
import ledgerRouter from "./routes/ledger.js";
import monitoringRouter from "./routes/monitoring.js";
import reviewsRouter from "./routes/reviews.js";
import sourcesRouter from "./routes/sources.js";

const DEFAULT_FRONTEND_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function getAllowedOrigins() {
  const configured = (process.env.FRONTEND_ORIGINS || ENV.FRONTEND_ORIGINS || "").trim();
  if (!configured) return DEFAULT_FRONTEND_ORIGINS;
  return configured
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function createApp() {
  const app = express();

  const allowedOrigins = getAllowedOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, ""))) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: false,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["*"],
    })
  );

  app.use(express.json({ limit: "2mb" }));

  // Root & Health
  app.get("/", (_req, res) => {
    res.json({
      message: "Welcome to Guardian AI",
      status: "running",
    });
  });

  app.get("/health", (_req, res) => {
    res.json({
      status: "healthy",
      service: "Guardian AI Backend",
    });
  });

  app.get("/api/db-check", async (_req, res) => {
    try {
      if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        throw new Error("MongoDB is not connected");
      }
      await mongoose.connection.db.admin().ping();
      const collections = await mongoose.connection.db
        .listCollections()
        .toArray();
      const names = collections.map((c) => c.name);

      return res.json({
        status: "connected",
        database: "Guardian AI (MongoDB)",
        tables_count: names.length,
        tables: names,
      });
    } catch (err) {
      console.error("Database connectivity check failed:", err);
      return res.status(503).json({
        detail: "Database connection check failed.",
      });
    }
  });

  // API Routers
  app.use("/api/auth", authRouter);
  app.use("/api/facts", factsRouter);
  app.use("/api/ledger", ledgerRouter);
  app.use("/api/sources", sourcesRouter);
  app.use("/api/monitoring", monitoringRouter);
  app.use("/api/findings", findingsRouter);
  app.use("/api/audit-logs", auditRouter);
  app.use(reviewsRouter);
  app.use(analyzeRouter);

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    console.error("Unhandled Express error:", err);
    const status = err.status || 500;
    return res.status(status).json({
      detail: err.message || "Internal server error",
    });
  });

  return app;
}

