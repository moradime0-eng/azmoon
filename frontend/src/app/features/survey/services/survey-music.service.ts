// src/app/features/survey/services/survey-music.service.ts

import { Injectable, OnDestroy } from "@angular/core";
import { BehaviorSubject } from "rxjs";
import { MusicConfig } from "../models/survey.model";
import { environment } from "../../../../environments/environment";

@Injectable({ providedIn: "root" })
export class SurveyMusicService implements OnDestroy {
  private audio: HTMLAudioElement | null = null;
  private fadeInterval: any = null;
  private config: MusicConfig | null = null;
  private userInteracted = false;
  private boundInteractionHandler: (() => void) | null = null;
  private pendingPlay = false;

  readonly isPlaying$ = new BehaviorSubject<boolean>(false);
  readonly isMuted$ = new BehaviorSubject<boolean>(false);
  readonly volume$ = new BehaviorSubject<number>(0.3);
  readonly isReady$ = new BehaviorSubject<boolean>(false);
  readonly currentTime$ = new BehaviorSubject<number>(0);
  readonly duration$ = new BehaviorSubject<number>(0);

  ngOnDestroy(): void {
    this.destroy();
  }

  // ══════════════════════════════════════
  // Initialize
  // ══════════════════════════════════════

  init(config: MusicConfig): void {
    if (!config?.enabled || !config?.fileUrl) {
      this.isReady$.next(false);
      return;
    }

    this.config = config;
    this.volume$.next(config.volume ?? 0.3);
    this.createAudio(config);

    if (config.autoPlay) {
      this.setupAutoPlayOnInteraction();
    }
  }

  private createAudio(config: MusicConfig): void {
    this.destroyAudio();

    this.audio = new Audio();
    this.audio.loop = config.loop ?? true;
    this.audio.volume = 0;
    this.audio.preload = "auto";
    // ★ حذف crossOrigin — باعث مشکل CORS می‌شد
    // this.audio.crossOrigin = "anonymous";

    // ★ ساخت URL کامل
    const fileUrl = config.fileUrl || "";
    let fullUrl: string;

    if (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")) {
      fullUrl = fileUrl;
    } else {
      // حذف /api از انتهای apiUrl و اضافه کردن fileUrl
      const base = environment.apiUrl.replace(/\/api\/?$/, "");
      fullUrl = `${base}${fileUrl}`;
    }

    console.log("[SurveyMusic] Loading:", fullUrl);
    this.audio.src = fullUrl;

    this.audio.addEventListener("canplaythrough", () => {
      this.isReady$.next(true);
      this.duration$.next(this.audio?.duration || 0);
      // اگر autoplay بود و user قبلاً تعامل داشت
      if (this.pendingPlay) {
        this.pendingPlay = false;
        this.play();
      }
    });

    this.audio.addEventListener("loadedmetadata", () => {
      this.duration$.next(this.audio?.duration || 0);
    });

    this.audio.addEventListener("play", () => {
      this.isPlaying$.next(true);
    });

    this.audio.addEventListener("pause", () => {
      this.isPlaying$.next(false);
    });

    this.audio.addEventListener("ended", () => {
      if (!config.loop) {
        this.isPlaying$.next(false);
      }
    });

    this.audio.addEventListener("timeupdate", () => {
      this.currentTime$.next(this.audio?.currentTime || 0);
    });

    this.audio.addEventListener("error", (e) => {
      const err = this.audio?.error;
      console.warn("[SurveyMusic] Error loading audio:", {
        event: e,
        code: err?.code,
        message: err?.message,
        src: this.audio?.src,
      });
      this.isReady$.next(false);
    });

    this.audio.load();
  }

  // ══════════════════════════════════════
  // Auto-play on user interaction
  // ══════════════════════════════════════

  private setupAutoPlayOnInteraction(): void {
    if (this.boundInteractionHandler) {
      this.removeInteractionListeners();
    }

    this.boundInteractionHandler = () => {
      if (!this.userInteracted) {
        this.userInteracted = true;
        this.removeInteractionListeners();

        if (this.isReady$.value) {
          this.play();
        } else {
          // اگر هنوز load نشده، flag بزار که وقتی ready شد پخش کنه
          this.pendingPlay = true;
        }
      }
    };

    const events = ["click", "touchstart", "keydown", "scroll"];
    events.forEach((event) => {
      document.addEventListener(event, this.boundInteractionHandler!, {
        once: false,
        passive: true,
      });
    });
  }

