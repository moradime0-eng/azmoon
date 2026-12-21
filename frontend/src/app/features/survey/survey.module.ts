// src/app/features/survey/survey.module.ts

import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { RouterModule, Routes } from "@angular/router";

import { SurveyContainerComponent } from "./components/survey-container/survey-container.component";
import { SurveyLandingComponent } from "./components/survey-landing/survey-landing.component";
import { SurveyDemographicsComponent } from "./components/survey-demographics/survey-demographics.component";
import { SurveyQuestionsComponent } from "./components/survey-questions/survey-questions.component";
import { SurveyMtmIntroComponent } from "./components/survey-mtm-intro/survey-mtm-intro.component";
import { SurveyMtmQuestionsComponent } from "./components/survey-mtm-questions/survey-mtm-questions.component";
import { SurveyCompletionComponent } from "./components/survey-completion/survey-completion.component";
import { SurveyEntryComponent } from "./components/survey-entry/survey-entry.component";

import { SurveyMusicPlayerComponent } from "./components/survey-music-player/survey-music-player.component";

const routes: Routes = [
  { path: "", component: SurveyEntryComponent },
  { path: ":slug", component: SurveyContainerComponent },
];

@NgModule({
  declarations: [
    SurveyContainerComponent,
    SurveyLandingComponent,
    SurveyDemographicsComponent,
    SurveyQuestionsComponent,
    SurveyMtmIntroComponent,
    SurveyMtmQuestionsComponent,
    SurveyCompletionComponent,
    SurveyEntryComponent,
    SurveyMusicPlayerComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule.forChild(routes),
  ],
})
export class SurveyModule {}