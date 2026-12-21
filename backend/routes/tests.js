

const express   = require('express');
const mongoose  = require('mongoose');
const router    = express.Router();

const Test           = require('../models/Test');
const TestGroup      = require('../models/TestGroup');
const TestResult     = require('../models/TestResult');
const Dataset        = require('../models/Dataset');
const Participant    = require('../models/Participant');
const ExamSession    = require('../models/ExamSession');
const authMiddleware = require('../middleware/auth');
const adminOnly      = require('../middleware/adminOnly');
const { sendSuccess, sendError, getPaginationParams, buildPaginationMeta } = require('../utils/response');
const { buildSafeRegex, normalizePhoneNumber, normalizeNationalCode, validatePhoneNumber, validateNationalCodeLoose } = require('../utils/validators');
const { serverNow, getActualStartTime, hasExamFinished } = require('../utils/timeHelpers');

// ════════════════════════════════════════════════════════
// Filter builders
// ════════════════════════════════════════════════════════
function buildTestFilter(query) {
  const filter = {};

  if (query.search?.trim()) {
    const regex = buildSafeRegex(query.search);
    filter.$or  = [{ title: regex }, { description: regex }];
  }

  if (query.isActive !== undefined && query.isActive !== '') {
    filter.isActive = query.isActive === 'true';
  }

  if (query.testDate?.trim()) {
    filter.testDate = query.testDate.trim();
  }

  if (query.startFrom && query.startTo) {
    filter.startTime = { $gte: new Date(query.startFrom), $lte: new Date(query.startTo) };
  } else if (query.startFrom) {
    filter.startTime = { $gte: new Date(query.startFrom) };
  } else if (query.startTo) {
    filter.startTime = { $lte: new Date(query.startTo) };
  }

  if (query.organization?.trim()) {
    filter.organization = buildSafeRegex(query.organization);
  }

  if (query.testGroupId && mongoose.Types.ObjectId.isValid(query.testGroupId)) {
    filter.testGroupId = new mongoose.Types.ObjectId(query.testGroupId);
  }

  return filter;
}