  private removeInteractionListeners(): void {
    if (!this.boundInteractionHandler) return;
    const events = ["click", "touchstart", "keydown", "scroll"];
    events.forEach((event) => {
      document.removeEventListener(event, this.boundInteractionHandler!);
    });
    this.boundInteractionHandler = null;
  }

  // ══════════════════════════════════════
  // Playback Controls
  // ══════════════════════════════════════

  play(): void {
    if (!this.audio || !this.config) return;
    if (!this.isReady$.value) {
      this.pendingPlay = true;
      return;
    }

    const targetVolume = this.isMuted$.value ? 0 : (this.config.volume ?? 0.3);
    const fadeIn = this.config.fadeInDuration ?? 2;

    this.audio.volume = 0;

    this.audio
      .play()
      .then(() => {
        this.isPlaying$.next(true);
        if (fadeIn > 0 && !this.isMuted$.value) {
          this.fadeVolume(0, targetVolume, fadeIn * 1000);
        } else {
          this.audio!.volume = targetVolume;
        }
      })
      .catch((err) => {
        // autoplay blocked — منتظر تعامل کاربر می‌مانیم
        if (err.name === "NotAllowedError") {
          console.info("[SurveyMusic] Autoplay blocked — waiting for user interaction");
          this.pendingPlay = true;
          if (!this.boundInteractionHandler) {
            this.setupAutoPlayOnInteraction();
          }
        } else {
          console.warn("[SurveyMusic] Play failed:", err.message);
        }
      });
  }

  pause(): void {
    if (!this.audio) return;
    this.pendingPlay = false;
    this.audio.pause();
    this.isPlaying$.next(false);
  }

  toggle(): void {
    if (this.isPlaying$.value) {
      this.pause();
    } else {
      this.play();
    }
  }

  toggleMute(): void {
    if (!this.audio || !this.config) return;

    const newMuted = !this.isMuted$.value;
    this.isMuted$.next(newMuted);

    if (newMuted) {
      this.audio.volume = 0;
    } else {
      const targetVol = this.config.volume ?? 0.3;
      this.fadeVolume(0, targetVol, 500);
    }
  }

  setVolume(volume: number): void {
    const v = Math.max(0, Math.min(1, volume));
    this.volume$.next(v);

    if (this.config) {
      this.config.volume = v;
    }

    if (this.audio && !this.isMuted$.value) {
      this.audio.volume = v;
    }
  }

  // ══════════════════════════════════════
  // Fade
  // ══════════════════════════════════════

  private fadeVolume(from: number, to: number, durationMs: number): void {
    if (!this.audio) return;

    if (this.fadeInterval) {
      clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }

    const steps = Math.max(10, Math.floor(durationMs / 50));
    const stepTime = durationMs / steps;
    const stepValue = (to - from) / steps;
    let current = from;
    let step = 0;

    this.audio.volume = Math.max(0, Math.min(1, from));

    this.fadeInterval = setInterval(() => {
      step++;
      current += stepValue;

      if (this.audio) {
        this.audio.volume = Math.max(0, Math.min(1, current));
      }

      if (step >= steps) {
        clearInterval(this.fadeInterval);
        this.fadeInterval = null;
        if (this.audio) {
          this.audio.volume = Math.max(0, Math.min(1, to));
        }
      }
    }, stepTime);
  }

  fadeOut(durationMs = 1500): Promise<void> {
    return new Promise((resolve) => {
      if (!this.audio || !this.isPlaying$.value) {
        resolve();
        return;
      }

      const currentVol = this.audio.volume;
      this.fadeVolume(currentVol, 0, durationMs);

      setTimeout(() => {
        this.pause();
        resolve();
      }, durationMs + 100);
    });
  }

  // ══════════════════════════════════════
  // Cleanup
  // ══════════════════════════════════════

  private destroyAudio(): void {
    if (this.fadeInterval) {
      clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }

    if (this.audio) {
      this.audio.pause();
      this.audio.src = "";
      this.audio.load();
      this.audio = null;
    }

    this.pendingPlay = false;
  }

  destroy(): void {
    this.removeInteractionListeners();
    this.destroyAudio();

    this.isPlaying$.next(false);
    this.isReady$.next(false);
    this.isMuted$.next(false);
    this.currentTime$.next(0);
    this.duration$.next(0);
    this.config = null;
    this.userInteracted = false;
    this.pendingPlay = false;
  }

  // ══════════════════════════════════════
  // Getters
  // ══════════════════════════════════════

  get playerPosition(): string {
    return this.config?.playerPosition || "bottom-left";
  }

  get showPlayer(): boolean {
    return this.config?.showPlayer ?? true;
  }

  get isEnabled(): boolean {
    return this.config?.enabled ?? false;
  }
}