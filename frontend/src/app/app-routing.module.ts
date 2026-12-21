// src/app/app-routing.module.ts

import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from './guards/auth.guard';

const routes: Routes = [
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },
  {
    path: 'login',
    loadChildren: () =>
      import('./components/participant/login/login.module')
        .then(m => m.LoginModule),
  },
  {
    path: 'admin/login',
    loadChildren: () =>
      import('./components/admin/admin-login/admin-login.module')
        .then(m => m.AdminLoginModule),
  },
  {
    path: 'admin',
    canActivate: [AuthGuard],
    data: { role: 'admin' },
    loadChildren: () =>
      import('./components/admin/admin.module')
        .then(m => m.AdminModule),
  },
  {
    path: 'test',
    canActivate: [AuthGuard],
    data: { role: 'participant' },
    loadChildren: () =>
      import('./components/test/test.module')
        .then(m => m.TestModule),
  },
  {
    path: 'participant',
    canActivate: [AuthGuard],
    data: { role: 'participant' },
    loadChildren: () =>
      import('./components/participant/participant.module')
        .then(m => m.ParticipantModule),
  },  // ← این ویرگول مهم است!
  {
    path: 'survey',
    loadChildren: () =>
      import('./features/survey/survey.module')
        .then(m => m.SurveyModule),
  },
  {
    path: '**',
    redirectTo: 'login'
  }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}