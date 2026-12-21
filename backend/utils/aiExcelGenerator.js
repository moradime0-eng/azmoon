'use strict';

const ExcelJS = require('exceljs');

// ════════════════════════════════════════════════════════
// Style helpers
// ════════════════════════════════════════════════════════

const HEADER_FILL = {
  type:    'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF4F46E5' },
};

const HEADER_FONT = {
  bold:  true,
  color: { argb: 'FFFFFFFF' },
  size:  12,
};

const CELL_BORDER = {
  top:    { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left:   { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right:  { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

function rowFill(index) {
  return {
    type:    'pattern',
    pattern: 'solid',
    fgColor: { argb: index % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' },
  };
}

function applyHeaderRow(row) {
  row.eachCell((cell) => {
    cell.font      = HEADER_FONT;
    cell.fill      = HEADER_FILL;
    cell.alignment = {
      horizontal:   'center',
      vertical:     'middle',
      readingOrder: 'rtl',
    };
    cell.border = CELL_BORDER;
  });
  row.height = 30;
}

function applyDataRow(row, index) {
  row.eachCell((cell) => {
    cell.fill      = rowFill(index);
    cell.border    = CELL_BORDER;
    cell.alignment = {
      horizontal:   'right',
      vertical:     'middle',
      readingOrder: 'rtl',
      wrapText:     true,
    };
  });
  row.height = 28;
}

// ════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════

function typeLabel(type) {
  const map = {
    test:        'تستی',
    descriptive: 'تشریحی',
    numerical:  'عددی',
  };
  return map[type] || type;
}

function safeStr(val) {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function safeNum(val, fallback = '') {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ════════════════════════════════════════════════════════
// 1. Questions Excel (فرمت import به بانک سوال)
// ════════════════════════════════════════════════════════

async function questionsToExcelBuffer(questions, meta = {}) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('questionsToExcelBuffer: questions array is empty or invalid');
  }

  console.log(
    `[ExcelGenerator] Building Questions Excel: ${questions.length} questions, ` +
    `topic="${meta.topic || '?'}"`
  );

  const workbook    = new ExcelJS.Workbook();
  workbook.creator  = 'AI Question Generator';
  workbook.created  = new Date();
  workbook.modified = new Date();

  // ── Sheet 1: Questions ──────────────────────────────
  const sheet = workbook.addWorksheet('سوالات');
  sheet.views = [{ state: 'frozen', ySplit: 1, rightToLeft: true }];

  sheet.columns = [
    { key: 'order',         header: 'ترتیب',           width: 8  },
    { key: 'questionText',  header: 'متن سوال',         width: 50 },
    { key: 'questionType',  header: 'نوع سوال',         width: 12 },
    { key: 'option1',       header: 'گزینه 1',          width: 25 },
    { key: 'option2',       header: 'گزینه 2',          width: 25 },
    { key: 'option3',       header: 'گزینه 3',          width: 25 },
    { key: 'option4',       header: 'گزینه 4',          width: 25 },
    { key: 'correctOption', header: 'شماره پاسخ صحیح', width: 15 },
    { key: 'correctAnswer', header: 'پاسخ عددی',        width: 12 },
    { key: 'tolerance',     header: 'تلرانس',           width: 10 },
    { key: 'unit',          header: 'واحد',             width: 10 },
    { key: 'weight',        header: 'بارم',             width: 8  },
    { key: 'answerGuide',   header: 'راهنمای تصحیح',   width: 40 },
  ];

  applyHeaderRow(sheet.getRow(1));

  questions.forEach((q, i) => {
    try {
      if (!q || typeof q !== 'object') return;

      const options = Array.isArray(q.options) ? q.options : [];

      let correctOption = '';
      if (q.questionType === 'test' && options.length > 0) {
        const idx = options.findIndex((o) => o && o.isCorrect === true);
        if (idx !== -1) correctOption = idx + 1;
      }

      const row = sheet.addRow({
        order:         safeNum(q.order, i),
        questionText:  safeStr(q.questionText),
        questionType:  typeLabel(safeStr(q.questionType)),
        option1:       safeStr(options[0]?.text),
        option2:       safeStr(options[1]?.text),
        option3:       safeStr(options[2]?.text),
        option4:       safeStr(options[3]?.text),
        correctOption,
        correctAnswer:
          q.questionType === 'numerical' ? safeNum(q.correctAnswer, '') : '',
        tolerance:
          q.questionType === 'numerical' ? safeNum(q.numericalTolerance, 0) : '',
        unit:        safeStr(q.unit),
        weight:      safeNum(q.weight, 1),
        answerGuide: safeStr(q.answerGuide),
      });

      applyDataRow(row, i);
    } catch (err) {
      console.error(`[ExcelGenerator] Error on question[${i}]:`, err.message);
    }
  });

  // ── Sheet 2: Metadata ───────────────────────────────
  const metaSheet   = workbook.addWorksheet('اطلاعات تولید');
  metaSheet.views   = [{ rightToLeft: true }];
  metaSheet.columns = [{ key: 'key', width: 25 }, { key: 'value', width: 50 }];

  applyHeaderRow(metaSheet.addRow(['فیلد', 'مقدار']));

  [
    ['موضوع',          safeStr(meta.topic)      || '—'],
    ['نوع سوال',       typeLabel(safeStr(meta.questionType) || 'mixed')],
    ['سطح دشواری',     safeStr(meta.difficulty) || '—'],
    ['زبان',           meta.language === 'fa' ? 'فارسی' : 'انگلیسی'],
    ['تعداد سوالات',   questions.length],
    ['تاریخ تولید',    new Date().toLocaleDateString('fa-IR')],
    ['تولید شده توسط', 'هوش مصنوعی — OpenRouter'],
  ].forEach((r, i) => applyDataRow(metaSheet.addRow(r), i));

  console.log('[ExcelGenerator] Questions buffer ready');
  return workbook.xlsx.writeBuffer();
}

// ════════════════════════════════════════════════════════
// 2. Dataset Excel (پاسخ‌نامه AI — فرمت import به دیتاست)
// ════════════════════════════════════════════════════════

/**
 * سوالات AI را به فرمت dataset اکسل تبدیل می‌کند.
 * این فرمت با importDatasetsFromExcel در ExcelTemplateService سازگار است.
 *
 * فرمت خروجی:
 *   سطر 1: هدر   — ["عنوان دیتاست", "توضیحات", "Q1: ...", "Q2: ...", ...]
 *   سطر 2: نوع   — ["[نوع پاسخ]",   "",         "شماره گزینه", "عدد", ...]
 *   سطر 3: ID    — ["[questionId]",  "",         "AI-0", "AI-1", ...]
 *   سطر 4: پاسخ  — ["عنوان dataset", "موضوع",   "1",    "9.8",  ...]
 */
async function aiQuestionsToDatasetExcelBuffer(questions, meta = {}) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('aiQuestionsToDatasetExcelBuffer: questions array is empty');
  }

  // فقط سوالات test و numerical
  const answerable = questions.filter(
    (q) => q.questionType === 'test' || q.questionType === 'numerical'
  );

  if (answerable.length === 0) {
    throw new Error('هیچ سوال تستی یا عددی برای ساخت dataset وجود ندارد');
  }

  const topic        = safeStr(meta.topic) || 'AI';
  const datasetTitle = safeStr(meta.datasetTitle) || `پاسخ‌نامه AI — ${topic}`;

  console.log(
    `[ExcelGenerator] Building Dataset Excel: ${answerable.length} answerable questions`
  );

  const workbook   = new ExcelJS.Workbook();
  workbook.creator = 'AI Dataset Generator';
  workbook.created = new Date();

  // ══ Sheet 1: دیتاست‌ها (فرمت import) ═══════════════
  const dsSheet = workbook.addWorksheet('دیتاست‌ها');
  dsSheet.views = [{ rightToLeft: true }];

  // ── سطر 1: هدر ────────────────────────────────────
  const headerValues = ['عنوان دیتاست', 'توضیحات'];
  answerable.forEach((q, i) => {
    const plain = stripHtml(safeStr(q.questionText)).substring(0, 25);
    headerValues.push(`Q${i + 1}: ${plain}`);
  });

  const row1 = dsSheet.addRow(headerValues);
  row1.eachCell((cell) => {
    cell.font      = HEADER_FONT;
    cell.fill      = HEADER_FILL;
    cell.border    = CELL_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
  });
  row1.height = 30;

  // ── سطر 2: نوع پاسخ ────────────────────────────────
  const typeValues = ['[نوع پاسخ]', ''];
  answerable.forEach((q) => {
    typeValues.push(q.questionType === 'test' ? 'شماره گزینه (1 تا N)' : 'عدد');
  });

  const row2 = dsSheet.addRow(typeValues);
  row2.eachCell((cell) => {
    cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3CD' } };
    cell.border    = CELL_BORDER;
    cell.font      = { italic: true, color: { argb: 'FF856404' }, size: 11 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  row2.height = 22;

  // ── سطر 3: شناسه سوال ──────────────────────────────
  const idValues = ['[questionId]', ''];
  answerable.forEach((_, i) => {
    idValues.push(`AI-${i}`);
  });

  const row3 = dsSheet.addRow(idValues);
  row3.eachCell((cell) => {
    cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FD' } };
    cell.border    = CELL_BORDER;
    cell.font      = { italic: true, size: 10, color: { argb: 'FF1565C0' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  row3.height = 20;

  // ── سطر 4: پاسخ‌های AI ─────────────────────────────
  const answerValues = [datasetTitle, topic];

  answerable.forEach((q) => {
    if (q.questionType === 'test') {
      const options    = Array.isArray(q.options) ? q.options : [];
      const correctIdx = options.findIndex((o) => o && o.isCorrect === true);
      answerValues.push(correctIdx !== -1 ? String(correctIdx + 1) : '');
    } else {
      // numerical
      const val = q.correctAnswer;
      answerValues.push(
        val !== null && val !== undefined && Number.isFinite(Number(val))
          ? String(val)
          : ''
      );
    }
  });

  const row4 = dsSheet.addRow(answerValues);
  row4.eachCell((cell, colNum) => {
    cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDF4' } };
    cell.border    = CELL_BORDER;
    cell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl' };
    if (colNum > 2) {
      cell.font = { bold: true, color: { argb: 'FF1B5E20' }, size: 12 };
    }
  });
  row4.height = 30;

  // ── عرض ستون‌ها ────────────────────────────────────
  dsSheet.getColumn(1).width = 35;
  dsSheet.getColumn(2).width = 30;
  for (let i = 3; i <= 2 + answerable.length; i++) {
    dsSheet.getColumn(i).width = 18;
  }

  // ══ Sheet 2: جزئیات پاسخ‌نامه ══════════════════════
  const detailSheet = workbook.addWorksheet('جزئیات پاسخ‌نامه');
  detailSheet.views = [{ rightToLeft: true }];

  detailSheet.columns = [
    { key: 'num',      header: 'ردیف',           width: 7  },
    { key: 'type',     header: 'نوع',            width: 10 },
    { key: 'question', header: 'متن سوال',       width: 50 },
    { key: 'answer',   header: 'پاسخ صحیح',     width: 22 },
    { key: 'options',  header: 'گزینه‌ها',       width: 55 },
    { key: 'guide',    header: 'راهنمای تصحیح', width: 45 },
  ];
  applyHeaderRow(detailSheet.getRow(1));

  answerable.forEach((q, i) => {
    const options    = Array.isArray(q.options) ? q.options : [];
    let   answerText = '';
    let   optsText   = '';

    if (q.questionType === 'test') {
      const correctIdx = options.findIndex((o) => o && o.isCorrect === true);
      if (correctIdx !== -1) {
        answerText = `گزینه ${correctIdx + 1} — ${safeStr(options[correctIdx]?.text)}`;
      }
      optsText = options
        .map((o, idx) => `${idx + 1}) ${safeStr(o?.text)}`)
        .join(' | ');
    } else {
      const val = q.correctAnswer;
      answerText = (val !== null && val !== undefined)
        ? `${val}${q.unit ? ' ' + q.unit : ''}${q.numericalTolerance ? ' (±' + q.numericalTolerance + ')' : ''}`
        : '—';
    }

    const row = detailSheet.addRow({
      num:      i + 1,
      type:     typeLabel(q.questionType),
      question: stripHtml(safeStr(q.questionText)),
      answer:   answerText,
      options:  optsText,
      guide:    safeStr(q.answerGuide),
    });
    applyDataRow(row, i);
  });

  // ══ Sheet 3: راهنمای استفاده ════════════════════════
  const guideSheet = workbook.addWorksheet('راهنمای استفاده');
  guideSheet.views = [{ rightToLeft: true }];
  guideSheet.columns = [{ key: 'k', width: 28 }, { key: 'v', width: 70 }];

  applyHeaderRow(guideSheet.addRow(['موضوع', 'توضیح']));

  [
    ['هدف این فایل',    'ایمپورت پاسخ‌های AI به عنوان Dataset در بانک سوال'],
    ['شیت اصلی',        'دیتاست‌ها — این شیت را برای import استفاده کنید'],
    ['شیت جزئیات',      'جزئیات پاسخ‌نامه — فقط برای مرور'],
    ['',                ''],
    ['مرحله ۱',         'سوالات AI را در یک بانک سوال ذخیره کنید'],
    ['مرحله ۲',         'وارد بانک سوال شده → بخش دیتاست'],
    ['مرحله ۳',         'دکمه «ایمپورت دیتاست» را بزنید'],
    ['مرحله ۴',         'این فایل را انتخاب کنید'],
    ['مرحله ۵',         'پاسخ‌نامه AI به عنوان Dataset ثبت می‌شود'],
    ['',                ''],
    ['⚠️ نکته ۱',       'ترتیب سوالات بانک باید همان ترتیب AI باشد'],
    ['⚠️ نکته ۲',       'برای سوالات تستی: شماره گزینه از ۱ شروع می‌شود'],
    ['⚠️ نکته ۳',       'سوالات تشریحی در dataset ثبت نمی‌شوند'],
    ['⚠️ نکته ۴',       `موضوع: ${topic}`],
    ['⚠️ نکته ۵',       `تاریخ: ${new Date().toLocaleDateString('fa-IR')}`],
  ].forEach((r, i) => applyDataRow(guideSheet.addRow(r), i));

  console.log('[ExcelGenerator] Dataset buffer ready');
  return workbook.xlsx.writeBuffer();
}

// ════════════════════════════════════════════════════════
// Send Excel response
// ════════════════════════════════════════════════════════

function sendExcelResponse(res, buffer, filename = 'ai-questions') {
  const safeName = filename
    .replace(/[^a-zA-Z0-9\u0600-\u06FF\s_-]/g, '_')
    .slice(0, 80);

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(`${safeName}.xlsx`)}`
  );
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
}

module.exports = {
  questionsToExcelBuffer,
  aiQuestionsToDatasetExcelBuffer,
  sendExcelResponse,
};