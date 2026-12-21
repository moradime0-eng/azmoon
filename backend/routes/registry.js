'use strict';

const express  = require('express');
const jwt      = require('jsonwebtoken');
const mongoose = require('mongoose');
const router   = express.Router();

const Test             = require('../models/Test');
const TestGroup        = require('../models/TestGroup');
const Participant      = require('../models/Participant');
const RegisteredUser   = require('../models/RegisteredUser');
const ExamRegistration = require('../models/ExamRegistration');
const { getSecret }    = require('../utils/dockerSecrets');

const {
  serverNow,
  getActualStartTime,
  getGlobalEndTime,
  getExamStatus,
  hasExamStarted,
  hasExamFinished,
  getRemainingCapacity,
  isRegistrationOpen,
  computeCanRegister,
} = require('../utils/timeHelpers');

// ────────────────────────────────────────────
// Cache prevention
// ────────────────────────────────────────────
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma',        'no-cache');
  res.set('Expires',       '0');
  next();
});

// ────────────────────────────────────────────
// JWT helper
// ────────────────────────────────────────────
function getJwtSecret() {
  const secret = getSecret('JWT_SECRET');
  if (!secret) throw new Error('JWT_SECRET تنظیم نشده است');
  return secret;
}

// ────────────────────────────────────────────
// Auth middleware (registry users only)
// ────────────────────────────────────────────
function registryAuthMiddleware(req, res, next) {
  try {
    const authHeader = req.header('Authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'توکن احراز هویت یافت نشد' });
    }

    const token   = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, getJwtSecret());

    if (decoded.role !== 'registry_user') {
      return res.status(403).json({ success: false, message: 'دسترسی غیرمجاز' });
    }

    req.registryUser = decoded;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'توکن منقضی شده است' });
    }
    return res.status(401).json({ success: false, message: 'توکن نامعتبر است' });
  }
}

// ────────────────────────────────────────────
// Fields selected when querying tests
// ────────────────────────────────────────────
const TEST_SELECT =
  'title description publicDescription organization startTime testDate duration category ' +
  'maxCapacity currentEnrolled registrationStartDate registrationEndDate ' +
  'allowSelfRegistration isPublic testGroupId delayMinutes testCode';

// ────────────────────────────────────────────
// Format a test for API responses
// All time fields computed server-side
// ────────────────────────────────────────────
function formatTestForResponse(test, isRegistered, now, groupInfo = null) {
  const remainingCapacity = getRemainingCapacity(test);
  const isFull            = remainingCapacity !== null && remainingCapacity <= 0;
  const actualStartTime   = getActualStartTime(test);
  const actualEndTime     = getGlobalEndTime(test);

  return {
    _id:                   test._id,
    title:                 test.title,
    testCode:              test.testCode              ?? null,
    description:           test.description,
    publicDescription:     test.publicDescription     ?? null,
    organization:          test.organization,
    startTime:             test.startTime,
    actualStartTime,
    actualEndTime,
    delayMinutes:          test.delayMinutes          || 0,
    testDate:              test.testDate,
    duration:              test.duration,
    category:              test.category,
    maxCapacity:           test.maxCapacity            ?? null,
    remainingCapacity,
    registrationStartDate: test.registrationStartDate ?? null,
    registrationEndDate:   test.registrationEndDate   ?? null,
    allowSelfRegistration: !!test.allowSelfRegistration,
    isFull,
    isRegistered,
    examStatus:            getExamStatus(test, now),
    canRegister:           computeCanRegister(test, isRegistered, now),
    testGroupId:           test.testGroupId            ?? null,
    testGroup:             groupInfo,
  };
}

