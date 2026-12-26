import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { HttpEventType, HttpResponse } from '@angular/common/http';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { Account } from '../entities';
import { AccountService, AlertService } from '../services';
import { IgniteCreateAccountComponent } from '../ignite-ui/ignite-create-account-component/ignite-create-account.component';
import { IgniteImportComponent } from '../ignite-ui/ignite-import-component/ignite-import.component';
import { IgniteTasksComponent } from '../ignite-ui/ignite-tasks-component/ignite-tasks.component';
import { IgniteTimeSlotsComponent } from '../ignite-ui/ignite-time-slots-component/ignite-time-slots.component';
import { MainTreeComponent } from '../ignite-ui/ignite-main-tree-component/ignite-main-tree-component';
import { AccountsTabsComponent } from './accounts-tabs.component';
import { AccountsNavigationService } from './accounts-navigation.service';

describe('Accounts tree routing', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'adoptedStyleSheets', {
      configurable: true,
      writable: true,
      value: [],
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );

    TestBed.configureTestingModule({
      providers: [
        provideAnimations(),
        provideRouter([
          {
            path: 'accounts',
            loadChildren: () => import('./navigation.routes').then(m => m.routes),
          },
        ]),
        {
          provide: AccountService,
          useValue: {
            account: new BehaviorSubject<Account | null>(null),
            getAll: () => of([]),
            getAllDates: () => of({ id: '', scheduleDateTimes: [] }),
            getAllAgentTaskConfigs: () => of([]),
            getTimeSlotsTasks: () => of([]),
            isAdmin: () => true,
            uploadAccountsFile: vi.fn(() => of(new HttpResponse({ status: 200 }))),
            uploadTimeSlotsFile: vi.fn(() => of(new HttpResponse({ status: 200 }))),
          },
        },
        { provide: AlertService, useValue: { clear: vi.fn(), error: vi.fn(), info: vi.fn() } },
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
    const navigation = TestBed.inject(AccountsNavigationService);
    expect(navigation.tabs.map(tab => tab.label)).toEqual([
      'Accounts',
      'Define Tasks',
      'Define Time Slots',
    ]);
    expect(navigation.activePath()).toBe('');
    await harness.navigateByUrl('/accounts/tree/tasks', AccountsTabsComponent);
    expect(navigation.activePath()).toBe('tasks');
    await harness.navigateByUrl('/accounts/tree/import-time-slots', AccountsTabsComponent);
    expect(navigation.activePath()).toBeNull();
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    expect(navigation.activePath()).toBe('');
  });

  it('guards tab navigation while the account editor is dirty or a workflow is busy', async () => {
    const account = { ...new Account(), id: '1', firstName: 'Ada' };
    vi.spyOn(TestBed.inject(AccountService), 'getAll').mockReturnValue(of([account]));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    const navigation = TestBed.inject(AccountsNavigationService);
    const tree = harness.fixture.debugElement.query(By.directive(MainTreeComponent))
      .componentInstance as MainTreeComponent;
    tree.selectAccount(account);
    harness.detectChanges();
    tree.editor()!.form.markAsDirty();
    navigation.select('tasks');
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
    expect(tree.error()).toContain('Save or discard');
    tree.editor()!.form.markAsPristine();
    tree.editor()!.saving.set(true);
    harness.detectChanges();
    expect(navigation.busy()).toBe(true);
    navigation.select('tasks');
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
  });

  it('navigates to the administration workflows', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/tasks', AccountsTabsComponent);
    expect(harness.fixture.debugElement.query(By.directive(IgniteTasksComponent))).not.toBeNull();
    await harness.navigateByUrl('/accounts/tree/time-slots', AccountsTabsComponent);
    expect(
      harness.fixture.debugElement.query(By.directive(IgniteTimeSlotsComponent)),
    ).not.toBeNull();
    await harness.navigateByUrl('/accounts/tree/create-account', AccountsTabsComponent);
    expect(
      harness.fixture.debugElement.query(By.directive(IgniteCreateAccountComponent)),
    ).not.toBeNull();
  }, 15000);

  it.each(['tasks', 'time-slots', 'import-accounts', 'import-time-slots'])(
    'returns from %s using Accounts navigation without a Back button',
    async path => {
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(`/accounts/tree/${path}`, AccountsTabsComponent);
      const back = Array.from(harness.fixture.nativeElement.querySelectorAll('button, a')).find(
        button => (button as HTMLElement).textContent?.trim() === 'Back',
      );
      expect(back).toBeUndefined();
      TestBed.inject(AccountsNavigationService).select('');
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(TestBed.inject(Router).url).toBe('/accounts/tree');
      expect(harness.fixture.debugElement.query(By.directive(MainTreeComponent))).not.toBeNull();
    },
  );

  it('reloads and displays server accounts after a successful import', async () => {
    const oldAccount = {
      ...new Account(),
      id: 'old',
      email: 'old@example.test',
      firstName: 'Old',
      role: 'User',
    } as Account;
    const newAccount = {
      ...new Account(),
      id: 'new',
      email: 'new@example.test',
      firstName: 'New',
      role: 'User',
    } as Account;
    const service = TestBed.inject(AccountService);
    const getAll = vi
      .spyOn(service, 'getAll')
      .mockReturnValueOnce(of([oldAccount]))
      .mockReturnValueOnce(of([newAccount]));
    const upload = new Subject<HttpResponse<Account[]> | { type: HttpEventType.Sent }>();
    vi.spyOn(service, 'uploadAccountsFile').mockReturnValue(upload);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
    expect(getAll).toHaveBeenCalledTimes(1);
    await harness.navigateByUrl('/accounts/tree/import-accounts', AccountsTabsComponent);
    const importer = harness.fixture.debugElement.query(By.directive(IgniteImportComponent))
      .componentInstance as IgniteImportComponent;
    importer.file.set(new File(['test'], 'accounts.xlsx'));
    importer.upload();
    upload.next({ type: HttpEventType.Sent });
    expect(getAll).toHaveBeenCalledTimes(1);
    upload.next(new HttpResponse({ status: 200 }));
    upload.complete();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/accounts/tree');
    expect(getAll).toHaveBeenCalledTimes(2);
    const tree = harness.fixture.debugElement.query(By.directive(MainTreeComponent))
      .componentInstance as MainTreeComponent;
    expect(tree.accounts()).toEqual([newAccount]);
    expect(harness.fixture.nativeElement.textContent).toContain('new@example.test');
    expect(harness.fixture.nativeElement.textContent).not.toContain('old@example.test');
  });

  it('reports an account reload failure after a successful import', async () => {
    const service = TestBed.inject(AccountService);
    vi.spyOn(service, 'getAll').mockReturnValue(throwError(() => new Error('offline')));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/import-accounts', AccountsTabsComponent);
    const importer = harness.fixture.debugElement.query(By.directive(IgniteImportComponent))
      .componentInstance as IgniteImportComponent;
    importer.file.set(new File(['test'], 'accounts.xlsx'));
    importer.upload();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const tree = harness.fixture.debugElement.query(By.directive(MainTreeComponent))
      .componentInstance as MainTreeComponent;
    expect(tree.error()).toContain('Unable to load accounts');
    expect(tree.accounts()).toEqual([]);
  });

  it('opens the time-slot importer and reloads the panel after import', async () => {
    const service = TestBed.inject(AccountService);
    const slot = { date: '17-09-2026 14:35', tasks: 'Reader Reader', highlighted: false, isDeleting: false };
    const getSlots = vi.spyOn(service, 'getTimeSlotsTasks').mockReturnValueOnce(of([])).mockReturnValueOnce(of([slot]));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/time-slots', AccountsTabsComponent);
    const buttons = harness.fixture.nativeElement.querySelectorAll('.time-slot-excel-actions button') as NodeListOf<HTMLButtonElement>;
    buttons[1].click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/accounts/tree/import-time-slots');
    const importer = harness.fixture.debugElement.query(By.directive(IgniteImportComponent)).componentInstance as IgniteImportComponent;
    importer.file.set(new File(['test'], 'timeslots.xlsx'));
    importer.upload();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/accounts/tree/time-slots');
    const panel = harness.fixture.debugElement.query(By.directive(IgniteTimeSlotsComponent)).componentInstance as IgniteTimeSlotsComponent;
    expect(getSlots).toHaveBeenCalledTimes(2);
    expect(panel.slots()).toEqual([slot]);
  });

  it('navigates to the import workflows and back to the tree', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/import-accounts', AccountsTabsComponent);
    const accountsImport = harness.fixture.debugElement.query(By.directive(IgniteImportComponent))
      .componentInstance as IgniteImportComponent;
    expect(accountsImport.isAccounts).toBe(true);
    await harness.navigateByUrl('/accounts/tree/import-time-slots', AccountsTabsComponent);
    const slotsImport = harness.fixture.debugElement.query(By.directive(IgniteImportComponent))
      .componentInstance as IgniteImportComponent;
    expect(slotsImport.isAccounts).toBe(false);
    await harness.navigateByUrl('/accounts/tree', AccountsTabsComponent);
  });
});
