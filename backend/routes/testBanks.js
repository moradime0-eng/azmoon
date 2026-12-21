'use strict';

const express  = require('express');
const router   = express.Router();
const mongoose = require('mongoose');
const multer   = require('multer');

const TestBank       = require('../models/TestBank');
const Dataset        = require('../models/Dataset');
const authMiddleware = require('../middleware/auth');

const { getPaginationParams, buildPaginationMeta } = require('../utils/helpers');
const {
  uploadBuffer,
  getFileMeta,
  deleteFile,
  deleteFiles,
  streamToResponse,
} = require('../utils/gridfs');

// ────────────────────────────────────────────
// Multer
// ────────────────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 50 * 1024 * 1024, files: 10 },
});

// ════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════

function sanitizeQuestions(questions = []) {
  return questions.map((q, index) => {
    const question = { ...q };
    if (!question._id || question._id === '') delete question._id;
    if (!['test', 'descriptive', 'numerical'].includes(question.questionType)) {
      question.questionType = 'test';
    }
    if (question.order === undefined || question.order === null) {
      question.order = index;
    }
    if (question.questionType === 'descriptive') {
      question.options = [];
      delete question.unit;
    } else if (question.questionType === 'numerical') {
      question.options = [];
    } else {
      delete question.unit;
      
      question.options = Array.isArray(question.options)
        ? question.options.map((opt) => {
            const rawOpt = (opt && typeof opt.toObject === 'function') ? opt.toObject() : opt;
            const o = {
              text: rawOpt.text || '',
              isCorrect: !!rawOpt.isCorrect
            };
            if (rawOpt._id && String(rawOpt._id).trim() !== '') {
              o._id = rawOpt._id;
            }
            return o;
          })
        : [];
    }
    return question;
  });
}

function sanitizeAnswers(answers = []) {
  if (!Array.isArray(answers)) return [];
  return answers.map((a) => {
    let questionId;
    try {
      questionId = new mongoose.Types.ObjectId(String(a.questionId));
    } catch {
      throw new Error(`شناسه سوال نامعتبر: ${a.questionId}`);
    }
    const questionType = a.questionType || 'test';
    const base = { questionId, questionText: a.questionText || '', questionType };
    if (questionType === 'test') {
      base.selectedOption = a.selectedOption !== null && a.selectedOption !== undefined ? Number(a.selectedOption) : null;
      base.numericalAnswer = null;
      base.tolerance = 0;
    } else if (questionType === 'numerical') {
      base.selectedOption = null;
      base.numericalAnswer = a.numericalAnswer !== null && a.numericalAnswer !== undefined ? Number(a.numericalAnswer) : null;
      base.tolerance = a.tolerance !== undefined && a.tolerance !== null ? Number(a.tolerance) : 0;
    } else {
      base.selectedOption = null;
      base.numericalAnswer = null;
      base.tolerance = 0;
    }
    return base;
  });
}

function buildTestBankFilter(query) {
  const filter = {};
  if (query.search?.trim()) {
    const regex = new RegExp(query.search.trim(), 'i');
    filter.$or = [{ title: regex }, { testType: regex }, { description: regex }];
  }
  if (query.testType?.trim()) {
    filter.testType = new RegExp(query.testType.trim(), 'i');
  }
  if (query.questionMode?.trim()) {
    filter.questionMode = query.questionMode.trim();
  }
  return filter;
}

async function processUploadedFiles(files = [], datasetId) {
  const results = [];
  for (const file of files) {
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const gridfsId = await uploadBuffer(
      file.buffer,
      originalName,
      file.mimetype,
      { datasetId: datasetId ? String(datasetId) : 'pending' }
    );
    results.push({ gridfsId, originalName, mimeType: file.mimetype, size: file.size, uploadedAt: new Date() });
  }
  return results;
}

function safeFileMeta(f) {
  return { _id: f._id, originalName: f.originalName, mimeType: f.mimeType, size: f.size, uploadedAt: f.uploadedAt, isLegacy: !f.gridfsId };
}

