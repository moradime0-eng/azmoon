'use strict';

const express   = require('express');
const crypto    = require('crypto');
const mongoose  = require('mongoose');
const router    = express.Router();

const ExamSession      = require('../models/ExamSession');
const TestResult       = require('../models/TestResult');
const Test             = require('../models/Test');
const Participant      = require('../models/Participant');
const RegisteredUser   = require('../models/RegisteredUser');
const ExamRegistration = require('../models/ExamRegistration');
const authMiddleware   = require('../middleware/auth');
const { gradeAnswers } = require('../utils/gradeAnswers');
const { sendSuccess, sendError } = require('../utils/response');
const {
  serverNow,
  getActualStartTime,
  getGlobalEndTime,
  calcParticipantEndTime,
  isSessionTimeValid,
  hasExamFinished,
} = require('../utils/timeHelpers');

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════

function getIp(req) {
  return req.ip || req.connection?.remoteAddress || '';
}

function mapToObject(map) {
  if (map instanceof Map) return Object.fromEntries(map);
  if (map && typeof map === 'object') return map;
  return {};
}

function normalizeToMap(value) {
  if (value instanceof Map) return value;
  if (value && typeof value === 'object') return new Map(Object.entries(value));
  return new Map();
}

function mergeAnswerMaps(savedMap, incoming) {
  return new Map([
    ...normalizeToMap(savedMap),
    ...(incoming ? Object.entries(incoming) : []),
  ]);
}

function calcMaxScore(questions = []) {
  return questions.reduce((sum, q) => {
    const w = Number(q?.weight);
    return sum + (Number.isFinite(w) && w > 0 ? w : 1);
  }, 0);
}

function buildAnswerArray(test, mergedAnswers, mergedDescriptive, mergedNumerical) {
  const allQuestionIds = new Set([
    ...mergedAnswers.keys(),
    ...mergedDescriptive.keys(),
    ...mergedNumerical.keys(),
  ]);

  const answers = [];

  for (const qId of allQuestionIds) {
    const question = test.questions?.find((q) => String(q._id) === qId);
    const qType    = question?.questionType || 'test';

    if (qType === 'descriptive') {
      answers.push({
        questionId:        qId,
        questionType:      'descriptive',
        descriptiveAnswer: mergedDescriptive.get(qId) || '',
      });
    } else if (qType === 'numerical') {
      const val = mergedNumerical.get(qId);
      answers.push({
        questionId:       qId,
        questionType:     'numerical',
        numericalAnswer: val !== undefined ? val : null,
      });
    } else {
      const idx = mergedAnswers.get(qId);
      answers.push({
        questionId:          qId,
        questionType:        'test',
        selectedOptionIndex: idx !== undefined ? idx : null,
      });
    }
  }

  return answers;
}

function buildMapsFromResultAnswers(resultAnswers = []) {
  const answers            = new Map();
  const descriptiveAnswers = new Map();
  const numericalAnswers  = new Map();

  for (const ans of resultAnswers) {
    const qId   = ans?.questionId ? String(ans.questionId) : '';
    if (!qId) continue;
    const qType = ans?.questionType || 'test';

    if (qType === 'descriptive') {
      descriptiveAnswers.set(qId, ans.descriptiveAnswer ?? '');
    } else if (qType === 'numerical') {
      numericalAnswers.set(qId, ans.numericalAnswer ?? null);
    } else {
      answers.set(qId, ans.selectedOptionIndex ?? null);
    }
  }

  return { answers, descriptiveAnswers, numericalAnswers };
}

function buildAnswerSnapshot(answers, descriptiveAnswers, numericalAnswers) {
  return {
    answers:            mapToObject(answers),
    descriptiveAnswers: mapToObject(descriptiveAnswers),
    numericalAnswers:  mapToObject(numericalAnswers),
    savedAt:            serverNow().toISOString(),
  };
}


async function atomicSaveAnswer(sessionId, questionId, questionType, value) {
  const now       = serverNow();
  const updateDoc = { lastActivity: now };

  if (questionType === 'descriptive') {
    updateDoc[`descriptiveAnswers.${questionId}`]                    = value;
    updateDoc[`answersSnapshot.descriptiveAnswers.${questionId}`]    = value;
  } else if (questionType === 'numerical') {
    updateDoc[`numericalAnswers.${questionId}`]                     = value;
    updateDoc[`answersSnapshot.numericalAnswers.${questionId}`]     = value;
  } else {
    updateDoc[`answers.${questionId}`]                               = value;
    updateDoc[`answersSnapshot.answers.${questionId}`]               = value;
  }

  updateDoc['answersSnapshot.savedAt'] = now.toISOString();

  await ExamSession.findByIdAndUpdate(
    sessionId,
    { $set: updateDoc },
    { new: false }
  );
}

