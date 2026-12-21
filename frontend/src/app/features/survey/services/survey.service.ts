// src/app/features/survey/services/survey.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class SurveyService {
  private base = `${environment.apiUrl}/survey`;

  constructor(private http: HttpClient) {}

  getDefinition(slug: string): Observable<any> {
    return this.http.get<any>(`${this.base}/definition/${slug}`);
  }

  startSurvey(slug: string, userAgent: string, screenSize: string): Observable<any> {
    return this.http.post<any>(`${this.base}/start`, { slug, userAgent, screenSize });
  }

  verifyAndStart(
    slug: string,
    phoneNumber: string,
    nationalCode: string,
    userAgent: string,
    screenSize: string,
  ): Observable<any> {
    return this.http.post<any>(`${this.base}/verify-and-start`, {
      slug, phoneNumber, nationalCode, userAgent, screenSize,
    });
  }

  getByToken(token: string): Observable<any> {
    return this.http.get<any>(`${this.base}/${token}`);
  }

  updateSurvey(token: string, data: any): Observable<any> {
    return this.http.patch<any>(`${this.base}/${token}`, data);
  }

  submitSurvey(token: string): Observable<any> {
    return this.http.post<any>(`${this.base}/${token}/submit`, {});
  }

  // ★ NEW: دریافت پرسشنامه‌های مرتبط با شرکت‌کننده
  getMySurveys(phoneNumber: string, nationalCode: string): Observable<any> {
    return this.http.post<any>(`${this.base}/my-surveys`, {
      phoneNumber,
      nationalCode,
    });
  }

// در survey.service.ts این متد را اضافه کنید

}