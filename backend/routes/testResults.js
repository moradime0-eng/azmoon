'use strict';

const express   = require('express');
const mongoose  = require('mongoose');
const router    = express.Router();

const TestResult   = require('../models/TestResult');
const Test         = require('../models/Test');
const Participant  = require('../models/Participant');
const ExamSession  = require('../models/ExamSession');
const authMiddleware  = require('../middleware/auth');
const adminOnly       = require('../middleware/adminOnly');
const { gradeAnswers }  = require('../utils/gradeAnswers');
const { sendSuccess, sendError, getPaginationParams, buildPaginationMeta } = require('../utils/response');
const { buildSafeRegex } = require('../utils/validators');
const { serverNow, getGlobalEndTime } = require('../utils/timeHelpers');

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════
function buildResultFilter(query) {
  const filter = {};

  const objectIdFields = { testId: 'testId', participantId: 'participantId', datasetId: 'datasetId' };
  for (const [param, field] of Object.entries(objectIdFields)) {
    if (query[param] && mongoose.Types.ObjectId.isValid(query[param])) {
      filter[field] = new mongoose.Types.ObjectId(query[param]);
    }
  }

  if (query.isCompleted !== undefined && query.isCompleted !== '') {
    filter.isCompleted = query.isCompleted === 'true';
  }
  if (query.isFullyGraded !== undefined && query.isFullyGraded !== '') {
    filter.isFullyGraded = query.isFullyGraded === 'true';
  }

  if (query.minPercentage || query.maxPercentage) {
    filter.percentage = {};
    const min = parseFloat(query.minPercentage);
    const max = parseFloat(query.maxPercentage);
    if (!isNaN(min) && min >= 0 && min <= 100) filter.percentage.$gte = min;
    if (!isNaN(max) && max >= 0 && max <= 100) filter.percentage.$lte = max;
    if (!Object.keys(filter.percentage).length) delete filter.percentage;
  }

  if (query.search?.trim()) {
    const regex = buildSafeRegex(query.search);
    filter.$or  = [
      { 'participantInfo.fullName':    regex },
      { 'participantInfo.phoneNumber':  regex },
      { 'participantInfo.nationalCode': regex },
    ];
  }

  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) {
      const from = new Date(query.dateFrom);
      from.setHours(0, 0, 0, 0);
      filter.createdAt.$gte = from;
    }
    if (query.dateTo) {
      const to = new Date(query.dateTo);
      to.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = to;
    }
  }

  return filter;
}

function sanitizeAnswer(a) {
  const VALID_TYPES = ['test', 'descriptive', 'numerical'];
  const qType       = VALID_TYPES.includes(a.questionType) ? a.questionType : 'test';

  const base = {
    questionId:          String(a.questionId || ''),
    questionType:        qType,
    selectedOptionIndex: null,
    descriptiveAnswer:   '',
    numericalAnswer:    null,
  };

  if (qType === 'test') {
    base.selectedOptionIndex =
      a.selectedOptionIndex !== null && a.selectedOptionIndex !== undefined
        ? Number(a.selectedOptionIndex)
        : null;
  } else if (qType === 'numerical') {
    base.numericalAnswer =
      a.numericalAnswer !== null && a.numericalAnswer !== undefined
        ? Number(a.numericalAnswer)
        : null;
  } else {
    base.descriptiveAnswer = String(a.descriptiveAnswer || '');
  }

  return base;
}

const ALLOWED_SORT_FIELDS = ['createdAt', 'percentage', 'score', 'correctAnswers', 'duration', 'updatedAt'];

function buildSort(query) {
  const sortBy    = ALLOWED_SORT_FIELDS.includes(query.sortBy) ? query.sortBy : 'createdAt';
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;
  return { [sortBy]: sortOrder };
}

function calcMaxScore(questions) {
  if (!Array.isArray(questions) || !questions.length) return 0;
  return questions.reduce((sum, q) => {
    const w = Number(q?.weight);
    return sum + (Number.isFinite(w) && w > 0 ? w : 1);
  }, 0);
}

function buildQuestionMap(questions = []) {
  const map = new Map();
  for (const q of questions) map.set(String(q._id), q);
  return map;
}