/**
 * Recalculate participant endTime based on CURRENT test.duration.
 */
function recalcEndTime(sessionStartTime, test) {
  const globalEnd   = getGlobalEndTime(test);
  const personalEnd = new Date(
    new Date(sessionStartTime).getTime() + Number(test.duration) * 60_000
  );
  return personalEnd < globalEnd ? personalEnd : globalEnd;
}

async function verifyParticipantAccess(participantId, testId, test) {
  const participant = await Participant.findById(participantId)
    .select('phoneNumber nationalCode fullName')
    .lean();

  if (!participant) return { allowed: false, reason: 'شرکت‌کننده یافت نشد' };

  if (Array.isArray(test.participants)) {
    const isEmbedded = test.participants.some(
      (p) =>
        p.phoneNumber  === participant.phoneNumber &&
        p.nationalCode === participant.nationalCode
    );
    if (isEmbedded) return { allowed: true, participant };
  }

  const registration = await ExamRegistration.findOne({
    testId,
    status: 'confirmed',
    $or: [{ participantId }, { userId: participantId }],
  })
    .select('_id')
    .lean();

  if (registration) return { allowed: true, participant };

  const regUser = await RegisteredUser.findOne({
    phoneNumber:  participant.phoneNumber,
    nationalCode: participant.nationalCode,
    isActive:     true,
  })
    .select('_id')
    .lean();

  if (regUser) {
    const regByUser = await ExamRegistration.findOne({
      userId: regUser._id,
      testId,
      status: 'confirmed',
    })
      .select('_id')
      .lean();

    if (regByUser) return { allowed: true, participant };
  }

  return { allowed: false, reason: 'شما مجاز به شرکت در این آزمون نیستید' };
}

async function ensureParticipationRecord(testId, participantId, participant, test, sessionStartTime) {
  const existing = await TestResult.findOne({ testId, participantId });
  if (existing) return existing;

  const participantInfo = {
    fullName:     participant?.fullName     ?? '',
    phoneNumber:  participant?.phoneNumber  ?? '',
    nationalCode: participant?.nationalCode ?? '',
  };

  const maxScore = calcMaxScore(test.questions);

  return TestResult.create({
    testId,
    participantId,
    participantInfo,
    answers:             [],
    totalQuestions:      test.questions?.length ?? 0,
    correctAnswers:      0,
    score:               0,
    maxScore,
    percentage:          0,
    startTime:           sessionStartTime,
    endTime:             null,
    duration:            0,
    isCompleted:         false,
    isFullyGraded:       false,
    participationStatus: 'in_progress',
  });
}

// ════════════════════════════════════════════════════════
// Finalize timed-out session
// ════════════════════════════════════════════════════════
async function _finalizeTimedOutSession(session, test, participantId) {
  try {
    const existing = await TestResult.findOne({ testId: session.testId, participantId });
    if (existing && existing.isCompleted) return;

    const mergedAnswers     = normalizeToMap(session.answers);
    const mergedDescriptive = normalizeToMap(session.descriptiveAnswers);
    const mergedNumerical  = normalizeToMap(session.numericalAnswers);

    const rawAnswers = buildAnswerArray(test, mergedAnswers, mergedDescriptive, mergedNumerical);

    let gradeResult;
    try {
      gradeResult = await gradeAnswers(test, rawAnswers, session.datasetId ? String(session.datasetId) : null);
    } catch (e) {
      gradeResult = {
        gradedAnswers:  rawAnswers,
        correctAnswers: 0,
        totalScore:     0,
        percentage:     0,
        maxScore:       calcMaxScore(test.questions),
      };
    }

    const endTime  = serverNow();
    const duration = Math.floor(
      (endTime.getTime() - new Date(session.startTime).getTime()) / 1000
    );

    const participant = await Participant.findById(participantId).lean();

    const payload = {
      answers:             gradeResult.gradedAnswers,
      totalQuestions:      test.questions?.length ?? 0,
      correctAnswers:      gradeResult.correctAnswers,
      score:               gradeResult.totalScore,
      maxScore:            gradeResult.maxScore,
      percentage:          gradeResult.percentage,
      startTime:           session.startTime,
      endTime,
      duration,
      isCompleted:         true,
      isFullyGraded:       false,
      participationStatus: 'timed_out',
      participantInfo: {
        fullName:     participant?.fullName     ?? '',
        phoneNumber:  participant?.phoneNumber  ?? '',
        nationalCode: participant?.nationalCode ?? '',
      },
    };

    if (existing) {
      Object.assign(existing, payload);
      await existing.save();
    } else {
      await TestResult.create({
        testId:        session.testId,
        participantId,
        datasetId:     session.datasetId || null,
        ...payload,
      });
    }
  } catch (err) {
    console.error('[_finalizeTimedOutSession] error:', err.message);
  }
}

