'use strict';

require('dotenv').config();

const express = require('express');
const jwt     = require('jsonwebtoken');
const router  = express.Router();

const RegisteredUser = require('../models/RegisteredUser');
const { getSecret }  = require('../utils/dockerSecrets');
const { sendSuccess, sendError } = require('../utils/response');
const Formatter = require("../utils/datasetAnswerFormatter");
const {
  validatePhoneNumber,
  validateNationalCode,
  validateFullName,
  validatePassword,
  normalizePhoneNumber,
  normalizeNationalCode,
} = require('../utils/validators');

// ─── Cached secrets ───────────────────────────────────────
let _jwtSecret     = null;
let _refreshSecret = null;

function getJwtSecret() {
  if (_jwtSecret) return _jwtSecret;
  _jwtSecret = getSecret('JWT_SECRET');
  if (!_jwtSecret) throw new Error('JWT_SECRET تنظیم نشده است');
  return _jwtSecret;
}

function getRefreshSecret() {
  if (_refreshSecret) return _refreshSecret;
  _refreshSecret = getSecret('JWT_REFRESH_SECRET') || getSecret('JWT_SECRET');
  if (!_refreshSecret) throw new Error('JWT_REFRESH_SECRET تنظیم نشده است');
  return _refreshSecret;
}

const ACCESS_TOKEN_EXPIRES  = process.env.JWT_EXPIRE         || '2h';
const REFRESH_TOKEN_EXPIRES = process.env.JWT_REFRESH_EXPIRE || '7d';

function signAccessToken(payload) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: ACCESS_TOKEN_EXPIRES });
}

function signRefreshToken(payload) {
  return jwt.sign(payload, getRefreshSecret(), { expiresIn: REFRESH_TOKEN_EXPIRES });
}

function formatUser(user) {
  return {
    _id:          user._id,
    firstName:    user.firstName,
    lastName:     user.lastName,
    fullName:     `${user.firstName} ${user.lastName}`.trim(),
    phoneNumber:  user.phoneNumber,
    nationalCode: user.nationalCode,
    role:         'registry_user',
  };
}

// ─── Inline auth for registry routes ─────────────────────
function registryAuth(req, res, next) {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return sendError(res, 'توکن احراز هویت یافت نشد', 401);
    }

    const token   = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, getJwtSecret());

    if (decoded.role !== 'registry_user') {
      return sendError(res, 'دسترسی غیرمجاز', 403);
    }

    req.registryUser = decoded;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return sendError(res, 'توکن منقضی شده است', 401);
    }
    return sendError(res, 'توکن نامعتبر است', 401);
  }
}

