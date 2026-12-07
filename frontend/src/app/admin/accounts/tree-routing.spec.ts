import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';
import { vi } from 'vitest';
import { Account } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { IgniteCreateAccountComponent } from '../../ui/ignite-admin/ignite-create-account.component';
import { IgniteImportComponent } from '../../ui/ignite-admin/ignite-import.component';
import { IgniteTasksComponent } from '../../ui/ignite-admin/ignite-tasks.component';
import { IgniteTimeSlotsComponent } from '../../ui/ignite-admin/ignite-time-slots.component';
import { MainTreeComponent } from '../../ui/main-tree-component/main-tree-component';

describe('Accounts tree routing', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    TestBed.configureTestingModule({
      providers: [
        provideAnimations(),
        provideRouter([{ path: 'accounts', loadChildren: () => import('./accounts.module').then((m) => m.AccountsModule) }]),
        { provide: AccountService, useValue: {
          account: new BehaviorSubject<Account | null>(null),
          getAll: () => of([]),
          getAllAgentTaskConfigs: () => of([]),
          getTimeSlotsTasks: () => of([]),
        } },
        { provide: AlertService, useValue: { clear: vi.fn(), info: vi.fn() } },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('navigates to both tree entry paths and every workflow', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts', MainTreeComponent);
    expect(TestBed.inject(Router).url).toBe('/accounts');
    await harness.navigateByUrl('/accounts/tree', MainTreeComponent);
    await harness.navigateByUrl('/accounts/tree/tasks', IgniteTasksComponent);
    await harness.navigateByUrl('/accounts/tree/time-slots', IgniteTimeSlotsComponent);
    await harness.navigateByUrl('/accounts/tree/create-account', IgniteCreateAccountComponent);
    const accountsImport = await harness.navigateByUrl('/accounts/tree/import-accounts', IgniteImportComponent);
    expect(accountsImport.isAccounts).toBe(true);
    const slotsImport = await harness.navigateByUrl('/accounts/tree/import-time-slots', IgniteImportComponent);
    expect(slotsImport.isAccounts).toBe(false);
    await harness.navigateByUrl('/accounts/tree', MainTreeComponent);
  });
});
