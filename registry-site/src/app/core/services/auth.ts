import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { Router } from '@angular/router';
import { RegisteredUser, AuthResponse } from '../models/registry.models';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private apiUrl = `${environment.apiUrl}/registry-auth`;
  private currentUserSubject = new BehaviorSubject<RegisteredUser | null>(null);
  currentUser$ = this.currentUserSubject.asObservable();

  constructor(
    private http: HttpClient,
    private router: Router,
  ) {
    this.loadUser();
  }

  // ── JWT helpers ──────────────────────────────────────────
  private parseJwt(token: string): any | null {
    try {
      const payload = token.split('.')[1];
      if (!payload) return null;
      return JSON.parse(atob(payload));
    } catch {
      return null;
    }
  }

  private isTokenExpired(token: string): boolean {
    const decoded = this.parseJwt(token);
    if (!decoded?.exp) return true;
    return Date.now() >= decoded.exp * 1000;
  }

  private loadUser(): void {
    const token = this.getToken();
    const user = localStorage.getItem('registry_user');

    if (!token || !user) {
      this.clearSession(false);
      return;
    }

    if (this.isTokenExpired(token)) {
      this.clearSession(false);
      return;
    }

    try {
      this.currentUserSubject.next(JSON.parse(user));
    } catch {
      this.clearSession(false);
    }
  }

  // ── API Methods ──────────────────────────────────────────
  register(data: {
    firstName: string;
    lastName: string;
    phoneNumber: string;
    nationalCode: string;
    password: string;
  }): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/register`, data).pipe(
      tap((res) => {
        if (res.success && res.token && res.user) {
          this.saveSession(res.token, res.user);
        }
      }),
    );
  }

  login(nationalCode: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.apiUrl}/login`, {
        nationalCode,
        password,
      })
      .pipe(
        tap((res) => {
          if (res.success && res.token && res.user) {
            this.saveSession(res.token, res.user);
          }
        }),
      );
  }

  getMe(): Observable<AuthResponse> {
    return this.http.get<AuthResponse>(`${this.apiUrl}/me`);
  }

  changePassword(currentPassword: string, newPassword: string): Observable<any> {
    return this.http.put(`${this.apiUrl}/change-password`, {
      currentPassword,
      newPassword,
    });
  }

  // ── Session helpers ──────────────────────────────────────
  private saveSession(token: string, user: RegisteredUser): void {
    localStorage.setItem('registry_token', token);
    localStorage.setItem('registry_user', JSON.stringify(user));
    this.currentUserSubject.next(user);
  }

  private clearSession(redirect = true): void {
    localStorage.removeItem('registry_token');
    localStorage.removeItem('registry_user');
    this.currentUserSubject.next(null);

    if (redirect) {
      this.router.navigate(['/login']);
    }
  }

  logout(): void {
    this.clearSession(true);
  }

  getToken(): string | null {
    return localStorage.getItem('registry_token');
  }

  isLoggedIn(): boolean {
    const token = this.getToken();
    return !!token && !this.isTokenExpired(token);
  }

  getUser(): RegisteredUser | null {
    return this.currentUserSubject.value;
  }
}