// ════════════════════════════════════════════════════════
// POST /api/registry-auth/register
// ════════════════════════════════════════════════════════
router.post('/register', async (req, res, next) => {
  try {
    const { firstName, lastName, phoneNumber, nationalCode, password } = req.body;

    if (!firstName || !lastName || !phoneNumber || !nationalCode || !password) {
      return sendError(res, 'همه فیلدها الزامی هستند', 400);
    }
    if (!validateFullName(firstName)) {
      return sendError(res, 'نام باید بین ۲ تا ۱۰۰ کاراکتر باشد', 400);
    }
    if (!validateFullName(lastName)) {
      return sendError(res, 'نام خانوادگی باید بین ۲ تا ۱۰۰ کاراکتر باشد', 400);
    }

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const normalizedCode  = normalizeNationalCode(nationalCode);

    if (!validatePhoneNumber(normalizedPhone)) {
      return sendError(res, 'شماره موبایل معتبر نیست (مثال: 09121234567)', 400);
    }
    if (!validateNationalCode(normalizedCode)) {
      return sendError(res, 'کد ملی معتبر نیست', 400);
    }
    if (!validatePassword(password)) {
      return sendError(res, 'رمز عبور باید حداقل ۶ کاراکتر باشد', 400);
    }

    // Check duplicates
    const [existingByCode, existingByPhone] = await Promise.all([
      RegisteredUser.findOne({ nationalCode: normalizedCode }),
      RegisteredUser.findOne({ phoneNumber:  normalizedPhone }),
    ]);

    if (existingByCode) {
      return sendError(res, 'کاربری با این کد ملی قبلاً ثبت‌نام کرده است', 409);
    }
    if (existingByPhone) {
      return sendError(res, 'کاربری با این شماره موبایل قبلاً ثبت‌نام کرده است', 409);
    }

    const newUser = await RegisteredUser.create({
      firstName:    firstName.trim(),
      lastName:     lastName.trim(),
      phoneNumber:  normalizedPhone,
      nationalCode: normalizedCode,
      password,
      isActive:     true,
    });

    const tokenPayload = { id: newUser._id.toString(), role: 'registry_user', tokenVersion: 0 };
    const accessToken  = signAccessToken(tokenPayload);
    const refreshToken = signRefreshToken(tokenPayload);

    return sendSuccess(res, {
      message:      'ثبت‌نام با موفقیت انجام شد',
      token:        accessToken,
      refreshToken,
      expiresIn:    ACCESS_TOKEN_EXPIRES,
      user:         formatUser(newUser),
    }, 201);

  } catch (error) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyValue || {})[0];
      const msg   = field === 'phoneNumber'
        ? 'این شماره موبایل قبلاً ثبت‌نام کرده است'
        : field === 'nationalCode'
          ? 'این کد ملی قبلاً ثبت‌نام کرده است'
          : 'اطلاعات تکراری است';
      return sendError(res, msg, 409);
    }
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/registry-auth/login
// ════════════════════════════════════════════════════════
router.post('/login', async (req, res, next) => {
  try {
    const { nationalCode, password } = req.body;

    if (!nationalCode || !password) {
      return sendError(res, 'کد ملی و رمز عبور الزامی هستند', 400);
    }

    const normalizedCode = normalizeNationalCode(nationalCode);
    if (!validateNationalCode(normalizedCode)) {
      return sendError(res, 'کد ملی معتبر نیست', 400);
    }

    const user = await RegisteredUser.findOne({ nationalCode: normalizedCode, isActive: true });
    if (!user) {
      return sendError(res, 'کد ملی یا رمز عبور اشتباه است', 401);
    }

    const isValid = await user.comparePassword(password);
    if (!isValid) {
      return sendError(res, 'کد ملی یا رمز عبور اشتباه است', 401);
    }

    await RegisteredUser.findByIdAndUpdate(user._id, { $set: { lastLogin: new Date() } });

    const tokenPayload = {
      id:           user._id.toString(),
      role:         'registry_user',
      tokenVersion: user.tokenVersion || 0,
    };
    const accessToken  = signAccessToken(tokenPayload);
    const refreshToken = signRefreshToken(tokenPayload);

    return sendSuccess(res, {
      message:      'ورود موفقیت‌آمیز',
      token:        accessToken,
      refreshToken,
      expiresIn:    ACCESS_TOKEN_EXPIRES,
      user:         formatUser(user),
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// POST /api/registry-auth/refresh
// ════════════════════════════════════════════════════════
router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return sendError(res, 'refreshToken الزامی است', 400);
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, getRefreshSecret());
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return sendError(res, 'توکن بازیابی منقضی شده است. لطفاً دوباره وارد شوید.', 401);
      }
      return sendError(res, 'توکن بازیابی نامعتبر است', 401);
    }

    if (decoded.role !== 'registry_user') {
      return sendError(res, 'دسترسی غیرمجاز', 403);
    }

    const user = await RegisteredUser.findById(decoded.id).select('-password');
    if (!user || !user.isActive) {
      return sendError(res, 'کاربر یافت نشد یا غیرفعال است', 401);
    }

    // Verify token version to detect invalidated tokens
    if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion || 0)) {
      return sendError(res, 'توکن باطل شده است. لطفاً دوباره وارد شوید.', 401);
    }

    const tokenPayload = {
      id:           user._id.toString(),
      role:         'registry_user',
      tokenVersion: user.tokenVersion || 0,
    };
    const newAccessToken  = signAccessToken(tokenPayload);
    const newRefreshToken = signRefreshToken(tokenPayload);

    return sendSuccess(res, {
      message:      'توکن با موفقیت بازیابی شد',
      token:        newAccessToken,
      refreshToken: newRefreshToken,
      expiresIn:    ACCESS_TOKEN_EXPIRES,
      user:         formatUser(user),
    });

  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// GET /api/registry-auth/me
// ════════════════════════════════════════════════════════
router.get('/me', registryAuth, async (req, res, next) => {
  try {
    const user = await RegisteredUser.findById(req.registryUser.id).select('-password');
    if (!user || !user.isActive) {
      return sendError(res, 'کاربر یافت نشد', 404);
    }
    return sendSuccess(res, { user: formatUser(user) });
  } catch (error) {
    next(error);
  }
});

// ════════════════════════════════════════════════════════
// PUT /api/registry-auth/change-password
// ════════════════════════════════════════════════════════
router.put('/change-password', registryAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return sendError(res, 'رمز عبور فعلی و جدید الزامی هستند', 400);
    }
    if (!validatePassword(newPassword)) {
      return sendError(res, 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد', 400);
    }

    const user = await RegisteredUser.findById(req.registryUser.id);
    if (!user) {
      return sendError(res, 'کاربر یافت نشد', 404);
    }

    const isValid = await user.comparePassword(currentPassword);
    if (!isValid) {
      return sendError(res, 'رمز عبور فعلی اشتباه است', 400);
    }

    // Increment tokenVersion to invalidate all existing tokens
    user.password     = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    const tokenPayload = {
      id:           user._id.toString(),
      role:         'registry_user',
      tokenVersion: user.tokenVersion,
    };
    const newAccessToken  = signAccessToken(tokenPayload);
    const newRefreshToken = signRefreshToken(tokenPayload);

    return sendSuccess(res, {
      message:      'رمز عبور با موفقیت تغییر کرد',
      token:        newAccessToken,
      refreshToken: newRefreshToken,
      expiresIn:    ACCESS_TOKEN_EXPIRES,
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;