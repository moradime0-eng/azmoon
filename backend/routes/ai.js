"use strict";

const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/auth");
const adminOnly = require("../middleware/adminOnly");
const aiController = require("../controllers/aiController");

router.use(authMiddleware);
router.use(adminOnly);

// ── Health check ──────────────────────────────────────────
router.get("/health", aiController.healthCheck);

// ── Models list ───────────────────────────────────────────
router.get("/models", aiController.getModels);

// ── FREE CHAT ─────────────────────────────────────────────
router.post("/chat", aiController.chat); // ✅ ADDED

// ── Question generation (JSON) ────────────────────────────
router.post("/generate-questions", aiController.generateQuestions);
router.post(
  "/generate-testbank-questions",
  aiController.generateTestBankQuestions,
);

// ── Question generation (Excel) ───────────────────────────
router.post("/generate-questions/excel", aiController.generateQuestionsExcel);
router.post(
  "/generate-testbank-questions/excel",
  aiController.generateTestBankQuestionsExcel,
);

// ── Dataset Excel ─────────────────────────────────────────
router.post(
  "/generate-questions/dataset-excel",
  aiController.generateQuestionsDatasetExcel,
);
router.post(
  "/generate-testbank-questions/dataset-excel",
  aiController.generateTestBankQuestionsDatasetExcel,
);

router.post(
  "/generate-questions/dataset",
  aiController.generateQuestionsFromDataset,
);
router.post(
  "/generate-testbank-questions/dataset",
  aiController.generateTestBankQuestionsFromDataset,
);

// ── Question operations ───────────────────────────────────
router.post("/improve-question", aiController.improveQuestion);
router.post("/translate-question", aiController.translateQuestion);
router.post("/adjust-difficulty", aiController.adjustDifficulty);
router.post("/explain-question", aiController.explainQuestion);

module.exports = router;
