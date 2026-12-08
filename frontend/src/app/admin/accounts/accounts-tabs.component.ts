import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { MainTreeComponent } from '../../ui/main-tree-component/main-tree-component';

@Component({
  selector: 'app-accounts-tabs',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="admin-tabs" aria-label="Account administration">
      @for (tab of tabs; track tab.path) {
        <button type="button" [class.active]="activePath() === tab.path"
          [attr.aria-current]="activePath() === tab.path ? 'page' : null"
          [disabled]="busy()" (click)="select(tab.path)">{{ tab.label }}</button>
      }
    </nav>
    <router-outlet (activate)="page.set($event)" (deactivate)="page.set(null)" />
  `,
  styles: `
    :host { display: block; }
    .admin-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 16px 16px 0; border-bottom: 1px solid #94a3b8; }
    .admin-tabs button { border: 1px solid #94a3b8; border-bottom: 0; border-radius: 6px 6px 0 0; padding-inline: 12px; cursor: pointer; }
    .admin-tabs button.active { font-weight: 700; box-shadow: inset 0 -3px 0 #0756a3; }
    .admin-tabs button:disabled { cursor: not-allowed; }
    .admin-tabs button:focus-visible { outline: 2px solid #0756a3; outline-offset: 2px; }
  `,
})
export class AccountsTabsComponent {
  private readonly router = inject(Router);
  readonly page = signal<unknown>(null);
  readonly tabs = [
    { path: '', label: 'Accounts' },
    { path: 'create-account', label: 'Create Account' },
    { path: 'tasks', label: 'Define Tasks' },
    { path: 'time-slots', label: 'Define Time Slot' },
    { path: 'import-accounts', label: 'Import Accounts' },
    { path: 'import-time-slots', label: 'Import Time Slots' },
  ];
  readonly activePath = signal(this.currentPath());
  readonly busy = computed(() => {
    const page = this.page();
    if (page instanceof MainTreeComponent) return page.panelBusy();
    if (page && typeof page === 'object' && 'busy' in page && typeof page.busy === 'function') return !!page.busy();
    return false;
  });

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => this.activePath.set(this.currentPath()));
  }

  select(path: string): void {
    if (this.busy() || path === this.activePath()) return;
    const page = this.page();
    if (page instanceof MainTreeComponent && path) {
      page.openWorkflow(path);
      return;
    }
    void this.router.navigate(path ? ['/accounts/tree', path] : ['/accounts/tree']);
  }

  private currentPath(): string {
    const segment = this.router.parseUrl(this.router.url).root.children['primary']?.segments[2]?.path ?? '';
    return this.tabs.some((tab) => tab.path === segment) ? segment : '';
  }
}
