// routes/surveyMusic.js
"use strict";

const express = require("express");
const router = express.Router();
const uploadCtrl = require("../controllers/surveyUploadController");

// ★ OPTIONS preflight
router.options("/stream/:fileId", (req, res) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type",
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
  });
  res.status(200).end();
});

// ★ Stream عمومی — بدون auth
router.get("/stream/:fileId", uploadCtrl.streamMusic);
router.head("/stream/:fileId", uploadCtrl.streamMusic);

module.exports = router;