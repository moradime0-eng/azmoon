"use strict";

const express = require("express");
const router = express.Router();
const multer = require("multer");

const authMiddleware = require("../middleware/auth");
const adminOnly = require("../middleware/adminOnly");
const aiAgentController = require("../controllers/aiAgentController");

// ─── Multer ───────────────────────────────────────────────
const ALLOWED = /\.(txt|md|csv|json|xlsx|xls|pdf|docx|doc|zip)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED.test(file.originalname)) {
      return cb(
        new Error(
          "فرمت فایل پشتیبانی نمی‌شود. مجاز: PDF, Word, Excel, CSV, TXT, JSON, ZIP",
        ),
      );
    }
    cb(null, true);
  },
});

function handleUpload(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (err) {
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "حجم فایل نباید بیشتر از ۵۰ مگابایت باشد"
          : err.message;
      return res.status(400).json({ success: false, message: msg });
    }
    next();
  });
}

router.use(authMiddleware);
router.use(adminOnly);

// Agent calls can trigger long LLM generations — rate-limit per admin.
// (Previously these expensive endpoints had no limiter at all.)
const agentRateLimit = createRateLimiter({
  windowMs: 60_000,
  max: 40,
  keyGenerator: (req) => buildUserAwareKey("ai-agent", req),
  message: "تعداد درخواست‌های دستیار هوشمند بیش از حد مجاز است. لطفاً کمی صبر کنید.",
});
router.use(agentRateLimit);

// ─── گفتگو ────────────────────────────────────────────────
router.post("/message", aiAgentController.processMessage);

// ─── آمار و قابلیت‌ها (برای صفحه چت جدید) ─────────────────
router.get("/overview", aiAgentController.getOverview);
router.get("/capabilities", aiAgentController.getCapabilities);

// ─── آپلود فایل ──────────────────────────────────────────
router.post("/upload", handleUpload, aiAgentController.uploadFile);

router.get("/upload-status/:jobKey", aiAgentController.getUploadStatus);

// ─── سشن ──────────────────────────────────────────────────
router.get("/session/:sessionId", aiAgentController.getSession);
router.post("/reset", aiAgentController.resetSession);

// ─── Schema ───────────────────────────────────────────────
router.get("/schema", aiAgentController.getSchema);

// ─── Export ───────────────────────────────────────────────
router.post("/export", aiAgentController.exportResource);
router.post("/export-generated", aiAgentController.exportGenerated);

// ─── Knowledge ────────────────────────────────────────────
router.get("/knowledge/documents", aiAgentController.listKnowledgeDocuments);
router.post("/knowledge/search", aiAgentController.searchKnowledge);
router.delete(
  "/knowledge/documents/:documentId",
  aiAgentController.deleteKnowledgeDocument,
);

module.exports = router;