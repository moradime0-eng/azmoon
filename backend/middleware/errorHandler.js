'use strict';

const isDev = process.env.NODE_ENV !== 'production';

const errorHandler = (err, req, res, next) => {
  console.error(err.stack);

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((val) => val.message);
    return res.status(400).json({
      success: false,
      message: 'خطای اعتبارسنجی',
      errors:  messages,
    });
  }

  // MongoDB duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'فیلد';
    return res.status(400).json({
      success: false,
      message: `${field} تکراری است`,
    });
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({ success: false, message: 'توکن نامعتبر است' });
  }

  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({ success: false, message: 'توکن منقضی شده است' });
  }

  // Custom statusCode
  const statusCode = err.statusCode || 500;
  const message    = isDev ? err.message : 'خطای سرور';

  return res.status(statusCode).json({
    success: false,
    message,
    ...(isDev && { error: err.stack }),
  });
};

module.exports = errorHandler;