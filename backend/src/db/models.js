import crypto from "node:crypto";
import mongoose from "mongoose";

const { Schema } = mongoose;

const baseOptions = {
  versionKey: false,
  toJSON: {
    transform(_doc, ret) {
      delete ret._id;
      return ret;
    },
  },
};

// ---------------------------------------
// 1. SOURCE MODEL
// ---------------------------------------
const sourceSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    filename: { type: String, required: true, maxlength: 255 },
    file_type: { type: String, required: true, maxlength: 50 },
    version: { type: Number, default: 1 },
    status: { type: String, default: "active", maxlength: 50 },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

// ---------------------------------------
// 2. SOURCE PASSAGE MODEL
// ---------------------------------------
const sourcePassageSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    source_id: { type: String, required: true, index: true },
    source_version: { type: Number, required: true },
    chunk_index: { type: Number, required: true },
    page_number: { type: Number, default: null },
    content: { type: String, required: true },
    embedding: { type: [Number], required: true },
    embedding_model: {
      type: String,
      required: true,
      default: "gemini-embedding-2",
    },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

sourcePassageSchema.index(
  { source_id: 1, source_version: 1, chunk_index: 1 },
  { unique: true }
);
sourcePassageSchema.index({ source_id: 1, source_version: 1 });

// ---------------------------------------
// 3. FACT MODEL
// ---------------------------------------
const factSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    name: { type: String, required: true, maxlength: 255 },
    value: { type: String, required: true },
    source_id: { type: String, required: true },
    source_version: { type: Number, required: true },
    updated_at: { type: Date, default: Date.now },
  },
  baseOptions
);

factSchema.pre("save", function updateTimestamp(next) {
  this.updated_at = new Date();
  next();
});

// ---------------------------------------
// 4. DRAFT MODEL
// ---------------------------------------
const draftSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => `draft-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    },
    content: { type: String, required: true },
    status: { type: String, default: "in_review", maxlength: 50 },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

// ---------------------------------------
// 5. REVIEW MODEL
// ---------------------------------------
const reviewSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => `review-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    },
    draft_id: { type: String, required: true, index: true },
    assigned_reviewer_id: { type: String, default: null },
    submitted_text: { type: String, required: true },
    status: { type: String, default: "pending", maxlength: 50 },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

// ---------------------------------------
// 6. CLAIM MODEL
// ---------------------------------------
const claimSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    review_id: { type: String, required: true, index: true },
    claim_text: { type: String, required: true },
    status: { type: String, default: "pending", maxlength: 50 },
    source_version: { type: Number, default: 1 },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  baseOptions
);

claimSchema.pre("save", function updateTimestamp(next) {
  this.updated_at = new Date();
  next();
});

// ---------------------------------------
// 7. CLAIM LEDGER MODEL
// ---------------------------------------
const claimLedgerSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    claim_id: { type: String, required: true },
    fact_id: { type: String, required: true },
    status: { type: String, default: "approved", maxlength: 50 },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  baseOptions
);

claimLedgerSchema.index({ claim_id: 1, fact_id: 1 }, { unique: true });

claimLedgerSchema.pre("save", function updateTimestamp(next) {
  this.updated_at = new Date();
  next();
});

// ---------------------------------------
// 8. USER MODEL
// ---------------------------------------
const userSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    username: { type: String, required: true, unique: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, maxlength: 255 },
    hashed_password: { type: String, required: true, maxlength: 255 },
    role: { type: String, required: true, default: "creator", maxlength: 30 },
    is_active: { type: Boolean, default: true },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

// ---------------------------------------
// 9. FINDING MODEL
// ---------------------------------------
const findingSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => `issue-${crypto.randomUUID()}`,
    },
    review_id: { type: String, required: true, index: true },
    claim_id: { type: String, default: null },
    assigned_reviewer_id: { type: String, default: null },
    finding_type: { type: String, required: true, maxlength: 100 },
    severity: { type: String, required: true, maxlength: 50 },
    explanation: { type: String, required: true },
    evidence: { type: [Schema.Types.Mixed], default: [] },
    suggested_edit: { type: String, default: null },
    confidence: { type: Number, default: 0.0 },
    verification_status: { type: String, default: "unverified", maxlength: 50 },
  },
  baseOptions
);

// ---------------------------------------
// 10. ALERT MODEL
// ---------------------------------------
const alertSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID(),
    },
    claim_id: { type: String, required: true },
    fact_id: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, default: "open", maxlength: 50 },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

// ---------------------------------------
// 11. AUDIT LOG MODEL (Append-only)
// ---------------------------------------
let auditSequence = 0;

const auditLogSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      default: () => {
        auditSequence = (auditSequence + 1) % 1000000;
        const ts = String(Date.now()).padStart(15, "0");
        const seq = String(auditSequence).padStart(6, "0");
        return `${ts}-${seq}-${crypto.randomBytes(3).toString("hex")}`;
      },
    },
    actor_user_id: { type: String, default: null },
    action: { type: String, required: true, maxlength: 100 },
    entity_type: { type: String, required: true, maxlength: 100 },
    entity_id: { type: String, required: true, maxlength: 100 },
    old_value: { type: Schema.Types.Mixed, default: null },
    new_value: { type: Schema.Types.Mixed, default: null },
    evidence: { type: Schema.Types.Mixed, default: null },
    created_at: { type: Date, default: Date.now },
  },
  baseOptions
);

for (const op of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
]) {
  auditLogSchema.pre(op, function blockUpdate() {
    throw new Error("Audit logs are append-only");
  });
}

for (const op of [
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
  "findOneAndRemove",
]) {
  auditLogSchema.pre(op, function blockDelete() {
    throw new Error("Audit logs cannot be deleted");
  });
}

export const Source =
  mongoose.models.Source || mongoose.model("Source", sourceSchema);
export const SourcePassage =
  mongoose.models.SourcePassage ||
  mongoose.model("SourcePassage", sourcePassageSchema);
export const Fact = mongoose.models.Fact || mongoose.model("Fact", factSchema);
export const Draft =
  mongoose.models.Draft || mongoose.model("Draft", draftSchema);
export const Review =
  mongoose.models.Review || mongoose.model("Review", reviewSchema);
export const Claim =
  mongoose.models.Claim || mongoose.model("Claim", claimSchema);
export const ClaimLedger =
  mongoose.models.ClaimLedger ||
  mongoose.model("ClaimLedger", claimLedgerSchema);
export const User = mongoose.models.User || mongoose.model("User", userSchema);
export const Finding =
  mongoose.models.Finding || mongoose.model("Finding", findingSchema);
export const Alert =
  mongoose.models.Alert || mongoose.model("Alert", alertSchema);
export const AuditLog =
  mongoose.models.AuditLog || mongoose.model("AuditLog", auditLogSchema);

