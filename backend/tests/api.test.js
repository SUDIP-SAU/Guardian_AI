import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after, before, beforeEach } from "node:test";
import request from "supertest";

process.env.JWT_SECRET_KEY =
  process.env.JWT_SECRET_KEY || "test-jwt-secret-key-for-mern-suite";
const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/guardian_ai_test";

import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/db/connection.js";
import {
  Alert,
  AuditLog,
  Claim,
  ClaimLedger,
  Draft,
  Fact,
  Finding,
  Review,
  Source,
  SourcePassage,
  User,
} from "../src/db/models.js";
import { hashPassword } from "../src/auth/security.js";

const app = createApp();

before(async () => {
  await connectDatabase(TEST_MONGODB_URI);
});

after(async () => {
  await disconnectDatabase();
});

beforeEach(async () => {
  await Promise.all([
    Alert.deleteMany({}),
    ClaimLedger.deleteMany({}),
    Finding.deleteMany({}),
    Claim.deleteMany({}),
    Review.deleteMany({}),
    Draft.deleteMany({}),
    Fact.deleteMany({}),
    SourcePassage.deleteMany({}),
    Source.deleteMany({}),
    User.deleteMany({}),
  ]);
});

test("health and db-check endpoints respond 200", async () => {
  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.status, "healthy");

  const dbCheck = await request(app).get("/api/db-check");
  assert.equal(dbCheck.status, 200);
  assert.equal(dbCheck.body.status, "connected");
});