function sanitizeQuestionForResponse(q) {
  return {
    _id:                 q._id,
    questionText:        q.questionText,
    questionType:        q.questionType,
    options:             (q.options || []).map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
    weight:              q.weight ?? 1,
    order:               q.order  ?? 0,
    unit:                q.unit   ?? '',
    correctAnswer:       q.correctAnswer       ?? null,
    numericalTolerance: q.numericalTolerance ?? 0,
  };
}


async function enrichResultAnswers(result) {
  if (!result) return null;

  const allAnswers = result.answers || [];
  const rawQuestions = Array.isArray(result.testId?.questions) ? result.testId.questions : [];
  const questionMap = buildQuestionMap(rawQuestions);

  const datasetQuestionsMap = new Map();
  let hasModernQuestions = false;

  if (result.datasetId) {
    try {
      const DatasetQuestion = mongoose.models.DatasetQuestion || mongoose.model('DatasetQuestion');
      const dqs = await DatasetQuestion.find({ datasetId: result.datasetId }).lean();
      
      if (dqs && dqs.length > 0) {
        hasModernQuestions = true;
        for (const dq of dqs) {
          datasetQuestionsMap.set(String(dq.questionId), dq);
        }
      } else {
        const Dataset = mongoose.models.Dataset || mongoose.model('Dataset');
        const ds = await Dataset.findById(result.datasetId).select('+answers').lean();
        if (ds && Array.isArray(ds.answers)) {
          for (const a of ds.answers) {
            datasetQuestionsMap.set(String(a.questionId), a);
          }
        }
      }
    } catch (err) {
      console.error('enrichResultAnswers: Error loading dataset metadata:', err.message);
    }
  }

  const enrichedAnswers = allAnswers.map((ans) => {
    const q = questionMap.get(String(ans.questionId));
    
    let correctOptionIndex = null;
    let expectedNumerical = null;
    let numericalTolerance = 0;
    let hasDatasetAnswer = false;

    if (result.datasetId && datasetQuestionsMap.has(String(ans.questionId))) {
      const dq = datasetQuestionsMap.get(String(ans.questionId));
      hasDatasetAnswer = true;
      
      if (ans.questionType === 'test') {
        correctOptionIndex = dq.selectedOption !== undefined && dq.selectedOption !== null ? Number(dq.selectedOption) : null;
      } else if (ans.questionType === 'numerical') {
        expectedNumerical = dq.numericalAnswer !== undefined && dq.numericalAnswer !== null ? Number(dq.numericalAnswer) : null;
        numericalTolerance = Number(dq.tolerance || 0);
      }
    }

    // فال‌بک به بانک سوال پیش‌فرض در صورت نبود داده معتبر در دیتاست
    if (!hasDatasetAnswer && q) {
      if (ans.questionType === 'test' && Array.isArray(q.options)) {
        const idx = q.options.findIndex(o => o.isCorrect === true || String(o.isCorrect) === 'true');
        correctOptionIndex = idx !== -1 ? idx : null;
      } else if (ans.questionType === 'numerical') {
        expectedNumerical = q.correctAnswer !== undefined && q.correctAnswer !== null ? Number(q.correctAnswer) : null;
        numericalTolerance = Number(q.numericalTolerance || 0);
      }
    }

    return {
      ...ans,
      questionText:   q?.questionText ?? ans.questionText ?? '',
      questionType:   q?.questionType ?? ans.questionType ?? 'test',
      questionWeight: q?.weight       ?? 1,
      options:        q?.options      ?? [],
      correctOptionIndex,
      expectedNumerical,
      numericalTolerance
    };
  });

  const responseObj = { ...result };

  if (responseObj.testId && typeof responseObj.testId === 'object') {
    responseObj.testId = {
      _id:          responseObj.testId._id,
      title:        responseObj.testId.title,
      testDate:     responseObj.testId.testDate,
      duration:     responseObj.testId.duration,
      startTime:    responseObj.testId.startTime,
      delayMinutes: responseObj.testId.delayMinutes,
      organization: responseObj.testId.organization,
      questions:    rawQuestions.map(sanitizeQuestionForResponse),
    };
  }

  let maxScore = result.maxScore;
  if (!maxScore || maxScore === 0) maxScore = calcMaxScore(rawQuestions);

  responseObj.maxScore     = maxScore;
  responseObj.answers      = enrichedAnswers;
  responseObj.totalAnswers = allAnswers.length;

  const autoGradedAnswers = enrichedAnswers.filter(a => a.questionType !== 'descriptive');
  const descAnswers       = enrichedAnswers.filter(a => a.questionType === 'descriptive');

  // آمار کاملاً اصلاح‌شده بدون تناقض‌های ریاضی با بخش تشریحی
  responseObj.answerSummary = {
    total: enrichedAnswers.length,
    answered: enrichedAnswers.filter((a) => {
      if (a.questionType === 'test')        return a.selectedOptionIndex !== null && a.selectedOptionIndex !== undefined;
      if (a.questionType === 'numerical')  return a.numericalAnswer    !== null && a.numericalAnswer    !== undefined;
      if (a.questionType === 'descriptive') return (a.descriptiveAnswer || '').trim().length > 0;
      return false;
    }).length,
    correct:   enrichedAnswers.filter((a) => a.isCorrect === true || a.numericalIsCorrect === true).length,
    incorrect: autoGradedAnswers.filter((a) => {
      if (a.questionType === 'test') return a.selectedOptionIndex !== null && a.isCorrect === false;
      if (a.questionType === 'numerical') return a.numericalAnswer !== null && a.numericalIsCorrect === false;
      return false;
    }).length,
    unanswered: autoGradedAnswers.filter((a) => {
      if (a.questionType === 'test') return a.selectedOptionIndex === null || a.selectedOptionIndex === undefined;
      if (a.questionType === 'numerical') return a.numericalAnswer === null || a.numericalAnswer === undefined;
      return false;
    }).length,
    descriptive:         descAnswers.length,
    descriptiveAnswered: descAnswers.filter(a => (a.descriptiveAnswer || '').trim().length > 0).length,
    descriptiveGraded:   descAnswers.filter(a => a.isGraded).length,
  };

  return responseObj;
}

