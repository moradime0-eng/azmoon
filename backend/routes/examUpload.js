'use strict';

const express    = require('express');
const router     = express.Router();
const mongoose   = require('mongoose');
const crypto     = require('crypto');
const path       = require('path');

const authMiddleware = require('../middleware/auth');
const ExamUpload     = require('../models/ExamUpload');
const ExamSession    = require('../models/ExamSession');
const {
  uploadBuffer,
  downloadBuffer,
  deleteFile: gridfsDeleteFile,
  getFileMeta,
  streamToResponse,
  toObjectId,
}                    = require('../utils/gridfs');
const { sendSuccess, sendError } = require('../utils/response');
const { serverNow }              = require('../utils/timeHelpers');

// ── Constants ─────────────────────────────────────────────
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;   // 50 MB
const MAX_FILES_PER_SESSION = 10;
const GRIDFS_BUCKET_NAME    = 'examUploads';

// ── Helpers ───────────────────────────────────────────────


function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalSize = 0;

    req.on('data', (chunk) => {
      totalSize += chunk.length;
      if (totalSize > MAX_FILE_SIZE_BYTES + 1024 * 1024) {
        // Extra 1MB buffer for form fields
        req.destroy();
        return reject(new Error('FILE_TOO_LARGE'));
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    req.on('end',   () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}


function parseMultipart(buffer, boundary) {
  const fields = {};
  const files  = [];

  // Build delimiter buffers
  const CRLF        = Buffer.from('\r\n');
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const finalBuf    = Buffer.from(`--${boundary}--`);

  let pos = 0;

  function indexOf(haystack, needle, start = 0) {
    for (let i = start; i <= haystack.length - needle.length; i++) {
      let found = true;
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) { found = false; break; }
      }
      if (found) return i;
    }
    return -1;
  }

  // Find first boundary
  pos = indexOf(buffer, boundaryBuf, 0);
  if (pos === -1) return { fields, files };

  while (true) {
    // Move past boundary + CRLF
    pos += boundaryBuf.length;

    // Check if this is the final boundary
    if (
      pos + 2 <= buffer.length &&
      buffer[pos] === 0x2d && buffer[pos + 1] === 0x2d
    ) break; // '--'

    if (
      pos + 2 <= buffer.length &&
      buffer[pos] === 0x0d && buffer[pos + 1] === 0x0a
    ) {
      pos += 2; // skip CRLF after boundary
    } else {
      break;
    }

    // Find end of headers (double CRLF)
    const headerEnd = indexOf(buffer, Buffer.from('\r\n\r\n'), pos);
    if (headerEnd === -1) break;

    const headerSection = buffer.slice(pos, headerEnd).toString('utf8');
    pos = headerEnd + 4; // skip \r\n\r\n

    // Find next boundary
    const nextBoundary = indexOf(buffer, boundaryBuf, pos);
    if (nextBoundary === -1) break;

    // Content is from pos to nextBoundary - 2 (strip trailing CRLF)
    const contentEnd    = nextBoundary - 2;
    const contentBuffer = buffer.slice(pos, contentEnd);

    // Parse headers
    const headers     = {};
    const headerLines = headerSection.split('\r\n');
    for (const line of headerLines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const key   = line.slice(0, colonIdx).trim().toLowerCase();
      const value = line.slice(colonIdx + 1).trim();
      headers[key] = value;
    }

    const disposition = headers['content-disposition'] || '';
    const contentType = headers['content-type'] || 'application/octet-stream';

    // Extract name and filename from Content-Disposition
    const nameMatch     = disposition.match(/;\s*name="([^"]+)"/);
    const filenameMatch = disposition.match(/;\s*filename="([^"]+)"/);

    const fieldName = nameMatch     ? nameMatch[1]     : null;
    const fileName  = filenameMatch ? filenameMatch[1] : null;

    if (!fieldName) {
      pos = nextBoundary;
      continue;
    }

    if (fileName) {
      // It's a file
      files.push({
        fieldname:    fieldName,
        originalname: fileName,
        mimetype:     contentType,
        buffer:       contentBuffer,
      });
    } else {
      // It's a text field
      fields[fieldName] = contentBuffer.toString('utf8');
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

/**
 * Extract boundary from Content-Type header.
 */
function extractBoundary(contentType) {
  if (!contentType) return null;
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  return match ? (match[1] || match[2]).trim() : null;
}

/**
 * Sanitize filename — keep extension, replace rest with safe chars.
 */
function sanitizeFilename(original) {
  const ext      = path.extname(original || '').slice(0, 10).toLowerCase();
  const baseName = path.basename(original || 'file', ext)
    .replace(/[^a-zA-Z0-9_\-\u0600-\u06FF]/g, '_')
    .slice(0, 80);
  return `${baseName}${ext}`;
}

/**
 * Generate a unique stored filename.
 */
function generateStoredName(originalName) {
  const ext       = path.extname(originalName || '').slice(0, 10).toLowerCase();
  const unique    = crypto.randomBytes(16).toString('hex');
  const timestamp = Date.now();
  return `exam_${timestamp}_${unique}${ext}`;
}

/**
 * Generate a unique filePath used as the client-facing identifier.
 */
function generateFilePath(testId, sessionToken, storedName) {
  return `exam-uploads/${testId}/${sessionToken.slice(0, 8)}/${storedName}`;
}

/**
 * Validate session — must exist, not submitted, and not expired.
 */
async function validateSession(sessionToken, participantId) {
  if (!sessionToken) {
    return { valid: false, reason: 'sessionToken الزامی است' };
  }

  const session = await ExamSession.findOne({
    sessionToken,
    participantId,
  }).select('_id testId isSubmitted endTime startTime isActive');

  if (!session) {
    return { valid: false, reason: 'جلسه یافت نشد' };
  }

  if (session.isSubmitted) {
    return { valid: false, reason: 'آزمون قبلاً ثبت شده است' };
  }

  const now = serverNow();
  if (session.endTime && now > new Date(session.endTime)) {
    return { valid: false, reason: 'زمان آزمون به پایان رسیده است' };
  }

  return { valid: true, session };
}

// ══════════════════════════════════════════════════════════
// POST /api/exam/upload
// Upload a single file for the exam session.
// Content-Type: multipart/form-data
// Fields: file (File), sessionToken (string), testId (string)
// ══════════════════════════════════════════════════════════
router.post('/', authMiddleware, async (req, res, next) => {
  try {
    const participantId = req.user?.id;
    if (!participantId) {
      return sendError(res, 'احراز هویت الزامی است', 401);
    }

    // ── 1. Check Content-Type ────────────────────────────
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return sendError(res, 'Content-Type باید multipart/form-data باشد', 400);
    }

    const boundary = extractBoundary(contentType);
    if (!boundary) {
      return sendError(res, 'boundary در Content-Type یافت نشد', 400);
    }

    // ── 2. Read raw body ─────────────────────────────────
    let rawBody;
    try {
      rawBody = await readRawBody(req);
    } catch (err) {
      if (err.message === 'FILE_TOO_LARGE') {
        return sendError(
          res,
          `حجم فایل بیش از ${MAX_FILE_SIZE_BYTES / 1024 / 1024} مگابایت است`,
          413
        );
      }
      throw err;
    }

    // ── 3. Parse multipart ───────────────────────────────
    const { fields, files } = parseMultipart(rawBody, boundary);

    const sessionToken = fields.sessionToken || '';
    const testIdRaw    = fields.testId       || '';

    if (!sessionToken) {
      return sendError(res, 'sessionToken الزامی است', 400);
    }

    if (!testIdRaw || !mongoose.Types.ObjectId.isValid(testIdRaw)) {
      return sendError(res, 'testId نامعتبر است', 400);
    }

    if (!files || files.length === 0) {
      return sendError(res, 'فایلی یافت نشد', 400);
    }

    const uploadedFile = files[0]; // single file per request

    // ── 4. Validate file size ────────────────────────────
    if (uploadedFile.buffer.length === 0) {
      return sendError(res, 'فایل خالی است', 400);
    }

    if (uploadedFile.buffer.length > MAX_FILE_SIZE_BYTES) {
      return sendError(
        res,
        `حجم فایل بیش از ${MAX_FILE_SIZE_BYTES / 1024 / 1024} مگابایت است`,
        413
      );
    }

    // ── 5. Validate session ──────────────────────────────
    const sessionCheck = await validateSession(sessionToken, participantId);
    if (!sessionCheck.valid) {
      return sendError(res, sessionCheck.reason, 400);
    }

    const { session } = sessionCheck;

    // Verify testId matches session
    if (String(session.testId) !== String(testIdRaw)) {
      return sendError(res, 'testId با جلسه مطابقت ندارد', 400);
    }

    // ── 6. Check file count limit ────────────────────────
    const existingCount = await ExamUpload.countDocuments({
      sessionToken,
      isDeleted: false,
    });

    if (existingCount >= MAX_FILES_PER_SESSION) {
      return sendError(
        res,
        `حداکثر ${MAX_FILES_PER_SESSION} فایل در هر جلسه مجاز است`,
        400
      );
    }

    // ── 7. Upload to GridFS ──────────────────────────────
    const sanitizedName = sanitizeFilename(uploadedFile.originalname);
    const storedName    = generateStoredName(sanitizedName);
    const filePath      = generateFilePath(testIdRaw, sessionToken, storedName);

    let gridfsFileId;
    try {
      gridfsFileId = await uploadBuffer(
        uploadedFile.buffer,
        storedName,
        uploadedFile.mimetype,
        {
          sessionToken,
          testId:        testIdRaw,
          participantId: String(participantId),
          originalName:  uploadedFile.originalname,
        },
        GRIDFS_BUCKET_NAME
      );
    } catch (gridfsErr) {
      console.error('[ExamUpload] GridFS upload error:', gridfsErr.message);
      return sendError(res, 'خطا در ذخیره فایل. لطفاً دوباره تلاش کنید.', 500);
    }

    // ── 8. Save metadata to DB ───────────────────────────
    let examUpload;
    try {
      examUpload = await ExamUpload.create({
        sessionToken,
        testId:        new mongoose.Types.ObjectId(testIdRaw),
        participantId: new mongoose.Types.ObjectId(String(participantId)),
        gridfsFileId,
        originalName:  uploadedFile.originalname.slice(0, 255),
        storedName,
        mimeType:      uploadedFile.mimetype || 'application/octet-stream',
        fileSize:      uploadedFile.buffer.length,
        filePath,
        uploadedAt:    serverNow(),
      });
    } catch (dbErr) {
      // If DB save fails, clean up GridFS file
      try {
        await gridfsDeleteFile(gridfsFileId, GRIDFS_BUCKET_NAME);
      } catch (cleanupErr) {
        console.error('[ExamUpload] GridFS cleanup error:', cleanupErr.message);
      }
      throw dbErr;
    }

    return sendSuccess(res, {
      success:      true,
      filePath:     examUpload.filePath,
      fileName:     examUpload.originalName,
      fileSize:     examUpload.fileSize,
      mimeType:     examUpload.mimeType,
      uploadedAt:   examUpload.uploadedAt,
      message:      'فایل با موفقیت آپلود شد',
    }, 201);

  } catch (error) {
    next(error);
  }
});

// ══════════════════════════════════════════════════════════
// DELETE /api/exam/upload
// Delete a previously uploaded file.
// Body: { sessionToken, filePath }
// ══════════════════════════════════════════════════════════
router.delete('/', authMiddleware, async (req, res, next) => {
  try {
    const participantId = req.user?.id;
    if (!participantId) {
      return sendError(res, 'احراز هویت الزامی است', 401);
    }

    const { sessionToken, filePath } = req.body;

    if (!sessionToken || !filePath) {
      return sendError(res, 'sessionToken و filePath الزامی هستند', 400);
    }

    // ── Find the upload record ───────────────────────────
    const examUpload = await ExamUpload.findOne({
      sessionToken,
      filePath,
      participantId: new mongoose.Types.ObjectId(String(participantId)),
      isDeleted:     false,
    });

    if (!examUpload) {
      return sendError(res, 'فایل یافت نشد', 404);
    }

    // ── Validate session is not submitted ────────────────
    const session = await ExamSession.findOne({ sessionToken, participantId })
      .select('isSubmitted');

    // Allow deletion even if session is expired (but not submitted)
    if (session?.isSubmitted) {
      return sendError(res, 'آزمون ثبت شده است. حذف فایل مجاز نیست.', 403);
    }

    // ── Soft delete in DB ────────────────────────────────
    examUpload.isDeleted = true;
    await examUpload.save();

    // ── Delete from GridFS ───────────────────────────────
    try {
      await gridfsDeleteFile(examUpload.gridfsFileId, GRIDFS_BUCKET_NAME);
    } catch (gridfsErr) {
      // Log but don't fail — record is already soft-deleted
      console.error('[ExamUpload] GridFS delete error:', gridfsErr.message);
    }

    return sendSuccess(res, {
      success: true,
      message: 'فایل با موفقیت حذف شد',
    });

  } catch (error) {
    next(error);
  }
});

// ══════════════════════════════════════════════════════════
// GET /api/exam/upload/list
// Get all uploaded files for a session.
// Query: sessionToken
// ══════════════════════════════════════════════════════════
router.get('/list', authMiddleware, async (req, res, next) => {
  try {
    const participantId = req.user?.id;
    if (!participantId) {
      return sendError(res, 'احراز هویت الزامی است', 401);
    }

    const { sessionToken } = req.query;
    if (!sessionToken) {
      return sendError(res, 'sessionToken الزامی است', 400);
    }

    const uploads = await ExamUpload.find({
      sessionToken,
      participantId: new mongoose.Types.ObjectId(String(participantId)),
      isDeleted:     false,
    })
      .select('originalName fileSize mimeType filePath uploadedAt')
      .sort({ uploadedAt: 1 })
      .lean();

    return sendSuccess(res, {
      success: true,
      files:   uploads.map((f) => ({
        originalName: f.originalName,
        fileSize:     f.fileSize,
        mimeType:     f.mimeType,
        filePath:     f.filePath,
        uploadedAt:   f.uploadedAt,
      })),
      total: uploads.length,
    });

  } catch (error) {
    next(error);
  }
});

// ══════════════════════════════════════════════════════════
// GET /api/exam/upload/download
// Admin downloads a participant's uploaded file.
// Query: filePath
// ══════════════════════════════════════════════════════════
router.get('/download', authMiddleware, async (req, res, next) => {
  try {
    // Only admin can download
    if (req.user?.role !== 'admin') {
      return sendError(res, 'فقط مدیران دسترسی دارند', 403);
    }

    const { filePath } = req.query;
    if (!filePath) {
      return sendError(res, 'filePath الزامی است', 400);
    }

    const examUpload = await ExamUpload.findOne({
      filePath,
      isDeleted: false,
    }).lean();

    if (!examUpload) {
      return sendError(res, 'فایل یافت نشد', 404);
    }

    // ── Stream from GridFS ───────────────────────────────
    const fileMeta = await getFileMeta(
      examUpload.gridfsFileId,
      GRIDFS_BUCKET_NAME
    );

    if (!fileMeta) {
      return sendError(res, 'فایل در سرور یافت نشد', 404);
    }

    // Set response headers
    const encodedName = encodeURIComponent(examUpload.originalName);
    res.setHeader('Content-Type',        examUpload.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);
    res.setHeader('Content-Length',      examUpload.fileSize);

    streamToResponse(examUpload.gridfsFileId, res, GRIDFS_BUCKET_NAME);

  } catch (error) {
    next(error);
  }
});

// ══════════════════════════════════════════════════════════
// GET /api/exam/upload/session/:sessionToken
// Admin gets all files for a given session.
// ══════════════════════════════════════════════════════════
router.get('/session/:sessionToken', authMiddleware, async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return sendError(res, 'فقط مدیران دسترسی دارند', 403);
    }

    const { sessionToken } = req.params;
    if (!sessionToken) {
      return sendError(res, 'sessionToken الزامی است', 400);
    }

    const uploads = await ExamUpload.find({
      sessionToken,
      isDeleted: false,
    })
      .populate('participantId', 'fullName phoneNumber nationalCode')
      .select('originalName fileSize mimeType filePath uploadedAt participantId testId')
      .sort({ uploadedAt: 1 })
      .lean();

    return sendSuccess(res, {
      success: true,
      files:   uploads,
      total:   uploads.length,
    });

  } catch (error) {
    next(error);
  }
});

// ══════════════════════════════════════════════════════════
// GET /api/exam/upload/test/:testId
// Admin gets all files uploaded for a test.
// ══════════════════════════════════════════════════════════
router.get('/test/:testId', authMiddleware, async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return sendError(res, 'فقط مدیران دسترسی دارند', 403);
    }

    const { testId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return sendError(res, 'شناسه آزمون نامعتبر است', 400);
    }

    const uploads = await ExamUpload.find({
      testId:    new mongoose.Types.ObjectId(testId),
      isDeleted: false,
    })
      .populate('participantId', 'fullName phoneNumber nationalCode')
      .select('originalName fileSize mimeType filePath uploadedAt participantId sessionToken')
      .sort({ uploadedAt: -1 })
      .lean();

    // Group by participant
    const byParticipant = new Map();
    for (const upload of uploads) {
      const pid  = String(upload.participantId?._id || upload.participantId);
      const arr  = byParticipant.get(pid) || [];
      arr.push(upload);
      byParticipant.set(pid, arr);
    }

    return sendSuccess(res, {
      success:       true,
      files:         uploads,
      total:         uploads.length,
      byParticipant: Object.fromEntries(byParticipant),
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;