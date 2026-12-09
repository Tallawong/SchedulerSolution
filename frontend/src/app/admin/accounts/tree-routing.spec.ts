import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';
import { vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { Account } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { IgniteCreateAccountComponent } from '../../ui/ignite-create-account-component/ignite-create-account.component';
import { IgniteImportComponent } from '../../ui/ignite-import-component/ignite-import.component';
import { IgniteTasksComponent } from '../../ui/ignite-tasks-component/ignite-tasks.component';
import { IgniteTimeSlotsComponent } from '../../ui/ignite-time-slots-component/ignite-time-slots.component';
import { MainTreeComponent } from '../../ui/main-tree-component/main-tree-component';
import { AccountsTabsComponent } from './accounts-tabs.component';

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

  it('navigates to both tree entry paths', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(MainTreeComponent))).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/accounts');
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(MainTreeComponent))).not.toBeNull();
    expect(harness.fixture.nativeElement.textContent).not.toContain('Preview tree styles');
  });

  it('displays the administration navigation across the account and workflow pages', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    const buttons = () => Array.from(harness.fixture.nativeElement.querySelectorAll('nav[aria-label="Account administration"] button')) as HTMLButtonElement[];
    expect(buttons().map((button) => button.textContent?.trim())).toEqual([
      'Accounts', 'Define Tasks', 'Define Time Slot', 'Import Accounts', 'Import Time Slots',
    ]);
    expect(buttons().every((button) => getComputedStyle(button).borderRadius.includes('8px'))).toBe(true);
    expect(buttons()[0].getAttribute('aria-current')).toBe('page');
    await harness.navigateByUrl('/accounts/tree/tasks', AccountsTabsComponent);
    expect(buttons()[1].getAttribute('aria-current')).toBe('page');
    await harness.navigateByUrl('/accounts/tree/import-time-slots', AccountsTabsComponent);
    expect(buttons()[4].getAttribute('aria-current')).toBe('page');
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    expect(buttons()[0].getAttribute('aria-current')).toBe('page');
  });

  it('guards tab navigation while the account editor is dirty or a workflow is busy', async () => {
    const account = { ...new Account(), id: '1', firstName: 'Ada' };
    vi.spyOn(TestBed.inject(AccountService), 'getAll').mockReturnValue(of([account]));
    const harness = await RouterTestingHarness.create();
    const tabs = await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    const tree = harness.fixture.debugElement.query(By.directive(MainTreeComponent)).componentInstance as MainTreeComponent;
    tree.selectAccount(account);
    harness.detectChanges();
    tree.editor()!.form.markAsDirty();
    tabs.select('tasks');
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
    expect(tree.error()).toContain('Save or discard');
    tree.editor()!.form.markAsPristine();
    tree.editor()!.saving.set(true);
    harness.detectChanges();
    const buttons = Array.from(harness.fixture.nativeElement.querySelectorAll('nav[aria-label="Account administration"] button')) as HTMLButtonElement[];
    expect(buttons.every((button) => button.disabled)).toBe(true);
    tabs.select('tasks');
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
  });

  it('navigates to the administration workflows', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/tasks', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(IgniteTasksComponent))).not.toBeNull();
    await harness.navigateByUrl('/accounts/tree/time-slots', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(IgniteTimeSlotsComponent))).not.toBeNull();
    await harness.navigateByUrl('/accounts/tree/create-account', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))).not.toBeNull();
  });

  it.each(['tasks', 'time-slots', 'import-accounts', 'import-time-slots'])('returns from %s using Back', async (path) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/accounts/tree/${path}`, AccountsTabsComponent);
    const back = Array.from(harness.fixture.nativeElement.querySelectorAll('button'))
      .find((button) => (button as HTMLButtonElement).textContent?.trim() === 'Back') as HTMLButtonElement;
    expect(back).toBeTruthy();
    back.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
    expect(harness.fixture.debugElement.query(By.directive(MainTreeComponent))).not.toBeNull();
  });

  it('navigates to the import workflows and back to the tree', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/import-accounts', AccountsTabsComponent);
    const accountsImport = harness.fixture.debugElement.query(By.directive(IgniteImportComponent)).componentInstance as IgniteImportComponent;
    expect(accountsImport.isAccounts).toBe(true);
    await harness.navigateByUrl('/accounts/tree/import-time-slots', AccountsTabsComponent);
    const slotsImport = harness.fixture.debugElement.query(By.directive(IgniteImportComponent)).componentInstance as IgniteImportComponent;
    expect(slotsImport.isAccounts).toBe(false);
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
  });
});
