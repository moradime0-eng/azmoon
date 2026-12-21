import { Component } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
  AbstractControl,
  ValidationErrors,
} from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth';

import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBarModule } from '@angular/material/snack-bar';

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
  ],
  templateUrl: './register.html',
  styleUrl: './register.scss',
})
export class RegisterComponent {
  form: FormGroup;
  isLoading = false;
  hidePassword = true;
  hideConfirm = true;

  // Toast system
  toasts: Toast[] = [];
  private toastId = 0;

  constructor(
    private fb: FormBuilder,
    private auth: AuthService,
    private router: Router,
    private snackBar: MatSnackBar,
  ) {
    if (this.auth.isLoggedIn()) {
      this.router.navigate(['/dashboard']);
    }

    this.form = this.fb.group(
      {
        firstName: ['', [Validators.required, Validators.minLength(2)]],
        lastName: ['', [Validators.required, Validators.minLength(2)]],
        phoneNumber: ['', [Validators.required, Validators.pattern(/^09\d{9}$/)]],
        nationalCode: ['', [Validators.required, this.nationalCodeValidator]],
        password: ['', [Validators.required, Validators.minLength(6)]],
        confirmPassword: ['', [Validators.required]],
      },
      { validators: [this.passwordMatchValidator] },
    );
  }

  // ─── Iranian National Code Validator ─────────────
  private nationalCodeValidator(control: AbstractControl): ValidationErrors | null {
    const val = control.value;
    if (!val) return null;

    // Must be exactly 10 digits
    if (!/^\d{10}$/.test(val)) {
      return { nationalCode: true };
    }

    // All same digits are invalid (e.g., 0000000000, 1111111111)
    if (/^(\d)\1{9}$/.test(val)) {
      return { nationalCode: true };
    }

    // Checksum validation
    const digits = val.split('').map(Number);
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += digits[i] * (10 - i);
    }
    const remainder = sum % 11;
    const checkDigit = digits[9];

    if (remainder < 2) {
      return checkDigit === remainder ? null : { nationalCode: true };
    } else {
      return checkDigit === 11 - remainder ? null : { nationalCode: true };
    }
  }

  // ─── Password Strength ───────────────────────────
  get passwordStrength(): number {
    const val = this.form.get('password')?.value || '';
    if (!val) return 0;
    let score = 0;
    if (val.length >= 6) score++;
    if (val.length >= 10) score++;
    if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score++;
    if (/[0-9]/.test(val)) score++;
    if (/[^A-Za-z0-9]/.test(val)) score++;
    return Math.min(score, 4);
  }

  get strengthClass(): string {
    const s = this.passwordStrength;
    if (s <= 1) return 'weak';
    if (s === 2) return 'fair';
    if (s === 3) return 'good';
    return 'strong';
  }

  get strengthLabel(): string {
    const s = this.passwordStrength;
    if (s <= 1) return 'ضعیف';
    if (s === 2) return 'متوسط';
    if (s === 3) return 'خوب';
    return 'قوی';
  }

  // ─── Password Match Validator ────────────────────
  private passwordMatchValidator(control: AbstractControl): ValidationErrors | null {
    const password = control.get('password')?.value;
    const confirm = control.get('confirmPassword')?.value;
    if (password && confirm && password !== confirm) {
      return { mismatch: true };
    }
    return null;
  }

  // ─── Toast System ────────────────────────────────
  addToast(message: string, type: 'success' | 'error' | 'info'): void {
    const toast: Toast = { id: ++this.toastId, message, type };
    this.toasts.push(toast);
    setTimeout(() => this.removeToast(toast), 4000);
  }

  removeToast(toast: Toast): void {
    this.toasts = this.toasts.filter((t) => t.id !== toast.id);
  }

  // ─── Submit ──────────────────────────────────────
  onSubmit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.addToast('لطفاً تمام فیلدها را به درستی پر کنید', 'error');
      return;
    }

    this.isLoading = true;
    const { firstName, lastName, phoneNumber, nationalCode, password } = this.form.value;

    console.log('Sending to server:', {
      firstName,
      lastName,
      phoneNumber,
      nationalCode,
      password,
    });

    this.auth.register({ firstName, lastName, phoneNumber, nationalCode, password }).subscribe({
      next: (res) => {
        this.isLoading = false;
        if (res.success) {
          this.addToast('ثبت‌نام موفقیت‌آمیز بود', 'success');
          setTimeout(() => this.router.navigate(['/dashboard']), 1500);
        }
      },
      error: (err) => {
        this.isLoading = false;
        console.log('Status:', err.status);
        console.log('Error body:', err.error);
        const msg = err?.error?.message || 'خطا در ثبت‌نام';
        this.addToast(msg, 'error');
      },
    });
  }
}
