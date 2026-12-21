// src/app/features/survey/components/survey-demographics/survey-demographics.component.ts

import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
} from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { SurveyStateService } from '../../services/survey-state.service';
import { SurveyTemplate, DemographicField } from '../../models/survey.model';

@Component({
  selector: 'app-survey-demographics',
  templateUrl: './survey-demographics.component.html',
  styleUrls: ['./survey-demographics.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyDemographicsComponent implements OnInit, OnDestroy {
  @Input() template!: SurveyTemplate;

  private destroy$ = new Subject<void>();

  form!: FormGroup;
  sections: { title: string; fields: DemographicField[] }[] = [];

  constructor(
    private fb: FormBuilder,
    private state: SurveyStateService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.buildSections();
    this.buildForm();

    // ★ NEW: اگر response آپدیت شد (مثلاً از سرور)، فرم را refresh کن
    this.state.currentResponse$
      .pipe(takeUntil(this.destroy$))
      .subscribe((response) => {
        if (response?.demographics && this.form) {
          const demo = response.demographics;
          // فقط فیلدهایی که مقدار دارن و فرم آن‌ها را می‌شناسه patch کن
          const patch: Record<string, any> = {};
          Object.keys(this.form.controls).forEach((key) => {
            if (demo[key] !== undefined && demo[key] !== null && demo[key] !== '') {
              patch[key] = demo[key];
            }
          });
          if (Object.keys(patch).length > 0) {
            this.form.patchValue(patch, { emitEvent: false });
            this.cdr.markForCheck();
          }
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private buildSections(): void {
    const fields = (this.template.demographics || [])
      .filter((f) => f.isActive)
      .sort((a, b) => a.order - b.order);

    const map: Record<string, DemographicField[]> = {};
    fields.forEach((f) => {
      const key = f.section || 'عمومی';
      (map[key] ||= []).push(f);
    });

    this.sections = Object.keys(map).map((title) => ({
      title,
      fields: map[title],
    }));
  }

  private buildForm(): void {
    // ★ FIXED: مقادیر موجود از response را لود کن
    const existing = this.state.currentResponse$.value?.demographics || {};
    const controls: Record<string, any> = {};

    for (const s of this.sections) {
      for (const f of s.fields) {
        const savedValue = existing[f.key];
        controls[f.key] = [
          savedValue !== undefined && savedValue !== null ? savedValue : '',
          f.required ? Validators.required : [],
        ];
      }
    }
    this.form = this.fb.group(controls);
  }

  get title(): string {
    return this.template.demographicsConfig?.title || 'اطلاعات فردی';
  }
  get introText(): string {
    return this.template.demographicsConfig?.introText || '';
  }
  get buttonText(): string {
    return this.template.demographicsConfig?.buttonText || 'ادامه';
  }

  selectOption(fieldKey: string, value: string): void {
    this.form.get(fieldKey)?.setValue(value);
    this.form.get(fieldKey)?.markAsTouched();
    this.cdr.markForCheck();
  }

  isSelected(fieldKey: string, value: string): boolean {
    return this.form.get(fieldKey)?.value === value;
  }

  totalFields(): number {
    return this.sections.reduce((acc, s) => acc + s.fields.length, 0);
  }

  completedCount(): number {
    return Object.keys(this.form.controls).filter(
      (k) => !!this.form.get(k)?.value,
    ).length;
  }

  onSubmit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.cdr.markForCheck();
      return;
    }
    this.state.saveDemographics(this.form.value);
  }

  trackBySection(_: number, s: any): string { return s.title; }
  trackByField(_: number, f: DemographicField): string { return f._id || f.key; }
  trackByOption(_: number, o: any): string { return o.value; }
}