// ════════════════════════════════════════════
// createDatasetQuestionsFromBank
// ════════════════════════════════════════════
async function createDatasetQuestionsFromBank(datasetId, testBankId, bankQuestions, config = {}) {
  try {
    const DatasetQuestion = require('../models/DatasetQuestion');
    const existing = await DatasetQuestion.countDocuments({
      datasetId: new mongoose.Types.ObjectId(String(datasetId)),
    });
    if (existing > 0) {
      console.log(`DatasetQuestions already exist for dataset ${datasetId} (${existing} docs)`);
      return existing;
    }

    const {
      version             = 'standard',
      defaultPrecision    = 2,
      defaultTolerance    = 0,
      defaultAnswerFormat = 'decimal',
    } = config;

    if (!bankQuestions || bankQuestions.length === 0) {
      console.warn(`No bank questions found for dataset ${datasetId}`);
      return 0;
    }

    const questionsToCreate = bankQuestions.map((q, idx) => ({
      datasetId:    new mongoose.Types.ObjectId(String(datasetId)),
      questionId:   q._id,
      testBankId:   new mongoose.Types.ObjectId(String(testBankId)),
      questionType: q.questionType || 'test',
      questionText: q.questionText || '',
      order:        q.order ?? idx,
      weight:       q.weight ?? 1,
      unit:         q.unit || '',
      selectedOption:  null,
      numericalAnswer: null,
      rawAnswer:       null,
      tolerance:    defaultTolerance,
      precision:    defaultPrecision,
      answerFormat: defaultAnswerFormat,
      isAnswered: false,
      isVerified: false,
      generationMetadata: {
        version, source: 'manual', backendVerified: false, formula: null, attempts: 0, rejectionReasons: [],
      },
      answerGuide: q.answerGuide || '',
    }));

    const inserted = await DatasetQuestion.insertMany(questionsToCreate, { ordered: false });
    console.log(`✅ Created ${inserted.length} DatasetQuestions for dataset ${datasetId}`);
    return inserted.length;
  } catch (error) {
    if (error.code === 11000) {
      console.warn(`Some DatasetQuestions already existed (duplicate key), continuing...`);
      return 0;
    }
    console.error('createDatasetQuestionsFromBank error:', error.message);
    return 0;
  }
}

// ════════════════════════════════════════════
// ✅ createDatasetQuestionsFromImportedAnswers
// وقتی legacy answers import می‌شود، DatasetQuestion واقعی می‌سازد
// ════════════════════════════════════════════
async function createDatasetQuestionsFromImportedAnswers(dataset, bankQuestions, importedAnswers = []) {
  try {
    const DatasetQuestion = require("../models/DatasetQuestion");

    
    await DatasetQuestion.deleteMany({
      datasetId: new mongoose.Types.ObjectId(String(dataset._id)),
    });

    const answerMap = new Map(
      (importedAnswers || []).map((a) => [String(a.questionId), a])
    );

    const docs = (bankQuestions || []).map((q, idx) => {
      const answer = answerMap.get(String(q._id));
      const base = {
        datasetId:    dataset._id,
        questionId:   q._id,
        testBankId:   dataset.testBankId,
        questionType: q.questionType || "test",
        questionText: q.questionText || "",
        order:        q.order ?? idx,
        weight:       q.weight ?? 1,
        unit:         q.unit || "",
        answerGuide:  q.answerGuide || "",
        generationMetadata: {
          version:         dataset.config?.version || "standard",
          source:          "manual",
          backendVerified: false,
          formula:         null,
          attempts:        1,
          rejectionReasons: [],
        },
        isVerified: false,
      };

      if (q.questionType === "test") {
        const sel = answer?.selectedOption !== undefined && answer?.selectedOption !== null
          ? Number(answer.selectedOption)
          : null;
        return {
          ...base,
          selectedOption:      sel,
          numericalAnswer:     null,
          numericalAnswerText: null,
          rawAnswer:           null,
          tolerance:           0,
          precision:           null,
          answerFormat:        dataset.config?.defaultAnswerFormat || "decimal",
          isAnswered:          sel !== null,
        };
      }

      if (q.questionType === "numerical") {
        const num = answer?.numericalAnswer !== undefined && answer?.numericalAnswer !== null
          ? Number(answer.numericalAnswer)
          : null;

        const precision = dataset.config?.defaultPrecision !== undefined && dataset.config?.defaultPrecision !== null
          ? Number(dataset.config.defaultPrecision)
          : 2;

        const format = dataset.config?.defaultAnswerFormat || "decimal";

        let display = null;
        if (num !== null && Number.isFinite(num)) {
          if (format === "integer") {
            display = String(Math.round(num));
          } else if (format === "scientific") {
            display = num.toExponential(precision ?? 4);
          } else {
            display = precision !== null && precision !== undefined ? num.toFixed(precision) : String(num);
          }
        }

        return {
          ...base,
          selectedOption:      null,
          numericalAnswer:     num,
          numericalAnswerText: display,
          rawAnswer:           num,
          tolerance: answer?.tolerance !== undefined && answer?.tolerance !== null
            ? Number(answer.tolerance)
            : Number(dataset.config?.defaultTolerance || 0),
          precision,
          answerFormat: format,
          isAnswered: num !== null && Number.isFinite(num),
        };
      }

      // descriptive
      return {
        ...base,
        selectedOption:      null,
        numericalAnswer:     null,
        numericalAnswerText: null,
        rawAnswer:           null,
        tolerance:           0,
        precision:           null,
        answerFormat:        dataset.config?.defaultAnswerFormat || "decimal",
        isAnswered:          !!q.answerGuide?.trim(),
      };
    });

    const inserted = await DatasetQuestion.insertMany(docs, { ordered: false });

    console.log(`[testBanks] ✅ Imported ${inserted.length} DatasetQuestion docs for dataset ${dataset._id}`);

    try {
      if (typeof dataset.refreshStats === "function") {
        await dataset.refreshStats();
      }
    } catch (statsErr) {
      console.warn("[testBanks] refreshStats warn:", statsErr.message);
    }

    return inserted.length;
  } catch (err) {
    console.error("[testBanks] createDatasetQuestionsFromImportedAnswers error:", err.message);
    return 0;
  }
}

