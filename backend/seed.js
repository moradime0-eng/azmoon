'use strict';

const mongoose = require('mongoose');
const Admin = require('./models/Admin');
const { getSecret } = require('./utils/dockerSecrets');
require('dotenv').config();

const DEFAULT_ADMIN = {
  username: 'admin',
  password: 'admin123',
  fullName: 'مدیر سیستم',
};

async function seed() {
  let connection;

  try {
    const mongoUri = getSecret('MONGODB_URI');
    if (!mongoUri) throw new Error('MONGODB_URI secret not found');

    connection = await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB');

    const adminCount = await Admin.countDocuments();
    if (adminCount > 0) {
      console.log('ℹ️  Admin already exists. Skipping seed.');
      return;
    }

    const admin = new Admin(DEFAULT_ADMIN);
    await admin.save();

    console.log('✅ Default admin created:');
    console.log(`   username : ${DEFAULT_ADMIN.username}`);
    console.log(`   password : ${DEFAULT_ADMIN.password}`);
    console.warn('⚠️  Please change the password after first login!');
  } catch (error) {
    console.error('❌ Seed error:', error.message);
    process.exit(1);
  } finally {
    if (connection) await mongoose.disconnect();
    process.exit(0);
  }
}

seed();