"use strict";

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const path = require("path");
const mongoose = require("mongoose");

const connectDB = require("./config/db");
const errorHandler = require("./middleware/errorHandler");

// ─── Routes ──────────────────────────────────────────────
const authRoutes = require("./routes/auth");
const testRoutes = require("./routes/tests");
const participantRoutes = require("./routes/participants");
const testResultRoutes = require("./routes/testResults");
const excelRoutes = require("./routes/excel");
const testBankRoutes = require("./routes/testBanks");
const examSessionRoutes = require("./routes/examSessions");
const registryAuthRoutes = require("./routes/registryAuth");
const registryRoutes = require("./routes/registry");
const testGroupRoutes = require("./routes/testGroups");
const examUploadRoutes = require("./routes/examUpload");
const datasetsRoutes = require("./routes/datasets");
const aiRoutes = require("./routes/ai");
const aiAgentRoutes = require("./routes/aiAgent");
const surveyRoutes = require("./routes/survey");
const surveyAdminRoutes = require("./routes/survey-admin");
const surveyMusicRoutes = require("./routes/surveyMusic");

const app = express();

if (process.env.TRUST_PROXY) {
  const tp =
    process.env.TRUST_PROXY === "true" ? true : process.env.TRUST_PROXY;
  app.set("trust proxy", tp);
}

// ─── Connect DB ──────────────────────────────────────────
connectDB();

mongoose.connection.once("connected", async () => {
  console.log("🔧 Checking and fixing old indexes...");
  try {
    const collection = mongoose.connection.db.collection("datasets");
    const indexes = await collection.indexes();
    const indexNames = indexes.map((i) => i.name);

    const toRemove = ["name_1", "label_1", "name_unique"];
    for (const name of toRemove) {
      if (indexNames.includes(name)) {
        await collection.dropIndex(name);
        console.log(`✅ Removed old index: ${name}`);
      }
    }
  } catch (err) {
    console.log("Index check:", err.message);
  }
});

// ─── CORS ────────────────────────────────────────────────
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS ||
  "http://localhost:4200,http://localhost:4201,http://localhost:3000"
)
  .split(",")
  .map((o) => o.trim());

const corsOptions = {
  origin: (origin, callback) => {
    if (process.env.NODE_ENV === "development") {
      return callback(null, true);
    }
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.warn(`CORS blocked: ${origin}`);
      callback(new Error("CORS not allowed"));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// ─── Middlewares ─────────────────────────────────────────
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.get("/api/server-time", (req, res) => {
  const now = new Date();
  return res.json({
    success: true,
    serverTime: now.toISOString(),
    timestamp: now.getTime(),
  });
});

// ─── Routes ──────────────────────────────────────────────

app.use("/api/ai/agent", aiAgentRoutes);
app.use("/api/ai", aiRoutes);

app.use("/api/auth", authRoutes);
app.use("/api/tests", testRoutes);
app.use("/api/participants", participantRoutes);
app.use("/api/results", testResultRoutes);
app.use("/api/excel", excelRoutes);
app.use("/api/testbanks", testBankRoutes);
app.use("/api/exam-sessions", examSessionRoutes);
app.use("/api/registry-auth", registryAuthRoutes);
app.use("/api/registry", registryRoutes);
app.use("/api/test-groups", testGroupRoutes);
app.use("/api/exam/upload", examUploadRoutes);
app.use("/api/datasets", datasetsRoutes);
app.use("/api/survey/admin", surveyAdminRoutes);
app.use("/api/survey", surveyRoutes); 
app.use("/api/survey/music", surveyMusicRoutes);

// ─── 404 ─────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "مسیر یافت نشد",
    path: req.originalUrl,
  });
});

// ─── Error Handler ───────────────────────────────────────
app.use(errorHandler);

// ─── Start ───────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
  console.log(`   Body limit: 50mb`);
  console.log(`   Environment: ${process.env.NODE_ENV || "development"}`);
});

server.timeout = 600_000;
server.keepAliveTimeout = 65_000;

// ─── Graceful Shutdown ───────────────────────────────────
async function shutdown(signal) {
  console.log(`\n${signal} received — shutting down gracefully...`);

  server.close(async () => {
    try {
      await mongoose.connection.close();
      console.log("✅ MongoDB connection closed");
      console.log("✅ Server shut down cleanly");
      process.exit(0);
    } catch (err) {
      console.error("Error during shutdown:", err.message);
      process.exit(1);
    }
  });

  setTimeout(() => {
    console.error("❌ Forced shutdown after timeout");
    process.exit(1);
  }, 15_000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
  shutdown("uncaughtException");
});
