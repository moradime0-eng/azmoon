import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";
import { SurveyContainerComponent } from "./components/survey-container/survey-container.component";
import { SurveyEntryComponent } from "./components/survey-entry/survey-entry.component";

const routes: Routes = [
  { path: "", component: SurveyEntryComponent },
  { path: ":slug", component: SurveyContainerComponent },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class SurveyRoutingModule {}
