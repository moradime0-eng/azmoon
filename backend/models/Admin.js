'use strict';

const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const SALT_ROUNDS = 12;

const adminSchema = new mongoose.Schema(
  {
    username: {
      type:      String,
      required:  [true, 'نام کاربری الزامی است'],
      unique:    true,
      trim:      true,
      minlength: [3,  'نام کاربری حداقل ۳ کاراکتر'],
      maxlength: [20, 'نام کاربری حداکثر ۲۰ کاراکتر'],
    },
    password: {
      type:      String,
      required:  [true, 'رمز عبور الزامی است'],
      minlength: [6, 'رمز عبور حداقل ۶ کاراکتر'],
    },
    fullName: {
      type:    String,
      default: 'مدیر سیستم',
      trim:    true,
    },
    isActive: {
      type:    Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// ─── Hash password before save ───────────────────────────
adminSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  try {
    const salt    = await bcrypt.genSalt(SALT_ROUNDS);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

// ─── Hash password before findOneAndUpdate ───────────────
adminSchema.pre('findOneAndUpdate', async function (next) {
  const update      = this.getUpdate();
  const newPassword = update?.$set?.password || update?.password;
  if (!newPassword) return next();

  try {
    const salt   = await bcrypt.genSalt(SALT_ROUNDS);
    const hashed = await bcrypt.hash(newPassword, salt);

    if (update.$set?.password) {
      update.$set.password = hashed;
    } else {
      update.password = hashed;
    }
    next();
  } catch (err) {
    next(err);
  }
});

adminSchema.methods.comparePassword = function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('Admin', adminSchema);