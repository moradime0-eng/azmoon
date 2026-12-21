// backend/controllers/surveyController.js
"use strict";

const SurveyTemplate = require("../models/SurveyTemplate");
const SurveyResponse = require("../models/SurveyResponse");
const crypto = require("crypto");

const generateToken = () => crypto.randomUUID();
const hashIp = (ip) =>
  ip ? crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) : "";
const getIp = (req) =>
  req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "";

// ── GET definition by slug ───────────────────────────────────────────────────

exports.getDefinition = async (req, res) => {
  try {
    const now = new Date();
    const template = await SurveyTemplate.findOne({
      slug: req.params.slug,
      isActive: true,
      $or: [
        { startDate: null, endDate: null },
        { startDate: { $lte: now }, endDate: null },
        { startDate: null, endDate: { $gte: now } },
        { startDate: { $lte: now }, endDate: { $gte: now } },
      ],
    }).lean();

    if (!template) {
      return res
        .status(404)
        .json({ success: false, message: "پرسشنامه فعالی یافت نشد" });
    }

    // Filter active items
    template.questions = (template.questions || [])
      .filter((q) => q.isActive)
      .sort((a, b) => a.order - b.order);
    template.mtmQuestions = (template.mtmQuestions || [])
      .filter((q) => q.isActive)
      .sort((a, b) => a.order - b.order);
    template.demographics = (template.demographics || [])
      .filter((d) => d.isActive)
      .sort((a, b) => a.order - b.order);
    template.stages = (template.stages || []).sort((a, b) => a.order - b.order);

    // Don't send participant list to frontend (security)
    delete template.participants;

    res.json({ success: true, template });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── POST start ───────────────────────────────────────────────────────────────

exports.start = async (req, res) => {
  try {
    const { slug, userAgent, screenSize } = req.body;
    const template = await SurveyTemplate.findOne({ slug, isActive: true });
    if (!template) {
      return res
        .status(404)
        .json({ success: false, message: "پرسشنامه پیدا نشد" });
    }

    // Check schedule
    const now = new Date();
    if (template.startDate && now < template.startDate) {
      return res
        .status(400)
        .json({ success: false, message: "پرسشنامه هنوز شروع نشده" });
    }
    if (template.endDate && now > template.endDate) {
      return res
        .status(400)
        .json({ success: false, message: "مهلت پرسشنامه تمام شده" });
    }

    // Check access mode — public surveys start normally
    if (template.accessMode === "restricted") {
      return res.status(400).json({
        success: false,
        message: "این پرسشنامه محدود است. لطفاً از طریق فرم ورود اقدام کنید.",
        requiresLogin: true,
      });
    }

    const sessionToken = generateToken();
    const response = await SurveyResponse.create({
      templateId: template._id,
      sessionToken,
      status: "not_started",
      currentStep: "landing",
      startedAt: new Date(),
      lastUpdatedAt: new Date(),
      metadata: {
        userAgent: userAgent || req.headers["user-agent"] || "",
        screenSize: screenSize || "",
        resumeCount: 0,
        ipHash: hashIp(getIp(req)),
      },
    });

    res.status(201).json({ success: true, sessionToken, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── POST verify participant & start (for restricted surveys) ─────────────────

exports.verifyAndStart = async (req, res) => {
  try {
    const { slug, phoneNumber, userAgent, screenSize } = req.body;
    // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
    const nationalCode = req.body.nationalCode || "";

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: "شماره تلفن الزامی است",
      });
    }
    // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
    // if (!nationalCode) {
    //   return res.status(400).json({
    //     success: false,
    //     message: "کد ملی الزامی است",
    //   });
    // }

    const template = await SurveyTemplate.findOne({ slug, isActive: true });
    if (!template) {
      return res
        .status(404)
        .json({ success: false, message: "پرسشنامه پیدا نشد" });
    }

    // Check schedule
    const now = new Date();
    if (template.startDate && now < template.startDate) {
      return res
        .status(400)
        .json({ success: false, message: "پرسشنامه هنوز شروع نشده" });
    }
    if (template.endDate && now > template.endDate) {
      return res
        .status(400)
        .json({ success: false, message: "مهلت پرسشنامه تمام شده" });
    }

    // Must be restricted
    if (template.accessMode !== "restricted") {
      return res.status(400).json({
        success: false,
        message: "این پرسشنامه عمومی است و نیاز به ورود ندارد",
      });
    }

    // Find participant — فعلاً فقط با شماره تلفن
    const phone = phoneNumber.trim();
    const natCode = nationalCode.trim();

    const participant = template.participants.find((p) => {
      const phoneMatch = p.phoneNumber === phone;
      const isActiveParticipant = p.isActive !== false;
      // TODO: وقتی کد ملی اجباری شد این خط را جایگزین کنید:
      // return phoneMatch && p.nationalCode === natCode && isActiveParticipant;
      return phoneMatch && isActiveParticipant;
    });

    if (!participant) {
      return res.status(403).json({
        success: false,
        message:
          template.loginConfig?.errorMessage ||
          "شماره تلفن شما در لیست شرکت‌کنندگان یافت نشد",
      });
    }

    // Check if already has a response — فعلاً فقط با شماره تلفن
    const existingQuery = {
      templateId: template._id,
      "participantInfo.phoneNumber": phone,
    };
    // TODO: وقتی کد ملی اجباری شد این خط را اضافه کنید:
    // existingQuery["participantInfo.nationalCode"] = natCode;

    const existingResponse = await SurveyResponse.findOne(existingQuery);

    if (existingResponse) {
      // If completed, don't allow re-entry
      if (existingResponse.status === "completed") {
        return res.status(400).json({
          success: false,
          message: "شما قبلاً این پرسشنامه را تکمیل کرده‌اید",
          alreadyCompleted: true,
        });
      }

existingResponse.metadata = existingResponse.metadata || {};
existingResponse.metadata.resumeCount =
  (existingResponse.metadata.resumeCount || 0) + 1;
existingResponse.lastUpdatedAt = new Date();
await existingResponse.save();

const responseObj = existingResponse.toObject();
if (responseObj.mainResponses instanceof Map) {
  responseObj.mainResponses = Object.fromEntries(responseObj.mainResponses);
}
return res.json({
  success: true,
  sessionToken: existingResponse.sessionToken,
  response: responseObj,
  resumed: true,
});
    }

    // Create new response
    const sessionToken = generateToken();
    const response = await SurveyResponse.create({
      templateId: template._id,
      sessionToken,
      status: "not_started",
      currentStep: "landing",
      startedAt: new Date(),
      lastUpdatedAt: new Date(),
      participantId: participant.participantId || null,
      participantInfo: {
        fullName: participant.fullName,
        phoneNumber: phone,
        nationalCode: natCode,
      },
      metadata: {
        userAgent: userAgent || req.headers["user-agent"] || "",
        screenSize: screenSize || "",
        resumeCount: 0,
        ipHash: hashIp(getIp(req)),
      },
    });

    res.status(201).json({ success: true, sessionToken, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── GET by token ─────────────────────────────────────────────────────────────

exports.getByToken = async (req, res) => {
  try {
    const response = await SurveyResponse.findOne({
      sessionToken: req.params.token,
    });
    if (!response) {
      return res.status(404).json({ success: false, message: "یافت نشد" });
    }

    // ★ FIXED: mainResponses را به Object تبدیل کن
    const responseObj = response.toObject();
    if (responseObj.mainResponses instanceof Map) {
      responseObj.mainResponses = Object.fromEntries(responseObj.mainResponses);
    } else if (response.mainResponses instanceof Map) {
      responseObj.mainResponses = Object.fromEntries(response.mainResponses);
    }

    if (["in_progress", "paused"].includes(response.status)) {
      response.metadata = response.metadata || {};
      response.metadata.resumeCount =
        (response.metadata.resumeCount || 0) + 1;
      response.lastUpdatedAt = new Date();
      await response.save();
    }

    res.json({ success: true, response: responseObj });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
// ── PATCH update ─────────────────────────────────────────────────────────────

const ALLOWED = [
  "status",
  "currentStep",
  "currentQuestionIndex",
  "currentMTMIndex",
  "demographics",
  "mainResponses",
  "mtmResponses",
  "metadata",
];

exports.update = async (req, res) => {
  try {
    const existing = await SurveyResponse.findOne({
      sessionToken: req.params.token,
    });
    if (!existing) return res.status(404).json({ success: false });
    if (existing.status === "completed") {
      return res
        .status(400)
        .json({ success: false, message: "قبلاً ثبت شده" });
    }

    const clean = {};
    ALLOWED.forEach((k) => {
      if (req.body[k] !== undefined) clean[k] = req.body[k];
    });
    clean.lastUpdatedAt = new Date();

    // اگر status هنوز not_started بود و داده‌ای رسید → in_progress
    if (
      existing.status === "not_started" &&
      (clean.demographics || clean.mainResponses || clean.mtmResponses)
    ) {
      clean.status = "in_progress";
    }

    // ★ FIXED: merge mainResponses به جای replace
    if (clean.mainResponses) {
      const prev =
        existing.mainResponses instanceof Map
          ? Object.fromEntries(existing.mainResponses)
          : existing.mainResponses || {};
      // اطمینان از اینکه مقادیر null/undefined نپرن
      const incoming = {};
      Object.entries(clean.mainResponses).forEach(([k, v]) => {
        if (v !== undefined) incoming[k] = v;
      });
      clean.mainResponses = { ...prev, ...incoming };
    }

    // ★ FIXED: merge demographics
    if (clean.demographics) {
      const prevDemo = existing.demographics || {};
      clean.demographics = { ...prevDemo, ...clean.demographics };
    }

    // ★ FIXED: merge mtmResponses - جایگزین کردن بر اساس questionCode
    if (clean.mtmResponses && Array.isArray(clean.mtmResponses)) {
      const prevMTM = existing.mtmResponses || [];
      const incomingMap = {};
      clean.mtmResponses.forEach((r) => {
        if (r.questionCode) incomingMap[r.questionCode] = r;
      });
      // ادغام: قدیمی‌هایی که در incoming نیستن حفظ می‌شن
      const mergedMTM = prevMTM
        .filter((r) => !incomingMap[r.questionCode])
        .concat(Object.values(incomingMap));
      clean.mtmResponses = mergedMTM;
    }

    const response = await SurveyResponse.findOneAndUpdate(
      { sessionToken: req.params.token },
      { $set: clean },
      { new: true }
    );

    res.json({ success: true, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
// ── POST submit ──────────────────────────────────────────────────────────────

exports.submit = async (req, res) => {
  try {
    const existing = await SurveyResponse.findOne({
      sessionToken: req.params.token,
    });
    if (!existing) return res.status(404).json({ success: false });
    if (existing.status === "completed") {
      return res.json({
        success: true,
        message: "قبلاً ثبت شده",
        response: existing,
      });
    }

    const now = new Date();
    const response = await SurveyResponse.findOneAndUpdate(
      { sessionToken: req.params.token },
      {
        $set: {
          status: "completed",
          currentStep: "submitted",
          completedAt: now,
          lastUpdatedAt: now,
          "metadata.totalTimeSeconds": Math.floor(
            (now - new Date(existing.startedAt)) / 1000
          ),
        },
      },
      { new: true }
    );

    res.json({ success: true, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── POST getMySurveys ────────────────────────────────────────────────────────

exports.getMySurveys = async (req, res) => {
  try {
    const { phoneNumber, nationalCode } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: "شماره تلفن الزامی است",
      });
    }
    // TODO: فعلاً کد ملی اجباری نیست - بعداً فعال شود
    // if (!nationalCode) {
    //   return res.status(400).json({
    //     success: false,
    //     message: "کد ملی الزامی است",
    //   });
    // }

    const phone   = String(phoneNumber).trim();
    const natCode = String(nationalCode || "").trim();

    const now = new Date();

    // پیدا کردن همه پرسشنامه‌هایی که این کاربر در آن‌ها ثبت شده
    // TODO: فعلاً فقط با شماره تلفن فیلتر می‌شود - بعداً کد ملی هم اضافه شود
    const templates = await SurveyTemplate.find({
      isActive: true,
      accessMode: "restricted",
      "participants.phoneNumber": phone,
      // TODO: وقتی کد ملی اجباری شد این خط را اضافه کنید:
      // "participants.nationalCode": natCode,
      "participants.isActive": { $ne: false },
      $or: [
        { startDate: null, endDate: null },
        { startDate: { $lte: now }, endDate: null },
        { startDate: null, endDate: { $gte: now } },
        { startDate: { $lte: now }, endDate: { $gte: now } },
      ],
    })
      .select(
        "title slug organization description estimatedMinutes " +
          "startDate endDate landingConfig accessMode loginConfig"
      )
      .lean();

    // بررسی وضعیت پاسخ هر پرسشنامه
    const enriched = await Promise.all(
      templates.map(async (t) => {
        // TODO: فعلاً فقط با شماره تلفن پیدا می‌شود
        const responseQuery = {
          templateId: t._id,
          "participantInfo.phoneNumber": phone,
          // TODO: وقتی کد ملی اجباری شد این خط را اضافه کنید:
          // "participantInfo.nationalCode": natCode,
        };

        const response = await SurveyResponse.findOne(responseQuery)
          .select("status currentStep completedAt startedAt sessionToken")
          .lean();

        return {
          _id: t._id,
          title: t.title,
          slug: t.slug,
          organization: t.organization || "",
          description: t.description || "",
          estimatedMinutes: t.estimatedMinutes || 30,
          startDate: t.startDate || null,
          endDate: t.endDate || null,
          heroIcon: t.landingConfig?.heroIcon || "📊",
          heroColor: t.landingConfig?.heroColor || "#6366F1",
          responseStatus: response?.status || null,
          sessionToken: response?.sessionToken || null,
          completedAt: response?.completedAt || null,
          startedAt: response?.startedAt || null,
          currentStep: response?.currentStep || null,
        };
      })
    );

    res.json({
      success: true,
      surveys: enriched,
      total: enriched.length,
    });
  } catch (err) {
    console.error("[getMySurveys]", err);
    res.status(500).json({ success: false, message: err.message });
  }
};