async function serveFile(fileMeta, res) {
  const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(fileMeta.originalName)}`;

  if (fileMeta.gridfsId) {
    const gridMeta = await getFileMeta(fileMeta.gridfsId);
    if (!gridMeta) {
      return res.status(404).json({ success: false, message: 'فایل در GridFS یافت نشد' });
    }
    res.setHeader('Content-Type', fileMeta.mimeType);
    res.setHeader('Content-Disposition', disposition);
    res.setHeader('Content-Length', fileMeta.size);
    streamToResponse(fileMeta.gridfsId, res);
    return;
  }

  if (fileMeta.data) {
    let buffer;
    if (Buffer.isBuffer(fileMeta.data)) {
      buffer = fileMeta.data;
    } else if (fileMeta.data?.buffer) {
      buffer = fileMeta.data.buffer;
    } else {
      try { buffer = Buffer.from(fileMeta.data); }
      catch { return res.status(500).json({ success: false, message: 'خطا در خواندن فایل قدیمی' }); }
    }
    res.setHeader('Content-Type', fileMeta.mimeType);
    res.setHeader('Content-Disposition', disposition);
    res.setHeader('Content-Length', buffer.length);
    return res.end(buffer);
  }

  return res.status(404).json({ success: false, message: 'فایل یافت نشد' });
}

// ════════════════════════════════════════════
// TEST BANK ROUTES
// ════════════════════════════════════════════

router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);
    const allowedSortFields = ['createdAt', 'title', 'testType', 'updatedAt'];
    const sortBy    = allowedSortFields.includes(req.query.sortBy) ? req.query.sortBy : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
    const filter    = buildTestBankFilter(req.query);

    const [testBanks, total] = await Promise.all([
      TestBank.find(filter).sort({ [sortBy]: sortOrder }).skip(skip).limit(limit),
      TestBank.countDocuments(filter),
    ]);

    const ids           = testBanks.map((tb) => tb._id);
    const datasetCounts = await Dataset.aggregate([
      { $match: { testBankId: { $in: ids } } },
      { $group: { _id: '$testBankId', count: { $sum: 1 } } },
    ]).catch(() => []);

    const countMap = {};
    datasetCounts.forEach((d) => { if (d._id) countMap[d._id.toString()] = d.count; });

    const result = testBanks.map((tb) => {
      const obj         = tb.toObject();
      obj.questionCount = tb.questions ? tb.questions.length : 0;
      obj.datasetCount  = countMap[tb._id.toString()] || 0;
      return obj;
    });

    return res.json({ success: true, testBanks: result, pagination: buildPaginationMeta(total, page, limit) });
  } catch (error) { next(error); }
});

router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const testBank = await TestBank.findById(id);
    if (!testBank) {
      return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    }
    const { page, limit, skip } = getPaginationParams(req.query);
    const obj               = testBank.toObject();
    const allQuestions      = obj.questions || [];
    obj.questions           = allQuestions.slice(skip, skip + limit);
    obj.questionCount       = allQuestions.length;
    obj.questionsPagination = buildPaginationMeta(allQuestions.length, page, limit);
    obj.datasetCount        = await Dataset.countDocuments({ testBankId: id }).catch(() => 0);
    return res.json({ success: true, testBank: obj });
  } catch (error) { next(error); }
});

router.post('/', authMiddleware, async (req, res, next) => {
  try {
    const { title, testType, questionMode, description, questions } = req.body;
    if (!title?.trim() || !testType?.trim()) {
      return res.status(400).json({ success: false, message: 'عنوان و نوع آزمون الزامی هستند' });
    }
    const testBank = await TestBank.create({
      title: title.trim(), testType: testType.trim(),
      questionMode: questionMode || 'mixed',
      description: description?.trim() || '',
      questions: sanitizeQuestions(questions),
    });
    const obj         = testBank.toObject();
    obj.questionCount = testBank.questions ? testBank.questions.length : 0;
    obj.datasetCount  = 0;
    return res.status(201).json({ success: true, testBank: obj });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: 'خطای اعتبارسنجی', errors: messages });
    }
    next(error);
  }
});

router.put('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const { title, testType, questionMode, description, questions } = req.body;
    if (!title?.trim() || !testType?.trim()) {
      return res.status(400).json({ success: false, message: 'عنوان و نوع آزمون الزامی هستند' });
    }
    const testBank = await TestBank.findByIdAndUpdate(
      id,
      { title: title.trim(), testType: testType.trim(), questionMode: questionMode || 'mixed', description: description?.trim() || '', questions: sanitizeQuestions(questions) },
      { new: true, runValidators: true }
    );
    if (!testBank) {
      return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    }
    const obj         = testBank.toObject();
    obj.questionCount = testBank.questions ? testBank.questions.length : 0;
    obj.datasetCount  = await Dataset.countDocuments({ testBankId: id }).catch(() => 0);
    return res.json({ success: true, testBank: obj });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: 'خطای اعتبارسنجی', errors: messages });
    }
    next(error);
  }
});

router.delete('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const testBank = await TestBank.findByIdAndDelete(id);
    if (!testBank) {
      return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    }
    const datasets  = await Dataset.find({ testBankId: id }).lean();
    const gridfsIds = datasets.flatMap((ds) => (ds.files || []).filter((f) => f.gridfsId).map((f) => f.gridfsId));
    if (gridfsIds.length > 0) await deleteFiles(gridfsIds);
    await Dataset.deleteMany({ testBankId: id });
    try {
      const DatasetQuestion = require('../models/DatasetQuestion');
      const datasetIds = datasets.map((ds) => ds._id);
      if (datasetIds.length > 0) {
        await DatasetQuestion.deleteMany({ datasetId: { $in: datasetIds } });
      }
    } catch (e) { console.warn('DatasetQuestion cleanup warn:', e.message); }
    return res.json({ success: true, message: 'بانک سوال با موفقیت حذف شد' });
  } catch (error) { next(error); }
});

// ════════════════════════════════════════════
// DATASET ROUTES
// ════════════════════════════════════════════

router.get('/:testBankId/datasets', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const testBank = await TestBank.findById(testBankId).lean();
    if (!testBank) {
      return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    }
    const { page, limit, skip } = getPaginationParams(req.query);
    const allowedSortFields = ['createdAt', 'title', 'updatedAt'];
    const sortBy    = allowedSortFields.includes(req.query.sortBy) ? req.query.sortBy : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
    const filter = { testBankId };
    if (req.query.search?.trim()) {
      const regex = new RegExp(req.query.search.trim(), 'i');
      filter.$or = [{ title: regex }, { description: regex }];
    }
    const [datasets, total] = await Promise.all([
      Dataset.find(filter).select('-files.data').sort({ [sortBy]: sortOrder }).skip(skip).limit(limit),
      Dataset.countDocuments(filter),
    ]);
    return res.json({ success: true, datasets, pagination: buildPaginationMeta(total, page, limit) });
  } catch (error) { next(error); }
});

// ── POST /api/testbanks/:testBankId/datasets ─────────────
router.post(
  '/:testBankId/datasets',
  authMiddleware,
  upload.array('files', 10),
  async (req, res, next) => {
    try {
      const { testBankId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(testBankId)) {
        return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
      }

      const testBank = await TestBank.findById(testBankId).lean();
      if (!testBank) {
        return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
      }

      const { title, description } = req.body;
      if (!title?.trim()) {
        return res.status(400).json({ success: false, message: 'عنوان دیتاست الزامی است' });
      }

      const version                = req.body.version               || 'standard';
      const defaultAnswerFormat    = req.body.defaultAnswerFormat   || 'decimal';
      const generationInstructions = req.body.generationInstructions || '';
      const defaultPrecisionRaw    = req.body.defaultPrecision;
      const defaultPrecision       = (defaultPrecisionRaw !== undefined && defaultPrecisionRaw !== '') ? parseInt(defaultPrecisionRaw, 10) : 2;
      const defaultToleranceRaw    = req.body.defaultTolerance;
      const defaultTolerance       = (defaultToleranceRaw !== undefined && defaultToleranceRaw !== '') ? parseFloat(defaultToleranceRaw) : 0;

      let answers = req.body.answers;
      if (typeof answers === 'string') {
        try { answers = JSON.parse(answers); } catch { answers = []; }
      }

      let sanitized = [];
      if (Array.isArray(answers) && answers.length > 0) {
        try { sanitized = sanitizeAnswers(answers); }
        catch (err) { return res.status(400).json({ success: false, message: err.message }); }
      }

      const validVersions = ['standard', 'educational', 'precise', 'approximate', 'simplified', 'advanced'];
      const validFormats  = ['integer', 'decimal', 'fraction', 'scientific'];
      const safeVersion   = validVersions.includes(version) ? version : 'standard';
      const safeFormat    = validFormats.includes(defaultAnswerFormat) ? defaultAnswerFormat : 'decimal';
      const safePrecision = isNaN(defaultPrecision) ? 2 : defaultPrecision;
      const safeTolerance = isNaN(defaultTolerance) ? 0 : defaultTolerance;

      const dataset = new Dataset({
        testBankId,
        title:       title.trim(),
        description: description?.trim() || '',
        answers:     sanitized,
        files:       [],
        config: {
          version:                safeVersion,
          defaultPrecision:       safePrecision,
          defaultTolerance:       safeTolerance,
          defaultAnswerFormat:    safeFormat,
          generationInstructions: generationInstructions,
        },
      });

      await dataset.save();

      if (req.files && req.files.length > 0) {
        dataset.files = await processUploadedFiles(req.files, dataset._id);
        await dataset.save();
      }

      // ── ساخت DatasetQuestion ──────────────────────────
      const allBankQuestions = testBank.questions || [];

      if (allBankQuestions.length > 0) {
        if (sanitized.length === 0) {
          
          const createdCount = await createDatasetQuestionsFromBank(
            dataset._id, testBankId, allBankQuestions,
            { version: safeVersion, defaultPrecision: safePrecision, defaultTolerance: safeTolerance, defaultAnswerFormat: safeFormat }
          );
          console.log(`Dataset ${dataset._id}: created ${createdCount} questions`);
          if (createdCount > 0) {
            try { await dataset.refreshStats(); }
            catch (e) { console.warn("refreshStats warn:", e.message); }
          }
        } else {
          
          const importedCount = await createDatasetQuestionsFromImportedAnswers(
            dataset, allBankQuestions, sanitized
          );
          console.log(`Dataset ${dataset._id}: imported ${importedCount} dataset-question answers`);
        }
      } else {
        console.warn(`TestBank ${testBankId} has no questions!`);
      }

      const updatedDataset = await Dataset.findById(dataset._id).lean();
      const result = updatedDataset || dataset.toObject();
      result.files = (result.files || []).map(safeFileMeta);

      return res.status(201).json({ success: true, dataset: result });
    } catch (error) {
      if (error.name === 'ValidationError') {
        const messages = Object.values(error.errors).map((e) => e.message);
        return res.status(400).json({ success: false, message: 'خطای اعتبارسنجی', errors: messages });
      }
      next(error);
    }
  }
);

// ════════════════════════════════════════════
// NESTED ROUTES
// ════════════════════════════════════════════

router.get('/:testBankId/datasets/:datasetId/questions', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    const { page, limit, skip }     = getPaginationParams(req.query);

    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const [testBank, dataset] = await Promise.all([
      TestBank.findById(testBankId).lean(),
      Dataset.findOne({ _id: datasetId, testBankId }).lean(),
    ]);

    if (!testBank) return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    if (!dataset)  return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });

    try {
      const DatasetQuestion = require('../models/DatasetQuestion');
      const dqCount = await DatasetQuestion.countDocuments({ datasetId: new mongoose.Types.ObjectId(datasetId) });

      if (dqCount > 0) {
        const dqQuestions = await DatasetQuestion.find({ datasetId: new mongoose.Types.ObjectId(datasetId) })
          .sort({ order: 1 }).skip(skip).limit(limit).lean();
        return res.json({
          success: true,
          data: { datasetId: String(datasetId), datasetTitle: dataset.title, questions: dqQuestions, total: dqCount },
          pagination: buildPaginationMeta(dqCount, page, limit),
        });
      }
    } catch (dqErr) { console.warn('DatasetQuestion query warn:', dqErr.message); }

    // Fallback legacy
    const allQuestions       = testBank.questions || [];
    const answers            = dataset.answers    || [];
    const paginatedQuestions = allQuestions.slice(skip, skip + limit);

    const questions = paginatedQuestions.map((q, idx) => {
      const answer = answers.find((a) => String(a.questionId) === String(q._id));
      const isAnswered = answer
        ? (answer.questionType === 'test' ? answer.selectedOption !== null && answer.selectedOption !== undefined : answer.numericalAnswer !== null && answer.numericalAnswer !== undefined)
        : false;
      return {
        _id: answer?._id ?? new mongoose.Types.ObjectId(),
        datasetId: String(datasetId), questionId: String(q._id), testBankId: String(testBankId),
        questionType: q.questionType || 'test', questionText: q.questionText || '', options: q.options || [],
        order: q.order ?? (skip + idx), weight: q.weight ?? 1, unit: q.unit || '',
        selectedOption: answer?.selectedOption ?? null, numericalAnswer: answer?.numericalAnswer ?? null,
        rawAnswer: answer?.numericalAnswer ?? null, tolerance: answer?.tolerance ?? 0,
        precision: null, answerFormat: 'decimal', isAnswered, isVerified: false,
        generationMetadata: { version: 'standard', source: 'manual', backendVerified: false, formula: null, attempts: 1, rejectionReasons: [] },
        answerGuide: q.answerGuide || '', createdAt: dataset.createdAt, updatedAt: dataset.updatedAt,
      };
    });

    return res.json({
      success: true,
      data: { datasetId: String(datasetId), datasetTitle: dataset.title, questions, total: allQuestions.length },
      pagination: buildPaginationMeta(allQuestions.length, page, limit),
    });
  } catch (error) { next(error); }
});

router.get('/:testBankId/datasets/:datasetId/stats', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const [testBank, dataset] = await Promise.all([
      TestBank.findById(testBankId).lean(),
      Dataset.findOne({ _id: datasetId, testBankId }).lean(),
    ]);
    if (!testBank) return res.status(404).json({ success: false, message: 'بانک سوال یافت نشد' });
    if (!dataset)  return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });

    const questions = testBank.questions || [];
    const answers   = dataset.answers   || [];
    const numericalQuestions   = questions.filter((q) => q.questionType === 'numerical').length;
    const testQuestions        = questions.filter((q) => q.questionType === 'test').length;
    const descriptiveQuestions = questions.filter((q) => q.questionType === 'descriptive').length;
    const totalQuestions       = questions.length;
    const answeredQuestions    = answers.filter((a) => {
      if (a.questionType === 'test') return a.selectedOption !== null && a.selectedOption !== undefined;
      if (a.questionType === 'numerical') return a.numericalAnswer !== null && a.numericalAnswer !== undefined;
      return false;
    }).length;

    const stats  = { totalQuestions, answeredQuestions, verifiedQuestions: 0, numericalQuestions, testQuestions, descriptiveQuestions, lastUpdated: dataset.updatedAt || null };
    const bySource = [{ _id: 'manual', count: answers.length, answered: answeredQuestions, verified: 0 }];
    const config = dataset.config || { version: 'standard', defaultPrecision: 2, defaultTolerance: 0, defaultAnswerFormat: 'decimal', generationInstructions: '' };

    return res.json({ success: true, data: { datasetId: String(datasetId), stats, bySource, config } });
  } catch (error) { next(error); }
});

router.get('/:testBankId/datasets/:datasetId/download', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId }).select('-files.data').lean();
    if (!dataset) {
      return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    }

    const ExcelJS  = require('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'سامانه آزمون';
    workbook.created = new Date();

    const infoSheet = workbook.addWorksheet('اطلاعات کلی');
    infoSheet.views = [{ rightToLeft: true }];
    infoSheet.columns = [{ key: 'key', width: 25 }, { key: 'value', width: 50 }];
    const infoHeader = infoSheet.addRow(['فیلد', 'مقدار']);
    infoHeader.eachCell((cell) => {
      cell.font      = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
    });

    [['عنوان دیتاست', dataset.title], ['توضیحات', dataset.description || '—'], ['تعداد پاسخ‌ها', (dataset.answers || []).length], ['تاریخ خروجی', new Date().toLocaleDateString('fa-IR')]].forEach((rowData, i) => {
      const row = infoSheet.addRow(rowData);
      row.eachCell((cell) => {
        cell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' } };
      });
    });

    const buffer    = await workbook.xlsx.writeBuffer();
    const safeTitle = (dataset.title || 'dataset').replace(/[^a-zA-Z0-9\u0600-\u06FF\s]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.xlsx`)}`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  } catch (error) {
    if (!res.headersSent) next(error);
  }
});

router.get('/:testBankId/datasets/:datasetId/files', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId }).select('-files.data').lean();
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    return res.json({ success: true, files: (dataset.files || []).map(safeFileMeta) });
  } catch (error) { next(error); }
});

router.get('/:testBankId/datasets/:datasetId/files/:fileId/download', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId, fileId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId) || !mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId }).lean();
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    const fileMeta = (dataset.files || []).find((f) => String(f._id) === fileId);
    if (!fileMeta) return res.status(404).json({ success: false, message: 'فایل یافت نشد' });
    await serveFile(fileMeta, res);
  } catch (error) { if (!res.headersSent) next(error); }
});

// ── GET /:testBankId/datasets/:datasetId
router.get('/:testBankId/datasets/:datasetId', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId }).select('-files.data').lean();
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    const { page, limit, skip } = getPaginationParams(req.query);
    const allAnswers = dataset.answers || [];
    dataset.answers = allAnswers.slice(skip, skip + limit);
    dataset.totalAnswers = allAnswers.length;
    dataset.answersPagination = buildPaginationMeta(allAnswers.length, page, limit);
    dataset.files = (dataset.files || []).map(safeFileMeta);
    return res.json({ success: true, dataset });
  } catch (error) { next(error); }
});

// ── PUT /:testBankId/datasets/:datasetId
router.put('/:testBankId/datasets/:datasetId', authMiddleware, upload.array('files', 10), async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const { title, description } = req.body;
    if (!title?.trim()) {
      return res.status(400).json({ success: false, message: 'عنوان دیتاست الزامی است' });
    }

    const version                = req.body.version;
    const defaultPrecision       = req.body.defaultPrecision;
    const defaultTolerance       = req.body.defaultTolerance;
    const defaultAnswerFormat    = req.body.defaultAnswerFormat;
    const generationInstructions = req.body.generationInstructions;

    let answers = req.body.answers;
    if (typeof answers === 'string') {
      try { answers = JSON.parse(answers); } catch { answers = []; }
    }

    let existingFileIds = req.body.existingFileIds;
    if (typeof existingFileIds === 'string') {
      try { existingFileIds = JSON.parse(existingFileIds); } catch { existingFileIds = []; }
    }
    if (!Array.isArray(existingFileIds)) existingFileIds = [];

    let sanitized = [];
    if (Array.isArray(answers) && answers.length > 0) {
      try { sanitized = sanitizeAnswers(answers); }
      catch (err) { return res.status(400).json({ success: false, message: err.message }); }
    }

    const existingDataset = await Dataset.findOne({ _id: datasetId, testBankId });
    if (!existingDataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });

    existingDataset.title       = title.trim();
    existingDataset.description = description?.trim() || '';

    if (Array.isArray(answers) && answers.length > 0) {
      existingDataset.answers = sanitized;
      existingDataset.markModified('answers');
    }

    const validVersions = ['standard', 'educational', 'precise', 'approximate', 'simplified', 'advanced'];
    const validFormats  = ['integer', 'decimal', 'fraction', 'scientific'];

    if (!existingDataset.config) {
      existingDataset.config = { version: 'standard', defaultPrecision: 2, defaultTolerance: 0, defaultAnswerFormat: 'decimal', generationInstructions: '' };
    }

    if (version !== undefined && validVersions.includes(version)) existingDataset.config.version = version;
    if (defaultPrecision !== undefined && defaultPrecision !== '') {
      const p = parseInt(defaultPrecision, 10);
      if (!isNaN(p) && p >= 0 && p <= 15) existingDataset.config.defaultPrecision = p;
    }
    if (defaultTolerance !== undefined && defaultTolerance !== '') {
      const t = parseFloat(defaultTolerance);
      if (!isNaN(t) && t >= 0) existingDataset.config.defaultTolerance = t;
    }
    if (defaultAnswerFormat !== undefined && validFormats.includes(defaultAnswerFormat)) existingDataset.config.defaultAnswerFormat = defaultAnswerFormat;
    if (generationInstructions !== undefined) existingDataset.config.generationInstructions = generationInstructions || '';
    existingDataset.markModified('config');

    const keptFiles    = (existingDataset.files || []).filter((f) => existingFileIds.includes(String(f._id)));
    const removedFiles = (existingDataset.files || []).filter((f) => !existingFileIds.includes(String(f._id)));
    const removedGridfsIds = removedFiles.filter((f) => f.gridfsId).map((f) => f.gridfsId);
    if (removedGridfsIds.length > 0) await deleteFiles(removedGridfsIds);

    const newFiles = req.files?.length > 0 ? await processUploadedFiles(req.files, datasetId) : [];
    existingDataset.files = [...keptFiles, ...newFiles];

    await existingDataset.save();

  
    if (Array.isArray(answers) && answers.length > 0) {
      try {
        const testBank = await TestBank.findById(testBankId).lean();
        if (testBank?.questions?.length) {
          await createDatasetQuestionsFromImportedAnswers(existingDataset, testBank.questions, sanitized);
        }
      } catch (syncErr) {
        console.warn("[testBanks] sync imported DatasetQuestion warn:", syncErr.message);
      }
    } else {
    
      try {
        const DatasetQuestion = require('../models/DatasetQuestion');
        const updateFields = {};
        if (version !== undefined && validVersions.includes(version)) updateFields['generationMetadata.version'] = version;
        if (defaultPrecision !== undefined && defaultPrecision !== '') {
          const p = parseInt(defaultPrecision, 10);
          if (!isNaN(p)) updateFields.precision = p;
        }
        if (defaultTolerance !== undefined && defaultTolerance !== '') {
          const t = parseFloat(defaultTolerance);
          if (!isNaN(t)) updateFields.tolerance = t;
        }
        if (defaultAnswerFormat !== undefined && validFormats.includes(defaultAnswerFormat)) updateFields.answerFormat = defaultAnswerFormat;
        if (Object.keys(updateFields).length > 0) {
          await DatasetQuestion.updateMany(
            { datasetId: new mongoose.Types.ObjectId(datasetId), isAnswered: false },
            { $set: updateFields }
          );
        }
      } catch (dqErr) { console.warn('DatasetQuestion config update warn:', dqErr.message); }
    }

    const result = existingDataset.toObject();
    result.files = (result.files || []).map(safeFileMeta);
    return res.json({ success: true, dataset: result });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: 'خطای اعتبارسنجی', errors: messages });
    }
    next(error);
  }
});

router.post('/:testBankId/datasets/:datasetId/files', authMiddleware, upload.array('files', 10), async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'فایلی آپلود نشده است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId });
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    const newFiles = await processUploadedFiles(req.files, datasetId);
    dataset.files.push(...newFiles);
    await dataset.save();
    return res.json({ success: true, message: `${req.files.length} فایل با موفقیت آپلود شد`, files: dataset.files.map(safeFileMeta) });
  } catch (error) { next(error); }
});

router.delete('/:testBankId/datasets/:datasetId/files/:fileId', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId, fileId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId) || !mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOne({ _id: datasetId, testBankId });
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });
    const fileMeta = (dataset.files || []).find((f) => String(f._id) === fileId);
    if (!fileMeta) return res.status(404).json({ success: false, message: 'فایل یافت نشد' });
    if (fileMeta.gridfsId) await deleteFile(fileMeta.gridfsId);
    dataset.files = dataset.files.filter((f) => String(f._id) !== fileId);
    await dataset.save();
    return res.json({ success: true, message: 'فایل با موفقیت حذف شد', files: dataset.files.map(safeFileMeta) });
  } catch (error) { next(error); }
});

router.delete('/:testBankId/datasets/:datasetId', authMiddleware, async (req, res, next) => {
  try {
    const { testBankId, datasetId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testBankId) || !mongoose.Types.ObjectId.isValid(datasetId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }
    const dataset = await Dataset.findOneAndDelete({ _id: datasetId, testBankId });
    if (!dataset) return res.status(404).json({ success: false, message: 'دیتاست یافت نشد' });

    const gridfsIds = (dataset.files || []).filter((f) => f.gridfsId).map((f) => f.gridfsId);
    if (gridfsIds.length > 0) await deleteFiles(gridfsIds);

    try {
      const DatasetQuestion = require('../models/DatasetQuestion');
      await DatasetQuestion.deleteMany({ datasetId: new mongoose.Types.ObjectId(datasetId) });
      console.log(`✅ Deleted DatasetQuestions for dataset ${datasetId}`);
    } catch (dqErr) { console.warn('DatasetQuestion delete warn:', dqErr.message); }

    return res.json({ success: true, message: 'دیتاست با موفقیت حذف شد' });
  } catch (error) { next(error); }
});

module.exports = router;