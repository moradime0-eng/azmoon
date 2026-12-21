import { HttpErrorResponse } from '@angular/common/http';
import { Component } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { ExamOfflineStorageService } from '../../../services/exam-offline-storage.service';
import { ExamSessionService } from '../../../services/exam-session.service';
import { MatSnackBar } from '@angular/material/snack-bar';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent {
  loginForm: FormGroup;
  isLoading    = false;
  hidePassword = true;

  constructor(
    private fb:          FormBuilder,
    private authService: AuthService,
    private examSession: ExamSessionService,
    private offline:     ExamOfflineStorageService,
    private router:      Router,
    private snackBar:    MatSnackBar
  ) {
    this.loginForm = this.fb.group({

      phoneNumber: [
        '',
        [
          Validators.required,
          // ★ اعتبارسنجی فرمت شماره تلفن فعلاً غیرفعال است
          // ★ دلیل: استفاده از کد پرسنلی به جای کد ملی در این مرحله
          // ★ برای فعال‌سازی مجدد، خط زیر را از کامنت خارج کنید:
          // Validators.pattern(/^09\d{9}$/),
        ]
      ],

      nationalCode: [
        '',
        [
          Validators.required,
          // ★ اعتبارسنجی کد ملی فعلاً غیرفعال است
          // ★ دلیل: فعلاً از کد پرسنلی به جای کد ملی استفاده می‌شود
          // ★ برای فعال‌سازی مجدد وقتی کد ملی واقعی داشتید:
          //   ۱. خط زیر را از کامنت خارج کنید
          //   ۲. در فایل HTML پیام خطا و hint مربوطه را از کامنت خارج کنید
          //   ۳. maxlength="10" را در HTML برگردانید
          // Validators.pattern(/^\d{10}$/),
        ]
      ]

    });
  }

  async onSubmit(phoneNumber: string, nationalCode: string): Promise<void> {
    if (this.isLoading) return;

    // Autofill can update the inputs before Angular receives an input event.
    this.loginForm.patchValue({ phoneNumber, nationalCode });
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;
    try {
      const response = await firstValueFrom(
        this.authService.participantLogin(phoneNumber, nationalCode)
      );
      if (!response.success) {
        this.snackBar.open(response.message || 'خطا در ورود', 'بستن', { duration: 3000 });
        return;
      }

      this.examSession.clearStorage();
      this.offline.clearAll();
      this.authService.setAuthState(response);
      const opened = await this.router.navigate(['/participant/dashboard']);
      this.snackBar.open(
        opened ? 'ورود موفقیت‌آمیز!' : 'صفحه آزمون‌ها باز نشد. دوباره تلاش کنید.',
        'بستن',
        { duration: 3000 }
      );
    } catch (error) {
      const message = error instanceof HttpErrorResponse ? error.error?.message : undefined;
      this.snackBar.open(
        message || 'خطا در ورود. دوباره تلاش کنید.',
        'بستن',
        { duration: 3000 }
      );
    } finally {
      this.isLoading = false;
    }
  }

  goToAdminLogin(): void {
    this.router.navigate(['/admin/login']);
  }
}
