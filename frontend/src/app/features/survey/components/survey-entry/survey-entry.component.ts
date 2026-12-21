import { Component, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-survey-entry',
  template: `
    <div class="survey-entry" dir="rtl">
      <div class="survey-entry__card">
        <div class="survey-entry__icon">📋</div>
        <h1>لینک پرسشنامه ناقص است</h1>
        <p>
          برای ورود به پرسشنامه باید از لینک کامل استفاده کنید.
        </p>
        <p class="hint">
          نمونه لینک صحیح:
        </p>
        <code>/survey/your-slug</code>
      </div>
    </div>
  `,
  styles: [`
    .survey-entry {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #eef2ff 0%, #f8fafc 100%);
      padding: 24px;
      box-sizing: border-box;
      font-family: inherit;
    }

    .survey-entry__card {
      width: 100%;
      max-width: 560px;
      background: #fff;
      border-radius: 20px;
      padding: 32px 28px;
      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.10);
      text-align: center;
      border: 1px solid #e2e8f0;
    }

    .survey-entry__icon {
      font-size: 56px;
      margin-bottom: 16px;
    }

    h1 {
      margin: 0 0 12px;
      font-size: 28px;
      color: #0f172a;
      font-weight: 800;
    }

    p {
      margin: 0 0 10px;
      color: #475569;
      font-size: 15px;
      line-height: 1.8;
    }

    .hint {
      margin-top: 18px;
      font-weight: 700;
      color: #334155;
    }

    code {
      display: inline-block;
      margin-top: 8px;
      padding: 10px 14px;
      border-radius: 10px;
      background: #f1f5f9;
      color: #1e293b;
      font-size: 14px;
      direction: ltr;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyEntryComponent {}