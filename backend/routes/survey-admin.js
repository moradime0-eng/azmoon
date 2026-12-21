
const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const adminOnly = require("../middleware/adminOnly");
const ctrl = require("../controllers/surveyAdminController");
const analyticsCtrl = require("../controllers/surveyAnalyticsController");
const uploadCtrl = require("../controllers/surveyUploadController");

router.use(auth, adminOnly);

// ══════════════════════════════════════════════════════════
// ★ NEW PAGINATED ENDPOINTS (MUST BE AT THE TOP)
// ══════════════════════════════════════════════════════════
router.get("/templates/:id/stages/list", ctrl.listStagesPaginated);
router.get("/templates/:id/demographics/list", ctrl.listDemographicsPaginated);
router.get("/templates/:id/questions/list", ctrl.listQuestionsPaginated);
router.get("/templates/:id/mtm/list", ctrl.listMTMPaginated);
router.get("/templates/:id/participants/list", ctrl.listParticipantsPaginated);

// ── Templates CRUD ────────────────────────────────────────
router.get("/templates", ctrl.listTemplates);
router.get("/templates/:id", ctrl.getTemplate);
router.post("/templates", ctrl.createTemplate);
router.patch("/templates/:id", ctrl.updateTemplate);
router.delete("/templates/:id", ctrl.deleteTemplate);
router.post("/templates/:id/duplicate", ctrl.duplicateTemplate);

// ── Demographics ──────────────────────────────────────────
router.post("/templates/:id/demographics", ctrl.addDemographic);
router.patch("/templates/:id/demographics/:fieldId", ctrl.updateDemographic);
router.delete("/templates/:id/demographics/:fieldId", ctrl.deleteDemographic);
router.post("/templates/:id/demographics/bulk", ctrl.bulkImportDemographics);

// ── Stages ────────────────────────────────────────────────
router.post("/templates/:id/stages", ctrl.addStage);
router.patch("/templates/:id/stages/:stageId", ctrl.updateStage);
router.delete("/templates/:id/stages/:stageId", ctrl.deleteStage);

// ── Questions ─────────────────────────────────────────────
router.post("/templates/:id/questions", ctrl.addQuestion);
router.patch("/templates/:id/questions/:questionId", ctrl.updateQuestion);
router.delete("/templates/:id/questions/:questionId", ctrl.deleteQuestion);
router.post("/templates/:id/questions/bulk", ctrl.bulkImportQuestions);
router.post("/templates/:id/questions/reorder", ctrl.reorderQuestions);

// ── MTM ───────────────────────────────────────────────────
router.post("/templates/:id/mtm", ctrl.addMTM);
router.patch("/templates/:id/mtm/:mtmId", ctrl.updateMTM);
router.delete("/templates/:id/mtm/:mtmId", ctrl.deleteMTM);
router.post("/templates/:id/mtm/bulk", ctrl.bulkImportMTM);

// ── Participants ──────────────────────────────────────────
router.get("/templates/:id/participants", ctrl.listParticipants);
router.post("/templates/:id/participants", ctrl.addParticipant);
router.patch(
  "/templates/:id/participants/:participantId",
  ctrl.updateParticipant,
);
router.delete(
  "/templates/:id/participants/:participantId",
  ctrl.deleteParticipant,
);
router.post("/templates/:id/participants/bulk", ctrl.bulkImportParticipants);
router.post(
  "/templates/:id/participants/import-global",
  ctrl.importFromGlobalParticipants,
);

// ── Music upload (GridFS) ─────────────────────────────────
router.post("/templates/:id/upload-music", uploadCtrl.uploadMusic);
router.delete("/templates/:id/delete-music", uploadCtrl.deleteMusic);

// ── Responses ─────────────────────────────────────────────
router.get("/templates/:id/responses", ctrl.listResponses);
router.get("/templates/:id/stats", ctrl.getStats);
router.get("/templates/:id/export", ctrl.exportResponses);
router.get("/responses/:responseId", ctrl.getResponseDetail);
router.delete("/responses/:responseId", ctrl.deleteResponse);

// ── Analytics ─────────────────────────────────────────────
router.get("/templates/:id/analytics", analyticsCtrl.getFullAnalytics);
router.get("/templates/:id/analytics/crosstab", analyticsCtrl.getCrossTab);
router.get(
  "/templates/:id/analytics/export",
  analyticsCtrl.exportAnalyticsExcel,
);

module.exports = router;
