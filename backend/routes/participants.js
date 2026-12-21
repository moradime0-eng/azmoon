'use strict';

const express   = require('express');
const mongoose  = require('mongoose');
const router    = express.Router();

const Participant    = require('../models/Participant');
const authMiddleware = require('../middleware/auth');
const adminOnly      = require('../middleware/adminOnly');
const { sendSuccess, sendError, getPaginationParams, buildPaginationMeta } = require('../utils/response');
const { buildSafeRegex, normalizePhoneNumber, normalizeNationalCode, validatePhoneNumber, validateNationalCode } = require('../utils/validators');

// ─── Build search filter ──────────────────────────────────
function buildParticipantFilter(query) {
  const filter = {};

  if (query.search?.trim()) {
    const regex = buildSafeRegex(query.search);
    filter.$or  = [
      { fullName:     regex },
      { phoneNumber:  regex },
      { nationalCode: regex },
    ];
  }

  if (query.isActive !== undefined && query.isActive !== '') {
    filter.isActive = query.isActive === 'true';
  }

  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) filter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo)   filter.createdAt.$lte = new Date(query.dateTo);
  }

  return filter;
}

function normalizeAndValidate(data) {
  const phoneNumber  = normalizePhoneNumber(data.phoneNumber);
  const nationalCode = normalizeNationalCode(data.nationalCode);
  const errors       = [];

  if (!validatePhoneNumber(phoneNumber))  errors.push('شماره تلفن معتبر نیست. فرمت صحیح: 09121234567');
  // TODO: فعلاً اعتبارسنجی کد ملی غیرفعال شده - بعداً فعال شود
  // if (!validateNationalCode(nationalCode)) errors.push('کد ملی معتبر نیست');

  return { phoneNumber, nationalCode, errors };
}