// ════════════════════════════════════════════════════════
// POST /api/exam-sessions/admin-allow-resume
// ════════════════════════════════════════════════════════
router.post('/admin-allow-resume', authMiddleware, async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return sendError(res, 'فقط مدیران دسترسی دارند', 403);
    }

    const { testId, participantId } = req.body;
    const adminId = req.user.id;

    if (!testId || !mongoose.Types.ObjectId.isValid(testId)) {
      return sendError(res, 'شناسه آزمون نامعتبر است', 400);
    }
    if (!participantId || !mongoose.Types.ObjectId.isValid(participantId)) {
      return sendError(res, 'شناسه شرکت‌کننده نامعتبر است', 400);
    }

    const test = await Test.findById(testId);
    if (!test || !test.isActive) {
      return sendError(res, 'آزمون یافت نشد یا غیرفعال است', 404);
    }

    const now       = serverNow();
    const globalEnd = getGlobalEndTime(test);

    if (now > globalEnd) {
      return sendError(res, 'زمان آزمون به پایان رسیده است.', 403);
    }

    const existingResult = await TestResult.findOne({
      testId,
      participantId,
    }).sort({ createdAt: -1 });

    if (!existingResult) {
      return sendError(res, 'شرکت‌کننده سابقه‌ای در این آزمون ندارد.', 404);
    }

    const restoredMaps = buildMapsFromResultAnswers(existingResult.answers || []);
    let   session      = await ExamSession.findOne({ testId, participantId });

    const resumeStart = now;
    const resumeEnd   = calcParticipantEndTime(resumeStart, test);

    if (session) {
      session.answers = mergeAnswerMaps(
        restoredMaps.answers,
        mapToObject(session.answers)
      );
      session.descriptiveAnswers = mergeAnswerMaps(
        restoredMaps.descriptiveAnswers,
        mapToObject(session.descriptiveAnswers)
      );
      session.numericalAnswers = mergeAnswerMaps(
        restoredMaps.numericalAnswers,
        mapToObject(session.numericalAnswers)
      );

      if (!session.datasetId && existingResult.datasetId) {
        session.datasetId = existingResult.datasetId;
      }

      session.allowResume     = true;
      session.resumedAt       = now;
      session.resumedBy       = adminId;
      session.isActive        = false;
      session.isSubmitted     = false;
      session.lastActivity    = now;
      session.startTime       = resumeStart;
      session.endTime         = resumeEnd;
      session.answersSnapshot = buildAnswerSnapshot(
        session.answers,
        session.descriptiveAnswers,
        session.numericalAnswers
      );

      await session.save();
    } else {
      const sessionToken = crypto.randomBytes(32).toString('hex');

      session = await ExamSession.create({
        testId,
        participantId,
        datasetId:          existingResult.datasetId || null,
        sessionToken,
        answers:            restoredMaps.answers,
        descriptiveAnswers: restoredMaps.descriptiveAnswers,
        numericalAnswers:  restoredMaps.numericalAnswers,
        flaggedQuestions:   [],
        startTime:          resumeStart,
        endTime:            resumeEnd,
        lastActivity:       now,
        isActive:           false,
        isSubmitted:        false,
        allowResume:        true,
        resumedAt:          now,
        resumedBy:          adminId,
        answersSnapshot:    buildAnswerSnapshot(
          restoredMaps.answers,
          restoredMaps.descriptiveAnswers,
          restoredMaps.numericalAnswers
        ),
        entryLog: [{
          enteredAt: now,
          ipAddress: '',
          userAgent: '',
          event:     'resume',
        }],
      });
    }

    await TestResult.findOneAndUpdate(
      { testId, participantId },
      { $set: { participationStatus: 'in_progress', isCompleted: false } }
    );

    return sendSuccess(res, {
      message:      'اجازه ادامه آزمون صادر شد.',
      sessionToken: session.sessionToken,
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/exam-sessions/start
// FIXED: Always reuse existing session — never create duplicate
// ════════════════════════════════════════════════════════
router.post('/start', authMiddleware, async (req, res, next) => {
  try {
    const { testId, testCode, datasetId } = req.body;
    const participantId = req.user.id;

    // ── Resolve test ─────────────────────────────────────
    let resolvedTestId = testId;

    if (!resolvedTestId && testCode) {
      const normalizedCode = String(testCode).trim().toUpperCase();
      const codeTest = await Test.findOne({ testCode: normalizedCode })
        .select('_id')
        .lean();
      if (!codeTest) {
        return sendError(res, 'کد آزمون نامعتبر است', 404);
      }
      resolvedTestId = codeTest._id;
    }

    if (!resolvedTestId || !mongoose.Types.ObjectId.isValid(resolvedTestId)) {
      return sendError(res, 'شناسه آزمون نامعتبر است', 400);
    }

    let resolvedDatasetId = null;
    if (datasetId && mongoose.Types.ObjectId.isValid(datasetId)) {
      resolvedDatasetId = new mongoose.Types.ObjectId(datasetId);
    }

    const test = await Test.findById(resolvedTestId);
    if (!test || !test.isActive) {
      return sendError(res, 'آزمون یافت نشد یا غیرفعال است', 404);
    }

    // ── Verify test code if required ──────────────────────
    if (test.testCode) {
      if (!testCode) {
        return sendError(
          res,
          'این آزمون نیاز به کد ورود دارد. لطفاً کد آزمون را وارد کنید.',
          403
        );
      }
      const normalizedProvided = String(testCode).trim().toUpperCase();
      const normalizedRequired = String(test.testCode).trim().toUpperCase();
      if (normalizedProvided !== normalizedRequired) {
        return sendError(res, 'کد آزمون اشتباه است', 403);
      }
    }

    // ── Verify access ─────────────────────────────────────
    const accessCheck = await verifyParticipantAccess(participantId, resolvedTestId, test);
    if (!accessCheck.allowed) {
      return sendError(res, accessCheck.reason, 403);
    }

    const participant = accessCheck.participant;

    // ── Resolve datasetId ─────────────────────────────────
    if (!resolvedDatasetId && Array.isArray(test.participants)) {
      const ep = test.participants.find(
        (p) =>
          p.phoneNumber  === participant.phoneNumber &&
          p.nationalCode === participant.nationalCode
      );
      if (ep?.datasetId) resolvedDatasetId = ep.datasetId;
    }
    if (!resolvedDatasetId && test.datasetId) {
      resolvedDatasetId = test.datasetId;
    }

    // ── Timing checks ─────────────────────────────────────
    const now         = serverNow();
    const actualStart = getActualStartTime(test);
    const globalEnd   = getGlobalEndTime(test);

    if (now < actualStart) {
      return sendError(
        res,
        `آزمون هنوز شروع نشده است. زمان شروع: ${actualStart.toISOString()}`,
        403
      );
    }
    if (now > globalEnd) {
      return sendError(res, 'زمان آزمون به پایان رسیده است', 403);
    }

    // ── CRITICAL FIX: Always look up the existing session first ──
    const existingSession = await ExamSession.findOne({
      testId:        resolvedTestId,
      participantId,
    });

    const currentIp        = getIp(req);
    const currentUserAgent = req.get('User-Agent') || '';

    // ════════════════════════════════════════════════════
    // CASE 1: Existing session found — ALWAYS reuse it
    // This handles the "second browser" scenario correctly
    // ════════════════════════════════════════════════════
    if (existingSession) {
      if (existingSession.isSubmitted && !existingSession.allowResume) {
        return sendError(res, 'شما قبلاً در این آزمون شرکت کرده‌اید', 403);
      }

      if (!existingSession.allowResume) {
        const completedResult = await TestResult.findOne({
          testId:      resolvedTestId,
          participantId,
          isCompleted: true,
        }).select('_id').lean();

        if (completedResult) {
          return sendError(res, 'شما قبلاً در این آزمون شرکت کرده‌اید', 403);
        }
      }

      // Update datasetId if not set
      if (resolvedDatasetId && !existingSession.datasetId) {
        existingSession.datasetId = resolvedDatasetId;
      }

      // ✅ Recalculate endTime from current test.duration
      const endTime = recalcEndTime(existingSession.startTime, test);

      const eventType = existingSession.isActive ? 'reconnect' : 'resume';

      existingSession.isActive     = true;
      existingSession.lastActivity = now;
      existingSession.ipAddress    = currentIp;
      existingSession.userAgent    = currentUserAgent;
      existingSession.endTime      = endTime;

      existingSession.entryLog.push({
        enteredAt: now,
        ipAddress: currentIp,
        userAgent: currentUserAgent,
        event:     eventType,
      });
      existingSession.reconnectCount = (existingSession.reconnectCount || 0) + 1;

      const wasAdminResumed = existingSession.allowResume;
      if (existingSession.allowResume) {
        existingSession.allowResume = false;
        // Reset isSubmitted to allow re-submission
        existingSession.isSubmitted = false;
      }

      await existingSession.save();

      const freshSession = await ExamSession.findById(existingSession._id).lean();

      return sendSuccess(res, {
        sessionToken:    freshSession.sessionToken,
        startTime:       freshSession.startTime instanceof Date
          ? freshSession.startTime.toISOString()
          : new Date(freshSession.startTime).toISOString(),
        endTime:         endTime.toISOString(),
        duration:        test.duration,
        datasetId:       freshSession.datasetId ? String(freshSession.datasetId) : null,
        delayMinutes:    test.delayMinutes || 0,
        actualStartTime: actualStart.toISOString(),
        serverTime:      now.toISOString(),
        resumed:         true,
        adminResumed:    wasAdminResumed,
        answers:            mapToObject(freshSession.answers),
        descriptiveAnswers: mapToObject(freshSession.descriptiveAnswers),
        numericalAnswers:  mapToObject(freshSession.numericalAnswers),
        flaggedQuestions:   freshSession.flaggedQuestions || [],
        answersSnapshot:    freshSession.answersSnapshot  || {},
      });
    }

    // ════════════════════════════════════════════════════
    // CASE 2: No existing session — create new one
    // Only reached on first-ever start for this participant+test
    // ════════════════════════════════════════════════════
    const sessionToken         = crypto.randomBytes(32).toString('hex');
    const participantStartTime = now;
    const participantEndTime   = calcParticipantEndTime(participantStartTime, test);

    let newSession;
    try {
      newSession = await ExamSession.create({
        testId:          resolvedTestId,
        participantId,
        datasetId:       resolvedDatasetId || null,
        sessionToken,
        startTime:       participantStartTime,
        endTime:         participantEndTime,
        lastActivity:    now,
        ipAddress:       currentIp,
        userAgent:       currentUserAgent,
        answersSnapshot: { answers: {}, descriptiveAnswers: {}, numericalAnswers: {} },
        entryLog: [{
          enteredAt: now,
          ipAddress: currentIp,
          userAgent: currentUserAgent,
          event:     'start',
        }],
      });
    } catch (createErr) {

      if (createErr.code === 11000) {
        const racedSession = await ExamSession.findOne({
          testId:        resolvedTestId,
          participantId,
        });

        if (racedSession) {
          const endTime = recalcEndTime(racedSession.startTime, test);

          racedSession.isActive     = true;
          racedSession.lastActivity = now;
          racedSession.ipAddress    = currentIp;
          racedSession.userAgent    = currentUserAgent;
          racedSession.endTime      = endTime;
          racedSession.entryLog.push({
            enteredAt: now,
            ipAddress: currentIp,
            userAgent: currentUserAgent,
            event:     'reconnect',
          });
          racedSession.reconnectCount = (racedSession.reconnectCount || 0) + 1;
          await racedSession.save();

          const freshRaced = await ExamSession.findById(racedSession._id).lean();

          return sendSuccess(res, {
            sessionToken:       freshRaced.sessionToken,
            startTime:          new Date(freshRaced.startTime).toISOString(),
            endTime:            endTime.toISOString(),
            duration:           test.duration,
            datasetId:          freshRaced.datasetId ? String(freshRaced.datasetId) : null,
            delayMinutes:       test.delayMinutes || 0,
            actualStartTime:    actualStart.toISOString(),
            serverTime:         now.toISOString(),
            resumed:            true,
            adminResumed:       false,
            answers:            mapToObject(freshRaced.answers),
            descriptiveAnswers: mapToObject(freshRaced.descriptiveAnswers),
            numericalAnswers:  mapToObject(freshRaced.numericalAnswers),
            flaggedQuestions:   freshRaced.flaggedQuestions || [],
            answersSnapshot:    freshRaced.answersSnapshot  || {},
          });
        }
      }
      throw createErr;
    }

    await ensureParticipationRecord(
      resolvedTestId,
      participantId,
      participant,
      test,
      participantStartTime
    );

    return sendSuccess(res, {
      sessionToken:       newSession.sessionToken,
      startTime:          newSession.startTime.toISOString(),
      endTime:            newSession.endTime.toISOString(),
      duration:           test.duration,
      datasetId:          newSession.datasetId ? String(newSession.datasetId) : null,
      delayMinutes:       test.delayMinutes || 0,
      actualStartTime:    actualStart.toISOString(),
      serverTime:         now.toISOString(),
      resumed:            false,
      adminResumed:       false,
      answers:            {},
      descriptiveAnswers: {},
      numericalAnswers:  {},
      flaggedQuestions:   [],
      answersSnapshot:    {},
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/exam-sessions/validate
// ════════════════════════════════════════════════════════
router.post('/validate', authMiddleware, async (req, res, next) => {
  try {
    const { sessionToken } = req.body;
    const participantId    = req.user.id;
    const now              = serverNow();

    if (!sessionToken) {
      return sendSuccess(res, { valid: false, reason: 'no_session', serverTime: now.toISOString() });
    }

    const session = await ExamSession.findOne({
      sessionToken,
      participantId,
      isActive: true,
    });

    if (!session) {
      return sendSuccess(res, { valid: false, reason: 'invalid_session', serverTime: now.toISOString() });
    }

    const test = await Test.findById(session.testId);
    if (!test) {
      return sendSuccess(res, { valid: false, reason: 'test_not_found', serverTime: now.toISOString() });
    }

    // ✅ Always recalculate from current test.duration
    const endTime = recalcEndTime(session.startTime, test);

    if (now > endTime) {
      session.isActive = false;
      await session.save();
      await _finalizeTimedOutSession(session, test, participantId);
      return sendSuccess(res, { valid: false, reason: 'time_expired', serverTime: now.toISOString() });
    }

    // ✅ Update endTime if changed, log reconnect
    session.endTime      = endTime;
    session.lastActivity = now;
    session.ipAddress    = getIp(req);
    session.userAgent    = req.get('User-Agent') || '';
    session.entryLog.push({
      enteredAt: now,
      ipAddress: getIp(req),
      userAgent: req.get('User-Agent') || '',
      event:     'reconnect',
    });
    session.reconnectCount = (session.reconnectCount || 0) + 1;
    await session.save();

    const freshSession = await ExamSession.findById(session._id).lean();

    return sendSuccess(res, {
      valid:      true,
      serverTime: now.toISOString(),
      session: {
        sessionToken:       freshSession.sessionToken,
        datasetId:          freshSession.datasetId ? String(freshSession.datasetId) : null,
        answers:            mapToObject(freshSession.answers),
        descriptiveAnswers: mapToObject(freshSession.descriptiveAnswers),
        numericalAnswers:  mapToObject(freshSession.numericalAnswers),
        answersSnapshot:    freshSession.answersSnapshot || {},
        flaggedQuestions:   freshSession.flaggedQuestions || [],
        startTime:          new Date(freshSession.startTime).toISOString(),
        endTime:            endTime.toISOString(),
        duration:           test.duration,
        delayMinutes:       test.delayMinutes || 0,
        actualStartTime:    getActualStartTime(test).toISOString(),
      },
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/exam-sessions/status/:sessionToken
// ════════════════════════════════════════════════════════
router.get('/status/:sessionToken', authMiddleware, async (req, res, next) => {
  try {
    const { sessionToken } = req.params;
    const participantId    = req.user.id;
    const now              = serverNow();

    const session = await ExamSession.findOne({
      sessionToken,
      participantId,
    }).select('_id testId startTime endTime isActive isSubmitted allowResume');

    if (!session) {
      return sendError(res, 'جلسه یافت نشد', 404);
    }

    const test = await Test.findById(session.testId)
      .select('duration delayMinutes startTime');

    if (!test) {
      return sendError(res, 'آزمون یافت نشد', 404);
    }

    const recalculatedEndTime = recalcEndTime(session.startTime, test);

    const storedEndMs = session.endTime
      ? new Date(session.endTime).getTime()
      : 0;

    if (Math.abs(recalculatedEndTime.getTime() - storedEndMs) > 1000) {
      await ExamSession.findByIdAndUpdate(session._id, {
        $set: { endTime: recalculatedEndTime },
      });
    }

    const remainingMs      = recalculatedEndTime.getTime() - now.getTime();
    const remainingSeconds = Math.max(0, Math.floor(remainingMs / 1000));
    const expired          = now > recalculatedEndTime;

    if (expired && session.isActive) {
      await ExamSession.findByIdAndUpdate(session._id, {
        $set: { isActive: false },
      });
    }

    return sendSuccess(res, {
      serverTime:      now.toISOString(),
      startTime:       session.startTime.toISOString(),
      endTime:         recalculatedEndTime.toISOString(),
      duration:        test.duration,
      remainingSeconds,
      expired,
      isActive:        !expired && session.isActive,
      isSubmitted:     session.isSubmitted,
      allowResume:     session.allowResume,
      globalEndTime:   getGlobalEndTime(test).toISOString(),
      actualStartTime: getActualStartTime(test).toISOString(),
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/exam-sessions/save-answer
// ✅ Atomic per-question save — no isActive requirement
// ════════════════════════════════════════════════════════
router.put('/save-answer', authMiddleware, async (req, res, next) => {
  try {
    const { sessionToken, questionId, questionType, value } = req.body;
    const participantId = req.user.id;

    if (!sessionToken || !questionId) {
      return sendError(res, 'sessionToken و questionId الزامی هستند', 400);
    }

    const session = await ExamSession.findOne({
      sessionToken,
      participantId,
    }).select('_id testId endTime startTime isSubmitted');

    if (!session) {
      return sendError(res, 'جلسه یافت نشد', 404);
    }

    if (session.isSubmitted) {
      return sendSuccess(res, { message: 'پاسخ ذخیره شد' });
    }

    const now  = serverNow();
    const test = await Test.findById(session.testId)
      .select('startTime duration delayMinutes');

    if (test) {
      const endTime = recalcEndTime(session.startTime, test);
      if (now > endTime) {
        return sendSuccess(res, { message: 'زمان آزمون به پایان رسیده است' });
      }
    } else {
      const endTime = session.endTime ? new Date(session.endTime) : null;
      if (endTime && now > endTime) {
        return sendSuccess(res, { message: 'زمان آزمون به پایان رسیده است' });
      }
    }

    await atomicSaveAnswer(session._id, questionId, questionType, value);

    return sendSuccess(res, { message: 'پاسخ ذخیره شد' });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/exam-sessions/save-progress
// ✅ Bulk save — no isActive requirement
// ════════════════════════════════════════════════════════
router.put('/save-progress', authMiddleware, async (req, res, next) => {
  try {
    const {
      sessionToken,
      answers,
      descriptiveAnswers,
      numericalAnswers,
      flaggedQuestions,
    } = req.body;
    const participantId = req.user.id;

    if (!sessionToken) {
      return sendError(res, 'sessionToken الزامی است', 400);
    }

    const session = await ExamSession.findOne({
      sessionToken,
      participantId,
    });

    if (!session) {
      return sendSuccess(res, { message: 'پیشرفت ذخیره شد' });
    }

    if (session.isSubmitted) {
      return sendSuccess(res, { message: 'پیشرفت ذخیره شد' });
    }

    const now  = serverNow();
    const test = await Test.findById(session.testId)
      .select('startTime duration delayMinutes');

    if (test) {
      const endTime = recalcEndTime(session.startTime, test);
      if (now > endTime) {
        if (session.isActive) {
          session.isActive = false;
          await session.save();
          await _finalizeTimedOutSession(session, test, participantId);
        }
        return sendSuccess(res, { message: 'زمان آزمون به پایان رسیده است' });
      }
    } else {
      const endTime = session.endTime ? new Date(session.endTime) : null;
      if (endTime && now > endTime) {
        return sendSuccess(res, { message: 'زمان آزمون به پایان رسیده است' });
      }
    }

    if (answers && Object.keys(answers).length > 0) {
      session.answers = mergeAnswerMaps(session.answers, answers);
    }
    if (descriptiveAnswers && Object.keys(descriptiveAnswers).length > 0) {
      session.descriptiveAnswers = mergeAnswerMaps(session.descriptiveAnswers, descriptiveAnswers);
    }
    if (numericalAnswers && Object.keys(numericalAnswers).length > 0) {
      session.numericalAnswers = mergeAnswerMaps(session.numericalAnswers, numericalAnswers);
    }

    if (Array.isArray(flaggedQuestions)) {
      session.flaggedQuestions = flaggedQuestions.map(String).filter(Boolean);
    }

    session.lastActivity    = now;
    session.answersSnapshot = buildAnswerSnapshot(
      session.answers,
      session.descriptiveAnswers,
      session.numericalAnswers
    );

    await session.save();
    return sendSuccess(res, { message: 'پیشرفت ذخیره شد' });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/exam-sessions/submit
// ════════════════════════════════════════════════════════
router.post('/submit', authMiddleware, async (req, res, next) => {
  try {
    const {
      sessionToken,
      answers:           finalAnswers,
      descriptiveAnswers: finalDescriptive,
      numericalAnswers:  finalNumerical,
      datasetId:          clientDatasetId,
    } = req.body;

    const participantId = req.user.id;

    if (!sessionToken) {
      return sendError(res, 'sessionToken الزامی است', 400);
    }

    const session = await ExamSession.findOne({
      sessionToken,
      participantId,
    });

    if (!session) {
      return sendError(res, 'جلسه یافت نشد', 404);
    }

    if (session.isSubmitted) {
      return sendError(res, 'این آزمون قبلاً ثبت شده است', 409);
    }

    const { testId } = session;

    const [test, participant] = await Promise.all([
      Test.findById(testId),
      Participant.findById(participantId).catch(() => null),
    ]);

    if (!test) {
      return sendError(res, 'آزمون یافت نشد', 404);
    }

    const existingResult = await TestResult.findOne({ testId, participantId });

    const alreadyFinallySubmitted =
      existingResult?.isCompleted &&
      existingResult?.participationStatus === 'completed' &&
      !session.allowResume;

    if (alreadyFinallySubmitted) {
      return sendError(res, 'قبلاً شرکت کرده‌اید', 403);
    }

    const resolvedDatasetId =
      (session.datasetId ? String(session.datasetId) : null) ||
      (clientDatasetId && mongoose.Types.ObjectId.isValid(clientDatasetId)
        ? clientDatasetId
        : null) ||
      (test.datasetId ? String(test.datasetId) : null);

    const mergedAnswers     = mergeAnswerMaps(session.answers,            finalAnswers);
    const mergedDescriptive = mergeAnswerMaps(session.descriptiveAnswers, finalDescriptive);
    const mergedNumerical  = mergeAnswerMaps(session.numericalAnswers,  finalNumerical);

    const rawAnswers = buildAnswerArray(
      test,
      mergedAnswers,
      mergedDescriptive,
      mergedNumerical
    );

    const gradeResult = await gradeAnswers(test, rawAnswers, resolvedDatasetId);

    const endTime  = serverNow();
    const duration = Math.floor(
      (endTime.getTime() - new Date(session.startTime).getTime()) / 1000
    );

    const participantInfo = {
      fullName:     participant?.fullName     ?? '',
      phoneNumber:  participant?.phoneNumber  ?? '',
      nationalCode: participant?.nationalCode ?? '',
    };

    const resultPayload = {
      datasetId: resolvedDatasetId
        ? new mongoose.Types.ObjectId(resolvedDatasetId)
        : null,
      participantInfo,
      answers:             gradeResult.gradedAnswers,
      totalQuestions:      test.questions?.length ?? 0,
      correctAnswers:      gradeResult.correctAnswers ?? 0,
      score:               gradeResult.totalScore     ?? 0,
      maxScore:            gradeResult.maxScore        ?? 0,
      percentage:          gradeResult.percentage      ?? 0,
      startTime:           session.startTime,
      endTime,
      duration,
      isCompleted:         true,
      isFullyGraded:       false,
      participationStatus: 'completed',
    };

    if (existingResult) {
      Object.assign(existingResult, resultPayload);
      await existingResult.save();
    } else {
      await TestResult.create({ testId, participantId, ...resultPayload });
    }

    session.isActive    = false;
    session.isSubmitted = true;
    session.submittedAt = endTime;
    session.allowResume = false;
    await session.save();

    return sendSuccess(res, { message: 'آزمون ثبت شد' });

  } catch (error) {
    next(error);
  }
});
// ════════════════════════════════════════════════════════
// GET /api/exam-sessions/entry-log/:testId
// ════════════════════════════════════════════════════════
router.get('/entry-log/:testId', authMiddleware, async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return sendError(res, 'فقط مدیران دسترسی دارند', 403);
    }

    const { testId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return sendError(res, 'شناسه آزمون نامعتبر است', 400);
    }

    const sessions = await ExamSession.find({ testId })
      .select('participantId startTime endTime lastActivity isActive isSubmitted entryLog reconnectCount answersSnapshot')
      .populate('participantId', 'fullName phoneNumber nationalCode')
      .lean();

    const result = sessions.map((s) => ({
      participantId:  s.participantId?._id,
      fullName:       s.participantId?.fullName     || '',
      phoneNumber:    s.participantId?.phoneNumber  || '',
      nationalCode:   s.participantId?.nationalCode || '',
      startTime:      s.startTime,
      endTime:        s.endTime,
      lastActivity:   s.lastActivity,
      isActive:       s.isActive,
      isSubmitted:    s.isSubmitted,
      reconnectCount: s.reconnectCount || 0,
      entryLog:       s.entryLog || [],
      savedAnswerCount:
        Object.keys(s.answersSnapshot?.answers            || {}).length +
        Object.keys(s.answersSnapshot?.descriptiveAnswers || {}).length +
        Object.keys(s.answersSnapshot?.numericalAnswers  || {}).length,
    }));

    return sendSuccess(res, { total: result.length, sessions: result });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
