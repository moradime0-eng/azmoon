import { Routes } from '@angular/router';
import { AuthGuard } from './core/guards/auth-guard';

import { LayoutComponent }          from './shared/layout/layout';
import { RegisterComponent }         from './pages/register/register';
import { LoginComponent }            from './pages/login/login';
import { LandingComponent }          from './pages/landing/landing';
import { DashboardComponent }        from './pages/dashboard/dashboard';
import { CalendarComponent }         from './pages/calendar/calendar';
import { MyRegistrationsComponent }  from './pages/my-registrations/my-registrations';
import { ProfileComponent }          from './pages/profile/profile';

export const routes: Routes = [
  // ── Public routes ──
  { path: 'register', component: RegisterComponent },
  { path: 'login',    component: LoginComponent },
  { path: 'home',     component: LandingComponent }, 

  // ── Protected routes ──
  {
    path: '',
    component: LayoutComponent,
    canActivate: [AuthGuard],
    children: [
      { path: 'landing',          component: LandingComponent },
      { path: 'dashboard',        component: DashboardComponent },
      { path: 'calendar',         component: CalendarComponent },
      { path: 'my-registrations', component: MyRegistrationsComponent },
      { path: 'profile',          component: ProfileComponent },
      { path: '',                 redirectTo: 'landing', pathMatch: 'full' },
    ],
  },

  // ── Fallback ──
  { path: '**', redirectTo: '/home' },
];