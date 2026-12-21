// src/app/features/survey/components/survey-mtm-intro/survey-mtm-intro.component.ts

import { Component, Input, ChangeDetectionStrategy } from "@angular/core";
import { SurveyStateService } from "../../services/survey-state.service";
import { SurveyTemplate } from "../../models/survey.model";

@Component({
  selector: "app-survey-mtm-intro",
  templateUrl: "./survey-mtm-intro.component.html",
  styleUrls: ["./survey-mtm-intro.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyMtmIntroComponent {
  @Input() template!: SurveyTemplate;

  constructor(private state: SurveyStateService) {}

  get title(): string {
    return this.template.mtmConfig?.introTitle || "لحظات مهم";
  }
  get text(): string {
    return this.template.mtmConfig?.introText || "";
  }
  get icon(): string {
    return this.template.mtmConfig?.introIcon || "💡";
  }
  get color(): string {
    return this.template.mtmConfig?.introColor || "#F59E0B";
  }
  get buttonText(): string {
    return this.template.mtmConfig?.startButtonText || "شروع بخش لحظات مهم";
  }
  get totalMTM(): number {
    return this.template.mtmQuestions?.length || 0;
  }

  get gradientBg(): string {
    return `linear-gradient(135deg, ${this.color} 0%, ${this.darken(this.color, 15)} 100%)`;
  }

  private darken(hex: string, percent: number): string {
    const n = parseInt(hex.replace("#", ""), 16);
    const amt = Math.round(2.55 * percent);
    const r = Math.max(0, (n >> 16) - amt);
    const g = Math.max(0, ((n >> 8) & 0xff) - amt);
    const b = Math.max(0, (n & 0xff) - amt);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  startMTM(): void {
    this.state.goToStep("mtm_questions");
  }
}
