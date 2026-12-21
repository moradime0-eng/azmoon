'use strict';

const express = require('express');
const jwt     = require('jsonwebtoken');
const router  = express.Router();

const Admin            = require('../models/Admin');
const Participant      = require('../models/Participant');
const RegisteredUser   = require('../models/RegisteredUser');
const ExamRegistration = require('../models/ExamRegistration');
const Test             = require('../models/Test');
const SurveyTemplate   = require('../models/SurveyTemplate');

const { getSecret }              = require('../utils/dockerSecrets');
const { sendSuccess, sendError } = require('../utils/response');
const {
  validateUsername,
  validatePassword,
  normalizePhoneNumber,
} = require('../utils/validators');

// ─── Cached secret helpers ────────────────────────────────────────────────────
let _jwtSecret = null;
function getJwtSecret() {
  if (_jwtSecret) return _jwtSecret;
  _jwtSecret = getSecret('JWT_SECRET');
  if (!_jwtSecret) throw new Error('JWT_SECRET تنظیم نشده است');
  return _jwtSecret;
}

const JWT_EXPIRES = process.env.JWT_EXPIRE || '24h';

function signToken(payload) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES });
}

function formatAdmin(admin) {
  return {
    _id:      admin._id,
    username: admin.username,
    fullName: admin.fullName,
    role:     'admin',
  };
}

function formatParticipant(participant) {
  return {
    _id:          participant._id,
    fullName:     participant.fullName,
    phoneNumber:  participant.phoneNumber,
    nationalCode: participant.nationalCode,
    role:         'participant',
  };
}

