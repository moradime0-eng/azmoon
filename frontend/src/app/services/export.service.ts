import { Injectable } from '@angular/core';
import * as XLSX from 'xlsx';

@Injectable({
  providedIn: 'root',
})
export class ExportService {

  exportResultsToExcel(
    results: any[],
    testData: any,
    fileName: string
  ): void {
    const questions: any[] = testData?.questions || [];

    const dataRows: any[] = [];
    let rowCounter = 1;

    results.forEach((result: any) => {
      const participant = result.participantInfo || {};

      const testObj =
        result.testId && typeof result.testId === 'object'
          ? result.testId
          : testData;

      const testName = testObj?.title || testObj?.name || '—';

      const testDate = result.createdAt
        ? this.formatPersianDate(result.createdAt)
        : '—';

      const ds = result.datasetId;
      const dataset =
        !ds
          ? 'بدون دیتاست'
          : typeof ds === 'string'
          ? ds
          : ds.title || ds._id || 'بدون دیتاست';

      const nationalCode = participant.nationalCode || '—';
      const fullName     = participant.fullName     || '—';

      // ── به ازای هر سوال یک ردیف بساز (حتی بدون پاسخ) ──
      questions.forEach((question: any, qIndex: number) => {
        const qNum = qIndex + 1;
        const answer = (result.answers || []).find(
          (a: any) => String(a.questionId) === String(question._id)
        );

        const answerText = this.extractAnswerText(question, answer);

        dataRows.push({
          'Row':                  rowCounter++,
          'NCode':                nationalCode,
          'نام و نام خانوادگی': fullName,
          'نام آزمون':           testName,
          'تاریخ آزمون':         testDate,
          'DataSet':              dataset,
          'شماره سوال':          qNum,
          'پاسخ':                 answerText,
        });
      });
    });

    // ── ساخت worksheet ────────────────────────────
    const ws = XLSX.utils.json_to_sheet(dataRows);

    ws['!cols'] = [
      { wch: 6  },  // Row
      { wch: 14 },  // NCode
      { wch: 28 },  // نام و نام خانوادگی
      { wch: 26 },  // نام آزمون
      { wch: 14 },  // تاریخ آزمون
      { wch: 12 },  // DataSet
      { wch: 12 },  // شماره سوال
      { wch: 40 },  // پاسخ
    ];

    // ── RTL کردن شیت ──────────────────────────────
    (ws as any)['!sheetView'] = [{ RTL: true }];

    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };

    XLSX.utils.book_append_sheet(wb, ws, 'Output');

    XLSX.writeFile(wb, `${fileName}.xlsx`);
  }

  // ══════════════════════════════════════════════
  // استخراج پاسخ بر اساس نوع سوال
  // ══════════════════════════════════════════════

  private extractAnswerText(question: any, answer: any): any {
    if (!answer) return null;

    switch (question.questionType) {

      case 'test': {
        if (
          answer.selectedOptionIndex === null ||
          answer.selectedOptionIndex === undefined
        ) {
          return null;
        }
        const optionText =
          question.options?.[answer.selectedOptionIndex]?.text;
        return optionText
          ? String(optionText)
          : String(answer.selectedOptionIndex + 1);
      }

      case 'numerical': {
        if (
          answer.numericalAnswer === null ||
          answer.numericalAnswer === undefined
        ) {
          return null;
        }
        return answer.numericalAnswer;
      }

      case 'descriptive': {
        const text = answer.descriptiveAnswer?.trim();
        return text ? text : null;
      }

      default:
        return null;
    }
  }

  // ══════════════════════════════════════════════
  // تاریخ شمسی
  // ══════════════════════════════════════════════

  private formatPersianDate(date: string | Date): string {
    try {
      const d = new Date(date);
      return d.toLocaleDateString('fa-IR-u-nu-latn', {
        year:  'numeric',
        month: '2-digit',
        day:   '2-digit',
      });
    } catch {
      return '—';
    }
  }

exportParticipantsToExcel(
  participants: any[],
  testData: any,
  questions: any[],
  fileName: string
): void {
  const dataRows: any[] = [];
  let rowCounter = 1;

  const testName = testData?.title || testData?.name || '—';
  const testDate = testData?.startTime
    ? this.formatPersianDate(testData.startTime)
    : '—';

  participants.forEach((participant: any) => {
    const nationalCode = participant.nationalCode || '—';
    const fullName     = participant.fullName     || '—';
    const phoneNumber  = participant.phoneNumber  || '—';

    // ✅ اول از datasetTitle استفاده کن، بعد datasetId
    const dataset = participant.datasetTitle
      ? participant.datasetTitle
      : (!participant.datasetId
          ? 'بدون دیتاست'
          : typeof participant.datasetId === 'string'
            ? (participant.datasetId.length === 24 ? 'بدون دیتاست' : participant.datasetId)
            : participant.datasetId?.title || participant.datasetId?._id || 'بدون دیتاست'
        );

    const statusLabel = this.getParticipantStatusLabel(participant.participationStatus);
    const score       = participant.score !== null && participant.score !== undefined
      ? participant.score
      : '—';
    const percentage  = participant.percentage !== null && participant.percentage !== undefined
      ? `${participant.percentage}%`
      : '—';

    dataRows.push({
      'Row':                  rowCounter++,
      'NCode':                nationalCode,
      'نام و نام خانوادگی': fullName,
      'شماره تلفن':         phoneNumber,
      'نام آزمون':           testName,
      'تاریخ آزمون':         testDate,
      'DataSet':              dataset,
      'وضعیت شرکت':         statusLabel,
      'نمره':                 score,
      'درصد':                 percentage,
    });
  });

  const ws = XLSX.utils.json_to_sheet(dataRows);

  ws['!cols'] = [
    { wch: 6  },  // Row
    { wch: 14 },  // NCode
    { wch: 28 },  // نام و نام خانوادگی
    { wch: 16 },  // شماره تلفن
    { wch: 26 },  // نام آزمون
    { wch: 14 },  // تاریخ آزمون
    { wch: 20 },  // DataSet
    { wch: 18 },  // وضعیت شرکت
    { wch: 10 },  // نمره
    { wch: 10 },  // درصد
  ];

  (ws as any)['!sheetView'] = [{ RTL: true }];

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  XLSX.utils.book_append_sheet(wb, ws, 'شرکت‌کنندگان');

  XLSX.writeFile(wb, `${fileName}.xlsx`);
}

  private getParticipantStatusLabel(status: string): string {
    const map: Record<string, string> = {
      completed: 'تکمیل شده',
      in_progress: 'در حال آزمون‌دهی',
      timed_out: 'زمان تمام شده',
      force_submitted: 'تحویل اجباری',
      not_taken: 'شرکت نکرده',
    };
    return map[status] || 'شرکت نکرده';
  }
}