import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AvailableTest,
  CalendarData,
  ExamRegistration,
  RegistrationResponse,
  TestGroupWithTests,
} from '../models/registry.models';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class RegistryService {
  private apiUrl = `${environment.apiUrl}/registry`;

  constructor(private http: HttpClient) {}

  // ── Tests ──────────────────────────────────────────────
  getAvailableTests(params?: any): Observable<{
    success: boolean;
    tests: AvailableTest[];
    total: number;
  }> {
    return this.http.get<any>(`${this.apiUrl}/tests/available`, { params });
  }

  getCalendarData(): Observable<{
    success: boolean;
    calendar: CalendarData;
  }> {
    return this.http.get<any>(`${this.apiUrl}/tests/calendar`);
  }

  getTestDetails(testId: string): Observable<{
    success: boolean;
    test: AvailableTest;
  }> {
    return this.http.get<any>(`${this.apiUrl}/tests/${testId}`);
  }

  // ── Registration ───────────────────────────────────────
  registerForTest(testId: string): Observable<RegistrationResponse> {
    return this.http.post<RegistrationResponse>(
      `${this.apiUrl}/tests/${testId}/register`,
      {}
    );
  }

  cancelRegistration(testId: string, reason?: string): Observable<any> {
    return this.http.delete(`${this.apiUrl}/tests/${testId}/register`, {
      body: { reason },
    });
  }

  getMyRegistrations(): Observable<{
    success: boolean;
    registrations: ExamRegistration[];
    total: number;
  }> {
    return this.http.get<any>(`${this.apiUrl}/my-registrations`);
  }

  // ── Categories ─────────────────────────────────────────
  getCategories(): Observable<{
    success: boolean;
    categories: string[];
  }> {
    return this.http.get<any>(`${this.apiUrl}/categories`);
  }

  // NEW: Test Groups ──────────────────────────────────────
  getTestGroups(): Observable<{
    success: boolean;
    testGroups: TestGroupWithTests[];
  }> {
    return this.http.get<any>(`${this.apiUrl}/test-groups`);
  }
}