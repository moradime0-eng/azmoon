// src/app/features/survey/components/survey-music-player/survey-music-player.component.ts

import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  HostListener,
} from "@angular/core";
import { Subject, takeUntil, combineLatest } from "rxjs";
import { SurveyMusicService } from "../../services/survey-music.service";

type VolumeIcon = "off" | "mute" | "down" | "up";

@Component({
  selector: "app-survey-music-player",
  templateUrl: "./survey-music-player.component.html",
  styleUrls: ["./survey-music-player.component.scss"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyMusicPlayerComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();
  private collapseTimer: ReturnType<typeof setTimeout> | null = null;

  isPlaying = false;
  isMuted = false;
  volume = 0.3;
  isReady = false;
  isExpanded = false;

  constructor(
    public musicService: SurveyMusicService,
    private cdr: ChangeDetectorRef,
    private elRef: ElementRef<HTMLElement>
  ) {}

  ngOnInit(): void {
    combineLatest([
      this.musicService.isPlaying$,
      this.musicService.isMuted$,
      this.musicService.volume$,
      this.musicService.isReady$,
    ])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([playing, muted, volume, ready]) => {
        this.isPlaying = playing;
        this.isMuted = muted;
        this.volume = volume;
        this.isReady = ready;
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.clearCollapseTimer();
  }

  get position(): string {
    return this.musicService.playerPosition;
  }

  get showPlayer(): boolean {
    return this.musicService.showPlayer && this.musicService.isEnabled;
  }

  togglePlay(event: Event): void {
    event.stopPropagation();
    this.musicService.toggle();
  }

  toggleMute(event: Event): void {
    event.stopPropagation();
    this.musicService.toggleMute();
    this.restartCollapseTimer();
  }

  onVolumeChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.musicService.setVolume(parseFloat(input.value));
    this.restartCollapseTimer();
  }

  // ★ Tap-to-expand handle. Desktop already gets the controls on
  // :hover via CSS; this is what makes the exact same controls
  // reachable on touch devices, where :hover never fires and the
  // old implementation left them permanently hidden.
  toggleExpanded(event: Event): void {
    event.stopPropagation();
    this.isExpanded = !this.isExpanded;
    this.cdr.markForCheck();
    if (this.isExpanded) {
      this.restartCollapseTimer();
    } else {
      this.clearCollapseTimer();
    }
  }

  // Tapping anywhere outside the player closes it again, same as a
  // native mobile menu/popover would behave.
  @HostListener("document:click", ["$event"])
  onDocumentClick(event: MouseEvent): void {
    if (!this.isExpanded) return;
    if (!this.elRef.nativeElement.contains(event.target as Node)) {
      this.collapse();
    }
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    if (this.isExpanded) this.collapse();
  }

  private collapse(): void {
    this.isExpanded = false;
    this.clearCollapseTimer();
    this.cdr.markForCheck();
  }

  // Auto-close after a few seconds of no interaction so the expanded
  // controls don't stay parked over page content indefinitely.
  private restartCollapseTimer(): void {
    this.clearCollapseTimer();
    this.collapseTimer = setTimeout(() => {
      this.isExpanded = false;
      this.cdr.markForCheck();
    }, 4000);
  }

  private clearCollapseTimer(): void {
    if (this.collapseTimer) {
      clearTimeout(this.collapseTimer);
      this.collapseTimer = null;
    }
  }

  get volumeIcon(): VolumeIcon {
    if (this.isMuted || this.volume === 0) return "off";
    if (this.volume < 0.3) return "mute";
    if (this.volume < 0.7) return "down";
    return "up";
  }

  get volumePercent(): number {
    return Math.round(this.volume * 100);
  }
}