// ════════════════════════════════════════════════════════
// POST /api/results
// ════════════════════════════════════════════════════════
router.post('/', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const {
      testId, participantId, datasetId,
      participantInfo, answers,
      startTime, endTime, duration,
      totalQuestions, isCompleted,
    } = req.body;

    if (!testId || !participantId) {
      return sendError(res, 'testId و participantId الزامی هستند', 400);
    }
    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return sendError(res, 'شناسه آزمون نامعتبر', 400);
    }
    if (!mongoose.Types.ObjectId.isValid(participantId)) {
      return sendError(res, 'شناسه شرکت‌کننده نامعتبر', 400);
    }
    if (datasetId && !mongoose.Types.ObjectId.isValid(datasetId)) {
      return sendError(res, 'شناسه دیتاست نامعتبر', 400);
    }

    const [test, participant, existing] = await Promise.all([
      Test.findById(testId),
      Participant.findById(participantId).catch(() => null),
      TestResult.findOne({ testId, participantId, isCompleted: true }),
    ]);

    if (!test)     return sendError(res, 'آزمون یافت نشد', 404);
    if (existing)  return sendError(res, 'قبلاً شرکت کرده‌اید', 403);

    const sanitizedAnswers = (answers || []).map(sanitizeAnswer);
    const gradeResult      = await gradeAnswers(test, sanitizedAnswers, datasetId || null);
    const { gradedAnswers, correctAnswers, totalScore, percentage, maxScore } = gradeResult;

    const now      = serverNow();
    const start    = startTime ? new Date(startTime) : now;
    const end      = endTime   ? new Date(endTime)   : now;
    const dur      = duration  || Math.floor((end.getTime() - start.getTime()) / 1000);

    const testResult = await TestResult.create({
      testId,
      participantId,
      datasetId: datasetId || null,
      participantInfo: {
        fullName:     participantInfo?.fullName     || participant?.fullName     || '',
        phoneNumber:  participantInfo?.phoneNumber  || participant?.phoneNumber  || '',
        nationalCode: participantInfo?.nationalCode || participant?.nationalCode || '',
      },
      answers:             gradedAnswers,
      totalQuestions:      totalQuestions || test.questions?.length || 0,
      correctAnswers,
      score:               totalScore,
      maxScore,
      percentage,
      startTime:           start,
      endTime:             end,
      duration:            dur,
      isCompleted:         isCompleted !== undefined ? isCompleted : true,
      isFullyGraded:       false,
      participationStatus: 'completed',
    });

    return sendSuccess(res, { testResult }, 201);

  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return sendError(res, messages.join(', '), 400, null);
    }
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/results/stats/summary
// ════════════════════════════════════════════════════════
router.get('/stats/summary', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const [totalTests, resultsStats, distinctParticipants, scoreDistribution] =
      await Promise.all([
        Test.countDocuments({}),
        TestResult.aggregate([
          { $match: { isCompleted: true } },
          {
            $group: {
              _id:           null,
              total:         { $sum: 1 },
              completed:     { $sum: { $cond: ['$isCompleted', 1, 0] } },
              avgPercentage: { $avg: '$percentage' },
            },
          },
        ]),
        TestResult.aggregate([
          { $match: { isCompleted: true } },
          { $group: { _id: '$participantId' } },
          { $count: 'total' },
        ]),
        TestResult.aggregate([
          { $match: { isCompleted: true } },
          {
            $bucket: {
              groupBy:    '$percentage',
              boundaries: [0, 20, 40, 60, 80, 101],
              default:    'other',
              output:     { count: { $sum: 1 } },
            },
          },
        ]),
      ]);

    const stats = resultsStats[0] || {};

    return sendSuccess(res, {
      stats: {
        total:             totalTests,
        completed:         stats.completed      ?? 0,
        avgPercentage:     Math.round((stats.avgPercentage ?? 0) * 10) / 10,
        totalParticipants: distinctParticipants[0]?.total ?? 0,
        scoreDistribution,
      },
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/results/check/:testId
// ════════════════════════════════════════════════════════
router.get('/check/:testId', authMiddleware, async (req, res, next) => {
  try {
    const { testId }    = req.params;
    const participantId = req.query.participantId || req.user?.id;

    if (
      !mongoose.Types.ObjectId.isValid(testId) ||
      !participantId ||
      !mongoose.Types.ObjectId.isValid(participantId)
    ) {
      return sendSuccess(res, { hasTaken: false, hasActiveSession: false, resumeAllowed: false });
    }

    const [existingResult, existingSession] = await Promise.all([
      TestResult.findOne({ testId, participantId, isCompleted: true }).select('_id'),
      ExamSession.findOne({ testId, participantId }).select('isActive allowResume'),
    ]);

    const resumeAllowed = existingSession?.allowResume === true;

    return sendSuccess(res, {
      hasTaken:         !!existingResult && !resumeAllowed,
      hasActiveSession: !!existingSession?.isActive,
      resumeAllowed,
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/results/test/:testId
// ════════════════════════════════════════════════════════
router.get('/test/:testId', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { testId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }

    const { page, limit, skip } = getPaginationParams(req.query, 50, 500);
    const filter = buildResultFilter({ ...req.query, testId });
    const sort   = buildSort(req.query);

    const [results, total, statsArr] = await Promise.all([
      TestResult.find(filter)
        .sort(sort).skip(skip).limit(limit)
        .populate('testId',    'title testDate duration startTime delayMinutes')
        .populate('datasetId', 'title')
        .lean(),
      TestResult.countDocuments(filter),
      TestResult.aggregate([
        { $match: { testId: new mongoose.Types.ObjectId(testId) } },
        {
          $group: {
            _id:            null,
            avgPercentage:  { $avg:  '$percentage' },
            maxPercentage:  { $max:  '$percentage' },
            minPercentage:  { $min:  '$percentage' },
            avgDuration:    { $avg:  '$duration' },
            totalCompleted: { $sum:  { $cond: ['$isCompleted', 1, 0] } },
          },
        },
      ]),
    ]);

    const raw   = statsArr[0] || {};
    const stats = {
      avgPercentage:  Math.round((raw.avgPercentage || 0) * 10) / 10,
      maxPercentage:  raw.maxPercentage  || 0,
      minPercentage:  raw.minPercentage  || 0,
      avgDuration:    Math.round(raw.avgDuration || 0),
      totalCompleted: raw.totalCompleted || 0,
    };

    return sendSuccess(res, { results, stats, pagination: buildPaginationMeta(total, page, limit) });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/results
// ════════════════════════════════════════════════════════
router.get('/', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query, 50, 500);
    const filter = buildResultFilter(req.query);
    const sort   = buildSort(req.query);

    const [results, total] = await Promise.all([
      TestResult.find(filter)
        .sort(sort).skip(skip).limit(limit)
        .populate('testId',    'title testDate duration startTime delayMinutes')
        .populate('datasetId', 'title')
        .lean(),
      TestResult.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      results:    results.filter((r) => r.testId !== null),
      pagination: buildPaginationMeta(total, page, limit),
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/results/:id
// ════════════════════════════════════════════════════════
router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }

    const result = await TestResult.findById(id)
      .populate('testId',    'title testDate duration startTime delayMinutes questions organization')
      .populate('datasetId', 'title')
      .lean();

    if (!result) return sendError(res, 'نتیجه یافت نشد', 404);

    const enriched = await enrichResultAnswers(result);

    const answerPage  = Math.max(1, parseInt(req.query.answerPage,  10) || 1);
    const answerLimit = Math.min(1000, Math.max(1, parseInt(req.query.answerLimit, 10) || 500));
    const answerSkip  = (answerPage - 1) * answerLimit;

    const slicedAnswers = enriched.answers.slice(answerSkip, answerSkip + answerLimit);
    enriched.answers = slicedAnswers;
    enriched.answersPagination = buildPaginationMeta(enriched.totalAnswers, answerPage, answerLimit);

    return sendSuccess(res, { result: enriched });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/results/:id/grade
// ════════════════════════════════════════════════════════
router.put('/:id/grade', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { id }     = req.params;
    const { grades } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }
    if (!Array.isArray(grades) || grades.length === 0) {
      return sendError(res, 'نمرات الزامی هستند', 400);
    }

    const result = await TestResult.findById(id);
    if (!result) return sendError(res, 'نتیجه یافت نشد', 404);

    const test = await Test.findById(result.testId);
    if (!test)  return sendError(res, 'آزمون یافت نشد', 404);

    const now     = serverNow();
    const examEnd = getGlobalEndTime(test);

    if (now <= examEnd) {
      return sendError(res, 'زمان آزمون هنوز به پایان نرسیده است. تصحیح دستی پس از اتمام رسمی زمان آزمون امکان‌پذیر است.', 403, null);
    }

    const gradeMap    = new Map(grades.map((g) => [String(g.questionId), g]));
    const questionMap = buildQuestionMap(test.questions);

    for (const answer of result.answers) {
      if (answer.questionType !== 'descriptive') continue;

      const grade    = gradeMap.get(String(answer.questionId));
      if (!grade) continue;

      const question  = questionMap.get(String(answer.questionId));
      const maxWeight = Number(question?.weight) || 1;
      let   score     = Number(grade.descriptiveScore);

      if (isNaN(score)) score = 0;
      score = Math.max(0, Math.min(score, maxWeight));

      answer.descriptiveScore = Math.round(score * 100) / 100;
      answer.isGraded         = true;
    }

    let totalScore     = 0;
    let maxPossible    = 0;
    let correctAnswers = 0;
    let allDescGraded  = true;

    for (const answer of result.answers) {
      const question = questionMap.get(String(answer.questionId));
      const weight   = Number(question?.weight) || 1;
      maxPossible   += weight;

      if (answer.questionType === 'test') {
        if (answer.isCorrect === true) { totalScore += weight; correctAnswers++; }

      } else if (answer.questionType === 'numerical') {
        if (answer.isCorrect === true || answer.numericalIsCorrect === true) {
          totalScore += weight;
          correctAnswers++;
        }

      } else if (answer.questionType === 'descriptive') {
        if (answer.isGraded && answer.descriptiveScore !== null) {
          totalScore += answer.descriptiveScore;
        } else if ((answer.descriptiveAnswer || '').trim()) {
          allDescGraded = false;
        }
      }
    }

    result.score          = Math.round(totalScore * 100) / 100;
    result.maxScore       = maxPossible;
    result.correctAnswers = correctAnswers;
    result.percentage     = maxPossible > 0
      ? Math.round((totalScore / maxPossible) * 100 * 10) / 10
      : 0;
    result.isFullyGraded  = allDescGraded;

    result.markModified('answers');
    await result.save();

    const populated = await TestResult.findById(id)
      .populate('testId',    'title testDate duration startTime delayMinutes questions organization')
      .populate('datasetId', 'title')
      .lean();

    const enriched = await enrichResultAnswers(populated);

    return sendSuccess(res, { result: enriched });

  } catch (error) {
    next(error);
  }
});

module.exports = router;