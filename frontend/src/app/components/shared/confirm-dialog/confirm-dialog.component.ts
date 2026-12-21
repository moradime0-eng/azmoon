import { Component, Inject } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

export interface ConfirmDialogData {
  title      : string;
  message    : string;
  confirmText: string;
  cancelText : string;
  type       : 'danger' | 'warning' | 'info';
}

@Component({
  selector   : 'app-confirm-dialog',
  templateUrl: './confirm-dialog.component.html',
  styleUrls  : ['./confirm-dialog.component.scss']
})
export class ConfirmDialogComponent {

  readonly iconMap: Record<ConfirmDialogData['type'], string> = {
    danger : 'delete_forever',
    warning: 'warning',
    info   : 'info'
  };

  constructor(
    public  dialogRef: MatDialogRef<ConfirmDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: ConfirmDialogData
  ) {}

  onConfirm(): void { this.dialogRef.close(true);  }
  onCancel() : void { this.dialogRef.close(false); }
}