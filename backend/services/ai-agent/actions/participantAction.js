"use strict";

const mongoose = require("mongoose");
const Participant = require("../../../models/Participant");
const Test = require("../../../models/Test");

function isValidObjectId(v) {
  return !!v && mongoose.Types.ObjectId.isValid(String(v));
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeRefText(v) {
  return String(v || "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[،]/g, ",")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

async function resolveTestRef(params = {}) {
  const { testId, testCode, testTitle } = params;

  if (testId && isValidObjectId(testId)) {
    const found = await Test.findById(testId).lean();
    if (found) return found;
  }

  if (testCode) {
    const code = String(testCode).trim().toUpperCase();
    const found = await Test.findOne({ testCode: code }).lean();
    if (found) return found;
  }

  if (testTitle) {
    const raw = String(testTitle).trim();

    let found = await Test.findOne({
      title: new RegExp(`^${escapeRegex(raw)}$`, "i"),
    }).lean();

    if (found) return found;

    const candidates = await Test.find()
      .select("title testCode participants")
      .limit(300)
      .lean();

    const wanted = normalizeRefText(raw);
    found =
      candidates.find((x) => normalizeRefText(x.title) === wanted) || null;
    if (found) return found;
  }

  return null;
}

function chunkArray(arr, size = 200) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

async function loadParticipantsByKeys(normalizedRows) {
  if (!normalizedRows.length) return [];

  const chunks = chunkArray(normalizedRows, 200);
  const results = [];

  for (const batch of chunks) {
    const or = batch.map((p) => ({
      phoneNumber: p.phoneNumber,
      nationalCode: p.nationalCode,
    }));

    const rows = await Participant.find({ $or: or })
      .select("fullName phoneNumber nationalCode isActive")
      .lean();

    results.push(...rows);
  }

  return results;
}

async function execute(params) {
  const rawParticipants = Array.isArray(params.participants)
    ? params.participants
    : [];

  console.log(
    "[ParticipantAction] Importing participants:",
    rawParticipants.length,
    "records",
  );

  if (rawParticipants.length === 0) {
    throw new Error("No participants to import");
  }

  const {
    normalizePhoneNumber,
    normalizeNationalCode,
    validatePhoneNumber,
    validateNationalCode,
  } = require("../../../utils/validators");

  const normalizedRows = [];
  const skipped = [];
  const errors = [];
  const seen = new Set();

  // ── Normalize + validate + dedupe داخل فایل ───────────
  for (const p of rawParticipants) {
    try {
      const fullName = String(p.fullName || "").trim();
      const phoneNumber = normalizePhoneNumber(p.phoneNumber);
      const nationalCode = normalizeNationalCode(p.nationalCode);

      if (!fullName) {
        skipped.push({ raw: p, reason: "Missing name" });
        continue;
      }

      if (!validatePhoneNumber(phoneNumber)) {
        skipped.push({ raw: p, reason: "Invalid phone" });
        continue;
      }

      if (!validateNationalCode(nationalCode)) {
        skipped.push({ raw: p, reason: "Invalid national code" });
        continue;
      }

      const key = `${phoneNumber}|${nationalCode}`;
      if (seen.has(key)) {
        skipped.push({ raw: p, reason: "Duplicate inside file" });
        continue;
      }
      seen.add(key);

      normalizedRows.push({
        fullName,
        phoneNumber,
        nationalCode,
      });
    } catch (err) {
      errors.push({ raw: p, error: err.message });
    }
  }

  if (normalizedRows.length === 0) {
    return {
      resourceType: "participant_group",
      resourceId: null,
      title: "No valid participants",
      imported: 0,
      skipped: skipped.length,
      errors: errors.length,
      assignedToTest: 0,
      alreadyInTest: 0,
      importedDetails: [],
      skippedDetails: skipped,
      errorDetails: errors,
      testId: null,
      testTitle: null,
    };
  }

  // ── Bulk upsert برای حجم زیاد ─────────────────────────
  const ops = normalizedRows.map((p) => ({
    updateOne: {
      filter: {
        phoneNumber: p.phoneNumber,
        nationalCode: p.nationalCode,
      },
      update: {
        $set: {
          fullName: p.fullName,
          phoneNumber: p.phoneNumber,
          nationalCode: p.nationalCode,
          isActive: true,
        },
      },
      upsert: true,
    },
  }));

  try {
    await Participant.bulkWrite(ops, { ordered: false });
  } catch (err) {
    console.error("[ParticipantAction] bulkWrite error:", err.message);

    if (err?.writeErrors?.length) {
      for (const we of err.writeErrors) {
        errors.push({
          raw: we.err?.op || null,
          error: we.errmsg || we.message || "Bulk write error",
        });
      }
    } else {
      errors.push({ error: err.message });
    }
  }

  // ── Load final imported participants ──────────────────
  const importedParticipants = await loadParticipantsByKeys(normalizedRows);

  // ── Assign to test if provided ────────────────────────
  let resolvedTest = null;
  let assignedToTest = 0;
  let alreadyInTest = 0;

  const hasTestReference = !!(
    params.testId ||
    params.testCode ||
    params.testTitle
  );

  if (hasTestReference) {
    resolvedTest = await resolveTestRef(params);

    if (!resolvedTest) {
      throw new Error("آزمون موردنظر یافت نشد.");
    }

    const existingKeys = new Set(
      (resolvedTest.participants || []).map((p) => {
        const phone = normalizePhoneNumber(p.phoneNumber || "");
        const code = normalizeNationalCode(p.nationalCode || "");
        return `${phone}|${code}`;
      }),
    );

    const newTestParticipants = [];

    for (const p of importedParticipants) {
      const key = `${normalizePhoneNumber(p.phoneNumber)}|${normalizeNationalCode(p.nationalCode)}`;

      if (existingKeys.has(key)) {
        alreadyInTest++;
        continue;
      }

      existingKeys.add(key);

      newTestParticipants.push({
        fullName: p.fullName,
        phoneNumber: p.phoneNumber,
        nationalCode: p.nationalCode,
        datasetId: params.datasetId || null,
      });
    }

    if (newTestParticipants.length > 0) {
      const updateOps = {
        $push: {
          participants: { $each: newTestParticipants },
        },
      };

      if (typeof resolvedTest.currentEnrolled === "number") {
        updateOps.$inc = { currentEnrolled: newTestParticipants.length };
      }

      await Test.findByIdAndUpdate(resolvedTest._id, updateOps);
      assignedToTest = newTestParticipants.length;
    }
  }

  return {
    resourceType: "participant_group",
    resourceId: resolvedTest ? String(resolvedTest._id) : null,
    title: resolvedTest
      ? `Imported ${importedParticipants.length} participants to ${resolvedTest.title}`
      : `Imported ${importedParticipants.length} participants`,
    imported: importedParticipants.length,
    skipped: skipped.length,
    errors: errors.length,
    assignedToTest,
    alreadyInTest,
    importedDetails: importedParticipants.map((p) => ({
      _id: p._id,
      fullName: p.fullName,
      phoneNumber: p.phoneNumber,
      nationalCode: p.nationalCode,
    })),
    skippedDetails: skipped,
    errorDetails: errors,
    testId: resolvedTest ? String(resolvedTest._id) : null,
    testTitle: resolvedTest ? resolvedTest.title : null,
  };
}

module.exports = { execute };