// ════════════════════════════════════════════════════════
// Value helpers
// ════════════════════════════════════════════════════════
function parseDateInput(value) {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : new Date(value);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

function normalizeStartOfDay(value) {
  const d = parseDateInput(value);
  if (!d) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

function normalizeEndOfDay(value) {
  const d = parseDateInput(value);
  if (!d) return null;
  d.setHours(23, 59, 59, 999);
  return d;
}

function toBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true')  return true;
  if (value === 'false') return false;
  return fallback;
}

function parseNullableCapacity(value) {
  if (value === null || value === undefined || value === '' || value === 'null' || value === 'undefined') return null;
  const num = Number(value);
  if (num === 0 || !Number.isFinite(num) || num < 1) return null;
  return Math.floor(num);
}

function sanitizePublicDescription(value) {
  if (value === null || value === undefined || value === '') return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseDelayMinutes(value) {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function buildRegistrySettings(body) {
  const allowSelfRegistration = toBoolean(body.allowSelfRegistration, false);
  const isPublic              = allowSelfRegistration ? true : toBoolean(body.isPublic, false);
  const maxCapacity           = parseNullableCapacity(body.maxCapacity);

  return {
    isPublic,
    allowSelfRegistration,
    maxCapacity,
    registrationStartDate: allowSelfRegistration ? normalizeStartOfDay(body.registrationStartDate) : null,
    registrationEndDate:   allowSelfRegistration ? normalizeEndOfDay(body.registrationEndDate)     : null,
    category:              allowSelfRegistration ? String(body.category || 'عمومی').trim() || 'عمومی' : 'عمومی',
  };
}

function validateRegistrySettings(settings) {
  if (settings.allowSelfRegistration && !settings.registrationEndDate) {
    return 'برای ثبت‌نام آزاد، تاریخ پایان ثبت‌نام الزامی است';
  }
  if (
    settings.allowSelfRegistration &&
    settings.registrationStartDate &&
    settings.registrationEndDate &&
    settings.registrationStartDate > settings.registrationEndDate
  ) {
    return 'تاریخ شروع ثبت‌نام نمی‌تواند بعد از تاریخ پایان ثبت‌نام باشد';
  }
  return null;
}

// ════════════════════════════════════════════════════════
// Sanitize helpers
// ════════════════════════════════════════════════════════
function sanitizeQuestions(questions = []) {
  return questions.map((q, index) => {
    const clean = { ...q };

    if (!clean._id || String(clean._id).trim() === '') delete clean._id;

    if (!['test', 'descriptive', 'numerical'].includes(clean.questionType)) {
      clean.questionType = 'test';
    }

    if (clean.order === undefined || clean.order === null) clean.order = index;

    if (clean.questionType === 'descriptive') {
      clean.options = [];
      delete clean.correctAnswer;
      delete clean.numericalTolerance;
      delete clean.unit;

    } else if (clean.questionType === 'numerical') {
      clean.options = [];
      clean.correctAnswer =
        clean.correctAnswer === '' || clean.correctAnswer === undefined
          ? null
          : Number.isFinite(Number(clean.correctAnswer)) ? Number(clean.correctAnswer) : null;

      clean.numericalTolerance =
        clean.numericalTolerance === '' || clean.numericalTolerance === undefined
          ? 0
          : Number.isFinite(Number(clean.numericalTolerance)) ? Number(clean.numericalTolerance) : 0;

    } else {
      delete clean.correctAnswer;
      delete clean.numericalTolerance;
      delete clean.unit;

      clean.options = Array.isArray(clean.options)
        ? clean.options.map((opt) => {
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

    return clean;
  });
}

function sanitizeParticipants(participants = []) {
  const unique = [];
  const seen   = new Set();

  for (const p of participants) {
    const fullName     = String(p.fullName    || '').trim();
    const phoneNumber  = normalizePhoneNumber(String(p.phoneNumber  || ''));
    const nationalCode = normalizeNationalCode(String(p.nationalCode || ''));

    if (!fullName || fullName.length < 2)        continue;
    if (!validatePhoneNumber(phoneNumber))         continue;
    if (!validateNationalCodeLoose(nationalCode))  continue;

    const key = `${phoneNumber}_${nationalCode}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const participant = { fullName, phoneNumber, nationalCode, datasetId: null };

    if (p.datasetId && mongoose.Types.ObjectId.isValid(String(p.datasetId))) {
      participant.datasetId = new mongoose.Types.ObjectId(String(p.datasetId));
    }

    unique.push(participant);
  }

  return unique;
}

async function syncParticipantsToCollection(participants) {
  if (!participants.length) return;
  const ops = participants.map((p) => ({
    updateOne: {
      filter: { phoneNumber: p.phoneNumber, nationalCode: p.nationalCode },
      update: { $set: { fullName: p.fullName, phoneNumber: p.phoneNumber, nationalCode: p.nationalCode, isActive: true } },
      upsert: true,
    },
  }));
  try {
    await Participant.bulkWrite(ops, { ordered: false });
  } catch (err) {
    console.error('Sync participants error:', err.message);
  }
}

async function buildQueryFilter(req) {
  const baseFilter          = buildTestFilter(req.query);
  const now                 = serverNow();
  const hasExplicitIsActive = req.query.isActive !== undefined && req.query.isActive !== '';

  let queryFilter = { ...baseFilter };

  if (queryFilter.$or) {
    const andConditions = [{ $or: queryFilter.$or }];
    delete queryFilter.$or;
    if (Object.keys(queryFilter).length) {
      andConditions.push({ ...queryFilter });
      queryFilter = {};
    }
    if (!hasExplicitIsActive) andConditions.push({ isActive: { $ne: false } });
    queryFilter = { $and: andConditions };
  } else if (!hasExplicitIsActive) {
    queryFilter.isActive = { $ne: false };
  }

  if (req.query.excludeFinished === 'true') {
    const endTimeFilter = {
      $expr: {
        $gt: [
          {
            $add: [
              '$startTime',
              { $multiply: [{ $ifNull: ['$delayMinutes', 0] }, 60000] },
              { $multiply: [{ $ifNull: ['$duration', 0] }, 60000] },
            ],
          },
          now,
        ],
      },
    };

    if (queryFilter.$and) {
      queryFilter.$and.push(endTimeFilter);
    } else {
      queryFilter = { $and: [{ ...queryFilter }, endTimeFilter] };
    }
  }

  const userRole = req.user?.role;
  if (userRole === 'participant') {
    const participant = await Participant.findById(req.user.id)
      .select('phoneNumber nationalCode')
      .lean();

    if (!participant) {
      const err      = new Error('شرکت‌کننده یافت نشد');
      err.statusCode = 404;
      throw err;
    }

    const participantFilter = {
      participants: {
        $elemMatch: {
          phoneNumber:  participant.phoneNumber,
          nationalCode: participant.nationalCode,
        },
      },
    };

    if (queryFilter.$and) {
      queryFilter.$and.push(participantFilter);
    } else {
      queryFilter = { $and: [{ ...queryFilter }, participantFilter] };
    }

    return { queryFilter, participant };
  }

  return { queryFilter, participant: null };
}

// ════════════════════════════════════════════════════════
// GET /api/tests/public/:id
// ════════════════════════════════════════════════════════
router.get('/public/:id', authMiddleware, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر است', 400);
    }

    const pageNum  = Math.max(1, parseInt(req.query.page,  10) || 1);
    const limitNum = Math.min(5000, Math.max(1, parseInt(req.query.limit, 10) || 500));
    const skip     = (pageNum - 1) * limitNum;

    const test = await Test.findById(req.params.id)
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization description category')
      .lean();

    if (!test) return sendError(res, 'آزمون یافت نشد', 404);

    const allQuestions       = test.questions || [];
    test.questions           = allQuestions.slice(skip, skip + limitNum);
    test.questionsPagination = buildPaginationMeta(allQuestions.length, pageNum, limitNum);

    test.actualStartTime = getActualStartTime(test);

    const datasetRef  = test.datasetId;
    const testBankRef = test.testBankId;

    test.datasetTitle        = datasetRef?.title ?? datasetRef?.name ?? datasetRef?.label ?? '';
    test.datasetDescription  = datasetRef?.description ?? '';
    test.testBankTitle       = testBankRef?.title       ?? '';
    test.testBankDescription = testBankRef?.description ?? '';
    test.dataset             = datasetRef  ?? null;
    test.testBank            = testBankRef ?? null;

    let assignedDatasetId    = null;
    let assignedDatasetTitle = '';

    if (req.user?.role === 'participant') {
      const participant = await Participant.findById(req.user.id)
        .select('phoneNumber nationalCode')
        .lean();

      if (participant && Array.isArray(test.participants)) {
        const assignedEntry = test.participants.find(
          (p) =>
            p.phoneNumber  === participant.phoneNumber &&
            p.nationalCode === participant.nationalCode
        );

        if (assignedEntry?.datasetId) {
          assignedDatasetId = assignedEntry.datasetId;
          if (mongoose.Types.ObjectId.isValid(String(assignedDatasetId))) {
            const ds = await Dataset.findById(assignedDatasetId).select('title').lean();
            assignedDatasetTitle = ds?.title ?? '';
          }
        }
      }
    }

    test.assignedDatasetId    = assignedDatasetId;
    test.assignedDatasetTitle = assignedDatasetTitle;
    delete test.participants;

    return sendSuccess(res, { test });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/tests
// ════════════════════════════════════════════════════════
router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query, 20, 500);

    const sortBy = ['startTime', 'createdAt', 'title', 'updatedAt'].includes(req.query.sortBy)
      ? req.query.sortBy
      : 'startTime';
    const sortOrder = req.query.sortOrder === 'desc' ? -1 : 1;
    const sort      = { [sortBy]: sortOrder };

    let queryFilter;
    try {
      const result = await buildQueryFilter(req);
      queryFilter  = result.queryFilter;
    } catch (filterErr) {
      return sendError(res, filterErr.message, filterErr.statusCode || 500);
    }

    const [aggregateResult, total] = await Promise.all([
      Test.aggregate([
        { $match: queryFilter },
        { $sort: sort },
        { $skip: skip },
        { $limit: limit },
        {
          $addFields: {
            questionCount:    { $size: { $ifNull: ['$questions',    []] } },
            participantCount: { $size: { $ifNull: ['$participants', []] } },
          },
        },
        { $project: { questions: 0, participants: 0 } },
        {
          $lookup: {
            from:         'testgroups',
            localField:   'testGroupId',
            foreignField: '_id',
            as:           'testGroupId',
            pipeline:     [{ $project: { name: 1, organization: 1 } }],
          },
        },
        {
          $unwind: {
            path:                       '$testGroupId',
            preserveNullAndEmptyArrays: true,
          },
        },
      ]),
      Test.countDocuments(queryFilter),
    ]);

    const participantId = req.user?.id;
    const userRole      = req.user?.role;
    const testIds       = aggregateResult.map((t) => t._id);

    let completedSet = new Set();
    let resumableSet = new Set();

    if (userRole === 'participant' && testIds.length > 0) {
      const [completedResults, resumeSessions] = await Promise.all([
        TestResult.find({ testId: { $in: testIds }, participantId, isCompleted: true })
          .select('testId').lean(),
        ExamSession.find({ testId: { $in: testIds }, participantId, allowResume: true })
          .select('testId').lean(),
      ]);
      completedSet = new Set(completedResults.map((r) => String(r.testId)));
      resumableSet = new Set(resumeSessions.map((s)  => String(s.testId)));
    }

    const lightTests = aggregateResult.map((t) => ({
      ...t,
      actualStartTime: getActualStartTime(t),
      resumeAllowed:   userRole === 'participant' ? resumableSet.has(String(t._id))  : false,
      completedResult: userRole === 'participant'
        ? completedSet.has(String(t._id)) && !resumableSet.has(String(t._id))
        : false,
    }));

    return sendSuccess(res, { tests: lightTests, pagination: buildPaginationMeta(total, page, limit) });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/tests/:id/details  (admin only)
// ════════════════════════════════════════════════════════
router.get('/:id/details', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, 'شناسه نامعتبر است', 400);
    }

    const test = await Test.findById(id)
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization description category exclusiveRegistration')
      .lean();

    if (!test) return sendError(res, 'آزمون یافت نشد', 404);

    test.actualStartTime = getActualStartTime(test);

    const questions = test.questions || [];

    // ── Collect all unique datasetIds from participants ──
    const rawParticipants = test.participants || [];
    const datasetIds = rawParticipants
      .map((p) => p.datasetId)
      .filter(Boolean)
      .filter((did) => mongoose.Types.ObjectId.isValid(String(did)));

    // ── Fetch dataset titles in one query ──
    const datasets = await Dataset.find({ _id: { $in: datasetIds } })
      .select('_id title')
      .lean();

    const datasetTitleMap = new Map(
      datasets.map((ds) => [String(ds._id), ds.title])
    );

    // ── Build participants with datasetTitle resolved ──
    const participants = rawParticipants.map((p) => ({
      _id:          p._id,
      fullName:     p.fullName,
      phoneNumber:  p.phoneNumber,
      nationalCode: p.nationalCode,
      datasetId:    p.datasetId ?? null,
      datasetTitle: p.datasetId
        ? (datasetTitleMap.get(String(p.datasetId)) ?? null)
        : null,
    }));

    // ── Fetch TestResults AND active ExamSessions in parallel ──
    const [results, activeSessions] = await Promise.all([
      TestResult.find({ testId: test._id })
        .select('participantId participantInfo score percentage isCompleted isFullyGraded totalQuestions correctAnswers duration startTime endTime participationStatus')
        .lean(),
      ExamSession.find({ testId: test._id })
        .select('participantId isActive isSubmitted allowResume startTime lastActivity')
        .populate('participantId', 'phoneNumber nationalCode')
        .lean(),
    ]);

    // ── Build result map by phone_nationalCode ──
    const resultMap = new Map();
    for (const r of results) {
      if (r.participantInfo?.phoneNumber && r.participantInfo?.nationalCode) {
        resultMap.set(
          `${r.participantInfo.phoneNumber}_${r.participantInfo.nationalCode}`,
          r
        );
      }
    }

    // ── Build session map by phone_nationalCode (keep most recent) ──
    const activeSessionMap = new Map();
    for (const s of activeSessions) {
      const p = s.participantId;
      if (p?.phoneNumber && p?.nationalCode) {
        const key      = `${p.phoneNumber}_${p.nationalCode}`;
        const existing = activeSessionMap.get(key);
        if (
          !existing ||
          (s.lastActivity &&
            (!existing.lastActivity || s.lastActivity > existing.lastActivity))
        ) {
          activeSessionMap.set(key, s);
        }
      }
    }

    const passThreshold = Number(test.passThreshold ?? 60);

    // ── Enrich each participant with live status ──
    const enrichedParticipants = participants.map((p) => {
      const key     = `${p.phoneNumber}_${p.nationalCode}`;
      const result  = resultMap.get(key);
      const session = activeSessionMap.get(key);

      // Default
      let participationStatus = 'not_taken';

      if (result) {
        if (result.isCompleted) {
          // completed / timed_out / force_submitted — use stored value
          participationStatus = result.participationStatus || 'completed';
        } else if (result.participationStatus === 'in_progress') {
          participationStatus = 'in_progress';
        }
      }

      // Override with live session data when result not yet completed
      if (session && !result?.isCompleted) {
        if (session.isActive && !session.isSubmitted) {
          // Actively connected right now
          participationStatus = 'in_progress';
        } else if (!session.isActive && !session.isSubmitted && session.allowResume) {
          // Admin allowed resume — waiting for participant to reconnect
          participationStatus = 'in_progress';
        } else if (!session.isActive && !session.isSubmitted && !session.allowResume && !result) {
          // Session exists but no result and no resume — disconnected mid-exam
          participationStatus = 'in_progress';
        }
      }

      // If result exists but not completed and no session at all
      if (result && !result.isCompleted && !session) {
        if (result.participationStatus && result.participationStatus !== 'in_progress') {
          participationStatus = result.participationStatus;
        } else {
          participationStatus = 'not_taken';
        }
      }

      return {
        ...p,
        participationStatus,
        isCompleted:      result?.isCompleted  ?? false,
        score:            result?.score        ?? null,
        percentage:       result?.percentage   ?? null,
        hasActiveSession: !!(session?.isActive && !session?.isSubmitted),
        lastActivity:     session?.lastActivity ?? result?.endTime ?? null,
      };
    });

    const totalQuestions   = questions.length;
    const completedResults = results.filter((r) => r.isCompleted);
    const completedCount   = completedResults.length;
    const inProgressCount  = enrichedParticipants.filter(
      (p) => p.participationStatus === 'in_progress'
    ).length;

    const statistics = {
      totalQuestions,
      multipleChoiceQuestions:    questions.filter((q) => q.questionType === 'test').length,
      descriptiveQuestions:       questions.filter((q) => q.questionType === 'descriptive').length,
      numericalQuestions:        questions.filter((q) => q.questionType === 'numerical').length,
      totalParticipants:          participants.length,
      completedParticipants:      completedCount,
      inProgressParticipants:     inProgressCount,
      notTakenParticipants:       Math.max(0, participants.length - completedCount - inProgressCount),
      timedOutParticipants:       results.filter((r) => r.participationStatus === 'timed_out').length,
      forceSubmittedParticipants: results.filter((r) => r.participationStatus === 'force_submitted').length,
    };

    let averageScore = 0, highestScore = 0, lowestScore = 0, passedCount = 0, failedCount = 0;

    if (completedResults.length > 0) {
      const percentages = completedResults.map((r) => Number(r.percentage || 0));
      const sum         = percentages.reduce((a, b) => a + b, 0);
      averageScore      = Math.round((sum / percentages.length) * 100) / 100;
      highestScore      = Math.max(...percentages);
      lowestScore       = Math.min(...percentages);

      for (const r of completedResults) {
        if (Number(r.percentage || 0) >= passThreshold) passedCount++;
        else failedCount++;
      }
    }

    return sendSuccess(res, {
      test,
      questions,
      participants: enrichedParticipants,
      results: {
        averageScore,
        highestScore,
        lowestScore,
        passedParticipants:  passedCount,
        failedParticipants:  failedCount,
        passThreshold,
        totalCompleted:      completedResults.length,
      },
      statistics,
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/tests/by-code/:code
// MUST be registered BEFORE '/:id' so Express matches it first.
// ════════════════════════════════════════════════════════
router.get('/by-code/:code', authMiddleware, async (req, res, next) => {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    if (!rawCode) {
      return sendError(res, 'کد آزمون الزامی است', 400);
    }

    const test = await Test.findOne({ testCode: rawCode })
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization description category')
      .lean();

    if (!test)          return sendError(res, 'آزمونی با این کد یافت نشد', 404);
    if (!test.isActive) return sendError(res, 'این آزمون غیرفعال است',      404);

    const allQuestions       = test.questions || [];
    test.questions           = [];
    test.questionsPagination = buildPaginationMeta(allQuestions.length, 1, allQuestions.length);

    test.actualStartTime = getActualStartTime(test);

    const datasetRef  = test.datasetId;
    const testBankRef = test.testBankId;

    test.datasetTitle        = datasetRef?.title ?? datasetRef?.name ?? datasetRef?.label ?? '';
    test.datasetDescription  = datasetRef?.description ?? '';
    test.testBankTitle       = testBankRef?.title       ?? '';
    test.testBankDescription = testBankRef?.description ?? '';
    test.dataset             = datasetRef  ?? null;
    test.testBank            = testBankRef ?? null;

    let assignedDatasetId    = null;
    let assignedDatasetTitle = '';

    if (req.user?.role === 'participant') {
      const participant = await Participant.findById(req.user.id)
        .select('phoneNumber nationalCode')
        .lean();

      if (participant && Array.isArray(test.participants)) {
        const assignedEntry = test.participants.find(
          (p) =>
            p.phoneNumber  === participant.phoneNumber &&
            p.nationalCode === participant.nationalCode
        );

        if (assignedEntry?.datasetId) {
          assignedDatasetId = assignedEntry.datasetId;
          if (mongoose.Types.ObjectId.isValid(String(assignedDatasetId))) {
            const ds = await Dataset.findById(assignedDatasetId).select('title').lean();
            assignedDatasetTitle = ds?.title ?? '';
          }
        }
      }
    }

    test.assignedDatasetId    = assignedDatasetId;
    test.assignedDatasetTitle = assignedDatasetTitle;
    delete test.participants;

    return sendSuccess(res, { test });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/tests/:id
// ════════════════════════════════════════════════════════
router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر است', 400);
    }

    const test = await Test.findById(req.params.id)
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization description category exclusiveRegistration');

    if (!test) return sendError(res, 'آزمون یافت نشد', 404);

    const obj = test.toObject();
    obj.actualStartTime = getActualStartTime(obj);

    const qPage  = Math.max(1, parseInt(req.query.questionPage,   10) || 1);
    const qLimit = Math.min(5000, Math.max(1, parseInt(req.query.questionLimit,  10) || 500));
    const qSkip  = (qPage - 1) * qLimit;

    const allQuestions      = obj.questions || [];
    obj.questionCount       = allQuestions.length;
    obj.questions           = allQuestions.slice(qSkip, qSkip + qLimit);
    obj.questionsPagination = buildPaginationMeta(allQuestions.length, qPage, qLimit);

    const pPage  = Math.max(1, parseInt(req.query.participantPage,  10) || 1);
    const pLimit = Math.min(5000, Math.max(1, parseInt(req.query.participantLimit, 10) || 1000));
    const pSkip  = (pPage - 1) * pLimit;

    const allParticipants      = obj.participants || [];
    obj.participantCount       = allParticipants.length;
    obj.participants           = allParticipants.slice(pSkip, pSkip + pLimit);
    obj.participantsPagination = buildPaginationMeta(allParticipants.length, pPage, pLimit);

    return sendSuccess(res, { test: obj });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/tests
// ════════════════════════════════════════════════════════
router.post('/', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const {
      title, description, publicDescription,
      startTime, testDate, duration,
      questions, participants,
      testBankId, datasetId, organization,
      testGroupId, delayMinutes, testCode,
    } = req.body;

    if (!title || !description || !startTime || !testDate || !duration) {
      return sendError(res, 'فیلدهای اجباری را پر کنید', 400);
    }

    if (datasetId) {
      if (!mongoose.Types.ObjectId.isValid(datasetId)) {
        return sendError(res, 'شناسه دیتاست نامعتبر است', 400);
      }
      const ds = await Dataset.findById(datasetId).select('_id').lean();
      if (!ds) return sendError(res, 'دیتاست یافت نشد', 404);
    }

    if (testBankId && !mongoose.Types.ObjectId.isValid(testBankId)) {
      return sendError(res, 'شناسه بانک سوال نامعتبر است', 400);
    }

    let resolvedTestGroupId = null;
    if (testGroupId) {
      if (!mongoose.Types.ObjectId.isValid(testGroupId)) {
        return sendError(res, 'شناسه گروه آزمون نامعتبر است', 400);
      }
      const group = await TestGroup.findById(testGroupId).select('_id').lean();
      if (!group) return sendError(res, 'گروه آزمون یافت نشد', 404);
      resolvedTestGroupId = group._id;
    }

    if (testCode) {
      const normalizedCode = String(testCode).trim().toUpperCase();
      const codeExists = await Test.findOne({ testCode: normalizedCode }).select('_id').lean();
      if (codeExists) return sendError(res, 'کد آزمون تکراری است', 409);
    }

    const registrySettings       = buildRegistrySettings(req.body);
    const registryValidationError = validateRegistrySettings(registrySettings);
    if (registryValidationError) return sendError(res, registryValidationError, 400);

    const sanitizedQuestions = sanitizeQuestions(questions    || []);
    const uniqueParticipants = sanitizeParticipants(participants || []);
    const parsedDelayMinutes = parseDelayMinutes(delayMinutes);

    const test = new Test({
      testCode:          testCode ? String(testCode).trim().toUpperCase() : undefined,
      title:             String(title).trim(),
      description:       String(description).trim(),
      publicDescription: sanitizePublicDescription(publicDescription),
      organization:      organization ? String(organization).trim() : '',
      startTime:         new Date(startTime),
      testDate:          String(testDate).trim(),
      duration:          Number(duration),
      delayMinutes:      parsedDelayMinutes,
      questions:         sanitizedQuestions,
      participants:      uniqueParticipants,
      testBankId:        testBankId        || null,
      datasetId:         datasetId         || null,
      testGroupId:       resolvedTestGroupId,
      ...registrySettings,
    });

    await test.save();

    setImmediate(() => {
      syncParticipantsToCollection(uniqueParticipants).catch((err) =>
        console.error('Background sync error:', err.message)
      );
      if (resolvedTestGroupId) {
        TestGroup.findByIdAndUpdate(resolvedTestGroupId, { $addToSet: { testIds: test._id } })
          .catch((err) => console.error('Background testGroup update error:', err.message));
      }
    });

    const populated = await Test.findById(test._id)
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization')
      .select('-questions -participants')
      .lean();

    return sendSuccess(res, { test: populated }, 201);

  } catch (error) {
    if (error.name === 'ValidationError') {
      return sendError(res, 'خطای اعتبارسنجی', 400, null);
    }
    if (error.code === 11000) return sendError(res, 'کد آزمون تکراری است', 409);
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/tests/:id
// ════════════════════════════════════════════════════════
router.put('/:id', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر است', 400);
    }

    const {
      title, description, publicDescription,
      startTime, testDate, duration,
      questions, participants,
      testBankId, datasetId, organization,
      testGroupId, delayMinutes, testCode,
    } = req.body;

    if (!title || !description || !startTime || !testDate || !duration) {
      return sendError(res, 'فیلدهای اجباری را پر کنید', 400);
    }

    if (datasetId) {
      if (!mongoose.Types.ObjectId.isValid(datasetId)) {
        return sendError(res, 'شناسه دیتاست نامعتبر است', 400);
      }
      const ds = await Dataset.findById(datasetId).select('_id').lean();
      if (!ds) return sendError(res, 'دیتاست یافت نشد', 404);
    }

    if (testBankId && !mongoose.Types.ObjectId.isValid(testBankId)) {
      return sendError(res, 'شناسه بانک سوال نامعتبر است', 400);
    }

    const existingTest = await Test.findById(req.params.id)
      .select('_id testGroupId currentEnrolled')
      .lean();

    if (!existingTest) return sendError(res, 'آزمون یافت نشد', 404);

    let resolvedTestGroupId = null;
    if (testGroupId) {
      if (!mongoose.Types.ObjectId.isValid(testGroupId)) {
        return sendError(res, 'شناسه گروه آزمون نامعتبر است', 400);
      }
      const group = await TestGroup.findById(testGroupId).select('_id').lean();
      if (!group) return sendError(res, 'گروه آزمون یافت نشد', 404);
      resolvedTestGroupId = group._id;
    }

    if (testCode) {
      const normalizedCode = String(testCode).trim().toUpperCase();
      const codeExists = await Test.findOne({
        testCode: normalizedCode,
        _id: { $ne: req.params.id },
      }).select('_id').lean();
      if (codeExists) return sendError(res, 'کد آزمون تکراری است', 409);
    }

    const oldGroupId = existingTest.testGroupId ? String(existingTest.testGroupId) : null;
    const newGroupId = resolvedTestGroupId       ? String(resolvedTestGroupId)       : null;

    setImmediate(() => {
      if (oldGroupId && oldGroupId !== newGroupId) {
        TestGroup.findByIdAndUpdate(oldGroupId, { $pull:      { testIds: existingTest._id } })
          .catch((err) => console.error('Background pull testGroup error:',     err.message));
      }
      if (newGroupId && newGroupId !== oldGroupId) {
        TestGroup.findByIdAndUpdate(newGroupId, { $addToSet: { testIds: existingTest._id } })
          .catch((err) => console.error('Background addToSet testGroup error:', err.message));
      }
    });

    const registrySettings       = buildRegistrySettings(req.body);
    const registryValidationError = validateRegistrySettings(registrySettings);
    if (registryValidationError) return sendError(res, registryValidationError, 400);

    if (
      registrySettings.maxCapacity !== null &&
      Number(existingTest.currentEnrolled || 0) > registrySettings.maxCapacity
    ) {
      return sendError(res, 'ظرفیت جدید نمی‌تواند کمتر از تعداد ثبت‌نام‌شده‌های فعلی باشد', 400);
    }

    const sanitizedQuestions = sanitizeQuestions(questions    || []);
    const uniqueParticipants = sanitizeParticipants(participants || []);
    const parsedDelayMinutes = parseDelayMinutes(delayMinutes);

    const test = await Test.findByIdAndUpdate(
      req.params.id,
      {
        testCode:          testCode ? String(testCode).trim().toUpperCase() : null,
        title:             String(title).trim(),
        description:       String(description).trim(),
        publicDescription: sanitizePublicDescription(publicDescription),
        organization:      organization ? String(organization).trim() : '',
        startTime:         new Date(startTime),
        testDate:          String(testDate).trim(),
        duration:          Number(duration),
        delayMinutes:      parsedDelayMinutes,
        questions:         sanitizedQuestions,
        participants:      uniqueParticipants,
        testBankId:        testBankId        || null,
        datasetId:         datasetId         || null,
        testGroupId:       resolvedTestGroupId,
        ...registrySettings,
      },
      { new: true, runValidators: true }
    )
      .populate('datasetId',   'title description label name')
      .populate('testBankId',  'title description')
      .populate('testGroupId', 'name organization')
      .select('-questions -participants');

    setImmediate(() => {
      syncParticipantsToCollection(uniqueParticipants).catch((err) =>
        console.error('Background sync error:', err.message)
      );
    });

    return sendSuccess(res, { test });

  } catch (error) {
    if (error.name === 'ValidationError') {
      return sendError(res, 'خطای اعتبارسنجی', 400, null);
    }
    if (error.code === 11000) return sendError(res, 'کد آزمون تکراری است', 409);
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// DELETE /api/tests/:id
// ════════════════════════════════════════════════════════
router.delete('/:id', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, 'شناسه نامعتبر است', 400);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const test = await Test.findByIdAndDelete(id).session(session);
      if (!test) {
        await session.abortTransaction();
        return sendError(res, 'آزمون یافت نشد', 404);
      }

      await Promise.all([
        TestResult.deleteMany({ testId: id }).session(session),
        ExamSession.deleteMany({ testId: id }).session(session),
      ]);

      await session.commitTransaction();

      setImmediate(() => {
        if (test.testGroupId) {
          TestGroup.findByIdAndUpdate(test.testGroupId, { $pull: { testIds: test._id } })
            .catch((err) => console.error('Background testGroup pull error:', err.message));
        }
      });

      return sendSuccess(res, { message: 'آزمون با موفقیت حذف شد' });

    } catch (txErr) {
      await session.abortTransaction();
      throw txErr;
    } finally {
      session.endSession();
    }

  } catch (error) {
    next(error);
  }
});

module.exports = router;
