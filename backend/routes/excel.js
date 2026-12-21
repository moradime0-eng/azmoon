'use strict';

const express  = require('express');
const multer   = require('multer');
const router   = express.Router();
const ExcelJS  = require('exceljs');

const TestResult = require('../models/TestResult');
const Test       = require('../models/Test');
const authMiddleware = require('../middleware/auth');
const adminOnly      = require('../middleware/adminOnly');
const { sendSuccess, sendError, getPaginationParams, buildPaginationMeta } = require('../utils/response');
const {
  parseQuestions,
  parseParticipants,
  parseTestBankQuestions,
} = require('../utils/excelParser');

const ALLOWED_EXCEL_MIMES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 10 * 1024 * 1024 }, // 10MB for Excel files
  fileFilter: (req, file, cb) => {
    if (ALLOWED_EXCEL_MIMES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('فقط فایل‌های Excel مجاز هستند'), false);
    }
  },
});

// ════════════════════════════════════════════
// POST /excel/import/questions
// ════════════════════════════════════════════
router.post('/import/questions', authMiddleware, adminOnly, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return sendError(res, 'فایل آپلود نشده است', 400);

    const allQuestions = parseQuestions(req.file.buffer);
    if (!allQuestions.length) {
      return sendError(res, 'هیچ سوال معتبری در فایل یافت نشد', 400);
    }

    return sendSuccess(res, {
      questions: allQuestions,
      pagination: {
        total:       allQuestions.length,
        page:        1,
        limit:       allQuestions.length,
        totalPages:  1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    });

  } catch (error) {
    console.error('Import questions error:', error);
    next(error);
  }
});

// ════════════════════════════════════════════
// POST /excel/import/testbank-questions
// ════════════════════════════════════════════
router.post('/import/testbank-questions', authMiddleware, adminOnly, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return sendError(res, 'فایل آپلود نشده است', 400);

    const allQuestions = parseTestBankQuestions(req.file.buffer);
    if (!allQuestions.length) {
      return sendError(res, 'هیچ سوال معتبری در فایل یافت نشد. مطمئن شوید نوع سوال به انگلیسی نوشته شده باشد.', 400);
    }

    return sendSuccess(res, {
      questions: allQuestions,
      pagination: {
        total:       allQuestions.length,
        page:        1,
        limit:       allQuestions.length,
        totalPages:  1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    });

  } catch (error) {
    console.error('Import test bank questions error:', error);
    next(error);
  }
});

// ════════════════════════════════════════════
// POST /excel/import/participants
// ════════════════════════════════════════════
router.post('/import/participants', authMiddleware, adminOnly, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return sendError(res, 'فایل آپلود نشده است', 400);

    const allParticipants = parseParticipants(req.file.buffer);
    if (!allParticipants.length) {
      return sendError(res, 'هیچ شرکت‌کننده معتبری در فایل یافت نشد', 400);
    }

    return sendSuccess(res, {
      participants: allParticipants,
      total:        allParticipants.length,
      pagination: {
        total:       allParticipants.length,
        page:        1,
        limit:       allParticipants.length,
        totalPages:  1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    });

  } catch (error) {
    console.error('Import participants error:', error);
    next(error);
  }
});

// ════════════════════════════════════════════
// GET /excel/export/results/:testId
// ════════════════════════════════════════════
router.get('/export/results/:testId', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const test = await Test.findById(req.params.testId);
    if (!test) return sendError(res, 'آزمون یافت نشد', 404);

    // Preview mode
    if (req.query.preview === 'true') {
      const { page, limit, skip } = getPaginationParams(req.query);
      const [results, total]      = await Promise.all([
        TestResult.find({ testId: req.params.testId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
        TestResult.countDocuments({ testId: req.params.testId }),
      ]);
      return sendSuccess(res, { results, pagination: buildPaginationMeta(total, page, limit) });
    }

    const results  = await TestResult.find({ testId: req.params.testId }).sort({ createdAt: -1 });

    const workbook  = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('نتایج');

    worksheet.columns = [
      { header: 'نام و نام خانوادگی', key: 'fullName',     width: 25 },
      { header: 'شماره تلفن',         key: 'phoneNumber',   width: 15 },
      { header: 'کد ملی',             key: 'nationalCode',  width: 15 },
      { header: 'وضعیت شرکت',         key: 'status',        width: 15 },
      { header: 'تعداد سوالات',       key: 'totalQ',        width: 15 },
      { header: 'پاسخ‌های صحیح',      key: 'correctA',      width: 15 },
      { header: 'نمره',               key: 'score',         width: 10 },
      { header: 'درصد',               key: 'percentage',    width: 10 },
      { header: 'مدت زمان (ثانیه)',   key: 'duration',      width: 18 },
      { header: 'تاریخ',              key: 'date',          width: 20 },
    ];

    worksheet.getRow(1).font = { bold: true };

    results.forEach((result) => {
      worksheet.addRow({
        fullName:     result.participantInfo?.fullName     || '',
        phoneNumber:  result.participantInfo?.phoneNumber  || '',
        nationalCode: result.participantInfo?.nationalCode || '',
        status:       result.participationStatus           || '',
        totalQ:       result.totalQuestions,
        correctA:     result.correctAnswers,
        score:        result.score,
        percentage:   result.percentage,
        duration:     result.duration,
        date:         new Date(result.createdAt).toLocaleDateString('fa-IR'),
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=results_${req.params.testId}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    next(error);
  }
});

module.exports = router;