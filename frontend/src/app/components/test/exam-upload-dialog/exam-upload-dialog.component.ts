import {
  Component,
  Inject,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { HttpEventType } from '@angular/common/http';
import { Subject, of } from 'rxjs';
import { takeUntil, catchError } from 'rxjs/operators';
import { trigger, transition, style, animate } from '@angular/animations';

import { ExamSessionService } from '../../../services/exam-session.service';

// ── Types ─────────────────────────────────────────────────
export interface UploadedFile {
  id:          string;
  name:        string;
  size:        number;
  type:        string;
  status:      'uploading' | 'done' | 'error';
  progress:    number;
  serverPath?: string;
  error?:      string;
}

export interface UploadDialogData {
  sessionToken: string;
  testId:       string;
}

// ── Constants ─────────────────────────────────────────────
const MAX_FILE_SIZE_MB = 50;
const MAX_FILES        = 10;
const SNACKBAR_SHORT   = 3000;
const SNACKBAR_LONG    = 5000;

@Component({
  selector:        'app-exam-upload-dialog',
  templateUrl:     './exam-upload-dialog.component.html',
  styleUrls:       ['./exam-upload-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('fileItem', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(8px) scale(0.97)' }),
        animate(
          '250ms cubic-bezier(0.4,0,0.2,1)',
          style({ opacity: 1, transform: 'translateY(0) scale(1)' })
        )
      ]),
      transition(':leave', [
        animate(
          '200ms ease-in',
          style({ opacity: 0, transform: 'translateX(20px) scale(0.95)' })
        )
      ])
    ])
  ]
})
export class ExamUploadDialogComponent implements OnDestroy {

  uploadedFiles:     UploadedFile[] = [];
  isDragOver         = false;

  readonly maxFileSizeMB = MAX_FILE_SIZE_MB;
  readonly maxFiles      = MAX_FILES;

  private destroy$ = new Subject<void>();

