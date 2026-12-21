'use strict';

const express    = require('express');
const mongoose   = require('mongoose');
const router     = express.Router();

const TestGroup        = require('../models/TestGroup');
const Test             = require('../models/Test');
const ExamRegistration = require('../models/ExamRegistration');
const authMiddleware   = require('../middleware/auth');
const { getPaginationParams, buildPaginationMeta } = require('../utils/helpers');

// ────────────────────────────────────────────
// Internal helper – validate & de-duplicate testIds
// ────────────────────────────────────────────
async function resolveAndVerifyTestIds(rawIds) {
  const ids = [];

  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return { ids };
  }

  for (const tid of rawIds) {
    if (!mongoose.Types.ObjectId.isValid(tid)) {
      return { error: `شناسه آزمون نامعتبر: ${tid}` };
    }
    ids.push(new mongoose.Types.ObjectId(String(tid)));
  }

  const found = await Test.find({ _id: { $in: ids } }).select('_id');
  if (found.length !== ids.length) {
    return { error: 'برخی آزمون‌ها یافت نشدند' };
  }

  return { ids };
}

// ────────────────────────────────────────────
// GET /api/test-groups
// ────────────────────────────────────────────
router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    const filter = {};

    if (req.query.search?.trim()) {
      const regex = new RegExp(req.query.search.trim(), 'i');
      filter.$or  = [
        { name:         regex },
        { organization: regex },
        { description:  regex },
      ];
    }

    if (req.query.organization?.trim()) {
      filter.organization = new RegExp(req.query.organization.trim(), 'i');
    }

    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }

    const allowedSortFields = ['createdAt', 'name', 'organization', 'updatedAt'];
    const sortBy    = allowedSortFields.includes(req.query.sortBy)
      ? req.query.sortBy
      : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    const [testGroups, total] = await Promise.all([
      TestGroup.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('testIds', 'title startTime duration isActive maxCapacity currentEnrolled testCode')
        .lean(),
      TestGroup.countDocuments(filter),
    ]);

    return res.json({
      success:    true,
      testGroups,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// GET /api/test-groups/:id
// ────────────────────────────────────────────
router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const testGroup = await TestGroup.findById(id)
      .populate(
        'testIds',
        'title description startTime testDate duration isActive ' +
        'maxCapacity currentEnrolled category allowSelfRegistration ' +
        'registrationStartDate registrationEndDate delayMinutes testCode'
      )
      .lean();

    if (!testGroup) {
      return res.status(404).json({ success: false, message: 'گروه آزمون یافت نشد' });
    }

    // Attach confirmed-enrollment counts per test
    const testIds     = testGroup.testIds.map((t) => t._id);
    const enrollStats = await ExamRegistration.aggregate([
      { $match: { testId: { $in: testIds }, status: 'confirmed' } },
      { $group: { _id: '$testId', count: { $sum: 1 } } },
    ]);

    const statsMap = {};
    enrollStats.forEach((s) => { statsMap[String(s._id)] = s.count; });

    testGroup.testIds = testGroup.testIds.map((t) => ({
      ...t,
      confirmedEnrollments: statsMap[String(t._id)] || 0,
    }));

    return res.json({ success: true, testGroup });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// POST /api/test-groups
// ────────────────────────────────────────────
router.post('/', authMiddleware, async (req, res, next) => {
  try {
    const {
      name,
      organization,
      description,
      category,
      testIds,
      exclusiveRegistration,
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ success: false, message: 'نام گروه الزامی است' });
    }
    if (!organization?.trim()) {
      return res.status(400).json({ success: false, message: 'نام سازمان الزامی است' });
    }

    const validTestIds = await resolveAndVerifyTestIds(testIds);
    if (validTestIds.error) {
      return res.status(400).json({ success: false, message: validTestIds.error });
    }

    const testGroup = await TestGroup.create({
      name:                  name.trim(),
      organization:          organization.trim(),
      description:           description?.trim()  || '',
      category:              category?.trim()      || 'عمومی',
      testIds:               validTestIds.ids,
      exclusiveRegistration: exclusiveRegistration !== false,
      createdBy:             'admin',
    });

    if (validTestIds.ids.length > 0) {
      await Test.updateMany(
        { _id: { $in: validTestIds.ids } },
        { $set: { testGroupId: testGroup._id } }
      );
    }

    const populated = await TestGroup.findById(testGroup._id)
      .populate('testIds', 'title startTime duration isActive maxCapacity currentEnrolled testCode')
      .lean();

    return res.status(201).json({ success: true, testGroup: populated });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// PUT /api/test-groups/:id
// ────────────────────────────────────────────
router.put('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const {
      name,
      organization,
      description,
      category,
      testIds,
      exclusiveRegistration,
      isActive,
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ success: false, message: 'نام گروه الزامی است' });
    }
    if (!organization?.trim()) {
      return res.status(400).json({ success: false, message: 'نام سازمان الزامی است' });
    }

    const existingGroup = await TestGroup.findById(id);
    if (!existingGroup) {
      return res.status(404).json({ success: false, message: 'گروه آزمون یافت نشد' });
    }

    const validTestIds = await resolveAndVerifyTestIds(testIds);
    if (validTestIds.error) {
      return res.status(400).json({ success: false, message: validTestIds.error });
    }

    // Determine added / removed tests
    const oldIds     = existingGroup.testIds.map(String);
    const newIds     = validTestIds.ids.map(String);
    const removedIds = oldIds.filter((t) => !newIds.includes(t));
    const addedIds   = newIds.filter((t) => !oldIds.includes(t));

    if (removedIds.length > 0) {
      await Test.updateMany({ _id: { $in: removedIds } }, { $set: { testGroupId: null } });
    }
    if (addedIds.length > 0) {
      await Test.updateMany({ _id: { $in: addedIds } }, { $set: { testGroupId: id } });
    }

    const updates = {
      name:                  name.trim(),
      organization:          organization.trim(),
      description:           description?.trim()  || '',
      category:              category?.trim()      || 'عمومی',
      testIds:               validTestIds.ids,
      exclusiveRegistration: exclusiveRegistration !== false,
    };
    if (isActive !== undefined) updates.isActive = isActive;

    const testGroup = await TestGroup.findByIdAndUpdate(id, updates, {
      new:           true,
      runValidators: true,
    }).populate('testIds', 'title startTime duration isActive maxCapacity currentEnrolled testCode');

    return res.json({ success: true, testGroup });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// DELETE /api/test-groups/:id
// ────────────────────────────────────────────
router.delete('/:id', authMiddleware, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const testGroup = await TestGroup.findById(id);
    if (!testGroup) {
      return res.status(404).json({ success: false, message: 'گروه آزمون یافت نشد' });
    }

    if (testGroup.testIds.length > 0) {
      await Test.updateMany(
        { _id: { $in: testGroup.testIds } },
        { $set: { testGroupId: null } }
      );
    }

    await TestGroup.findByIdAndDelete(id);

    return res.json({ success: true, message: 'گروه آزمون با موفقیت حذف شد' });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// POST /api/test-groups/:id/add-test
// ────────────────────────────────────────────
router.post('/:id/add-test', authMiddleware, async (req, res, next) => {
  try {
    const { id }     = req.params;
    const { testId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'شناسه گروه نامعتبر است' });
    }
    if (!testId || !mongoose.Types.ObjectId.isValid(testId)) {
      return res.status(400).json({ success: false, message: 'شناسه آزمون نامعتبر است' });
    }

    const [testGroup, test] = await Promise.all([
      TestGroup.findById(id),
      Test.findById(testId),
    ]);

    if (!testGroup) {
      return res.status(404).json({ success: false, message: 'گروه آزمون یافت نشد' });
    }
    if (!test) {
      return res.status(404).json({ success: false, message: 'آزمون یافت نشد' });
    }

    if (test.testGroupId && String(test.testGroupId) !== id) {
      return res.status(409).json({
        success: false,
        message: 'این آزمون قبلاً به گروه دیگری اضافه شده است',
      });
    }

    if (!testGroup.testIds.map(String).includes(testId)) {
      testGroup.testIds.push(testId);
      await testGroup.save();
    }

    await Test.findByIdAndUpdate(testId, { $set: { testGroupId: id } });

    const populated = await TestGroup.findById(id)
      .populate('testIds', 'title startTime duration isActive maxCapacity currentEnrolled testCode')
      .lean();

    return res.json({ success: true, testGroup: populated });
  } catch (error) {
    next(error);
  }
});

// ────────────────────────────────────────────
// DELETE /api/test-groups/:id/remove-test/:testId
// ────────────────────────────────────────────
router.delete('/:id/remove-test/:testId', authMiddleware, async (req, res, next) => {
  try {
    const { id, testId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(testId)) {
      return res.status(400).json({ success: false, message: 'شناسه نامعتبر است' });
    }

    const testGroup = await TestGroup.findById(id);
    if (!testGroup) {
      return res.status(404).json({ success: false, message: 'گروه آزمون یافت نشد' });
    }

    testGroup.testIds = testGroup.testIds.filter((t) => String(t) !== testId);
    await testGroup.save();

    await Test.findByIdAndUpdate(testId, { $set: { testGroupId: null } });

    return res.json({ success: true, message: 'آزمون از گروه حذف شد' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;