test("auth register, duplicate rejection, login, and /me", async () => {
  const reg = await request(app).post("/api/auth/register").send({
    username: "alice",
    email: "alice@example.com",
    password: "password123",
  });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.role, "creator");

  const dup = await request(app).post("/api/auth/register").send({
    username: "alice",
    email: "alice@example.com",
    password: "password123",
  });
  assert.equal(dup.status, 409);

  const login = await request(app).post("/api/auth/login").send({
    username: "alice",
    password: "password123",
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.access_token);

  const me = await request(app)
    .get("/api/auth/me")
    .set("Authorization", `Bearer ${login.body.access_token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.username, "alice");
});

test("full workflow: analyze, finding decision, approve, facts, ledger, monitoring", async () => {
  // Seed an admin user directly
  const admin = await User.create({
    id: crypto.randomUUID(),
    username: "admin_user",
    email: "admin@example.com",
    hashed_password: await hashPassword("adminpass123"),
    role: "admin",
    is_active: true,
  });

  const login = await request(app).post("/api/auth/login").send({
    username: "admin_user",
    password: "adminpass123",
  });
  const token = login.body.access_token;

  // Seed active source + passage + fact
  const source = await Source.create({
    id: crypto.randomUUID(),
    filename: "orbit_specs.txt",
    file_type: "txt",
    version: 1,
    status: "active",
  });

  const passage = await SourcePassage.create({
    id: crypto.randomUUID(),
    source_id: source.id,
    source_version: 1,
    chunk_index: 0,
    page_number: 1,
    content: "Orbit Pro costs $49 per month.",
    embedding: new Array(768).fill(0.01),
    embedding_model: "gemini-embedding-2",
  });

  const factRes = await request(app)
    .post("/api/facts/")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Pro plan",
      value: "$49",
      source_id: source.id,
    });
  assert.equal(factRes.status, 201);
  const factId = factRes.body.fact.id;

  // Analyze a draft (without Gemini key, uses fallback extractor + deterministic rules)
  const analyzeRes = await request(app)
    .post("/api/review/analyze")
    .send({
      content: "Upgrade to Orbit Pro for $69 per month.",
      has_image: true,
      images: [{ filename: "hero.png", alt: "" }],
    });
  assert.equal(analyzeRes.status, 200);
  assert.ok(analyzeRes.body.draft_id);
  assert.ok(analyzeRes.body.issues.length >= 2);

  const draftId = analyzeRes.body.draft_id;

  // Trying to approve before resolving HIGH findings must return 409
  const blockedApprove = await request(app)
    .post(`/api/review/${draftId}/approve`)
    .set("Authorization", `Bearer ${token}`)
    .send({ content: "Upgrade to Orbit Pro for $49 per month." });
  assert.equal(blockedApprove.status, 409);

  // Resolve all HIGH findings
  for (const issue of analyzeRes.body.issues) {
    if (issue.severity === "HIGH") {
      const dec = await request(app)
        .post(`/api/review/findings/${issue.id}/decision`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          decision: "applied",
          content: "Upgrade to Orbit Pro for $49 per month.",
        });
      assert.equal(dec.status, 200);
    }
  }

  // Associate a claim finding with the fact and approve
  const aiFinding = analyzeRes.body.issues.find((i) => i.claim_id);
  assert.ok(aiFinding);

  // Attach passage manually to test associate-fact + ledger sync
  await Finding.updateOne(
    { id: aiFinding.id },
    {
      $set: {
        evidence: [
          {
            passage_id: passage.id,
            source_id: source.id,
            source_version: "v1",
            cited_evidence: "Orbit Pro costs $49 per month.",
          },
        ],
      },
    }
  );

  const assoc = await request(app)
    .patch(`/api/findings/${aiFinding.id}/associate-fact`)
    .set("Authorization", `Bearer ${token}`)
    .send({ fact_id: factId, passage_id: passage.id });
  assert.equal(assoc.status, 200);

  const approveRes = await request(app)
    .post(`/api/review/${draftId}/approve`)
    .set("Authorization", `Bearer ${token}`)
    .send({ content: "Upgrade to Orbit Pro for $49 per month." });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.status, "approved");

  // Ledger lists approved draft claims
  const ledgerRes = await request(app)
    .get("/api/ledger/")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(ledgerRes.status, 200);
  assert.ok(ledgerRes.body.total >= 1);

  // Updating the fact marks ledger stale & creates alert
  const updateFactRes = await request(app)
    .patch(`/api/facts/${factId}`)
    .set("Authorization", `Bearer ${token}`)
    .send({ value: "$59" });
  assert.equal(updateFactRes.status, 200);
  assert.equal(updateFactRes.body.alerts_created, 1);

  // Monitoring alerts endpoint shows the open alert
  const alertsRes = await request(app)
    .get("/api/monitoring/alerts?status=open")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(alertsRes.status, 200);
  assert.equal(alertsRes.body.total, 1);

  // Audit logs exist & are non-empty
  const auditRes = await request(app)
    .get("/api/audit-logs/")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.body.length >= 1);
  assert.ok(admin.id);
});

test("sources RBAC: creator blocked with 403, admin can list and approve pending sources", async () => {
  await User.create({
    id: crypto.randomUUID(),
    username: "creator_user",
    email: "creator@example.com",
    hashed_password: await hashPassword("creatorpass123"),
    role: "creator",
    is_active: true,
  });

  await User.create({
    id: crypto.randomUUID(),
    username: "admin_sources",
    email: "admin_sources@example.com",
    hashed_password: await hashPassword("adminpass123"),
    role: "admin",
    is_active: true,
  });

  const creatorLogin = await request(app).post("/api/auth/login").send({
    username: "creator_user",
    password: "creatorpass123",
  });
  const creatorToken = creatorLogin.body.access_token;

  const adminLogin = await request(app).post("/api/auth/login").send({
    username: "admin_sources",
    password: "adminpass123",
  });
  const adminToken = adminLogin.body.access_token;

  const forbiddenList = await request(app)
    .get("/api/sources/")
    .set("Authorization", `Bearer ${creatorToken}`);
  assert.equal(forbiddenList.status, 403);

  const pendingSource = await Source.create({
    id: crypto.randomUUID(),
    filename: "orbit_policy.txt",
    file_type: "txt",
    version: 1,
    status: "pending",
  });

  await SourcePassage.create({
    id: crypto.randomUUID(),
    source_id: pendingSource.id,
    source_version: 1,
    chunk_index: 0,
    page_number: null,
    content: "Orbit plans start at $29.",
    embedding: new Array(768).fill(0.01),
    embedding_model: "gemini-embedding-2",
  });

  const listRes = await request(app)
    .get("/api/sources/")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.total, 1);
  assert.equal(listRes.body.sources[0].status, "pending");

  const approveRes = await request(app)
    .post(`/api/sources/${pendingSource.id}/approve`)
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.status, "active");

  const badUpload = await request(app)
    .post("/api/sources/upload")
    .set("Authorization", `Bearer ${adminToken}`)
    .attach("file", Buffer.from("hello"), "bad.exe");
  assert.equal(badUpload.status, 400);
});