// ════════════════════════════════════════════════════════════════════════════════
// POST /api/auth/admin/register
// ════════════════════════════════════════════════════════════════════════════════
router.post('/admin/register', async (req, res, next) => {
  try {
    const { username, password, fullName } = req.body;

    if (!username || !password) {
      return sendError(res, 'نام کاربری و رمز عبور الزامی هستند', 400);
    }
    if (!validateUsername(username)) {
      return sendError(
        res,
        'نام کاربری باید بین ۳ تا ۲۰ کاراکتر و شامل حروف انگلیسی، اعداد و _ باشد',
        400
      );
    }
    if (!validatePassword(password)) {
      return sendError(res, 'رمز عبور باید حداقل ۶ کاراکتر باشد', 400);
    }

    const existing = await Admin.findOne({});
    if (existing) {
      return sendError(
        res,
        'ثبت‌نام مدیر فقط یک بار مجاز است. لطفاً وارد شوید.',
        403
      );
    }

    const admin = await Admin.create({
      username,
      password,
      fullName: fullName?.trim() || 'مدیر سیستم',
    });

    const token = signToken({ id: admin._id.toString(), role: 'admin' });
    return sendSuccess(res, { token, user: formatAdmin(admin) }, 201);

  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 'نام کاربری قبلاً ثبت شده است', 400);
    }
    next(error);
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// GET /api/auth/admin/exists
// ════════════════════════════════════════════════════════════════════════════════
router.get('/admin/exists', async (req, res, next) => {
  try {
    const count = await Admin.countDocuments();
    return sendSuccess(res, { exists: count > 0 });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// POST /api/auth/admin/login
// ════════════════════════════════════════════════════════════════════════════════
router.post('/admin/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return sendError(res, 'نام کاربری و رمز عبور الزامی هستند', 400);
    }
    if (!validateUsername(username)) {
      return sendError(res, 'نام کاربری معتبر نیست', 400);
    }

    const admin = await Admin.findOne({ username, isActive: true });
    if (!admin) {
      return sendError(res, 'نام کاربری یا رمز عبور اشتباه است', 401);
    }

    const isValid = await admin.comparePassword(password);
    if (!isValid) {
      return sendError(res, 'نام کاربری یا رمز عبور اشتباه است', 401);
    }

    const token = signToken({ id: admin._id.toString(), role: 'admin' });
    return sendSuccess(res, { token, user: formatAdmin(admin) });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// POST /api/auth/participant/login
// ════════════════════════════════════════════════════════════════════════════════
router.post('/participant/login', async (req, res, next) => {
  try {
    const { phoneNumber, nationalCode } = req.body;

    // ── بررسی وجود فیلدها ────────────────────────────────────────────────────
    if (!phoneNumber || !nationalCode) {
      return sendError(res, 'شماره تلفن و کد پرسنلی الزامی هستند', 400);
    }

    // ── نرمال‌سازی ورودی‌ها ──────────────────────────────────────────────────
    // ★ شماره تلفن نرمال‌سازی می‌شود
    // ★ کد پرسنلی فقط trim می‌شود (بدون padStart) چون ممکن است کد پرسنلی باشد
    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const normalizedCode  = String(nationalCode || '').trim();

    // ── اعتبارسنجی‌ها فعلاً غیرفعال ─────────────────────────────────────────
    // TODO: بعداً که کد ملی واقعی داشتید این بلوک را فعال کنید
    /*
    if (!validatePhoneNumber(normalizedPhone)) {
      return sendError(res, 'شماره تلفن معتبر نیست. فرمت صحیح: 09121234567', 400);
    }
    if (!validateNationalCode(normalizedCode)) {
      return sendError(res, 'کد ملی معتبر نیست', 400);
    }
    */

    // ════════════════════════════════════════════════════════════════════════
    // ۱) جستجو در شرکت‌کنندگان embedded داخل تست‌ها
    // ════════════════════════════════════════════════════════════════════════
    const test = await Test.findOne({
      isActive: true,
      participants: {
        $elemMatch: {
          phoneNumber:  normalizedPhone,
          nationalCode: normalizedCode,
        },
      },
    }).lean();

    if (test) {
      const embedded = test.participants.find(
        (p) =>
          p.phoneNumber  === normalizedPhone &&
          p.nationalCode === normalizedCode
      );

      if (embedded) {
        const participant = await Participant.findOneAndUpdate(
          { phoneNumber: normalizedPhone },
          {
            $set: {
              fullName:     embedded.fullName,
              phoneNumber:  normalizedPhone,
              nationalCode: normalizedCode,
              isActive:     true,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        const token = signToken({
          id:   participant._id.toString(),
          role: 'participant',
        });
        return sendSuccess(res, { token, user: formatParticipant(participant) });
      }
    }

    // ════════════════════════════════════════════════════════════════════════
    // ۲) جستجو در RegisteredUsers
    // ════════════════════════════════════════════════════════════════════════
    const registeredUser = await RegisteredUser.findOne({
      phoneNumber:  normalizedPhone,
      nationalCode: normalizedCode,
      isActive:     true,
    });

    if (registeredUser) {
      const activeRegistration = await ExamRegistration.findOne({
        userId: registeredUser._id,
        status: 'confirmed',
      });

      if (!activeRegistration) {
        return sendError(res, 'شما در هیچ آزمونی ثبت‌نام نکرده‌اید', 401);
      }

      const fullName = `${registeredUser.firstName} ${registeredUser.lastName}`.trim();

      const participant = await Participant.findOneAndUpdate(
        { phoneNumber: normalizedPhone },
        {
          $set: {
            fullName,
            phoneNumber:  normalizedPhone,
            nationalCode: normalizedCode,
            isActive:     true,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      const token = signToken({
        id:   participant._id.toString(),
        role: 'participant',
      });
      return sendSuccess(res, { token, user: formatParticipant(participant) });
    }

    // ════════════════════════════════════════════════════════════════════════
    // ۳) جستجو مستقیم در کالکشن Participants
    // ════════════════════════════════════════════════════════════════════════
    const directParticipant = await Participant.findOne({
      phoneNumber: normalizedPhone,
      isActive:    true,
    });

    if (directParticipant) {
      const token = signToken({
        id:   directParticipant._id.toString(),
        role: 'participant',
      });
      return sendSuccess(res, {
        token,
        user: formatParticipant(directParticipant),
      });
    }

    // ════════════════════════════════════════════════════════════════════════
    // ۴) جستجو در شرکت‌کنندگان embedded داخل SurveyTemplate ها
    //    (پرسشنامه‌های محدود)
    // ════════════════════════════════════════════════════════════════════════
    const surveyTemplate = await SurveyTemplate.findOne({
      isActive:   true,
      accessMode: 'restricted',
      participants: {
        $elemMatch: {
          phoneNumber: normalizedPhone,
          isActive:    { $ne: false },
        },
      },
    }).lean();

    if (surveyTemplate) {
      const embeddedParticipant = (surveyTemplate.participants || []).find(
        (p) =>
          p.phoneNumber === normalizedPhone &&
          p.isActive    !== false
      );

      if (embeddedParticipant) {
        const participant = await Participant.findOneAndUpdate(
          { phoneNumber: normalizedPhone },
          {
            $set: {
              fullName:     embeddedParticipant.fullName,
              phoneNumber:  normalizedPhone,
              nationalCode: normalizedCode,
              isActive:     true,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        const token = signToken({
          id:   participant._id.toString(),
          role: 'participant',
        });
        return sendSuccess(res, {
          token,
          user: formatParticipant(participant),
        });
      }
    }

    // ════════════════════════════════════════════════════════════════════════
    // هیچ کاربری پیدا نشد
    // ════════════════════════════════════════════════════════════════════════
    return sendError(res, 'شماره تلفن یا کد پرسنلی اشتباه است', 401);

  } catch (error) {
    next(error);
  }
});

module.exports = router;