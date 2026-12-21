'use strict';

const jwt           = require('jsonwebtoken');
const { getSecret } = require('../utils/dockerSecrets');


let _jwtSecret = null;

function getJwtSecret() {
  if (_jwtSecret) return _jwtSecret;
  _jwtSecret = getSecret('JWT_SECRET');
  return _jwtSecret;
}

const authMiddleware = (req, res, next) => {
  try {
    const JWT_SECRET = getJwtSecret();

    if (!JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'خطای پیکربندی سرور',
      });
    }

    const authHeader = req.header('Authorization');

    if (!authHeader) {
      return res.status(401).json({
        success: false,
        message: 'توکن احراز هویت یافت نشد',
      });
    }

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      return res.status(401).json({
        success: false,
        message: 'فرمت توکن نامعتبر است',
      });
    }

    const token = parts[1];
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'توکن نامعتبر است',
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    req.user      = decoded;
    next();

  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'توکن منقضی شده است' });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ success: false, message: 'توکن نامعتبر است' });
    }
    return res.status(401).json({ success: false, message: 'خطا در احراز هویت' });
  }
};

module.exports = authMiddleware;