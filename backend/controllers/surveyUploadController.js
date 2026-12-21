// controllers/surveyUploadController.js
"use strict";

const multer = require("multer");
const mongoose = require("mongoose");
const SurveyTemplate = require("../models/SurveyTemplate");

// ★ استفاده از فایل GridFS قدیمی که از قبل داشتید
const {
  getBucket,
  uploadBuffer,
  getFileMeta,
  deleteFile,
  toObjectId,
} = require("../utils/gridfs"); // ← مسیر فایل قدیمی خودتون رو بذارید

// ── Multer — memory storage ─────────────────────────────────────────────

const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  const path = require("path");
  const allowedMimes = [
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/wave",
    "audio/x-wav",
    "audio/ogg",
    "audio/aac",
    "audio/mp4",
    "audio/x-m4a",
    "audio/webm",
    "audio/flac",
  ];
  const allowedExts = [
    ".mp3",
    ".wav",
    ".ogg",
    ".aac",
    ".m4a",
    ".webm",
    ".flac",
  ];
  const ext = path.extname(file.originalname).toLowerCase();

  if (allowedMimes.includes(file.mimetype) || allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        "فرمت فایل پشتیبانی نمی‌شود. فرمت‌های مجاز: MP3, WAV, OGG, AAC, M4A, WebM, FLAC",
      ),
      false,
    );
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
});

// ── Upload Music ────────────────────────────────────────────────────────

exports.uploadMusic = [
  upload.single("music"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res
          .status(400)
          .json({ success: false, message: "فایلی آپلود نشد" });
      }

      const template = await SurveyTemplate.findById(req.params.id);
      if (!template) {
        return res
          .status(404)
          .json({ success: false, message: "پرسشنامه یافت نشد" });
      }

      // حذف فایل قبلی از GridFS
      if (template.musicConfig?.gridfsFileId) {
        await deleteFile(template.musicConfig.gridfsFileId, "music");
      }

      // ★ آپلود با uploadBuffer از فایل قدیمی
      const gridfsFileId = await uploadBuffer(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype,
        { templateId: template._id.toString() },
        "music", // bucket name
      );

      const fileUrl = `/api/survey/music/stream/${gridfsFileId}`;

      // بروزرسانی musicConfig — حفظ تنظیمات قبلی
      const existing = template.musicConfig?.toObject
        ? template.musicConfig.toObject()
        : template.musicConfig || {};

      template.musicConfig = {
        ...existing,
        enabled: existing.enabled ?? true,
        fileUrl,
        fileName: req.file.originalname,
        fileSize: req.file.size,
        gridfsFileId,
        volume: existing.volume ?? 0.3,
        loop: existing.loop ?? true,
        autoPlay: existing.autoPlay ?? true,
        showPlayer: existing.showPlayer ?? true,
        fadeInDuration: existing.fadeInDuration ?? 2,
        playerPosition: existing.playerPosition || "bottom-left",
      };

      await template.save();

      res.json({
        success: true,
        musicConfig: template.musicConfig,
        message: "فایل موسیقی آپلود شد",
      });
    } catch (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res
          .status(400)
          .json({ success: false, message: "حجم فایل بیش از ۵۰ مگابایت است" });
      }
      console.error("[UploadMusic]", err);
      res.status(500).json({ success: false, message: err.message });
    }
  },
];

// ── Delete Music ────────────────────────────────────────────────────────

exports.deleteMusic = async (req, res) => {
  try {
    const template = await SurveyTemplate.findById(req.params.id);
    if (!template) {
      return res
        .status(404)
        .json({ success: false, message: "پرسشنامه یافت نشد" });
    }

    // حذف از GridFS
    if (template.musicConfig?.gridfsFileId) {
      await deleteFile(template.musicConfig.gridfsFileId, "music");
    }

    // reset musicConfig
    template.musicConfig = {
      enabled: false,
      fileUrl: "",
      fileName: "",
      fileSize: 0,
      gridfsFileId: null,
      volume: 0.3,
      loop: true,
      autoPlay: true,
      showPlayer: true,
      fadeInDuration: 2,
      playerPosition: "bottom-left",
    };

    await template.save();
    res.json({ success: true, message: "فایل موسیقی حذف شد" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Stream Music — عمومی + CORS + Range ────────────────────────────────

exports.streamMusic = async (req, res) => {
  try {
    const { fileId } = req.params;

    if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
      return res
        .status(400)
        .json({ success: false, message: "شناسه فایل نامعتبر است" });
    }

    // ★ استفاده از getFileMeta از فایل قدیمی
    const file = await getFileMeta(fileId, "music");
    if (!file) {
      return res.status(404).json({ success: false, message: "فایل یافت نشد" });
    }

    const fileLength = file.length;
    const contentType = file.contentType || "audio/mpeg";

    // ★ CORS headers
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers":
        "Content-Range, Content-Length, Accept-Ranges",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });

    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }

    // ★ Range request — استفاده از getBucket از فایل قدیمی
    const bucket = getBucket("music");
    const objectId = toObjectId(fileId);
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1]
        ? Math.min(parseInt(parts[1], 10), fileLength - 1)
        : fileLength - 1;

      if (start >= fileLength || start > end) {
        return res
          .status(416)
          .set("Content-Range", `bytes */${fileLength}`)
          .end();
      }

      const chunkSize = end - start + 1;

      res.status(206).set({
        "Content-Type": contentType,
        "Content-Length": chunkSize,
        "Content-Range": `bytes ${start}-${end}/${fileLength}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
      });

      const downloadStream = bucket.openDownloadStream(objectId, {
        start,
        end: end + 1,
      });

      downloadStream.on("error", (err) => {
        console.error("[Stream Range Error]", err.message);
        if (!res.headersSent) res.status(500).end();
      });

      req.on("close", () => downloadStream.destroy());
      downloadStream.pipe(res);
    } else {
      res.status(200).set({
        "Content-Type": contentType,
        "Content-Length": fileLength,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
      });

      const downloadStream = bucket.openDownloadStream(objectId);

      downloadStream.on("error", (err) => {
        console.error("[Stream Error]", err.message);
        if (!res.headersSent) res.status(500).end();
      });

      req.on("close", () => downloadStream.destroy());
      downloadStream.pipe(res);
    }
  } catch (err) {
    console.error("[StreamMusic]", err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
};
