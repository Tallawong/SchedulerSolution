import { computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

interface AccountPageNavigation {
  busy: () => boolean;
  openWorkflow?: (path: string) => void;
}

@Injectable({ providedIn: 'root' })
export class AccountsNavigationService {
  private readonly router = inject(Router);
  private readonly currentPage = signal<{ owner: object; page: AccountPageNavigation } | null>(
    null,
  );

  readonly tabs = [
    { path: '', label: 'Accounts' },
    { path: 'tasks', label: 'Define Tasks' },
    { path: 'time-slots', label: 'Define Time Slots' },
    { path: 'import-accounts', label: 'Import Accounts' },
    { path: 'import-time-slots', label: 'Import Time Slots' },
  ];
  readonly activePath = signal<string | null>(this.currentPath());
  readonly busy = computed(() => this.currentPage()?.page.busy() ?? false);

  constructor() {
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.activePath.set(this.currentPath()));
  }

  setPage(owner: object, page: AccountPageNavigation): void {
    this.currentPage.set({ owner, page });
  }

  clearPage(owner: object): void {
    if (this.currentPage()?.owner === owner) this.currentPage.set(null);
  }

  select(path: string): void {
    if (this.busy() || path === this.activePath()) return;
    const page = this.currentPage()?.page;
    if (path && page?.openWorkflow) {
      page.openWorkflow(path);
      return;
    }
    void this.router.navigate(path ? ['/accounts/tree', path] : ['/accounts/tree']);
  }

  private currentPath(): string | null {
    const segments =
      this.router
        .parseUrl(this.router.url)
        .root.children['primary']?.segments.map(segment => segment.path) ?? [];
    if (segments.length === 1 && segments[0] === 'accounts') return '';
    if (segments[0] !== 'accounts' || segments[1] !== 'tree' || segments.length > 3) return null;
    const path = segments[2] ?? '';
    return this.tabs.some(tab => tab.path === path) ? path : null;
  }
}
