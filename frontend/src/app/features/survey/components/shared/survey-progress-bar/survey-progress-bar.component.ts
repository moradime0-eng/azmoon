import { Component, Input, ChangeDetectionStrategy } from "@angular/core";

@Component({
  selector: "app-survey-progress-bar",
  templateUrl: "./survey-progress-bar.component.html",
  styleUrls: ["./survey-progress-bar.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyProgressBarComponent {
  @Input() current = 0;
  @Input() total = 100;
  @Input() color = "#6366F1";

  get percentage(): number {
    if (!this.total) return 0;
    return Math.round((this.current / this.total) * 100);
  }
}