import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ApiService } from './api.service';
import { AuthState, AuthUser, LoginResponse } from '../models/auth.model';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private authStateSubject = new BehaviorSubject<AuthState>({
    isAuthenticated: false,
    user:            null,
    token:           null,
    role:            null
  });

  authState$ = this.authStateSubject.asObservable();

  constructor(private apiService: ApiService) {
    this.loadAuthState();
  }

  private loadAuthState(): void {
    const token   = localStorage.getItem('token');
    const userStr = localStorage.getItem('user');
    const role    = localStorage.getItem('role') as 'admin' | 'participant' | null;

    if (token && userStr && role) {
      try {
        const user = JSON.parse(userStr);
        this.authStateSubject.next({
          isAuthenticated: true,
          user,
          token,
          role
        });
      } catch {
        this.logout();
      }
    }
  }

  // ── Admin ─────────────────────────────────────────────

  login(username: string, password: string): Observable<LoginResponse> {
    return this.apiService.post<LoginResponse>('/auth/admin/login', {
      username,
      password
    });
  }

  adminRegister(
    username: string,
    password: string,
    fullName?: string
  ): Observable<LoginResponse> {
    return this.apiService.post<LoginResponse>('/auth/admin/register', {
      username,
      password,
      fullName
    });
  }

  adminExists(): Observable<{ success: boolean; exists: boolean }> {
    return this.apiService.get<{ success: boolean; exists: boolean }>(
      '/auth/admin/exists'
    );
  }

  // ── Participant ───────────────────────────────────────

  participantLogin(
    phoneNumber:  string,
    nationalCode: string
  ): Observable<LoginResponse> {
    return this.apiService.post<LoginResponse>('/auth/participant/login', {
      phoneNumber,
      nationalCode
    });
  }

  // ── State management ──────────────────────────────────

  setAuthState(response: LoginResponse): void {
    if (response.success && response.token) {
      const rawUser = response.user ?? (response as any).participant;

      const role: 'admin' | 'participant' =
        rawUser?.role === 'admin' ? 'admin' : 'participant';

      const user: AuthUser | null = rawUser
        ? {
            _id:          rawUser._id,
            id:           rawUser.id,
            username:     rawUser.username,
            fullName:     rawUser.fullName,
            phoneNumber:  rawUser.phoneNumber,
            nationalCode: rawUser.nationalCode,
            role
          }
        : null;

      localStorage.setItem('token', response.token);
      localStorage.setItem('user',  JSON.stringify(user));
      localStorage.setItem('role',  role);

      this.authStateSubject.next({
        isAuthenticated: true,
        user,
        token: response.token,
        role
      });
    }
  }

  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('role');
    this.authStateSubject.next({
      isAuthenticated: false,
      user:  null,
      token: null,
      role:  null
    });
  }

  isAuthenticated(): boolean {
    return this.authStateSubject.value.isAuthenticated;
  }

  isAdmin(): boolean {
    return this.authStateSubject.value.role === 'admin';
  }

  isParticipant(): boolean {
    return this.authStateSubject.value.role === 'participant';
  }

  getUser(): AuthUser | null {
    return this.authStateSubject.value.user;
  }

  getToken(): string | null {
    return this.authStateSubject.value.token;
  }
}