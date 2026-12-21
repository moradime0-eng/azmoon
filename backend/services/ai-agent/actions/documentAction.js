"use strict";

const KnowledgeDocument = require("../../../models/KnowledgeDocument");
const KnowledgeChunk = require("../../../models/KnowledgeChunk");
const DocumentProcessor = require("../documentProcessor");

async function execute(params) {
  console.log("[DocumentAction] Processing document:", params.fileName);

  const { buffer, fileName, sessionId, owner } = params;

  if (!buffer || !fileName) {
    throw new Error("File buffer and fileName are required");
  }

  // ── Deduplication by hash ─────────────────────────────
  const hash = DocumentProcessor.computeHash(buffer);
  const existing = await KnowledgeDocument.findOne({ fileHash: hash });

  if (existing) {
    console.log(
      "[DocumentAction] Duplicate file, returning existing:",
      existing._id,
    );
    return {
      resourceType: "knowledge_document",
      resourceId: existing._id.toString(),
      title: existing.originalName,
      document: existing,
      chunks: existing.chunkCount || 0,
      duplicate: true,
    };
  }

  // ── Extract text ──────────────────────────────────────
  const extracted = await DocumentProcessor.extractText(buffer, fileName);

  // ── Save document ─────────────────────────────────────
  const doc = await KnowledgeDocument.create({
    originalName: fileName,
    fileHash: hash,
    fileSize: extracted.metadata.size,
    mimeType: extracted.metadata.category,
    source: "upload",
    extractedText: extracted.text,
    textLength: extracted.text.length,
    sessionId: sessionId || null,
    owner: owner || "admin",
    documentType: _detectDocumentType(fileName, extracted),
    isProcessed: true,
    isIndexed: false,
  });

  // ── Create searchable chunks ──────────────────────────
  const chunks = DocumentProcessor.chunkText(extracted.text, 2000);
  const chunkDocs = chunks.map((c) => ({
    documentId: doc._id,
    index: c.index,
    text: c.text,
    textLength: c.text.length,
  }));

  if (chunkDocs.length > 0) {
    await KnowledgeChunk.insertMany(chunkDocs);
    await KnowledgeDocument.findByIdAndUpdate(doc._id, {
      chunkCount: chunkDocs.length,
    });
  }

  console.log(
    `[DocumentAction] ✅ Processed: ${doc._id} (${chunks.length} chunks)`,
  );

  return {
    resourceType: "knowledge_document",
    resourceId: doc._id.toString(),
    title: doc.originalName,
    document: doc,
    chunks: chunks.length,
    duplicate: false,
  };
}

function _detectDocumentType(fileName, extracted) {
  const name = fileName.toLowerCase();
  const ext = (fileName.split(".").pop() || "").toLowerCase();

  if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    if (extracted.structure?.type === "participants") return "participant_list";
    if (
      extracted.structure?.type === "questions" ||
      extracted.structure?.type === "testbank_questions"
    )
      return "question_collection";
    return "other";
  }
  if (name.includes("slide") || name.includes("ppt")) return "slides";
  if (name.includes("note") || name.includes("جزوه")) return "lecture_notes";
  if (name.includes("exam") || name.includes("آزمون")) return "old_exam";
  if (name.includes("book") || name.includes("کتاب")) return "book";
  if (name.includes("research") || name.includes("مقاله"))
    return "research_paper";
  return "other";
}

module.exports = { execute };
