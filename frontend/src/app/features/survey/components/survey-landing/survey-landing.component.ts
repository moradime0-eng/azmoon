// src/app/features/survey/components/survey-landing/survey-landing.component.ts

import {
  Component, Input, Output, EventEmitter, ChangeDetectionStrategy,
} from '@angular/core';
import { SurveyTemplate } from '../../models/survey.model';

@Component({
  selector: 'app-survey-landing',
  templateUrl: './survey-landing.component.html',
  styleUrls: ['./survey-landing.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyLandingComponent {
  @Input() template!: SurveyTemplate;
  @Output() start = new EventEmitter<void>();

  get title(): string {
    return this.template.landingConfig?.title || this.template.title || 'پرسشنامه';
  }
  get subtitle(): string {
    return this.template.landingConfig?.subtitle || '';
  }
  get introText(): string {
    return this.template.landingConfig?.introText || '';
  }
  get heroIcon(): string {
    return this.template.landingConfig?.heroIcon || '📊';
  }
  get heroColor(): string {
    return this.template.landingConfig?.heroColor || '#6366F1';
  }
  get buttonText(): string {
    return this.template.landingConfig?.startButtonText || 'شروع';
  }
  get privacyNote(): string {
    return this.template.landingConfig?.privacyNote || '';
  }

  get totalQuestions(): number {
    const q = this.template.questions?.length || 0;
    const m = this.template.hasMTM ? (this.template.mtmQuestions?.length || 0) : 0;
    return q + m;
  }

  get gradientBackground(): string {
    const c = this.heroColor;
    return `linear-gradient(135deg, ${c} 0%, ${this.darken(c, 20)} 100%)`;
  }

  private darken(hex: string, percent: number): string {
    const n = parseInt(hex.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const r = Math.max(0, (n >> 16) - amt);
    const g = Math.max(0, ((n >> 8) & 0x00ff) - amt);
    const b = Math.max(0, (n & 0x0000ff) - amt);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  onStart(): void {
    this.start.emit();
  }
}