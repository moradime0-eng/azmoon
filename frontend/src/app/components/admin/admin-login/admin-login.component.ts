import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../services/auth.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, Observable } from 'rxjs';
import { LoginResponse } from '../../../models/auth.model';
import {
  trigger,
  transition,
  style,
  animate,
  query,
  group,
  animateChild
} from '@angular/animations';

@Component({
  selector: 'app-admin-login',
  templateUrl: './admin-login.component.html',
  styleUrls: ['./admin-login.component.scss'],
  animations: [
    trigger('fadeSlide', [
      transition(':enter', [
        style({ opacity: 0, transform: 'scale(0.97)' }),
        animate('400ms 100ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 1, transform: 'scale(1)' }))
      ]),
      transition(':leave', [
        style({ position: 'absolute', width: '100%', top: 0, right: 0 }),
        animate('250ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 0, transform: 'scale(0.97)' }))
      ])
    ]),

    trigger('cardAnimation', [
      transition(':enter', [
        style({ opacity: 0 }),
        animate('300ms ease-out', style({ opacity: 1 }))
      ])
    ])
  ]
})
export class AdminLoginComponent implements OnInit {
  loginForm: FormGroup;
  registerForm: FormGroup;
  isLoading = false;
  hidePassword = true;
  hideConfirmPassword = true;
  isRegisterMode = false;
  checkingAdmin = true;

  constructor(
    private fb: FormBuilder,
    private authService: AuthService,
    private router: Router,
    private snackBar: MatSnackBar
  ) {
    this.loginForm = this.fb.group({
      username: ['', [Validators.required, Validators.pattern(/^[a-zA-Z0-9_]{3,20}$/)]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });

    this.registerForm = this.fb.group({
      username: ['', [Validators.required, Validators.pattern(/^[a-zA-Z0-9_]{3,20}$/)]],
      fullName: [''],
      password: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]]
    }, { validators: this.passwordMatchValidator });
  }

  ngOnInit(): void {
    this.authService.adminExists().subscribe({
      next: (response) => {
        this.checkingAdmin = false;
        this.isRegisterMode = !response.exists;
      },
      error: () => {
        this.checkingAdmin = false;
        this.isRegisterMode = false;
      }
    });
  }

  passwordMatchValidator(form: FormGroup) {
    const password = form.get('password')?.value;
    const confirmPassword = form.get('confirmPassword')?.value;
    if (password !== confirmPassword) {
      form.get('confirmPassword')?.setErrors({ mismatch: true });
    } else {
      form.get('confirmPassword')?.setErrors(null);
    }
    return null;
  }

  getPasswordStrength(): number {
    const password = this.registerForm.get('password')?.value || '';
    let strength = 0;
    if (password.length >= 6) strength++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) strength++;
    if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) strength++;
    return strength;
  }

  getPasswordStrengthText(): string {
    const strength = this.getPasswordStrength();
    switch (strength) {
      case 1: return 'ضعیف';
      case 2: return 'متوسط';
      case 3: return 'قوی';
      default: return '';
    }
  }

  onRegister(username: string, fullName: string, password: string, confirmPassword: string): void {
    if (this.isLoading) return;

    this.registerForm.patchValue({ username, fullName, password, confirmPassword });
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    void this.submitAuth(
      this.authService.adminRegister(username, password, fullName),
      'ثبت‌نام موفقیت‌آمیز! خوش آمدید.',
      'خطا در ثبت‌نام'
    );
  }

  onLogin(username: string, password: string): void {
    if (this.isLoading) return;

    this.loginForm.patchValue({ username, password });
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    void this.submitAuth(
      this.authService.login(username, password),
      'ورود موفقیت‌آمیز!',
      'خطا در ورود'
    );
  }

  private async submitAuth(
    request: Observable<LoginResponse>,
    successMessage: string,
    errorMessage: string
  ): Promise<void> {
    this.isLoading = true;
    let response: LoginResponse | undefined;
    try {
      response = await firstValueFrom(request);
      if (!response.success) {
        this.snackBar.open(response.message || errorMessage, 'بستن', {
          duration: 3000,
          panelClass: ['error-snackbar']
        });
        return;
      }

      this.authService.setAuthState(response);
      const opened = await this.router.navigate(['/admin/dashboard']);
      this.snackBar.open(
        opened ? successMessage : 'پنل مدیریت باز نشد. دوباره تلاش کنید.',
        'بستن',
        { duration: 3000, panelClass: [opened ? 'success-snackbar' : 'error-snackbar'] }
      );
    } catch (error) {
      const message = error instanceof HttpErrorResponse ? error.error?.message : undefined;
      this.snackBar.open(message || `${errorMessage}. دوباره تلاش کنید.`, 'بستن', {
        duration: 5000,
        panelClass: ['error-snackbar']
      });
    } finally {
      if (response?.success) this.isRegisterMode = false;
      this.isLoading = false;
    }
  }

  goToParticipantLogin(): void {
    this.router.navigate(['/login']);
  }
}
