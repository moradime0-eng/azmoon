import { Component, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
  AbstractControl,
  ValidationErrors,
} from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth';

import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBarModule } from '@angular/material/snack-bar';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
  ],
  templateUrl: './profile.html',
  styleUrls: ['./profile.scss'],
})
export class ProfileComponent implements OnInit {
  user: any = null;
  passwordForm: FormGroup;
  isLoading = false;
  hideOld = true;
  hideNew = true;
  hideConfirm = true;

  constructor(
    private auth: AuthService,
    private fb: FormBuilder,
    private snackBar: MatSnackBar,
  ) {
    this.passwordForm = this.fb.group(
      {
        currentPassword: ['', Validators.required],
        newPassword: ['', [Validators.required, Validators.minLength(6)]],
        confirmPassword: ['', Validators.required],
      },
      { validators: [this.passwordMatchValidator] },
    );
  }

  ngOnInit(): void {
    this.user = this.auth.getUser();
  }

  private passwordMatchValidator(control: AbstractControl): ValidationErrors | null {
    const pass = control.get('newPassword')?.value;
    const confirm = control.get('confirmPassword')?.value;
    if (pass && confirm && pass !== confirm) {
      return { mismatch: true };
    }
    return null;
  }

  changePassword(): void {
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;
    const { currentPassword, newPassword } = this.passwordForm.value;

    this.auth.changePassword(currentPassword, newPassword).subscribe({
      next: (res: any) => {
        this.isLoading = false;
        if (res.success) {
          this.snackBar.open('✅ رمز عبور تغییر کرد', 'بستن', {
            duration: 3000,
          });
          this.passwordForm.reset();
        }
      },
      error: (err: any) => {
        this.isLoading = false;
        const msg = err?.error?.message || 'خطا در تغییر رمز';
        this.snackBar.open(`❌ ${msg}`, 'بستن', { duration: 4000 });
      },
    });
  }
}