  constructor(
    public  dialogRef:    MatDialogRef<ExamUploadDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: UploadDialogData,
    private examSession:  ExamSessionService,
    private snackBar:     MatSnackBar,
    private cdr:          ChangeDetectorRef
  ) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ══════════════════════════════════════════════════════
  // Drag & Drop
  // ══════════════════════════════════════════════════════

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = true;
    this.cdr.markForCheck();
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    this.cdr.markForCheck();
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    const files = event.dataTransfer?.files;
    if (files) {
      this.handleFiles(Array.from(files));
    }
    this.cdr.markForCheck();
  }

  // ══════════════════════════════════════════════════════
  // File Input
  // ══════════════════════════════════════════════════════

  onFileInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files) {
      this.handleFiles(Array.from(input.files));
      // Reset so same file can be selected again
      input.value = '';
    }
  }

  // ══════════════════════════════════════════════════════
  // Handle Files
  // ══════════════════════════════════════════════════════

  private handleFiles(files: File[]): void {
    const remaining = this.maxFiles - this.uploadedFiles.length;

    if (remaining <= 0) {
      this.snackBar.open(
        `حداکثر ${this.maxFiles} فایل مجاز است`,
        'بستن',
        { duration: SNACKBAR_LONG }
      );
      return;
    }

    const toUpload = files.slice(0, remaining);

    if (files.length > remaining) {
      this.snackBar.open(
        `فقط ${remaining} فایل اول پردازش می‌شود (محدودیت ${this.maxFiles} فایل)`,
        'بستن',
        { duration: SNACKBAR_LONG }
      );
    }

    for (const file of toUpload) {
      if (file.size > this.maxFileSizeMB * 1024 * 1024) {
        this.snackBar.open(
          `فایل "${file.name}" بیش از ${this.maxFileSizeMB} مگابایت است`,
          'بستن',
          { duration: SNACKBAR_LONG }
        );
        continue;
      }
      this.uploadFile(file);
    }
  }

  // ══════════════════════════════════════════════════════
  // Upload Single File
  // ══════════════════════════════════════════════════════

  private uploadFile(file: File): void {
    const fileId = `${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const entry: UploadedFile = {
      id:       fileId,
      name:     file.name,
      size:     file.size,
      type:     file.type || 'application/octet-stream',
      status:   'uploading',
      progress: 0
    };

    this.uploadedFiles = [...this.uploadedFiles, entry];
    this.cdr.markForCheck();

    this.examSession
      .uploadExamFile(file, this.data.sessionToken, this.data.testId)
      .pipe(
        takeUntil(this.destroy$),
        catchError((err) => {
          this.updateFileStatus(
            fileId,
            'error',
            0,
            undefined,
            err?.error?.message || 'خطا در آپلود فایل'
          );
          return of(null);
        })
      )
      .subscribe((event) => {
        if (!event) return;

        // Upload progress
        if (event.type === HttpEventType.UploadProgress) {
          const progress = event.total
            ? Math.round((100 * event.loaded) / event.total)
            : 0;
          this.updateFileProgress(fileId, progress);
        }

        // Response received
        else if (event.type === HttpEventType.Response) {
          const body = event.body;

          if (body?.success) {
            this.updateFileStatus(
              fileId,
              'done',
              100,
              body.filePath
            );
            this.snackBar.open(
              `✅ فایل "${file.name}" با موفقیت آپلود شد`,
              '',
              { duration: SNACKBAR_SHORT }
            );
          } else {
            this.updateFileStatus(
              fileId,
              'error',
              0,
              undefined,
              body?.message || 'خطا در آپلود'
            );
          }
        }
      });
  }

  // ══════════════════════════════════════════════════════
  // Update Helpers
  // ══════════════════════════════════════════════════════

  private updateFileProgress(fileId: string, progress: number): void {
    this.uploadedFiles = this.uploadedFiles.map(f =>
      f.id === fileId ? { ...f, progress } : f
    );
    this.cdr.markForCheck();
  }

  private updateFileStatus(
    fileId:      string,
    status:      UploadedFile['status'],
    progress:    number,
    serverPath?: string,
    error?:      string
  ): void {
    this.uploadedFiles = this.uploadedFiles.map(f =>
      f.id === fileId
        ? { ...f, status, progress, serverPath, error }
        : f
    );
    this.cdr.markForCheck();
  }

  // ══════════════════════════════════════════════════════
  // Remove File
  // ══════════════════════════════════════════════════════

  removeFile(fileId: string): void {
    const file = this.uploadedFiles.find(f => f.id === fileId);
    if (!file) return;

    // If successfully uploaded, notify server to delete
    if (file.status === 'done' && file.serverPath) {
      this.examSession
        .deleteExamFile(this.data.sessionToken, file.serverPath)
        .pipe(
          takeUntil(this.destroy$),
          catchError(() => of(null))
        )
        .subscribe();
    }

    this.uploadedFiles = this.uploadedFiles.filter(f => f.id !== fileId);
    this.cdr.markForCheck();
  }

  // ══════════════════════════════════════════════════════
  // Retry
  // ══════════════════════════════════════════════════════

  retryUpload(fileId: string): void {
    // Remove the failed entry — user re-selects from dropzone
    this.removeFile(fileId);
    this.snackBar.open(
      'فایل حذف شد. لطفاً دوباره آپلود کنید.',
      'بستن',
      { duration: SNACKBAR_SHORT }
    );
  }

  // ══════════════════════════════════════════════════════
  // Close Dialog
  // ══════════════════════════════════════════════════════

  closeDialog(): void {
    this.dialogRef.close(this.uploadedFiles);
  }

  // ══════════════════════════════════════════════════════
  // TrackBy
  // ══════════════════════════════════════════════════════

  trackByFileId(_index: number, file: UploadedFile): string {
    return file.id;
  }

  // ══════════════════════════════════════════════════════
  // Computed Getters
  // ══════════════════════════════════════════════════════

  get uploadedSuccessCount(): number {
    return this.uploadedFiles.filter(f => f.status === 'done').length;
  }

  get uploadingCount(): number {
    return this.uploadedFiles.filter(f => f.status === 'uploading').length;
  }

  get hasUploadErrors(): boolean {
    return this.uploadedFiles.some(f => f.status === 'error');
  }

  get isAnyUploading(): boolean {
    return this.uploadedFiles.some(f => f.status === 'uploading');
  }

  // ══════════════════════════════════════════════════════
  // Helpers
  // ══════════════════════════════════════════════════════

  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k     = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i     = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  }

  getFileIcon(type: string): string {
    if (type.startsWith('image/'))                              return 'image';
    if (type.startsWith('video/'))                             return 'videocam';
    if (type.startsWith('audio/'))                             return 'audiotrack';
    if (type === 'application/pdf')                            return 'picture_as_pdf';
    if (type.includes('word'))                                 return 'description';
    if (type.includes('excel') || type.includes('spreadsheet'))return 'table_chart';
    if (type.includes('zip')   || type.includes('rar') ||
        type.includes('compressed'))                           return 'folder_zip';
    return 'insert_drive_file';
  }
}