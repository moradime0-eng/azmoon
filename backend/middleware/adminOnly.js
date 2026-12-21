'use strict';


const adminOnly = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'فقط مدیران به این بخش دسترسی دارند',
    });
  }
  next();
};

module.exports = adminOnly;