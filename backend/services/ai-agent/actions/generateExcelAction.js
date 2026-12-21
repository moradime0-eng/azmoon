"use strict";

const ExcelJS = require("exceljs");

/**
 * @param {object} params
 * @param {string} params.title عنوان شیت
 * @param {Array<string>} params.headers سرستون‌ها
 * @param {Array<Array>} params.rows ردیف‌های داده
 * @param {string} [params.sheetName] نام شیت
 * @returns {Promise<Buffer>}
 */
async function buildExcel({ title, headers, rows, sheetName = "Sheet1" }) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(sheetName, {
    views: [{ rightToLeft: true }],
  });

  // ── عنوان ─────────────────────────────────────────────
  worksheet.mergeCells(1, 1, 1, headers.length);
  const titleCell = worksheet.getCell("A1");
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };
  titleCell.alignment = {
    horizontal: "center",
    vertical: "middle",
    wrapText: true,
  };
  worksheet.getRow(1).height = 30;

  // ── سرستون‌ها ─────────────────────────────────────────
  const headerRow = worksheet.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF5B9BD5" },
    };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FFBDD7EE" } },
      bottom: { style: "thin", color: { argb: "FFBDD7EE" } },
      left: { style: "thin", color: { argb: "FFBDD7EE" } },
      right: { style: "thin", color: { argb: "FFBDD7EE" } },
    };
  });
  worksheet.getRow(2).height = 25;

  // ── داده‌ها ───────────────────────────────────────────
  rows.forEach((rowData, i) => {
    const row = worksheet.addRow(rowData);
    const isEven = i % 2 === 0;
    row.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: isEven ? "FFDDE8F5" : "FFFFFFFF" },
      };
      cell.alignment = { vertical: "middle", wrapText: true };
      cell.border = {
        top: { style: "hair", color: { argb: "FFBDD7EE" } },
        bottom: { style: "hair", color: { argb: "FFBDD7EE" } },
        left: { style: "hair", color: { argb: "FFBDD7EE" } },
        right: { style: "hair", color: { argb: "FFBDD7EE" } },
      };
    });
    row.height = 20;
  });

  // ── عرض ستون‌ها خودکار ───────────────────────────────
  worksheet.columns.forEach((col, idx) => {
    let maxLen = String(headers[idx] || "").length;
    rows.forEach((r) => {
      const val = String(r[idx] || "");
      if (val.length > maxLen) maxLen = val.length;
    });
    col.width = Math.min(Math.max(maxLen + 4, 12), 60);
  });

  // ── freeze header ─────────────────────────────────────
  worksheet.views = [{ state: "frozen", ySplit: 2 }];

  return workbook.xlsx.writeBuffer();
}

async function execute(params) {
  const { title, headers, rows, sheetName, filename } = params;

  if (!headers || !Array.isArray(headers) || headers.length === 0) {
    throw new Error("headers الزامی است.");
  }
  if (!rows || !Array.isArray(rows) || rows.length === 0) {
    throw new Error("rows الزامی است.");
  }

  const buffer = await buildExcel({
    title: title || "داده‌ها",
    headers,
    rows,
    sheetName: sheetName || "Sheet1",
  });

  return {
    buffer,
    filename: filename || `export_${Date.now()}.xlsx`,
    title: title || "داده‌ها",
    rowCount: rows.length,
  };
}

module.exports = { execute, buildExcel };
