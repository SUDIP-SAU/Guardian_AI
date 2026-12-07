import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import multer from "multer";
import pdfParse from "pdf-parse";
import { requireRole } from "../auth/middleware.js";
import { Source, SourcePassage } from "../db/models.js";
import { embedDocuments } from "../pipeline/embeddings.js";
import { recordAudit } from "../services/audit.js";

const router = express.Router();

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 200;
const MAX_TEXT_CHARACTERS = 1_000_000;
const MAX_PASSAGES = 500;
const CHUNK_SIZE = 1800;
const CHUNK_OVERLAP = 250;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

function handleUpload(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res
          .status(413)
          .json({ detail: "File exceeds the 15 MB upload limit." });
      }
      return res.status(400).json({ detail: err.message });
    }
    if (err) return next(err);
    return next();
  });
}

export function splitText(text, pageNumber = null) {
  const cleanText = text.split(/\s+/).filter(Boolean).join(" ");
  if (!cleanText) return [];

  const chunks = [];
  let start = 0;

  while (start < cleanText.length) {
    let end = Math.min(start + CHUNK_SIZE, cleanText.length);

    if (end < cleanText.length) {
      const whitespace = cleanText.lastIndexOf(" ", end);
      if (whitespace > start + Math.floor(CHUNK_SIZE / 2)) {
        end = whitespace;
      }
    }

    const content = cleanText.slice(start, end).trim();
    if (content) {
      chunks.push({ content, page_number: pageNumber });
    }

    if (end >= cleanText.length) break;
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }

  return chunks;
}

async function extractFileContent(filename, fileBuffer) {
  const ext = path.extname(filename).toLowerCase();
  const extractedPages = [];

  if (ext === ".pdf") {
    if (!fileBuffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      const err = new Error("The uploaded file is not a valid PDF.");
      err.status = 400;
      throw err;
    }

    try {
      const pageTexts = [];
      const parsed = await pdfParse(fileBuffer, {
        pagerender: (pageData) =>
          pageData.getTextContent().then((textContent) => {
            const text = textContent.items.map((item) => item.str).join(" ");
            pageTexts.push(text);
            return text;
          }),
      });

      if ((parsed.numpages || 0) > MAX_PDF_PAGES) {
        const err = new Error(`PDF exceeds the ${MAX_PDF_PAGES}-page limit.`);
        err.status = 400;
        throw err;
      }

      if (pageTexts.length > 0) {
        pageTexts.forEach((txt, idx) => {
          if (txt.trim()) {
            extractedPages.push({ text: txt, page_number: idx + 1 });
          }
        });
      } else if (parsed.text?.trim()) {
        extractedPages.push({ text: parsed.text, page_number: 1 });
      }
    } catch (err) {
      if (err.status) throw err;
      const wrapped = new Error("Could not extract text from this PDF.");
      wrapped.status = 400;
      throw wrapped;
    }
  } else if (ext === ".txt") {
    let text = fileBuffer.toString("utf8");
    if (text.startsWith("\uFEFF")) {
      text = text.slice(1);
    }
    if (text.includes("\u0000")) {
      const err = new Error("The TXT file contains invalid binary data.");
      err.status = 400;
      throw err;
    }
    extractedPages.push({ text, page_number: null });
  } else {
    const err = new Error("Only PDF and TXT files are supported.");
    err.status = 400;
    throw err;
  }

  const totalChars = extractedPages.reduce((sum, p) => sum + p.text.length, 0);
  if (totalChars === 0) {
    const err = new Error("No extractable text was found in this document.");
    err.status = 400;
    throw err;
  }
  if (totalChars > MAX_TEXT_CHARACTERS) {
    const err = new Error("Extracted document text exceeds the allowed limit.");
    err.status = 400;
    throw err;
  }

  const passages = [];
  for (const page of extractedPages) {
    passages.push(...splitText(page.text, page.page_number));
    if (passages.length > MAX_PASSAGES) {
      const err = new Error(
        `Document exceeds the ${MAX_PASSAGES}-passage limit.`
      );
      err.status = 400;
      throw err;
    }
  }

  if (passages.length === 0) {
    const err = new Error("No usable text passages could be generated.");
    err.status = 400;
    throw err;
  }

  return passages;
}