// ════════════════════════════════════════════════════════
// POST /api/participants/bulk
// ════════════════════════════════════════════════════════
router.post('/bulk', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { participants } = req.body;

    if (!Array.isArray(participants) || participants.length === 0) {
      return sendError(res, 'لیست شرکت‌کنندگان الزامی است', 400);
    }

    const validRecords   = [];
    const invalidRecords = [];

    for (const p of participants) {
      const fullName    = String(p.fullName || '').trim();
      const phoneNumber  = normalizePhoneNumber(p.phoneNumber);
      const nationalCode = normalizeNationalCode(p.nationalCode);

      if (!fullName) {
        invalidRecords.push({ raw: p, reason: 'نام الزامی است' });
        continue;
      }
      if (!validatePhoneNumber(phoneNumber)) {
        invalidRecords.push({ raw: p, reason: 'شماره تلفن نامعتبر' });
        continue;
      }
      // TODO: فعلاً اعتبارسنجی کد ملی غیرفعال شده - بعداً فعال شود
      // if (!validateNationalCode(nationalCode)) {
      //   invalidRecords.push({ raw: p, reason: 'کد ملی نامعتبر' });
      //   continue;
      // }

      validRecords.push({ fullName, phoneNumber, nationalCode });
    }

    if (!validRecords.length) {
      return sendError(res, 'هیچ رکورد معتبری یافت نشد', 400, { invalidRecords });
    }

    // Deduplicate
    const seen       = new Set();
    const sanitized  = validRecords.filter((p) => {
      const key = `${p.phoneNumber}_${p.nationalCode}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const ops = sanitized.map((p) => ({
      updateOne: {
        filter: { phoneNumber: p.phoneNumber, nationalCode: p.nationalCode },
        update: { $set: p },
        upsert: true,
      },
    }));

    const bulkResult = await Participant.bulkWrite(ops, { ordered: false });

    const { page, limit, skip } = getPaginationParams(req.query);
    const [inserted, total]     = await Promise.all([
      Participant.find().sort({ createdAt: -1 }).skip(skip).limit(limit),
      Participant.countDocuments(),
    ]);

    return sendSuccess(res, {
      inserted:     bulkResult.upsertedCount,
      modified:     bulkResult.modifiedCount,
      invalidCount: invalidRecords.length,
      invalidRecords,
      participants: inserted,
      pagination:   buildPaginationMeta(total, page, limit),
    }, 201);

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// DELETE /api/participants/bulk/delete
// ════════════════════════════════════════════════════════
router.delete('/bulk/delete', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return sendError(res, 'لیست شناسه‌ها الزامی است', 400);
    }

    const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (!validIds.length) {
      return sendError(res, 'هیچ شناسه معتبری یافت نشد', 400);
    }

    const result = await Participant.deleteMany({ _id: { $in: validIds } });

    return sendSuccess(res, {
      deleted: result.deletedCount,
      message: `${result.deletedCount} شرکت‌کننده حذف شد`,
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/participants
// ════════════════════════════════════════════════════════
router.get('/', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    const sortBy = ['createdAt', 'fullName', 'phoneNumber', 'updatedAt'].includes(req.query.sortBy)
      ? req.query.sortBy
      : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    const filter = buildParticipantFilter(req.query);

    const [participants, total] = await Promise.all([
      Participant.find(filter).sort({ [sortBy]: sortOrder }).skip(skip).limit(limit),
      Participant.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      participants,
      pagination: buildPaginationMeta(total, page, limit),
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/participants/:id
// ════════════════════════════════════════════════════════
router.get('/:id', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }

    const participant = await Participant.findById(req.params.id);
    if (!participant) return sendError(res, 'شرکت‌کننده یافت نشد', 404);

    return sendSuccess(res, { participant });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/participants
// ════════════════════════════════════════════════════════
router.post('/', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    const { fullName } = req.body;

    if (!fullName?.trim()) return sendError(res, 'نام الزامی است', 400);
    if (!req.body.phoneNumber) {
      return sendError(res, 'شماره تلفن الزامی است', 400);
    }
    // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
    // if (!req.body.nationalCode) {
    //   return sendError(res, 'کد ملی الزامی است', 400);
    // }

    const { phoneNumber, nationalCode, errors } = normalizeAndValidate(req.body);
    if (errors.length) return sendError(res, errors[0], 400, { errors });

    const participant = new Participant({
      fullName: fullName.trim(),
      phoneNumber,
      nationalCode: nationalCode || '',
    });

    await participant.save();
    return sendSuccess(res, { participant }, 201);

  } catch (error) {
    if (error.code === 11000) return sendError(res, 'این شرکت‌کننده قبلاً ثبت شده است', 400);
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/participants/:id
// ════════════════════════════════════════════════════════
router.put('/:id', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }

    const { fullName, isActive } = req.body;

    if (!fullName?.trim()) return sendError(res, 'نام الزامی است', 400);
    if (!req.body.phoneNumber) {
      return sendError(res, 'شماره تلفن الزامی است', 400);
    }
    // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
    // if (!req.body.nationalCode) {
    //   return sendError(res, 'کد ملی الزامی است', 400);
    // }

    const { phoneNumber, nationalCode, errors } = normalizeAndValidate(req.body);
    if (errors.length) return sendError(res, errors[0], 400, { errors });

    const duplicate = await Participant.findOne({
      phoneNumber,
      nationalCode: nationalCode || '',
      _id: { $ne: req.params.id },
    });

    if (duplicate) return sendError(res, 'این شماره تلفن و کد ملی قبلاً ثبت شده است', 400);

    const participant = await Participant.findByIdAndUpdate(
      req.params.id,
      {
        fullName: fullName.trim(),
        phoneNumber,
        nationalCode: nationalCode || '',
        ...(isActive !== undefined && { isActive }),
      },
      { new: true, runValidators: true }
    );

    if (!participant) return sendError(res, 'شرکت‌کننده یافت نشد', 404);
    return sendSuccess(res, { participant });

  } catch (error) {
    if (error.code === 11000) return sendError(res, 'این شرکت‌کننده قبلاً ثبت شده است', 400);
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// DELETE /api/participants/:id
// ════════════════════════════════════════════════════════
router.delete('/:id', authMiddleware, adminOnly, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'شناسه نامعتبر', 400);
    }

    const participant = await Participant.findByIdAndDelete(req.params.id);
    if (!participant) return sendError(res, 'شرکت‌کننده یافت نشد', 404);

    return sendSuccess(res, { message: 'شرکت‌کننده با موفقیت حذف شد' });

  } catch (error) {
    next(error);
  }
});

module.exports = router;