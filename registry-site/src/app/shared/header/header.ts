import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from '../../core/services/auth';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    MatIconModule,
    MatMenuModule,
    MatDividerModule,
    MatButtonModule,
  ],
  templateUrl: './header.html',
  styleUrl: './header.scss',
})
export class HeaderComponent implements OnInit, OnDestroy {
  userName = '';
  userInitials = '';
  isDropdownOpen = false;
  isMobile = false;

  private clickListener: ((e: MouseEvent) => void) | null = null;
  private resizeListener: (() => void) | null = null;

  constructor(public auth: AuthService) {}

  ngOnInit(): void {
    this.checkMobile();
    this.initUserInfo();

    this.clickListener = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        !target.closest('.user-menu-wrapper') &&
        !target.closest('.mobile-bottom-sheet')
      ) {
        this.closeDropdown();
      }
    };
    document.addEventListener('click', this.clickListener);

    this.resizeListener = () => this.checkMobile();
    window.addEventListener('resize', this.resizeListener);
  }

  ngOnDestroy(): void {
    if (this.clickListener) {
      document.removeEventListener('click', this.clickListener);
    }
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener);
    }
    document.body.style.overflow = '';
    document.body.classList.remove('sheet-open');
  }

  private checkMobile(): void {
    this.isMobile = window.innerWidth <= 768;
  }

  private initUserInfo(): void {
    const user = this.auth.getUser();
    if (user) {
      this.userName = `${user.firstName} ${user.lastName}`;
      this.userInitials =
        `${user.firstName?.charAt(0) ?? ''}${user.lastName?.charAt(0) ?? ''}`.toUpperCase();
    }
  }

  toggleDropdown(event: Event): void {
    event.stopPropagation();
    this.isDropdownOpen = !this.isDropdownOpen;
    this.updateBodyScroll();
  }

  closeDropdown(): void {
    this.isDropdownOpen = false;
    this.updateBodyScroll();
  }

  logout(): void {
    this.closeDropdown();
    this.auth.logout();
  }

  private updateBodyScroll(): void {
    if (this.isDropdownOpen && this.isMobile) {
      document.body.classList.add('sheet-open');
    } else {
      document.body.classList.remove('sheet-open');
    }
  }

  @HostListener('document:keydown.escape')
  onEscPress(): void {
    if (this.isDropdownOpen) {
      this.closeDropdown();
    }
  }
}