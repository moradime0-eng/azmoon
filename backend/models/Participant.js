'use strict';

const mongoose = require('mongoose');

const participantSchema = new mongoose.Schema(
  {
    fullName: {
      type:     String,
      required: [true, 'نام کامل الزامی است'],
      trim:     true,
    },
    phoneNumber: {
      type:     String,
      required: [true, 'شماره تلفن الزامی است'],
      trim:     true,
    },
    nationalCode: {
      type:     String,
      // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
      // required: [true, 'کد ملی الزامی است'],
      required: false,
      default:  '',
      trim:     true,
    },
    isActive: {
      type:    Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// TODO: وقتی کد ملی دوباره اجباری شد، ایندکس ترکیبی را برگردانید
// participantSchema.index(
//   { phoneNumber: 1, nationalCode: 1 },
//   { unique: true }
// );

// فعلاً فقط شماره تلفن یونیک باشد
participantSchema.index(
  { phoneNumber: 1 },
  { unique: true }
);

module.exports = mongoose.model('Participant', participantSchema);