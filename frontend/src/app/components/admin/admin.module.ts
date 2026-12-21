import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { ReactiveFormsModule, FormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";

// Angular Material
import { MatToolbarModule } from "@angular/material/toolbar";
import { MatButtonModule } from "@angular/material/button";
import { MatIconModule } from "@angular/material/icon";
import { MatCardModule } from "@angular/material/card";
import { MatInputModule } from "@angular/material/input";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatSnackBarModule } from "@angular/material/snack-bar";
import { MatProgressSpinnerModule } from "@angular/material/progress-spinner";
import { MatProgressBarModule } from "@angular/material/progress-bar";
import { MatTableModule } from "@angular/material/table";
import { MatPaginatorModule } from "@angular/material/paginator";
import { MatSortModule } from "@angular/material/sort";
import { MatDialogModule } from "@angular/material/dialog";
import { MatSelectModule } from "@angular/material/select";
import { MatDatepickerModule } from "@angular/material/datepicker";
import { MatNativeDateModule } from "@angular/material/core";
import { MatRadioModule } from "@angular/material/radio";
import { MatCheckboxModule } from "@angular/material/checkbox";
import { MatTabsModule } from "@angular/material/tabs";
import { MatStepperModule } from "@angular/material/stepper";
import { MatListModule } from "@angular/material/list";
import { MatMenuModule } from "@angular/material/menu";
import { MatChipsModule } from "@angular/material/chips";
import { MatTooltipModule } from "@angular/material/tooltip";
import { MatExpansionModule } from "@angular/material/expansion";
import { MatDividerModule } from "@angular/material/divider";
import { MatBadgeModule } from "@angular/material/badge";
import { MatSlideToggleModule } from "@angular/material/slide-toggle";
import { DragDropModule } from "@angular/cdk/drag-drop";

// Components
import { AdminDashboardComponent } from "./admin-dashboard/admin-dashboard.component";
import { TestDefinitionComponent } from "./test-definition/test-definition.component";
import { TestListComponent } from "./test-list/test-list.component";
import { ResultsComponent } from "./results/results.component";
import { QuestionDialogComponent } from "./dialogs/question-dialog/question-dialog.component";
import { ParticipantDialogComponent } from "./dialogs/participant-dialog/participant-dialog.component";
import { TestBankListComponent } from "./test-bank-list/test-bank-list.component";
import { TestBankDefinitionComponent } from "./test-bank-definition/test-bank-definition.component";
import { TestBankDatasetComponent } from "./test-bank-dataset/test-bank-dataset.component";
import { TestDetailsComponent } from "./test-details/test-details.component";
import { ResultDetailComponent } from "./result-detail/result-detail.component";
import { TestGroupDialogComponent } from "../../dialog/test-group-dialog.component";
import { AiGeneratorComponent } from "./ai-generator/ai-generator.component";
import { AiChatComponent } from "./ai-chat/ai-chat.component";
import { SurveyListComponent } from "./survey-management/survey-list/survey-list.component";
import { SurveyBuilderComponent } from "./survey-management/survey-builder/survey-builder.component";
import { SurveyResponsesComponent } from "./survey-management/survey-responses/survey-responses.component";


// Pipes
import { QuestionsCompletePipe } from "../pipes/questions-complete.pipe";
import { JalaliDatePipe } from "../pipes/jalali-date-pip";

const routes: Routes = [
  { path: "", component: AdminDashboardComponent },
  { path: "dashboard", component: AdminDashboardComponent },

  // Test Banks
  { path: "testbanks", component: TestBankListComponent },
  { path: "testbanks/new", component: TestBankDefinitionComponent },
  { path: "testbanks/edit/:id", component: TestBankDefinitionComponent },
  { path: "testbanks/:id/datasets", component: TestBankDatasetComponent },

  // Tests
  { path: "tests", component: TestListComponent },
  { path: "tests/new", component: TestDefinitionComponent },
  { path: "tests/edit/:id", component: TestDefinitionComponent },
  { path: "tests/:id", component: TestDetailsComponent },

  // Results
  { path: "results", component: ResultsComponent },
  { path: "results/:id", component: ResultDetailComponent },

  // Surveys
  { path: "surveys", component: SurveyListComponent },
  { path: "surveys/new", component: SurveyBuilderComponent },
  { path: "surveys/edit/:id", component: SurveyBuilderComponent },
  { path: "surveys/responses/:id", component: SurveyResponsesComponent },

  // AI — new professional chat page (primary), legacy generator kept for compatibility
  { path: "ai", component: AiChatComponent },
  { path: "ai-generator", component: AiGeneratorComponent },
  { path: "ai-chat", component: AiChatComponent },
];

@NgModule({
  declarations: [
    AdminDashboardComponent,
    TestDefinitionComponent,
    TestListComponent,
    ResultsComponent,
    ResultDetailComponent,

    QuestionDialogComponent,
    ParticipantDialogComponent,

    TestBankListComponent,
    TestBankDefinitionComponent,
    TestBankDatasetComponent,
    TestDetailsComponent,

    TestGroupDialogComponent,
    AiGeneratorComponent,
    AiChatComponent,

    // Survey Components
    SurveyListComponent,
    SurveyBuilderComponent,
    SurveyResponsesComponent,

    // Pipes
    QuestionsCompletePipe,
  ],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,

    RouterModule.forChild(routes),

    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatCardModule,
    MatInputModule,
    MatFormFieldModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
    MatProgressBarModule,
    MatTableModule,
    MatPaginatorModule,
    MatSortModule,
    MatDialogModule,
    MatSelectModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatRadioModule,
    MatCheckboxModule,
    MatTabsModule,
    MatStepperModule,
    MatListModule,
    MatMenuModule,
    MatChipsModule,
    MatTooltipModule,
    MatExpansionModule,
    MatDividerModule,
    MatBadgeModule,

    MatSlideToggleModule,

    DragDropModule,

    // Pipes (standalone)
    JalaliDatePipe,
  ],
})
export class AdminModule {}