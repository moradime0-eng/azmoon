import { Component, Inject, OnInit } from "@angular/core";
import { FormBuilder, FormGroup, Validators } from "@angular/forms";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";

export interface ParticipantDialogData {
  participant?: {
    fullName: string;
    phoneNumber: string;
    nationalCode: string;
  } | null;
}

@Component({
  selector: "app-participant-dialog",
  templateUrl: "./participant-dialog.component.html",
  styleUrls: ["./participant-dialog.component.scss"],
})
export class ParticipantDialogComponent implements OnInit {
  participantForm!: FormGroup;

  constructor(
    private fb: FormBuilder,
    private dialogRef: MatDialogRef<ParticipantDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: ParticipantDialogData,
  ) {}

  ngOnInit(): void {
    const participant = this.data?.participant;

    this.participantForm = this.fb.group({
      fullName: [
        participant?.fullName ?? "",
        [Validators.required, Validators.minLength(2)],
      ],

      phoneNumber: [
        participant?.phoneNumber ?? "",
        [
          Validators.required,
          // ★ اعتبارسنجی فرمت شماره تلفن فعلاً غیرفعال است
          // ★ دلیل: استفاده از کد پرسنلی به جای کد ملی در این مرحله
          // ★ برای فعال‌سازی مجدد، خط زیر را از کامنت خارج کنید:
          // Validators.pattern(/^09\d{9}$/),
        ],
      ],

      nationalCode: [
        participant?.nationalCode ?? "",
        [
          Validators.required,
          // ★ اعتبارسنجی کد ملی فعلاً غیرفعال است
          // ★ دلیل: فعلاً از کد پرسنلی به جای کد ملی استفاده می‌شود
          // ★ برای فعال‌سازی مجدد وقتی کد ملی واقعی داشتید:
          //   ۱. خط زیر را از کامنت خارج کنید
          //   ۲. در فایل HTML پیام خطا و hint مربوطه را از کامنت خارج کنید
          //   ۳. maxlength="10" و placeholder را در HTML برگردانید
          // Validators.pattern(/^\d{10}$/),
        ],
      ],
    });
  }

  get isEditMode(): boolean {
    return !!this.data?.participant;
  }

  get fullNameCtrl() {
    return this.participantForm.get("fullName")!;
  }

  get phoneNumberCtrl() {
    return this.participantForm.get("phoneNumber")!;
  }

  get nationalCodeCtrl() {
    return this.participantForm.get("nationalCode")!;
  }

  onSubmit(): void {
    if (this.participantForm.invalid) {
      this.participantForm.markAllAsTouched();
      return;
    }

    const value = {
      fullName: this.participantForm.value.fullName.trim(),
      phoneNumber: this.participantForm.value.phoneNumber.trim(),
      nationalCode: this.participantForm.value.nationalCode.trim(),
    };

    this.dialogRef.close(value);
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }
}