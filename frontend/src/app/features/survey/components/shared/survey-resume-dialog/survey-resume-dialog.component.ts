// src/app/features/survey/components/shared/survey-resume-dialog/survey-resume-dialog.component.ts

import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
} from "@angular/core";
import { SurveyResponse, SurveyTemplate } from "../../../models/survey.model";

@Component({
  selector: "app-survey-resume-dialog",
  templateUrl: "./survey-resume-dialog.component.html",
  styleUrls: ["./survey-resume-dialog.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyResumeDialogComponent {
  @Input() response!: SurveyResponse;
  @Input() template: SurveyTemplate | null = null;
  @Output() resume = new EventEmitter<void>();
  @Output() startFresh = new EventEmitter<void>();

  get progressPct(): number {
    if (!this.response || !this.template) return 0;
    const total =
      (this.template.questions?.length || 0) +
      (this.template.hasMTM ? this.template.mtmQuestions?.length || 0 : 0);
    if (!total) return 0;
    const answered =
      Object.keys(this.response.mainResponses || {}).length +
      (this.response.mtmResponses || []).length;
    return Math.round((answered / total) * 100);
  }

  get lastSaved(): string {
    if (!this.response?.lastUpdatedAt) return "";
    try {
      return new Date(this.response.lastUpdatedAt).toLocaleString("fa-IR", {
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }
}