// ────────────────────────────────────────────
// Sync a RegisteredUser into the Participant
// collection and the Test's participants array.
// ────────────────────────────────────────────
async function syncUserToMainSystem(registeredUser, testId, session = null) {
  const options = session ? { session } : {};

  const participant = await Participant.findOneAndUpdate(
    {
      phoneNumber:  registeredUser.phoneNumber,
      nationalCode: registeredUser.nationalCode,
    },
    {
      $set: {
        fullName:     registeredUser.fullName,
        phoneNumber:  registeredUser.phoneNumber,
        nationalCode: registeredUser.nationalCode,
        isActive:     true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, ...options }
  );

  await RegisteredUser.findByIdAndUpdate(
    registeredUser._id,
    { participantId: participant._id },
    options
  );

  // Add to test's participants array only if not already present
  const alreadyInTest = await Test.findOne(
    {
      _id: testId,
      participants: {
        $elemMatch: {
          phoneNumber:  registeredUser.phoneNumber,
          nationalCode: registeredUser.nationalCode,
        },
      },
    },
    { _id: 1 },
    options
  );

  if (!alreadyInTest) {
    await Test.findByIdAndUpdate(
      testId,
      {
        $push: {
          participants: {
            fullName:     registeredUser.fullName,
            phoneNumber:  registeredUser.phoneNumber,
            nationalCode: registeredUser.nationalCode,
          },
        },
      },
      options
    );
  }

  return participant;
}

// ════════════════════════════════════════════
// GET /api/registry/tests/available
// Must be defined BEFORE /tests/:id
// ════════════════════════════════════════════
router.get('/tests/available', registryAuthMiddleware, async (req, res, next) => {
  try {
    const userId = req.registryUser.id;
    const now    = serverNow();

    const query = { isPublic: true, isActive: true };

    if (req.query.category && req.query.category !== 'all') {
      query.category = req.query.category;
    }
    if (req.query.testGroupId && mongoose.Types.ObjectId.isValid(req.query.testGroupId)) {
      query.testGroupId = req.query.testGroupId;
    }
    if (req.query.search) {
      query.$or = [
        { title:        { $regex: req.query.search, $options: 'i' } },
        { description:  { $regex: req.query.search, $options: 'i' } },
        { organization: { $regex: req.query.search, $options: 'i' } },
      ];
    }

    const [tests, userRegistrations, testGroups] = await Promise.all([
      Test.find(query).select(TEST_SELECT).sort({ startTime: 1 }).lean(),
      ExamRegistration.find({ userId, status: 'confirmed' }).select('testId testGroupId').lean(),
      TestGroup.find({ isActive: true }).select('name organization exclusiveRegistration').lean(),
    ]);

    const registeredTestIds  = new Set(userRegistrations.map((r) => String(r.testId)));
    const registeredGroupIds = new Set(
      userRegistrations.filter((r) => r.testGroupId).map((r) => String(r.testGroupId))
    );

    const groupMap = {};
    testGroups.forEach((g) => { groupMap[String(g._id)] = g; });

    const testsWithInfo = tests
      .filter((test) => !hasExamFinished(test, now))
      .map((test) => {
        const isRegistered = registeredTestIds.has(String(test._id));

        let groupInfo             = null;
        let blockedByGroup        = false;
        let blockedGroupTestTitle = null;

        if (test.testGroupId) {
          const group = groupMap[String(test.testGroupId)];
          if (group) {
            groupInfo = { _id: group._id, name: group.name, organization: group.organization };

            if (group.exclusiveRegistration && !isRegistered) {
              const alreadyInGroup = registeredGroupIds.has(String(test.testGroupId));
              if (alreadyInGroup) {
                blockedByGroup = true;
                const groupReg = userRegistrations.find(
                  (r) => r.testGroupId && String(r.testGroupId) === String(test.testGroupId)
                );
                blockedGroupTestTitle = groupReg ? '(آزمون دیگری در این گروه)' : null;
              }
            }
          }
        }

        const formatted = formatTestForResponse(test, isRegistered, now, groupInfo);

        if (blockedByGroup) {
          formatted.canRegister           = false;
          formatted.blockedByGroup        = true;
          formatted.blockedGroupTestTitle = blockedGroupTestTitle;
        }

        return formatted;
      });

    return res.json({ success: true, tests: testsWithInfo, total: testsWithInfo.length });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════
// GET /api/registry/tests/calendar
// Must be defined BEFORE /tests/:id
// ════════════════════════════════════════════
router.get('/tests/calendar', registryAuthMiddleware, async (req, res, next) => {
  try {
    const userId = req.registryUser.id;
    const now    = serverNow();

    const [tests, userRegistrations] = await Promise.all([
      Test.find({ isPublic: true, isActive: true })
        .select(TEST_SELECT)
        .sort({ startTime: 1 })
        .lean(),
      ExamRegistration.find({ userId, status: 'confirmed' }).select('testId testGroupId').lean(),
    ]);

    const registeredTestIds  = new Set(userRegistrations.map((r) => String(r.testId)));
    const registeredGroupIds = new Set(
      userRegistrations.filter((r) => r.testGroupId).map((r) => String(r.testGroupId))
    );

    const calendar = {};

    tests
      .filter((test) => !hasExamFinished(test, now))
      .forEach((test) => {
        const dateKey = test.testDate ||
          (test.startTime
            ? new Date(test.startTime).toISOString().split('T')[0]
            : 'unknown');

        if (!calendar[dateKey]) calendar[dateKey] = [];

        const isRegistered   = registeredTestIds.has(String(test._id));
        let   blockedByGroup = false;

        if (test.testGroupId && !isRegistered) {
          blockedByGroup = registeredGroupIds.has(String(test.testGroupId));
        }

        const formatted = formatTestForResponse(test, isRegistered, now);
        if (blockedByGroup) {
          formatted.canRegister    = false;
          formatted.blockedByGroup = true;
        }

        calendar[dateKey].push(formatted);
      });

    return res.json({ success: true, calendar });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════
// GET /api/registry/tests/:id
// ════════════════════════════════════════════
router.get('/tests/:id', registryAuthMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.registryUser.id;
    const now    = serverNow();

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const [test, registration, userRegistrations] = await Promise.all([
      Test.findOne({ _id: id, isPublic: true, isActive: true }).select(TEST_SELECT).lean(),
      ExamRegistration.findOne({ userId, testId: id, status: 'confirmed' }).lean(),
      ExamRegistration.find({ userId, status: 'confirmed' }).select('testId testGroupId').lean(),
    ]);

    if (!test) {
      return res.status(404).json({ success: false, message: 'آزمون یافت نشد' });
    }

    const isRegistered = !!registration;

    let groupInfo      = null;
    let blockedByGroup = false;

    if (test.testGroupId) {
      const group = await TestGroup.findById(test.testGroupId)
        .select('name organization exclusiveRegistration')
        .lean();

      if (group) {
        groupInfo = {
          _id:                   group._id,
          name:                  group.name,
          organization:          group.organization,
          exclusiveRegistration: group.exclusiveRegistration,
        };

        if (group.exclusiveRegistration && !isRegistered) {
          const registeredGroupIds = new Set(
            userRegistrations
              .filter((r) => r.testGroupId)
              .map((r) => String(r.testGroupId))
          );
          blockedByGroup = registeredGroupIds.has(String(test.testGroupId));
        }
      }
    }

    const formatted = formatTestForResponse(test, isRegistered, now, groupInfo);
    if (blockedByGroup) {
      formatted.canRegister    = false;
      formatted.blockedByGroup = true;
    }

    return res.json({ success: true, test: formatted });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════
// POST /api/registry/tests/:id/register
// ════════════════════════════════════════════
router.post('/tests/:id/register', registryAuthMiddleware, async (req, res, next) => {
  const mongoSession = await mongoose.startSession();
  mongoSession.startTransaction();

  try {
    const { id: testId } = req.params;
    const userId         = req.registryUser.id;
    const now            = serverNow(); // server-side timestamp

    if (!mongoose.Types.ObjectId.isValid(testId)) {
      await mongoSession.abortTransaction();
      return res.status(400).json({ success: false, message: 'شناسه آزمون نامعتبر است' });
    }

    const registeredUser = await RegisteredUser.findById(userId).session(mongoSession);
    if (!registeredUser || !registeredUser.isActive) {
      await mongoSession.abortTransaction();
      return res.status(401).json({ success: false, message: 'کاربر یافت نشد یا غیرفعال است' });
    }

    const existingRegistration = await ExamRegistration.findOne({ userId, testId })
      .session(mongoSession);

    if (existingRegistration?.status === 'confirmed') {
      await mongoSession.abortTransaction();
      return res.status(409).json({
        success: false,
        message: 'شما قبلاً در این آزمون ثبت‌نام کرده‌اید',
      });
    }

    // Verify test is self-registerable
    const testForCheck = await Test.findOne({
      _id:                   testId,
      isPublic:              true,
      allowSelfRegistration: true,
      isActive:              true,
    })
      .select('testGroupId startTime duration title testCode')
      .session(mongoSession);

    if (!testForCheck) {
      await mongoSession.abortTransaction();
      return res.status(400).json({
        success: false,
        message: 'آزمون یافت نشد یا ثبت‌نام در آن مجاز نیست',
      });
    }

    // Exclusive group check
    if (testForCheck.testGroupId) {
      const testGroup = await TestGroup.findById(testForCheck.testGroupId)
        .select('name exclusiveRegistration')
        .session(mongoSession);

      if (testGroup?.exclusiveRegistration) {
        const groupConflict = await ExamRegistration.findOne({
          userId,
          testGroupId: testForCheck.testGroupId,
          status:      'confirmed',
          testId:      { $ne: testId },
        }).session(mongoSession);

        if (groupConflict) {
          await mongoSession.abortTransaction();
          return res.status(409).json({
            success: false,
            message: `شما قبلاً در یک آزمون از گروه "${testGroup.name}" ثبت‌نام کرده‌اید. ابتدا آن ثبت‌نام را لغو کنید.`,
          });
        }
      }
    }

    // Atomic capacity check + increment
    const test = await Test.findOneAndUpdate(
      {
        _id:                   testId,
        isPublic:              true,
        allowSelfRegistration: true,
        isActive:              true,
        startTime:             { $gt: now },
        $and: [
          {
            $or: [
              { registrationStartDate: null },
              { registrationStartDate: { $exists: false } },
              { registrationStartDate: { $lte: now } },
            ],
          },
          {
            $or: [
              { registrationEndDate: null },
              { registrationEndDate: { $exists: false } },
              { registrationEndDate: { $gte: now } },
            ],
          },
          {
            $or: [
              { maxCapacity: null },
              { maxCapacity: { $exists: false } },
              {
                $expr: {
                  $lt: [{ $ifNull: ['$currentEnrolled', 0] }, '$maxCapacity'],
                },
              },
            ],
          },
        ],
      },
      { $inc: { currentEnrolled: 1 } },
      { session: mongoSession, new: true }
    );

    if (!test) {
      await mongoSession.abortTransaction();
      return res.status(400).json({
        success: false,
        message: 'آزمون یافت نشد، ثبت‌نام بسته است، ظرفیت تکمیل شده یا آزمون شروع شده است',
      });
    }

    // Time-conflict check with other confirmed registrations
    const otherRegistrations = await ExamRegistration.find({
      userId,
      testId: { $ne: testId },
      status: 'confirmed',
    })
      .populate('testId', 'startTime duration title')
      .session(mongoSession);

    const newStart = new Date(test.startTime).getTime();
    const newEnd   = newStart + Number(test.duration || 0) * 60_000;

    for (const reg of otherRegistrations) {
      const existing = reg.testId;
      if (!existing?.startTime) continue;

      const existStart = new Date(existing.startTime).getTime();
      const existEnd   = existStart + Number(existing.duration || 0) * 60_000;

      if (newStart < existEnd && newEnd > existStart) {
        // Roll back capacity increment
        await Test.findByIdAndUpdate(
          testId,
          [
            {
              $set: {
                currentEnrolled: {
                  $max: [0, { $subtract: [{ $ifNull: ['$currentEnrolled', 0] }, 1] }],
                },
              },
            },
          ],
          { session: mongoSession }
        );

        await mongoSession.abortTransaction();
        return res.status(409).json({
          success: false,
          message: `این آزمون با آزمون "${existing.title}" تداخل زمانی دارد`,
        });
      }
    }

    // Sync to main participant system
    const participant = await syncUserToMainSystem(registeredUser, testId, mongoSession);

    let registration;

    if (existingRegistration?.status === 'cancelled') {
      // Reactivate cancelled registration — answers are intentionally preserved
      existingRegistration.status             = 'confirmed';
      existingRegistration.source             = 'self_registered';
      existingRegistration.participantId      = participant._id;
      existingRegistration.testGroupId        = test.testGroupId || null;
      existingRegistration.cancellationReason = '';
      existingRegistration.cancellationDate   = null;
      // didParticipate, examStartedAt, examSubmittedAt, answers — NOT cleared
      await existingRegistration.save({ session: mongoSession });
      registration = existingRegistration;
    } else {
      [registration] = await ExamRegistration.create(
        [
          {
            userId,
            testId,
            participantId:  participant._id,
            testGroupId:    test.testGroupId || null,
            status:         'confirmed',
            source:         'self_registered',
            didParticipate: false,
            answers:        null,
          },
        ],
        { session: mongoSession }
      );
    }

    await mongoSession.commitTransaction();

    return res.status(201).json({
      success:      true,
      message:      'ثبت‌نام در آزمون با موفقیت انجام شد',
      registration: {
        _id:             registration._id,
        testTitle:       test.title,
        testCode:        test.testCode        ?? null,
        testDate:        test.testDate,
        startTime:       test.startTime,
        actualStartTime: getActualStartTime(test),
        actualEndTime:   getGlobalEndTime(test),
        delayMinutes:    test.delayMinutes    || 0,
        duration:        test.duration,
        status:          registration.status,
        testGroupId:     test.testGroupId     || null,
      },
    });
  } catch (error) {
    await mongoSession.abortTransaction();

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'شما قبلاً در این آزمون ثبت‌نام کرده‌اید',
      });
    }

    next(error);
  } finally {
    mongoSession.endSession();
  }
});

// ════════════════════════════════════════════
// DELETE /api/registry/tests/:id/register
// ════════════════════════════════════════════
router.delete('/tests/:id/register', registryAuthMiddleware, async (req, res, next) => {
  const mongoSession = await mongoose.startSession();
  mongoSession.startTransaction();

  try {
    const { id: testId } = req.params;
    const userId         = req.registryUser.id;
    const now            = serverNow(); // server-side timestamp

    if (!mongoose.Types.ObjectId.isValid(testId)) {
      await mongoSession.abortTransaction();
      return res.status(400).json({ success: false, message: 'شناسه آزمون نامعتبر است' });
    }

    const [registration, test] = await Promise.all([
      ExamRegistration.findOne({ userId, testId, status: 'confirmed' }).session(mongoSession),
      Test.findById(testId).session(mongoSession),
    ]);

    if (!registration) {
      await mongoSession.abortTransaction();
      return res.status(404).json({ success: false, message: 'ثبت‌نامی یافت نشد' });
    }
    if (!test) {
      await mongoSession.abortTransaction();
      return res.status(404).json({ success: false, message: 'آزمون یافت نشد' });
    }

    if (now >= new Date(test.startTime)) {
      await mongoSession.abortTransaction();
      return res.status(400).json({
        success: false,
        message: 'آزمون شروع شده است و امکان لغو ثبت‌نام وجود ندارد',
      });
    }

    // Mark as cancelled — answers and participation data are intentionally retained
    registration.status             = 'cancelled';
    registration.cancellationReason = req.body?.reason || '';
    registration.cancellationDate   = now;
    // didParticipate, examStartedAt, examSubmittedAt, answers — NOT cleared
    await registration.save({ session: mongoSession });

    const registeredUser = await RegisteredUser.findById(userId).session(mongoSession);

    await Promise.all([
      // Decrement enrolment counter (floor at 0)
      Test.findByIdAndUpdate(
        testId,
        [
          {
            $set: {
              currentEnrolled: {
                $max: [0, { $subtract: [{ $ifNull: ['$currentEnrolled', 0] }, 1] }],
              },
            },
          },
        ],
        { session: mongoSession }
      ),
      // Remove from participants array only if user record exists
      registeredUser
        ? Test.findByIdAndUpdate(
            testId,
            {
              $pull: {
                participants: {
                  phoneNumber:  registeredUser.phoneNumber,
                  nationalCode: registeredUser.nationalCode,
                },
              },
            },
            { session: mongoSession }
          )
        : Promise.resolve(),
    ]);

    await mongoSession.commitTransaction();

    return res.json({ success: true, message: 'ثبت‌نام با موفقیت لغو شد' });
  } catch (error) {
    await mongoSession.abortTransaction();
    next(error);
  } finally {
    mongoSession.endSession();
  }
});

// ════════════════════════════════════════════
// GET /api/registry/my-registrations
// ════════════════════════════════════════════
router.get('/my-registrations', registryAuthMiddleware, async (req, res, next) => {
  try {
    const userId = req.registryUser.id;
    const now    = serverNow();

    const registrations = await ExamRegistration.find({ userId, status: 'confirmed' })
      .populate(
        'testId',
        'title description publicDescription startTime testDate duration ' +
        'category organization delayMinutes testGroupId testCode'
      )
      .populate('testGroupId', 'name organization')
      .sort({ createdAt: -1 })
      .lean();

    const result = registrations
      .filter((r) => r.testId)
      .map((r) => {
        const test        = r.testId;
        const actualStart = getActualStartTime(test);
        const actualEnd   = getGlobalEndTime(test);

        let examStatus = 'upcoming';
        if (now < actualStart)     examStatus = 'upcoming';
        else if (now <= actualEnd) examStatus = 'in_progress';
        else                       examStatus = 'finished';

        return {
          _id:             r._id,
          registeredAt:    r.createdAt,
          status:          r.status,
          didParticipate:  r.didParticipate,
          examStartedAt:   r.examStartedAt   ?? null,
          examSubmittedAt: r.examSubmittedAt  ?? null,
          examStatus,
          testGroup:       r.testGroupId      || null,
          test: {
            _id:               test._id,
            title:             test.title,
            testCode:          test.testCode          ?? null,
            description:       test.description,
            publicDescription: test.publicDescription ?? null,
            startTime:         test.startTime,
            actualStartTime:   actualStart,
            actualEndTime:     actualEnd,
            delayMinutes:      test.delayMinutes       || 0,
            testDate:          test.testDate,
            duration:          test.duration,
            category:          test.category,
            organization:      test.organization,
          },
        };
      });

    return res.json({ success: true, registrations: result, total: result.length });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════
// GET /api/registry/categories
// ════════════════════════════════════════════
router.get('/categories', registryAuthMiddleware, async (req, res, next) => {
  try {
    const now = serverNow();

    const categories = await Test.distinct('category', {
      isPublic:  true,
      isActive:  true,
      startTime: { $gt: now },
    });

    return res.json({
      success:    true,
      categories: categories.map((c) => String(c || '').trim()).filter(Boolean),
    });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════
// GET /api/registry/test-groups
// ════════════════════════════════════════════
router.get('/test-groups', registryAuthMiddleware, async (req, res, next) => {
  try {
    const userId = req.registryUser.id;
    const now    = serverNow();

    const [testGroups, userRegistrations] = await Promise.all([
      TestGroup.find({ isActive: true })
        .populate(
          'testIds',
          'title startTime testDate duration category maxCapacity currentEnrolled ' +
          'allowSelfRegistration registrationStartDate registrationEndDate ' +
          'isActive delayMinutes isPublic testCode'
        )
        .lean(),
      ExamRegistration.find({ userId, status: 'confirmed' }).select('testId testGroupId').lean(),
    ]);

    const registeredTestIds  = new Set(userRegistrations.map((r) => String(r.testId)));
    const registeredGroupIds = new Set(
      userRegistrations.filter((r) => r.testGroupId).map((r) => String(r.testGroupId))
    );

    const result = testGroups.map((group) => {
      const isRegisteredInGroup = registeredGroupIds.has(String(group._id));

      const tests = (group.testIds || [])
        .filter((t) => t.isPublic && t.isActive && !hasExamFinished(t, now))
        .map((t) => {
          const isRegistered      = registeredTestIds.has(String(t._id));
          const remainingCapacity = getRemainingCapacity(t);
          const isFull            = remainingCapacity !== null && remainingCapacity <= 0;
          const actualStartTime   = getActualStartTime(t);
          const actualEndTime     = getGlobalEndTime(t);

          let canRegister = computeCanRegister(t, isRegistered, now);
          if (group.exclusiveRegistration && !isRegistered && isRegisteredInGroup) {
            canRegister = false;
          }

          return {
            _id:                   t._id,
            title:                 t.title,
            testCode:              t.testCode              ?? null,
            startTime:             t.startTime,
            actualStartTime,
            actualEndTime,
            delayMinutes:          t.delayMinutes          || 0,
            testDate:              t.testDate,
            duration:              t.duration,
            category:              t.category,
            maxCapacity:           t.maxCapacity           ?? null,
            remainingCapacity,
            registrationStartDate: t.registrationStartDate ?? null,
            registrationEndDate:   t.registrationEndDate   ?? null,
            allowSelfRegistration: !!t.allowSelfRegistration,
            isFull,
            isRegistered,
            examStatus:            getExamStatus(t, now),
            canRegister,
            blockedByGroup: group.exclusiveRegistration && !isRegistered && isRegisteredInGroup,
          };
        });

      return {
        _id:                   group._id,
        name:                  group.name,
        organization:          group.organization,
        description:           group.description,
        category:              group.category,
        exclusiveRegistration: group.exclusiveRegistration,
        isRegisteredInGroup,
        tests,
      };
    });

    return res.json({ success: true, testGroups: result });
  } catch (error) {
    next(error);
  }
});

module.exports = router;