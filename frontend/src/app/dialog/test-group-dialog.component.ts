import { Component, Inject, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

export interface TestGroupDialogData {
  testGroup: any | null; 
}

@Component({
  selector: 'app-test-group-dialog',
  templateUrl: './test-group-dialog.component.html',
  styleUrls: ['./test-group-dialog.component.scss']
})
export class TestGroupDialogComponent implements OnInit {

  form!: FormGroup;
  isEditMode = false;

  constructor(
    private fb: FormBuilder,
    private dialogRef: MatDialogRef<TestGroupDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: TestGroupDialogData
  ) {}

  ngOnInit(): void {
    this.isEditMode = !!this.data?.testGroup?._id;
    this.form = this.fb.group({
      name:                  [this.data?.testGroup?.name ?? '', [Validators.required, Validators.minLength(2)]],
      organization:          [this.data?.testGroup?.organization ?? '', [Validators.required]],
      category:              [this.data?.testGroup?.category ?? ''],
      exclusiveRegistration: [this.data?.testGroup?.exclusiveRegistration ?? false],
      isActive:              [this.data?.testGroup?.isActive ?? true]
    });
  }

  onSubmit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const result = {
      ...this.form.getRawValue(),
      _id: this.data?.testGroup?._id ?? null
    };

    this.dialogRef.close(result);
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }
}