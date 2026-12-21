import { Injectable } from "@angular/core";
import * as XLSX from "xlsx";
import { Dataset } from "../models/test.model";

@Injectable({
  providedIn: "root",
})
export class ExcelTemplateService {
  // ════════════════════════════════════════════
  //  قالب شرکت‌کنندگان
  // ════════════════════════════════════════════
  downloadParticipantsTemplate(): void {
    const workbook = XLSX.utils.book_new();
    const header = ["نام و نام خانوادگی", "شماره موبایل", "کد ملی"];
    const emptyRows = Array.from({ length: 200 }, () => ["", "", ""]);
    const mainSheet = XLSX.utils.aoa_to_sheet([header, ...emptyRows]);
    mainSheet["!cols"] = [{ wch: 30 }, { wch: 20 }, { wch: 18 }];
    this.setColumnAsText(mainSheet, 1, 200);
    this.setColumnAsText(mainSheet, 2, 200);
    XLSX.utils.book_append_sheet(workbook, mainSheet, "شرکت‌کنندگان");

    const guideData = [
      ["ستون", "توضیح", "اجباری", "نمونه"],
      [
        "نام و نام خانوادگی",
        "نام کامل شرکت‌کننده (حداقل ۳ حرف)",
        "بله",
        "علی محمدی",
      ],
      [
        "شماره موبایل",
        "شماره موبایل ۱۱ رقمی با ۰۹ شروع شود",
        "بله",
        "09123456789",
      ],
      ["کد ملی", "کد ملی ۱۰ رقمی", "بله", "0012345678"],
      ["", "", "", ""],
      ["⚠️ نکته ۱", "سطر اول (هدر) را تغییر ندهید", "", ""],
      ["⚠️ نکته ۲", "از سطر دوم به بعد اطلاعات را وارد کنید", "", ""],
      ["⚠️ نکته ۳", "فایل را فقط با فرمت xlsx ذخیره کنید", "", ""],
      ["⚠️ نکته ۴", "شماره موبایل حتماً با ۰۹ شروع شود", "", ""],
      ["⚠️ نکته ۵", "کد ملی دقیقاً ۱۰ رقم باشد", "", ""],
      ["⚠️ نکته ۶", "ستون‌ها را اضافه یا حذف نکنید", "", ""],
    ];
    const guideSheet = XLSX.utils.aoa_to_sheet(guideData);
    guideSheet["!cols"] = [{ wch: 24 }, { wch: 52 }, { wch: 12 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(workbook, guideSheet, "راهنما");
    XLSX.writeFile(workbook, "قالب-شرکت‌کنندگان.xlsx");
  }

  // ════════════════════════════════════════════
  //  قالب سوالات آزمون (با پاسخ)
  // ════════════════════════════════════════════
  downloadQuestionsTemplate(): void {
    const workbook = XLSX.utils.book_new();
    const header = [
      "متن سوال",
      "نوع سوال",
      "گزینه ۱",
      "گزینه ۲",
      "گزینه ۳",
      "گزینه ۴",
      "شماره پاسخ صحیح",
      "بارم",
      "ترتیب",
      "راهنمای تصحیح",
    ];
    const sampleRows = [
      [
        "پایتخت ایران کدام است؟",
        "test",
        "تهران",
        "شیراز",
        "تبریز",
        "اصفهان",
        "1",
        "1",
        "1",
        "",
      ],
      [
        "مفهوم کپسوله‌سازی را توضیح دهید",
        "descriptive",
        "",
        "",
        "",
        "",
        "",
        "2",
        "2",
        "پاسخ باید شامل مفهوم پنهان‌سازی داده باشد",
      ],
      [
        "شتاب گرانش زمین چند متر بر مجذور ثانیه است؟",
        "numerical",
        "",
        "",
        "",
        "",
        "9.8",
        "1",
        "3",
        "",
      ],
    ];
    const emptyRows = Array.from({ length: 97 }, () => [
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ]);
    const mainSheet = XLSX.utils.aoa_to_sheet([
      header,
      ...sampleRows,
      ...emptyRows,
    ]);
    mainSheet["!cols"] = [
      { wch: 44 },
      { wch: 16 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 18 },
      { wch: 10 },
      { wch: 10 },
      { wch: 34 },
    ];
    XLSX.utils.book_append_sheet(workbook, mainSheet, "سوالات");

    const guideData = [
      ["ستون", "توضیح", "اجباری", "نمونه"],
      [
        "متن سوال",
        "متن کامل سوال (حداقل ۵ کاراکتر)",
        "بله",
        "پایتخت ایران کدام است؟",
      ],
      [
        "نوع سوال",
        "فقط: test یا descriptive یا numerical (انگلیسی)",
        "بله",
        "test",
      ],
      ["گزینه ۱", "متن گزینه اول", "برای تستی: بله", "تهران"],
      ["گزینه ۲", "متن گزینه دوم", "برای تستی: بله", "شیراز"],
      ["گزینه ۳", "متن گزینه سوم", "برای تستی: خیر", "تبریز"],
      ["گزینه ۴", "متن گزینه چهارم", "برای تستی: خیر", "اصفهان"],
      [
        "شماره پاسخ صحیح",
        "عدد ۱ یا ۲ یا ۳ یا ۴ — برای عددی: عدد پاسخ",
        "برای تستی/عددی: بله",
        "1",
      ],
      ["بارم", "وزن نمره سوال (عدد مثبت)", "بله", "1"],
      ["ترتیب", "ترتیب نمایش سوال", "خیر", "1"],
      [
        "راهنمای تصحیح",
        "راهنمای ارزیابی برای سوال تشریحی",
        "خیر",
        "پاسخ کامل بنویسید",
      ],
      ["", "", "", ""],
      ["⚠️ نکته ۱", "سطر اول (هدر) را تغییر ندهید", "", ""],
      [
        "⚠️ نکته ۲",
        "سطرهای نمونه را پاک کنید و از سطر پنجم داده وارد کنید",
        "",
        "",
      ],
      [
        "⚠️ نکته ۳",
        "نوع سوال حتماً انگلیسی باشد: test یا descriptive یا numerical",
        "",
        "",
      ],
      ["⚠️ نکته ۴", "برای سوال تشریحی ستون‌های گزینه را خالی بگذارید", "", ""],
      [
        "⚠️ نکته ۵",
        "برای سوال عددی ستون‌های گزینه را خالی و پاسخ عددی را در ستون «شماره پاسخ صحیح» بنویسید",
        "",
        "",
      ],
      ["⚠️ نکته ۶", "فایل را فقط با فرمت xlsx ذخیره کنید", "", ""],
      ["⚠️ نکته ۷", "ستون‌ها را اضافه یا حذف نکنید", "", ""],
    ];
    const guideSheet = XLSX.utils.aoa_to_sheet(guideData);
    guideSheet["!cols"] = [{ wch: 22 }, { wch: 72 }, { wch: 20 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(workbook, guideSheet, "راهنما");
    XLSX.writeFile(workbook, "قالب-سوالات.xlsx");
  }

  // ════════════════════════════════════════════
  //  قالب سوالات بانک سوال (بدون پاسخ)
  // ════════════════════════════════════════════
  downloadTestBankQuestionsTemplate(): void {
    const workbook = XLSX.utils.book_new();
    const header = [
      "متن سوال",
      "نوع سوال",
      "گزینه ۱",
      "گزینه ۲",
      "گزینه ۳",
      "گزینه ۴",
      "واحد",
      "بارم",
      "ترتیب",
    ];
    const sampleRows = [
      [
        "پایتخت ایران کدام است؟",
        "test",
        "تهران",
        "شیراز",
        "تبریز",
        "اصفهان",
        "",
        "1",
        "1",
      ],
      [
        "مفهوم کپسوله‌سازی را توضیح دهید",
        "descriptive",
        "",
        "",
        "",
        "",
        "",
        "2",
        "2",
      ],
      [
        "شتاب گرانش زمین تقریباً چند متر بر مجذور ثانیه است؟",
        "numerical",
        "",
        "",
        "",
        "",
        "m/s²",
        "1",
        "3",
      ],
    ];
    const emptyRows = Array.from({ length: 97 }, () => [
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ]);
    const mainSheet = XLSX.utils.aoa_to_sheet([
      header,
      ...sampleRows,
      ...emptyRows,
    ]);
    mainSheet["!cols"] = [
      { wch: 48 },
      { wch: 16 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 16 },
      { wch: 10 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(workbook, mainSheet, "سوالات-بانک");

    const guideData = [
      ["ستون", "توضیح", "اجباری", "نمونه"],
      [
        "متن سوال",
        "متن کامل سوال (حداقل ۵ کاراکتر)",
        "بله",
        "پایتخت ایران کدام است؟",
      ],
      [
        "نوع سوال",
        "فقط: test یا descriptive یا numerical (حتماً انگلیسی)",
        "بله",
        "test",
      ],
      [
        "گزینه ۱",
        "متن گزینه اول — فقط برای نوع test",
        "برای test: بله",
        "تهران",
      ],
      [
        "گزینه ۲",
        "متن گزینه دوم — فقط برای نوع test",
        "برای test: بله",
        "شیراز",
      ],
      [
        "گزینه ۳",
        "متن گزینه سوم — فقط برای نوع test",
        "برای test: خیر",
        "تبریز",
      ],
      [
        "گزینه ۴",
        "متن گزینه چهارم — فقط برای نوع test",
        "برای test: خیر",
        "اصفهان",
      ],
      [
        "واحد",
        "واحد اندازه‌گیری — فقط برای نوع numerical",
        "برای numerical: اختیاری",
        "m/s²",
      ],
      ["بارم", "وزن سوال — عدد صفر یا بیشتر", "بله", "1"],
      ["ترتیب", "ترتیب نمایش سوال در بانک", "خیر", "1"],
      ["", "", "", ""],
      [
        "🔴 مهم",
        "این قالب مخصوص «بانک سوال» است. پاسخ صحیح اینجا وارد نمی‌شود.",
        "",
        "",
      ],
      [
        "🔴 مهم",
        "پاسخ‌ها پس از ذخیره بانک، در بخش «دیتاست» تعیین می‌شوند.",
        "",
        "",
      ],
      ["", "", "", ""],
      ["⚠️ نکته ۱", "سطر اول (هدر) را تغییر ندهید", "", ""],
      [
        "⚠️ نکته ۲",
        "سه سطر نمونه را پاک کنید و از سطر پنجم داده وارد کنید",
        "",
        "",
      ],
      [
        "⚠️ نکته ۳",
        "نوع سوال حتماً لاتین باشد: test یا descriptive یا numerical",
        "",
        "",
      ],
      ["⚠️ نکته ۴", "سوال تستی: حداقل ۲ گزینه الزامی است", "", ""],
      [
        "⚠️ نکته ۵",
        "سوال تشریحی: تمام ستون‌های گزینه و واحد را خالی بگذارید",
        "",
        "",
      ],
      [
        "⚠️ نکته ۶",
        "سوال عددی: ستون‌های گزینه را خالی بگذارید — واحد اختیاری است",
        "",
        "",
      ],
      ["⚠️ نکته ۷", "فایل را فقط با فرمت xlsx ذخیره کنید", "", ""],
      ["⚠️ نکته ۸", "ستون‌ها را اضافه یا حذف نکنید", "", ""],
    ];
    const guideSheet = XLSX.utils.aoa_to_sheet(guideData);
    guideSheet["!cols"] = [{ wch: 16 }, { wch: 76 }, { wch: 22 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(workbook, guideSheet, "راهنما");

    const exampleData = [
      [
        "متن سوال",
        "نوع سوال",
        "گزینه ۱",
        "گزینه ۲",
        "گزینه ۳",
        "گزینه ۴",
        "واحد",
        "بارم",
        "ترتیب",
      ],
      ["", "", "", "", "", "", "", "", ""],
      ["--- سوالات تستی (test) ---", "", "", "", "", "", "", "", ""],
      [
        "پایتخت ایران کدام است؟",
        "test",
        "تهران",
        "شیراز",
        "تبریز",
        "اصفهان",
        "",
        "1",
        "1",
      ],
      [
        "کدام زبان برنامه‌نویسی تایپ‌سیف است؟",
        "test",
        "JavaScript",
        "TypeScript",
        "Python",
        "Ruby",
        "",
        "1",
        "2",
      ],
      ["", "", "", "", "", "", "", "", ""],
      ["--- سوالات تشریحی (descriptive) ---", "", "", "", "", "", "", "", ""],
      [
        "مفهوم کپسوله‌سازی را توضیح دهید",
        "descriptive",
        "",
        "",
        "",
        "",
        "",
        "2",
        "3",
      ],
      [
        "مزایای استفاده از TypeScript را بنویسید",
        "descriptive",
        "",
        "",
        "",
        "",
        "",
        "3",
        "4",
      ],
      ["", "", "", "", "", "", "", "", ""],
      ["--- سوالات عددی (numerical) ---", "", "", "", "", "", "", "", ""],
      [
        "شتاب گرانش زمین تقریباً چقدر است؟",
        "numerical",
        "",
        "",
        "",
        "",
        "m/s²",
        "1",
        "5",
      ],
      [
        "عدد پی (π) تا دو رقم اعشار چقدر است؟",
        "numerical",
        "",
        "",
        "",
        "",
        "",
        "1",
        "6",
      ],
    ];
    const exSheet = XLSX.utils.aoa_to_sheet(exampleData);
    exSheet["!cols"] = [
      { wch: 48 },
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
      { wch: 10 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(workbook, exSheet, "نمونه");
    XLSX.writeFile(workbook, "قالب-سوالات-بانک.xlsx");
  }

  // ════════════════════════════════════════════
  //  خروجی اکسل بانک سوال
  //  ✅ HTML سوالات حفظ می‌شود
  // ════════════════════════════════════════════
  exportTestBankToExcel(
    testBankTitle: string,
    testBankType: string,
    questions: any[],
  ): void {
    const workbook = XLSX.utils.book_new();

    // ─── شیت اطلاعات بانک ───────────────────────
    const infoData = [
      ["عنوان بانک سوال", testBankTitle],
      ["نوع آزمون", testBankType],
      ["تعداد سوالات", questions.length],
      [
        "تعداد سوالات تستی",
        questions.filter((q) => q.questionType === "test").length,
      ],
      [
        "تعداد سوالات تشریحی",
        questions.filter((q) => q.questionType === "descriptive").length,
      ],
      [
        "تعداد سوالات عددی",
        questions.filter((q) => q.questionType === "numerical").length,
      ],
      ["تاریخ خروجی", new Date().toLocaleDateString("fa-IR")],
    ];
    const infoSheet = XLSX.utils.aoa_to_sheet(infoData);
    infoSheet["!cols"] = [{ wch: 24 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(workbook, infoSheet, "اطلاعات بانک");

    // ─── شیت سوالات ─────────────────────────────
    // ✅ دو ستون: متن ساده (برای نمایش) + HTML کامل (برای import)
    const header = [
      "ردیف",
      "متن سوال (نمایش)", // plain text — برای خوانایی
      "متن سوال (HTML)", // ✅ HTML کامل — برای import
      "نوع سوال",
      "گزینه ۱",
      "گزینه ۲",
      "گزینه ۳",
      "گزینه ۴",
      "گزینه ۵",
      "گزینه ۶",
      "گزینه ۷",
      "گزینه ۸",
      "واحد",
      "بارم",
      "ترتیب",
    ];

    const dataRows = questions.map((q: any, index: number) => {
      const plainText = this.stripHtmlForExport(q.questionText || "");
      const htmlText = q.questionText || ""; // ✅ HTML کامل
      const typeLabel =
        q.questionType === "test"
          ? "test"
          : q.questionType === "descriptive"
            ? "descriptive"
            : "numerical";
      const options = q.options || [];
      const optCells = Array.from(
        { length: 8 },
        (_, i) => options[i]?.text || "",
      );
      return [
        index + 1,
        plainText, // ستون B — خوانا
        htmlText, // ستون C — HTML
        typeLabel,
        ...optCells,
        q.unit || "",
        q.weight ?? 1,
        q.order ?? index,
      ];
    });

    const questionsSheet = XLSX.utils.aoa_to_sheet([header, ...dataRows]);
    questionsSheet["!cols"] = [
      { wch: 6 },
      { wch: 50 }, // متن ساده
      { wch: 80 }, // HTML
      { wch: 14 },
      { wch: 24 },
      { wch: 24 },
      { wch: 24 },
      { wch: 24 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
      { wch: 8 },
      { wch: 8 },
    ];
    (questionsSheet as any)["!sheetView"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(workbook, questionsSheet, "سوالات");

    // ─── شیت‌های تفکیکی ─────────────────────────
    const testQuestions = questions.filter((q) => q.questionType === "test");
    if (testQuestions.length > 0) {
      const testHeader = [
        "ردیف",
        "متن سوال (نمایش)",
        "متن سوال (HTML)",
        "گزینه ۱",
        "گزینه ۲",
        "گزینه ۳",
        "گزینه ۴",
        "گزینه ۵",
        "گزینه ۶",
        "گزینه ۷",
        "گزینه ۸",
        "بارم",
      ];
      const testRows = testQuestions.map((q: any, i: number) => {
        const options = q.options || [];
        const optCells = Array.from(
          { length: 8 },
          (_, idx) => options[idx]?.text || "",
        );
        return [
          i + 1,
          this.stripHtmlForExport(q.questionText || ""),
          q.questionText || "",
          ...optCells,
          q.weight ?? 1,
        ];
      });
      const testSheet = XLSX.utils.aoa_to_sheet([testHeader, ...testRows]);
      testSheet["!cols"] = [
        { wch: 6 },
        { wch: 50 },
        { wch: 80 },
        ...Array(8).fill({ wch: 22 }),
        { wch: 8 },
      ];
      (testSheet as any)["!sheetView"] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(workbook, testSheet, "سوالات تستی");
    }

    const descQuestions = questions.filter(
      (q) => q.questionType === "descriptive",
    );
    if (descQuestions.length > 0) {
      const descHeader = [
        "ردیف",
        "متن سوال (نمایش)",
        "متن سوال (HTML)",
        "بارم",
      ];
      const descRows = descQuestions.map((q: any, i: number) => [
        i + 1,
        this.stripHtmlForExport(q.questionText || ""),
        q.questionText || "",
        q.weight ?? 1,
      ]);
      const descSheet = XLSX.utils.aoa_to_sheet([descHeader, ...descRows]);
      descSheet["!cols"] = [{ wch: 6 }, { wch: 50 }, { wch: 80 }, { wch: 8 }];
      (descSheet as any)["!sheetView"] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(workbook, descSheet, "سوالات تشریحی");
    }

    const numQuestions = questions.filter(
      (q) => q.questionType === "numerical",
    );
    if (numQuestions.length > 0) {
      const numHeader = [
        "ردیف",
        "متن سوال (نمایش)",
        "متن سوال (HTML)",
        "واحد",
        "بارم",
      ];
      const numRows = numQuestions.map((q: any, i: number) => [
        i + 1,
        this.stripHtmlForExport(q.questionText || ""),
        q.questionText || "",
        q.unit || "",
        q.weight ?? 1,
      ]);
      const numSheet = XLSX.utils.aoa_to_sheet([numHeader, ...numRows]);
      numSheet["!cols"] = [
        { wch: 6 },
        { wch: 50 },
        { wch: 80 },
        { wch: 16 },
        { wch: 8 },
      ];
      (numSheet as any)["!sheetView"] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(workbook, numSheet, "سوالات عددی");
    }

    workbook.Workbook = { Views: [{ RTL: true }] };
    const safeTitle = testBankTitle.replace(/[\\/:*?"<>|]/g, "-");
    XLSX.writeFile(workbook, `بانک-سوال-${safeTitle}.xlsx`);
  }

  // ════════════════════════════════════════════
  //  ایمپورت بانک سوال از اکسل
  //  ✅ HTML سوالات بازیابی می‌شود
  // ════════════════════════════════════════════
  importTestBankFromExcel(file: File): Promise<{
    title: string;
    testType: string;
    questionMode: "test" | "descriptive" | "numerical" | "mixed";
    description: string;
    questions: any[];
    errors: string[];
    warnings: string[];
  }> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: "array" });

          let bankTitle = "";
          let bankType = "";
          let bankDesc = "";
          const errors: string[] = [];
          const warnings: string[] = [];

          const infoSheetName = workbook.SheetNames.find(
            (n) => n === "اطلاعات بانک",
          );
          if (infoSheetName) {
            const infoSheet = workbook.Sheets[infoSheetName];
            const infoRows = XLSX.utils.sheet_to_json(infoSheet, {
              header: 1,
              defval: "",
            }) as any[][];

            infoRows.forEach((row) => {
              const key = String(row[0] || "").trim();
              const val = String(row[1] || "").trim();
              if (key === "عنوان بانک سوال") bankTitle = val;
              if (key === "نوع آزمون") bankType = val;
              if (key === "توضیحات") bankDesc = val;
            });
          }

          const questionSheetName =
            workbook.SheetNames.find((n) => n === "سوالات") ||
            workbook.SheetNames.find((n) => n === "سوالات-بانک") ||
            workbook.SheetNames[0];

          if (!questionSheetName) {
            reject(new Error("فایل اکسل معتبر نیست — شیت سوالات یافت نشد"));
            return;
          }

          const sheet = workbook.Sheets[questionSheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            defval: "",
            raw: false,
          }) as any[][];

          if (rows.length < 2) {
            reject(new Error("فایل خالی است یا فقط هدر دارد"));
            return;
          }

          const headerRow = rows[0].map((h: any) => String(h || "").trim());
          const colMap = this.detectColumns(headerRow);

          if (colMap.questionText === -1 && colMap.questionHtml === -1) {
            reject(new Error("ستون «متن سوال» در فایل یافت نشد"));
            return;
          }
          if (colMap.questionType === -1) {
            reject(new Error("ستون «نوع سوال» در فایل یافت نشد"));
            return;
          }

          const questions: any[] = [];
          let orderCounter = 0;

          for (let i = 1; i < rows.length; i++) {
            const row = rows[i];

            const htmlText =
              colMap.questionHtml !== -1
                ? String(row[colMap.questionHtml] || "").trim()
                : "";
            const plainText =
              colMap.questionText !== -1
                ? String(row[colMap.questionText] || "").trim()
                : "";

            const displayText = plainText || this.stripHtmlForExport(htmlText);
            if (!displayText) continue;

            if (
              displayText.startsWith("---") ||
              displayText.startsWith("⚠️") ||
              displayText.startsWith("🔴") ||
              displayText.startsWith("ستون") ||
              displayText === "متن سوال" ||
              displayText === "متن سوال (نمایش)"
            ) {
              continue;
            }

            const rawType = String(row[colMap.questionType] || "")
              .trim()
              .toLowerCase();
            const qType = this.normalizeQuestionType(rawType);

            if (!qType) {
              warnings.push(
                `سطر ${i + 1}: نوع سوال «${rawType}» نامعتبر است — رد شد`,
              );
              continue;
            }

            const weight = this.parseWeight(row[colMap.weight]);
            const order =
              colMap.order !== -1 && row[colMap.order] !== ""
                ? Number(row[colMap.order]) || orderCounter
                : orderCounter;

            const question: any = {
              questionText: htmlText || plainText,
              questionType: qType,
              weight,
              order,
              answerGuide:
                colMap.answerGuide !== -1
                  ? String(row[colMap.answerGuide] || "").trim()
                  : "",
            };

            if (qType === "test") {
              const options: { text: string; isCorrect?: boolean }[] = [];

              const correctOptionRaw =
                colMap.correctOption !== -1
                  ? String(row[colMap.correctOption] || "").trim()
                  : "";

              const correctOption = correctOptionRaw
                ? parseInt(correctOptionRaw, 10) - 1
                : -1;

              colMap.options.forEach((colIdx, idx) => {
                if (colIdx !== -1) {
                  const optText = String(row[colIdx] || "").trim();
                  if (optText) {
                    options.push({
                      text: optText,
                      isCorrect: idx === correctOption,
                    });
                  }
                }
              });

              if (options.length < 2) {
                warnings.push(
                  `سطر ${i + 1}: سوال تستی کمتر از ۲ گزینه دارد — رد شد`,
                );
                continue;
              }

              // اگر هیچ گزینه صحیح پیدا نشد، هشدار بده
              const hasCorrect = options.some((o) => o.isCorrect === true);
              if (!hasCorrect) {
                warnings.push(
                  `سطر ${i + 1}: گزینه صحیح مشخص نشده است — بعداً باید توسط AI یا دستی تعیین شود`,
                );
              }

              question.options = options;
            }

            if (qType === "numerical") {
              if (colMap.unit !== -1) {
                const unit = String(row[colMap.unit] || "").trim();
                if (unit) question.unit = unit;
              }

              // ✅ اگر correctAnswer در فایل باشد، فعلاً نگه می‌داریم
              // ولی چون بانک سوال معماری جدید correctAnswer ذخیره نمی‌کند،
              // این فقط برای استفاده موقت UI یا دیتاست است
              if (colMap.correctAnswer !== -1) {
                const rawCorrect = String(
                  row[colMap.correctAnswer] || "",
                ).trim();
                const num = parseFloat(rawCorrect);
                if (!isNaN(num)) {
                  question.correctAnswer = num;
                }
              }
            }

            questions.push(question);
            orderCounter++;
          }

          if (questions.length === 0) {
            reject(new Error("هیچ سوال معتبری در فایل یافت نشد"));
            return;
          }

          const types = new Set(questions.map((q) => q.questionType));
          let questionMode: "test" | "descriptive" | "numerical" | "mixed" =
            "mixed";
          if (types.size === 1) {
            const single = types.values().next().value as string;
            if (
              single === "test" ||
              single === "descriptive" ||
              single === "numerical"
            ) {
              questionMode = single;
            }
          }

          if (!bankTitle) {
            bankTitle =
              file.name.replace(/\.xlsx?$/i, "") || "بانک سوال وارد شده";
          }

          resolve({
            title: bankTitle,
            testType: bankType || "عمومی",
            questionMode,
            description: bankDesc,
            questions,
            errors,
            warnings,
          });
        } catch (err: any) {
          reject(new Error("خطا در پردازش فایل: " + (err?.message || "")));
        }
      };
      reader.onerror = () => reject(new Error("خطا در خواندن فایل"));
      reader.readAsArrayBuffer(file);
    });
  }
  // ════════════════════════════════════════════
  //  خروجی اکسل دیتاست‌ها
  //  ✅ HTML سوالات در شیت مرجع حفظ می‌شود
  // ════════════════════════════════════════════
  exportDatasetsToExcel(
    testBankTitle: string,
    questions: any[],
    datasets: Dataset[],
  ): void {
    const workbook = XLSX.utils.book_new();

    // ─── شیت اطلاعات ────────────────────────────────────
    const infoData = [
      ["عنوان بانک سوال", testBankTitle],
      ["تعداد سوالات قابل پاسخ", questions.length],
      ["تعداد دیتاست‌ها", datasets.length],
      ["تاریخ خروجی", new Date().toLocaleDateString("fa-IR")],
    ];
    const infoSheet = XLSX.utils.aoa_to_sheet(infoData);
    infoSheet["!cols"] = [{ wch: 26 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(workbook, infoSheet, "اطلاعات");

    // ─── شیت سوالات مرجع ────────────────────────────────
    // ✅ هم plain text هم HTML ذخیره می‌شود
    const qHeader = [
      "ردیف",
      "شناسه سوال",
      "متن سوال (نمایش)",
      "متن سوال (HTML)",
      "نوع سوال",
      "گزینه‌ها",
    ];
    const qRows = questions.map((q: any, i: number) => {
      const plain = this.stripHtmlForExport(q.questionText || "");
      const html = q.questionText || "";
      const opts =
        q.questionType === "test"
          ? (q.options || [])
              .map((o: any, idx: number) => `${idx + 1}) ${o.text}`)
              .join(" | ")
          : q.unit
            ? `واحد: ${q.unit}`
            : "";
      return [i + 1, String(q._id), plain, html, q.questionType, opts];
    });
    const qSheet = XLSX.utils.aoa_to_sheet([qHeader, ...qRows]);
    qSheet["!cols"] = [
      { wch: 6 },
      { wch: 28 },
      { wch: 40 },
      { wch: 80 },
      { wch: 14 },
      { wch: 60 },
    ];
    XLSX.utils.book_append_sheet(workbook, qSheet, "سوالات-مرجع");

    // ─── شیت دیتاست‌ها ──────────────────────────────────
    const dsHeader: any[] = ["عنوان دیتاست", "توضیحات"];
    questions.forEach((q: any, i: number) => {
      const plain = this.stripHtmlForExport(q.questionText || "").substring(
        0,
        28,
      );
      dsHeader.push(`Q${i + 1}: ${plain}`);
    });

    const typeRow: any[] = ["[نوع پاسخ]", ""];
    questions.forEach((q: any) => {
      typeRow.push(q.questionType === "test" ? "شماره گزینه (1 تا N)" : "عدد");
    });

    const idRow: any[] = ["[questionId]", ""];
    questions.forEach((q: any) => {
      idRow.push(String(q._id));
    });

    const dsRows = datasets.map((ds: any) => {
      const row: any[] = [ds.title || "", ds.description || ""];
      questions.forEach((q: any) => {
        const ans = (ds.answers || []).find(
          (a: any) => String(a.questionId) === String(q._id),
        );
        if (!ans) {
          row.push("");
          return;
        }
        if (q.questionType === "test") {
          row.push(
            ans.selectedOption !== null && ans.selectedOption !== undefined
              ? String(ans.selectedOption + 1)
              : "",
          );
        } else {
          row.push(
            ans.numericalAnswer !== null && ans.numericalAnswer !== undefined
              ? String(ans.numericalAnswer)
              : "",
          );
        }
      });
      return row;
    });

    const dsSheet = XLSX.utils.aoa_to_sheet([
      dsHeader,
      typeRow,
      idRow,
      ...dsRows,
    ]);

    // ✅ سلول‌های شناسه را صریحاً string کن
    for (let c = 2; c < 2 + questions.length; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: 2, c });
      const qId = String(questions[c - 2]._id);
      dsSheet[cellRef] = { t: "s", v: qId, w: qId };
    }

    // ✅ فقط سطرهای پاسخ دیتاست را text کن
    for (let c = 2; c < 2 + questions.length; c++) {
      for (let r = 3; r < 3 + datasets.length; r++) {
        const cellRef = XLSX.utils.encode_cell({ r, c });
        const cell = dsSheet[cellRef];
        if (cell) {
          cell.t = "s";
          cell.z = "@";
          if (cell.v !== null && cell.v !== undefined) {
            cell.v = String(cell.v);
            delete cell.w;
          }
        } else {
          dsSheet[cellRef] = { t: "s", z: "@", v: "" };
        }
      }
    }

    const dsCols: XLSX.ColInfo[] = [{ wch: 32 }, { wch: 32 }];
    questions.forEach(() => dsCols.push({ wch: 16 }));
    dsSheet["!cols"] = dsCols;
    (dsSheet as any)["!sheetView"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(workbook, dsSheet, "دیتاست‌ها");

    // ─── شیت راهنما ─────────────────────────────────────
    const guideData = [
      ["بخش", "توضیح"],
      ["شیت دیتاست‌ها", "داده اصلی که باید ویرایش و ایمپورت شود"],
      ["سطر اول", "هدر ستون‌ها — تغییر ندهید"],
      ["سطر دوم", "نوع پاسخ — فقط راهنما، تغییر ندهید"],
      ["سطر سوم", "شناسه سوال — برای ایمپورت ضروری، تغییر ندهید"],
      ["سطر چهارم به بعد", "هر سطر یک دیتاست"],
      ["", ""],
      ["⚠️ نکته ۱", "برای سوال تستی: شماره گزینه از ۱ وارد کنید"],
      ["⚠️ نکته ۲", "برای سوال عددی: عدد پاسخ را وارد کنید"],
      ["⚠️ نکته ۳", "سطرهای اول تا سوم را تغییر ندهید"],
      ["⚠️ نکته ۴", "فایل را با فرمت xlsx ذخیره کنید"],
      ["", ""],
      ["🔴 مهم", "این فایل مخصوص همین بانک سوال است"],
      ["🔴 مهم", "برای import در بانک دیگری، ابتدا از آن بانک export بگیرید"],
    ];
    const guideSheet = XLSX.utils.aoa_to_sheet(guideData);
    guideSheet["!cols"] = [{ wch: 22 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(workbook, guideSheet, "راهنما");

    workbook.Workbook = { Views: [{ RTL: true }] };
    const safeTitle = testBankTitle.replace(/[\\/:*?"<>|]/g, "-");
    XLSX.writeFile(workbook, `دیتاست‌ها-${safeTitle}.xlsx`);
  }

  // ════════════════════════════════════════════
  //  ایمپورت دیتاست‌ها از اکسل
  // ════════════════════════════════════════════
  importDatasetsFromExcel(
    file: File,
    answerableQuestions: any[],
  ): Promise<{
    datasets: Array<{
      title: string;
      description: string;
      answers: Array<{
        questionId: string;
        questionType: "test" | "numerical";
        selectedOption?: number;
        numericalAnswer?: number;
      }>;
    }>;
    errors: string[];
    warnings: string[];
  }> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e: any) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: "array", raw: false });

          const sheetName =
            workbook.SheetNames.find((n) => n === "دیتاست‌ها") ||
            workbook.SheetNames.find(
              (n) => n !== "اطلاعات" && n !== "سوالات-مرجع" && n !== "راهنما",
            ) ||
            workbook.SheetNames[0];

          if (!sheetName) {
            reject(new Error("شیت دیتاست‌ها در فایل یافت نشد"));
            return;
          }

          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            defval: "",
            raw: false,
          }) as string[][];

          if (rows.length < 4) {
            reject(new Error("فایل داده کافی ندارد — حداقل ۴ سطر نیاز است"));
            return;
          }

          const headerRow = rows[0].map((h) => String(h || "").trim());
          const idRow = rows[2].map((h) => String(h || "").trim());

          const errors: string[] = [];
          const warnings: string[] = [];

          interface ColMeta {
            questionId: string;
            questionType: "test" | "numerical";
            colIndex: number;
          }

          const colMetas: ColMeta[] = [];

          // ── تلاش اول: مچ بر اساس questionId ──────────
          for (let c = 2; c < headerRow.length; c++) {
            const rawId = String(idRow[c] || "").trim();
            if (!rawId || rawId === "[questionId]" || rawId === "") continue;

            const cleanId = rawId.replace(/[^a-f0-9]/gi, "");
            if (!cleanId || cleanId.length < 10) continue;

            const question = answerableQuestions.find(
              (q) =>
                String(q._id).toLowerCase().trim() ===
                cleanId.toLowerCase().trim(),
            );
            if (!question) continue;

            colMetas.push({
              questionId: String(question._id),
              questionType: question.questionType as "test" | "numerical",
              colIndex: c,
            });
          }

          // ── ✅ تلاش دوم: fallback بر اساس ترتیب ──────
          if (colMetas.length === 0) {
            const fileQuestionColCount = idRow.slice(2).filter((x) => {
              const v = String(x || "").trim();
              return v !== "" && v !== "[questionId]";
            }).length;

            if (fileQuestionColCount === answerableQuestions.length) {
              warnings.push("⚠️ شناسه سوال‌های فایل با بانک فعلی یکسان نبود.");
              warnings.push(
                "✅ چون تعداد سوال‌ها یکسان است، نگاشت بر اساس ترتیب انجام شد.",
              );
              warnings.push(
                "⚠️ مطمئن شوید ترتیب سوال‌های این بانک با بانک اصلی یکسان است.",
              );

              let questionColIndex = 0;
              for (let c = 2; c < headerRow.length; c++) {
                const rawId = String(idRow[c] || "").trim();
                if (rawId === "" || rawId === "[questionId]") continue;
                if (questionColIndex >= answerableQuestions.length) break;

                const question = answerableQuestions[questionColIndex];
                colMetas.push({
                  questionId: String(question._id),
                  questionType: question.questionType as "test" | "numerical",
                  colIndex: c,
                });
                questionColIndex++;
              }
            } else if (fileQuestionColCount > 0) {
              reject(
                new Error(
                  `تعداد ستون‌های سوال در فایل (${fileQuestionColCount}) با تعداد سوال‌های بانک (${answerableQuestions.length}) یکسان نیست.\n` +
                    `لطفاً از همین بانک سوال فعلی ابتدا «خروجی اکسل» بگیرید و بعد ایمپورت کنید.`,
                ),
              );
              return;
            } else {
              reject(
                new Error(
                  "هیچ ستون سوالی در فایل یافت نشد.\n" +
                    "مطمئن شوید فایل را از بخش «خروجی اکسل دیتاست‌ها» دریافت کرده‌اید.",
                ),
              );
              return;
            }
          }

          if (colMetas.length === 0) {
            reject(new Error("هیچ سوال معتبری برای نگاشت یافت نشد."));
            return;
          }

          // ── پردازش سطرهای دیتاست ──────────────────────
          const datasets: Array<{
            title: string;
            description: string;
            answers: any[];
          }> = [];

          for (let i = 3; i < rows.length; i++) {
            const row = rows[i];
            const title = String(row[0] || "").trim();
            const description = String(row[1] || "").trim();

            if (!title) continue;
            if (title.length < 2) {
              warnings.push(
                `سطر ${i + 1}: عنوان «${title}» خیلی کوتاه — رد شد`,
              );
              continue;
            }

            const answers: any[] = [];

            for (const meta of colMetas) {
              const rawVal = String(row[meta.colIndex] ?? "").trim();
              if (!rawVal || rawVal === "") continue;

              if (meta.questionType === "test") {
                const oneBased = parseInt(rawVal, 10);
                if (isNaN(oneBased) || oneBased < 1) {
                  warnings.push(
                    `سطر ${i + 1} / سوال ${meta.questionId}: مقدار «${rawVal}» نامعتبر — رد شد`,
                  );
                  continue;
                }
                answers.push({
                  questionId: meta.questionId,
                  questionType: "test",
                  selectedOption: oneBased - 1,
                });
              } else {
                const num = parseFloat(rawVal);
                if (isNaN(num)) {
                  warnings.push(
                    `سطر ${i + 1} / سوال ${meta.questionId}: «${rawVal}» عدد معتبر نیست — رد شد`,
                  );
                  continue;
                }
                answers.push({
                  questionId: meta.questionId,
                  questionType: "numerical",
                  numericalAnswer: rawVal,
                });
              }
            }

            datasets.push({ title, description, answers });
          }

          if (datasets.length === 0) {
            reject(new Error("هیچ دیتاست معتبری در فایل یافت نشد"));
            return;
          }

          resolve({ datasets, errors, warnings });
        } catch (err: any) {
          console.error("importDatasetsFromExcel error:", err);
          reject(new Error("خطا در پردازش فایل: " + (err?.message || "")));
        }
      };

      reader.onerror = () => reject(new Error("خطا در خواندن فایل"));
      reader.readAsArrayBuffer(file);
    });
  }

  // ════════════════════════════════════════════
  //  Helper: تشخیص ستون‌ها
  //  ✅ ستون HTML جدید اضافه شد
  // ════════════════════════════════════════════
  private detectColumns(headerRow: string[]): {
    questionText: number;
    questionHtml: number;
    questionType: number;
    options: number[];
    unit: number;
    weight: number;
    order: number;
    correctOption: number; // ✅ NEW
    correctAnswer: number; // ✅ NEW
    answerGuide: number; // ✅ NEW
  } {
    const find = (candidates: string[]): number => {
      for (const candidate of candidates) {
        const idx = headerRow.findIndex(
          (h) => h === candidate || h.includes(candidate),
        );
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const optionCandidates = [
      ["گزینه ۱", "گزینه 1", "option1", "opt1"],
      ["گزینه ۲", "گزینه 2", "option2", "opt2"],
      ["گزینه ۳", "گزینه 3", "option3", "opt3"],
      ["گزینه ۴", "گزینه 4", "option4", "opt4"],
      ["گزینه ۵", "گزینه 5", "option5", "opt5"],
      ["گزینه ۶", "گزینه 6", "option6", "opt6"],
      ["گزینه ۷", "گزینه 7", "option7", "opt7"],
      ["گزینه ۸", "گزینه 8", "option8", "opt8"],
    ];

    return {
      questionHtml: find(["متن سوال (HTML)", "questionHtml", "html"]),
      questionText: find([
        "متن سوال (نمایش)",
        "متن سوال",
        "سوال",
        "questionText",
        "question",
      ]),
      questionType: find(["نوع سوال", "نوع", "questionType", "type"]),
      options: optionCandidates.map((c) => find(c)),
      unit: find(["واحد", "unit"]),
      weight: find(["بارم", "وزن", "weight"]),
      order: find(["ترتیب", "order"]),

      correctOption: find([
        "شماره پاسخ صحیح",
        "گزینه صحیح",
        "correctOption",
        "correct option",
        "correct_answer_option",
      ]),
      correctAnswer: find([
        "پاسخ عددی",
        "correctAnswer",
        "correct answer",
        "numericalAnswer",
      ]),
      answerGuide: find([
        "راهنمای تصحیح",
        "پاسخ تشریحی",
        "answerGuide",
        "guide",
      ]),
    };
  }
  // ════════════════════════════════════════════
  //  Helper: نرمال‌سازی نوع سوال
  // ════════════════════════════════════════════
  private normalizeQuestionType(
    raw: string,
  ): "test" | "descriptive" | "numerical" | null {
    const map: Record<string, "test" | "descriptive" | "numerical"> = {
      test: "test",
      تستی: "test",
      "چند گزینه": "test",
      descriptive: "descriptive",
      تشریحی: "descriptive",
      numerical: "numerical",
      عددی: "numerical",
    };
    return map[raw] ?? null;
  }

  // ════════════════════════════════════════════
  //  Helper: parse weight
  // ════════════════════════════════════════════
  private parseWeight(val: any): number {
    const n = parseFloat(String(val || "1"));
    return isNaN(n) || n < 0 ? 1 : n;
  }

  // ════════════════════════════════════════════
  //  Helper: strip HTML
  // ════════════════════════════════════════════
  stripHtmlForExport(html: string): string {
    if (!html) return "";
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || "").trim();
  }

  // ════════════════════════════════════════════
  //  Helper: ستون را Text کن
  // ════════════════════════════════════════════
  private setColumnAsText(
    sheet: XLSX.WorkSheet,
    colIndex: number,
    maxRow: number,
  ): void {
    for (let row = 1; row <= maxRow; row++) {
      const cellRef = XLSX.utils.encode_cell({ r: row, c: colIndex });
      const cell = sheet[cellRef];
      if (cell) {
        cell.t = "s";
        cell.z = "@";
        cell.v = cell.v == null ? "" : String(cell.v);
      } else {
        sheet[cellRef] = { t: "s", z: "@", v: "" };
      }
    }
    const currentRef = sheet["!ref"] || "A1";
    const range = XLSX.utils.decode_range(currentRef);
    if (maxRow > range.e.r) range.e.r = maxRow;
    sheet["!ref"] = XLSX.utils.encode_range(range);
  }
}
