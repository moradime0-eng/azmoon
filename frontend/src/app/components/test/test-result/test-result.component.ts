import { Component, OnInit } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { TestService } from '../../../services/test.service';
import { TestResult } from '../../../models/test.model';
import { trigger, transition, style, animate } from '@angular/animations';

@Component({
  selector: 'app-test-result',
  templateUrl: './test-result.component.html',
  styleUrls: ['./test-result.component.scss'],
  animations: [
    trigger('fadeIn', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(20px)' }),
        animate('500ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ])
  ]
})
export class TestResultComponent implements OnInit {
  result: TestResult | null = null;
  test: any = null;
  isLoading = true;
  resultId: string | null = null;
  animatedScore = 0;

  constructor(
    private testService: TestService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      if (params['resultId']) {
        this.resultId = params['resultId'];
        this.loadResult(this.resultId!);
      } else {
        this.router.navigate(['/participant/dashboard']);
      }
    });
  }

  loadResult(resultId: string): void {
    this.testService.getResult(resultId).subscribe({
      next: (response) => {
        if (response.success) {
          this.result = response.result;
          this.test   = response.result.testId;
          setTimeout(() => this.animateScore(), 300);
        }
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
      }
    });
  }

  animateScore(): void {
    if (!this.result) return;

    const target   = this.result.percentage ?? 0;
    const duration = 1200;
    const steps    = 50;
    const increment = target / steps;
    let current    = 0;

    const timer = setInterval(() => {
      current += increment;
      if (current >= target) {
        this.animatedScore = Math.round(target * 10) / 10;
        clearInterval(timer);
      } else {
        this.animatedScore = Math.round(current * 10) / 10;
      }
    }, duration / steps);
  }

  get grade(): { label: string; color: string; icon: string } {
    const p = this.result?.percentage ?? 0;
    if (p >= 80) return { label: 'عالی',   color: '#10B981', icon: 'emoji_events' };
    if (p >= 60) return { label: 'خوب',    color: '#3B82F6', icon: 'thumb_up' };
    if (p >= 40) return { label: 'متوسط',  color: '#F59E0B', icon: 'trending_up' };
    return         { label: 'ضعیف',   color: '#EF4444', icon: 'fitness_center' };
  }

  get circumference(): number {
    return 2 * Math.PI * 58;
  }

  get dashOffset(): number {
    const p = this.animatedScore;
    return this.circumference - (p / 100) * this.circumference;
  }

  get wrongAnswers(): number {
    if (!this.result) return 0;
    const total   = this.result.totalQuestions ?? 0;
    const correct = this.result.correctAnswers ?? 0;
    return Math.max(0, total - correct);
  }

  formatDuration(seconds?: number | null): string {
    if (seconds === null || seconds === undefined || isNaN(seconds)) return '—';
    const s    = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    if (mins > 0) return `${mins} دقیقه و ${secs} ثانیه`;
    return `${secs} ثانیه`;
  }

  goToDashboard(): void {
    this.router.navigate(['/participant/dashboard']);
  }

  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('role');
    this.router.navigate(['/login']);
  }
}