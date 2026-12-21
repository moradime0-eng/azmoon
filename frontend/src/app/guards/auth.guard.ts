import { Injectable } from '@angular/core';
import {
  CanActivate,
  Router,
  ActivatedRouteSnapshot,
  RouterStateSnapshot
} from '@angular/router';
import { AuthService } from '../services/auth.service';

@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate {

  constructor(
    private authService: AuthService,
    private router: Router
  ) {}

  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot
  ): boolean {

    const requiredRole = route.data['role'] as 'admin' | 'participant' | undefined;

    if (!this.authService.isAuthenticated()) {
      if (state.url.startsWith('/admin')) {
        this.router.navigate(['/admin/login']);
      } else {
        this.router.navigate(['/login']);
      }
      return false;
    }

    if (requiredRole === 'admin' && !this.authService.isAdmin()) {
      this.router.navigate(['/admin/login']);  
      return false;
    }

    if (requiredRole === 'participant' && !this.authService.isParticipant()) {
      this.router.navigate(['/login']);   
      return false;
    }

    return true;
  }
}