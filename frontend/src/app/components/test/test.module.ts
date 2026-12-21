import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';

import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDividerModule } from '@angular/material/divider';
import { MatListModule } from '@angular/material/list';
import { MatBadgeModule } from '@angular/material/badge';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialogModule } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TestStartComponent } from './test-start/test-start.component';
import { TestTakingComponent } from './test-taking/test-taking.component';
import { TestResultComponent } from './test-result/test-result.component';
import { JalaliDatePipe } from '../pipes/jalali-date-pip';
import { ExamUploadDialogComponent } from "../test/exam-upload-dialog/exam-upload-dialog.component";

const routes: Routes = [
  {
    path: ':id',
    component: TestStartComponent
  },
  {
    path: ':id/take',
    component: TestTakingComponent
  }
];

@NgModule({
  declarations: [
    TestStartComponent,
    TestTakingComponent,
    TestResultComponent,
    ExamUploadDialogComponent
  ],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule.forChild(routes),
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatCardModule,
    MatInputModule,
    MatFormFieldModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    MatCheckboxModule,
    MatDividerModule,
    MatListModule,
    MatBadgeModule,
    MatProgressBarModule,
    MatTooltipModule,
    JalaliDatePipe,
    MatDialogModule
  ]
})
export class TestModule {}
