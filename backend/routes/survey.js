// backend/routes/survey.js
const express = require("express");
const router = express.Router();
const ctrl = require("../controllers/surveyController");

router.get("/definition/:slug", ctrl.getDefinition);
router.post("/start", ctrl.start);
router.post("/verify-and-start", ctrl.verifyAndStart);

// ★ NEW: پرسشنامه‌های مرتبط با شرکت‌کننده
router.post("/my-surveys", ctrl.getMySurveys);

router.post("/:token/submit", ctrl.submit);
router.patch("/:token", ctrl.update);
router.get("/:token", ctrl.getByToken);

module.exports = router;