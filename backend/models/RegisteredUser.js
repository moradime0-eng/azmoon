'use strict';

const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const SALT_ROUNDS = 12;

const registeredUserSchema = new mongoose.Schema(
  {
    firstName: {
      type:      String,
      required:  [true, 'نام الزامی است'],
      trim:      true,
      minlength: [2,  'نام حداقل ۲ کاراکتر'],
      maxlength: [50, 'نام حداکثر ۵۰ کاراکتر'],
    },
    lastName: {
      type:      String,
      required:  [true, 'نام خانوادگی الزامی است'],
      trim:      true,
      minlength: [2,  'نام خانوادگی حداقل ۲ کاراکتر'],
      maxlength: [50, 'نام خانوادگی حداکثر ۵۰ کاراکتر'],
    },
    phoneNumber: {
      type:     String,
      required: [true, 'شماره موبایل الزامی است'],
      unique:   true,
      trim:     true,
    },
    nationalCode: {
      type:     String,
      required: [true, 'کد ملی الزامی است'],
      unique:   true,
      trim:     true,
    },
    password: {
      type:      String,
      required:  [true, 'رمز عبور الزامی است'],
      minlength: [6, 'رمز عبور حداقل ۶ کاراکتر'],
    },
    isActive: {
      type:    Boolean,
      default: true,
    },
    participantId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'Participant',
      default: null,
    },
    lastLogin: {
      type:    Date,
      default: null,
    },

    tokenVersion: {
      type:    Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// ─── Indexes ──────────────────────────────────────────────
registeredUserSchema.index({ nationalCode: 1, isActive: 1 });
registeredUserSchema.index({ phoneNumber:  1, isActive: 1 });

// ─── Hash password before save ───────────────────────────
registeredUserSchema.pre('save', async function (next) {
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
registeredUserSchema.pre('findOneAndUpdate', async function (next) {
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

registeredUserSchema.methods.comparePassword = function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

registeredUserSchema.virtual('fullName').get(function () {
  return `${this.firstName} ${this.lastName}`;
});

module.exports = mongoose.model('RegisteredUser', registeredUserSchema);