router.post(
  "/upload",
  requireRole("admin"),
  handleUpload,
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ detail: "No file uploaded." });
      }

      const filename = path.basename(req.file.originalname || "");
      if (!filename || filename.length > 255) {
        return res.status(400).json({ detail: "Invalid filename." });
      }

      const ext = path.extname(filename).toLowerCase();
      if (ext !== ".pdf" && ext !== ".txt") {
        return res
          .status(400)
          .json({ detail: "Only PDF and TXT files are supported." });
      }

      const fileBytes = req.file.buffer;
      if (!fileBytes || fileBytes.length === 0) {
        return res.status(400).json({ detail: "The uploaded file is empty." });
      }
      if (fileBytes.length > MAX_FILE_SIZE) {
        return res
          .status(413)
          .json({ detail: "File exceeds the 15 MB upload limit." });
      }

      const passages = await extractFileContent(filename, fileBytes);

      let embeddings;
      try {
        embeddings = await embedDocuments(
          passages.map((p) => p.content),
          passages.map(() => filename)
        );
      } catch (err) {
        console.error("Source embedding generation failed:", err);
        return res.status(502).json({
          detail:
            "Could not generate document embeddings. No source was saved.",
        });
      }

      if (embeddings.length !== passages.length) {
        return res.status(502).json({
          detail: "Embedding count does not match passage count.",
        });
      }

      const sourceId = crypto.randomUUID();
      const source = await Source.create({
        id: sourceId,
        filename,
        file_type: ext.slice(1),
        version: 1,
        status: "pending",
      });

      const passageDocs = passages.map((p, idx) => ({
        id: crypto.randomUUID(),
        source_id: sourceId,
        source_version: 1,
        chunk_index: idx,
        page_number: p.page_number,
        content: p.content,
        embedding: embeddings[idx],
        embedding_model: "gemini-embedding-2",
      }));

      await SourcePassage.insertMany(passageDocs);

      await recordAudit({
        actorUserId: req.user.id,
        action: "source.uploaded",
        entityType: "source",
        entityId: sourceId,
        newValue: {
          filename,
          file_type: ext.slice(1),
          version: 1,
          status: "pending",
          passage_count: passages.length,
        },
      });

      return res.json({
        message: "Source uploaded successfully. Admin approval is required.",
        source_id: source.id,
        filename: source.filename,
        version: source.version,
        status: source.status,
        passage_count: passages.length,
        embedding_model: "gemini-embedding-2",
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ detail: err.message });
      }
      console.error("Source upload failed:", err);
      return res
        .status(500)
        .json({ detail: "Source upload failed. Check backend logs." });
    }
  }
);

router.get("/", requireRole("admin"), async (_req, res, next) => {
  try {
    const sources = await Source.find().sort({ created_at: -1 }).lean();
    const counts = await SourcePassage.aggregate([
      { $group: { _id: "$source_id", count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [c._id, c.count]));

    return res.json({
      total: sources.length,
      sources: sources.map((s) => ({
        source_id: s.id,
        filename: s.filename,
        file_type: s.file_type,
        version: s.version,
        status: s.status,
        created_at: s.created_at ? new Date(s.created_at).toISOString() : null,
        passage_count: countMap.get(s.id) || 0,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/:sourceId/approve", requireRole("admin"), async (req, res, next) => {
  try {
    const { sourceId } = req.params;
    const source = await Source.findOne({ id: sourceId });

    if (!source) {
      return res.status(404).json({ detail: "Source not found." });
    }

    if (source.status === "active") {
      return res.json({
        message: `Source '${source.filename}' is already active.`,
        source_id: source.id,
        status: "active",
      });
    }

    if (source.status !== "pending") {
      return res.status(409).json({
        detail: `Source cannot be approved from status '${source.status}'.`,
      });
    }

    const passageCount = await SourcePassage.countDocuments({
      source_id: source.id,
      source_version: source.version,
    });

    if (passageCount === 0) {
      return res.status(409).json({
        detail: "Source has no stored passages and cannot be approved.",
      });
    }

    source.status = "active";
    await source.save();

    await recordAudit({
      actorUserId: req.user.id,
      action: "source.approved",
      entityType: "source",
      entityId: source.id,
      oldValue: { status: "pending" },
      newValue: { status: "active", version: source.version },
      evidence: { passage_count: passageCount },
    });

    return res.json({
      message: "Source approved successfully.",
      source_id: source.id,
      filename: source.filename,
      status: source.status,
      version: source.version,
      passage_count: passageCount,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;

