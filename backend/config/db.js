"use strict";

const mongoose = require("mongoose");
const { getSecret } = require("../utils/dockerSecrets");

const connectDB = async () => {
  try {
    const mongoUri = getSecret("MONGODB_URI");

    if (!mongoUri) {
      throw new Error("MONGODB_URI secret is not set");
    }

    const conn = await mongoose.connect(mongoUri, {
      // ─── Connection Pool ──────────────────────────────
      maxPoolSize: 50,
      minPoolSize: 5,
      maxConnecting: 10,
      maxIdleTimeMS: 30_000,

      // ─── Timeouts ─────────────────────────────────────
      serverSelectionTimeoutMS: 10_000,
      socketTimeoutMS: 120_000,
      connectTimeoutMS: 15_000,

      // ─── Write concern ────────────────────────────────
      writeConcern: {
        w: 1,
        wtimeoutMS: 30_000,
      },

      // ─── Stability ────────────────────────────────────
      heartbeatFrequencyMS: 10_000,
      retryWrites: true,
      retryReads: true,

      // ─── Compression ──────────────────────────────────
      compressors: ["zlib"],
    });

    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    console.log("   Pool: max=50, min=5, maxConnecting=10");
    console.log("   Timeouts: socket=120s, write=30s");

    mongoose.connection.on("error", (err) => {
      console.error("❌ MongoDB connection error:", err.message);
    });

    mongoose.connection.on("disconnected", () => {
      console.warn("⚠️  MongoDB disconnected. Attempting to reconnect...");
    });

    mongoose.connection.on("reconnected", () => {
      console.log("✅ MongoDB reconnected");
    });

    mongoose.connection.on("close", () => {
      console.warn("⚠️  MongoDB connection closed");
    });
  } catch (error) {
    console.error(`❌ MongoDB connection error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
