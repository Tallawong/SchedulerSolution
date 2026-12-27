import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import * as signalR from '@microsoft/signalr';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { IgxLabelDirective, IgxSelectComponent, IgxTreeNodeComponent } from 'igniteui-angular';
import { IgxTabsComponent } from 'igniteui-angular/tabs';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { Account, Role } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { IgniteAccountEditComponent } from '../ignite-edit-account-component/ignite-edit-account.component';
import { IgniteTitlePhone } from '../../core/ignite-controls/title-phone/ignite-title-phone';
import { IgniteFunctionComponent } from '../ignite-function-component/ignite-function.component';
import { IgniteCreateAccountComponent } from '../ignite-create-account-component/ignite-create-account.component';
import { IgniteScheduleAllocatorComponent } from '../ignite-schedule-allocator-component/ignite-schedule-allocator.component';
import { UnavailabilityTabComponent } from '../unavailability-component/unavailability-tab.component';
import { MainTreeComponent } from './ignite-main-tree-component';
import { ACCOUNT_WORKBOOK_EXPORTER } from './account-tree-export';
import type { createAccountWorkbook as CreateAccountWorkbook } from './account-tree-export';
import { TreeSelectionService } from './tree-selection.service';
const createAccountWorkbook = vi.fn<typeof CreateAccountWorkbook>();

describe('MainTreeComponent', () => {
  const accounts: Account[] = [
    Object.assign(new Account(), {
      id: '1',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'ada@example.com',
      title: 'Ms',
      role: Role.User,
      dob: '12-02-1990',
      phoneNumber: '123',
    }),
    Object.assign(new Account(), {
      id: '2',
      firstName: 'Sam',
      lastName: 'Jones',
      email: 'sam@example.com',
      title: 'Mr',
      role: Role.Admin,
      dob: '01-01-1980',
      phoneNumber: '',
    }),
  ];
  let service: {
    getAll: ReturnType<typeof vi.fn>;
    getAllDates: ReturnType<typeof vi.fn>;
    generateSchedules: ReturnType<typeof vi.fn>;
    downloadSchedulesFile: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    getAllAgentTaskConfigs: ReturnType<typeof vi.fn>;
    isAdmin: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    deleteAllUserAccounts: ReturnType<typeof vi.fn>;
    account: BehaviorSubject<Account | null>;
  };
  let modalClose: ReturnType<typeof vi.fn>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let alerts: { clear: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    createAccountWorkbook.mockReset().mockResolvedValue(new ArrayBuffer(8));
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
    vi.spyOn(signalR.HubConnectionBuilder.prototype, 'build').mockReturnValue({
      on: vi.fn(),
      start: vi.fn(() => Promise.resolve()),
      stop: vi.fn(() => Promise.resolve()),
    } as unknown as signalR.HubConnection);
    service = {
      getAll: vi.fn(() => of(accounts)),
      getAllDates: vi.fn(() => of({ scheduleDateTimes: [] })),
      generateSchedules: vi.fn(() => of(true)),
      downloadSchedulesFile: vi.fn(() => of(new Blob())),
      getById: vi.fn((id: string) =>
        of({ ...new Account(), ...accounts.find(account => account.id === id) }),
      ),
      getAllAgentTaskConfigs: vi.fn(() => of([])),
      isAdmin: vi.fn(() => true),
      update: vi.fn(() => of(accounts[0])),
      create: vi.fn(() => of({})),
      delete: vi.fn(() => of({})),
      deleteAllUserAccounts: vi.fn(() => of([accounts[1]])),
      account: new BehaviorSubject<Account | null>(accounts[1]),
    };
    modalClose = vi.fn();
    modalOpen = vi.fn(() => ({ close: modalClose }));
    alerts = { clear: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [MainTreeComponent],
      providers: [
        provideAnimations(),
        provideRouter([]),
        { provide: AccountService, useValue: service },
        { provide: AlertService, useValue: alerts },
        { provide: NgbModal, useValue: { open: modalOpen } },
        { provide: ACCOUNT_WORKBOOK_EXPORTER, useValue: createAccountWorkbook },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sizes the account view to the remaining viewport and updates on resize', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const view: HTMLElement = fixture.nativeElement.querySelector('.accounts-view');
    vi.spyOn(view, 'getBoundingClientRect').mockReturnValue({ top: 200 } as DOMRect);
    vi.stubGlobal('innerHeight', 800);
    window.dispatchEvent(new Event('resize'));
    expect(view.style.getPropertyValue('--accounts-available-height')).toBe('584px');

    vi.spyOn(view, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    window.dispatchEvent(new Event('resize'));
    expect(view.style.getPropertyValue('--accounts-available-height')).toBe('484px');
    fixture.destroy();
    window.dispatchEvent(new Event('resize'));
    expect(view.style.getPropertyValue('--accounts-available-height')).toBe('484px');
  });

  it('exports matching accounts directly and restores the control after download', async () => {
    let complete!: (value: ArrayBuffer) => void;
    const generate = createAccountWorkbook;
    generate.mockReturnValue(new Promise(resolve => (complete = resolve)));
    const createUrl = vi.fn(() => 'blob:accounts');
    const revokeUrl = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createUrl;
        static override revokeObjectURL = revokeUrl;
      },
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.setFilter(' ADA ');
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-export button') as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    await Promise.resolve();
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0]).toHaveLength(1);
    expect(generate.mock.calls[0][0].map(row => row.email)).toEqual(['ada@example.com']);
    expect(generate.mock.calls[0][0][0]).toMatchObject({
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      password: '',
    });
    button.click();
    complete(new ArrayBuffer(8));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(click).toHaveBeenCalledOnce();
    expect(createUrl).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(false);
    fixture.componentInstance.setFilter('missing');
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    service.isAdmin.mockReturnValue(false);
    fixture.componentInstance.setFilter('');
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
  });

  it('uses the latest saved and deleted unavailability when exporting', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const added = { id: 8, accountId: '1', start: '2026-10-01T08:00', end: '2026-10-01T10:00' };
    const request = new Subject<Account[]>();
    service.getAll.mockReturnValueOnce(request);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:accounts');
        static override revokeObjectURL = vi.fn();
      },
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const exportPromise = fixture.componentInstance.exportAccounts();
    expect(fixture.componentInstance.exportingAccounts()).toBe(true);
    expect(createAccountWorkbook).not.toHaveBeenCalled();
    request.next([{ ...accounts[0], unavailabilityPeriods: [added] }, accounts[1]]);
    request.complete();
    await exportPromise;
    expect(createAccountWorkbook.mock.calls[0][0][0].unavailabilityPeriods).toEqual([added]);
    service.getAll.mockReturnValueOnce(
      of([{ ...accounts[0], unavailabilityPeriods: [] }, accounts[1]]),
    );
    await fixture.componentInstance.exportAccounts();
    expect(createAccountWorkbook.mock.calls[1][0][0].unavailabilityPeriods).toEqual([]);
    expect(fixture.componentInstance.accounts()[0].unavailabilityPeriods).toEqual([]);
  });

  it('does not export stale data when refreshing accounts fails', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    service.getAll.mockReturnValueOnce(throwError(() => new Error('refresh failed')));
    await fixture.componentInstance.exportAccounts();
    expect(createAccountWorkbook).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toBe('Unable to export accounts to Excel.');
    expect(alerts.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'refresh failed' }),
    );
    expect(fixture.componentInstance.exportingAccounts()).toBe(false);
  });

  it('does not download an empty workbook when matching users disappear during refresh', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    service.getAll.mockReturnValueOnce(of([accounts[1]]));
    await fixture.componentInstance.exportAccounts();
    expect(createAccountWorkbook).not.toHaveBeenCalled();
    expect(alerts.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'No matching non-administrator accounts remain to export.',
      }),
    );
  });

  it('disables export when only administrators match the filter', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.setFilter('sam');
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-export button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('#tree-export-description').textContent).toContain(
      'links to them are excluded',
    );
    await fixture.componentInstance.exportAccounts();
    expect(createAccountWorkbook).not.toHaveBeenCalled();
  });

  it('reports account row preparation errors', async () => {
    service.getAll.mockReturnValue(of([{ ...accounts[0], unavailabilityPeriods: undefined }]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.componentInstance.exportAccounts();
    expect(fixture.componentInstance.error()).toBe('Unable to export accounts to Excel.');
    expect(alerts.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('missing unavailability data') }),
    );
    expect(fixture.componentInstance.exportingAccounts()).toBe(false);
  });

  it('places Import from Excel beside export and guards navigation', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll(
      '.tree-export button',
    ) as NodeListOf<HTMLButtonElement>;
    expect(Array.from(buttons, button => button.textContent?.trim())).toEqual([
      'Export to Excel',
      'Import from Excel',
    ]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    buttons[1].click();
    expect(navigate).toHaveBeenCalledWith(['/accounts/tree', 'import-accounts']);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    navigate.mockClear();
    buttons[1].click();
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    fixture.componentInstance.deleting.set(true);
    fixture.detectChanges();
    expect(buttons[1].disabled).toBe(true);
    fixture.componentInstance.deleting.set(false);
    service.isAdmin.mockReturnValue(false);
    fixture.detectChanges();
    expect(buttons[1].disabled).toBe(true);
  });

  it('reports workbook failures and allows retry', async () => {
    createAccountWorkbook.mockRejectedValue(new Error('failed'));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-export button') as HTMLButtonElement;
    button.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unable to export accounts to Excel.');
    expect(alerts.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'failed' }));
    expect(button.disabled).toBe(false);
  });

  it('enables schedule actions after generation and blocks actions while it is running', () => {
    const generation = new Subject<boolean>();
    service.generateSchedules.mockReturnValue(generation);
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const group = fixture.nativeElement.querySelector(
      'fieldset.scheduler-group',
    ) as HTMLFieldSetElement;
    expect(group.querySelector('legend')?.textContent).toBe('Scheduler');
    expect(group.closest('.tree-panel')).toBeNull();
    const buttons = group.querySelectorAll<HTMLButtonElement>('.schedule-actions button');
    expect(Array.from(buttons, button => button.textContent?.trim())).toEqual([
      'Gen. Schedules',
      'Mod. Schedules',
      'View Schedules',
    ]);
    expect(Array.from(buttons, button => button.disabled)).toEqual([false, true, true]);
    buttons[0].click();
    fixture.detectChanges();
    expect(service.generateSchedules).toHaveBeenCalledOnce();
    expect(modalOpen).toHaveBeenCalledOnce();
    expect(modalClose).not.toHaveBeenCalled();
    expect(Array.from(buttons, button => button.disabled)).toEqual([true, true, true]);
    expect(fixture.nativeElement.textContent).toContain('Generating schedules...');
    service.getAllDates.mockReturnValue(of({ scheduleDateTimes: [{}] }));
    generation.next(true);
    fixture.detectChanges();
    expect(modalClose).toHaveBeenCalledOnce();
    expect(Array.from(buttons, button => button.disabled)).toEqual([false, false, false]);
  });

  it('protects unsaved changes before opening the schedule editor', () => {
    service.getAllDates.mockReturnValue(of({ scheduleDateTimes: [{}] }));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    const button = fixture.nativeElement.querySelectorAll(
      '.schedule-actions button',
    )[1] as HTMLButtonElement;
    button.click();
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    fixture.componentInstance.editor()!.form.markAsPristine();
    button.click();
    expect(navigate).toHaveBeenCalledWith(['/accounts/schedule-modify']);
  });

  it('reports schedule generation and availability failures', () => {
    service.getAllDates.mockReturnValue(throwError(() => new Error('unavailable')));
    service.generateSchedules.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unable to check schedule availability.');
    (fixture.nativeElement.querySelector('.schedule-actions button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unable to generate schedules.');
    expect(fixture.nativeElement.textContent).toContain('Unable to check schedule availability.');
    expect(alerts.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'failed' }));
    expect(modalClose).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.generatingSchedules()).toBe(false);
  });

  it('reports an unsuccessful generation response and refreshes availability', () => {
    service.generateSchedules.mockReturnValue(of(false));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.schedule-actions button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.scheduleError()).toBe('Unable to generate schedules.');
    expect(service.getAllDates).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.generatingSchedules()).toBe(false);
  });

  it('downloads and opens the schedules PDF and releases the temporary URL', () => {
    service.getAllDates.mockReturnValue(of({ scheduleDateTimes: [{}] }));
    const request = new Subject<Blob>();
    service.downloadSchedulesFile.mockReturnValue(request);
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const createUrl = vi.fn(() => 'blob:schedules');
    const revokeUrl = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createUrl;
        static override revokeObjectURL = revokeUrl;
      },
    );
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.useFakeTimers();
    const buttons = fixture.nativeElement.querySelectorAll(
      '.schedule-actions button',
    ) as NodeListOf<HTMLButtonElement>;
    buttons[2].click();
    fixture.detectChanges();
    expect(modalOpen).toHaveBeenCalledOnce();
    expect(modalClose).not.toHaveBeenCalled();
    expect(Array.from(buttons, button => button.disabled)).toEqual([true, true, true]);
    request.next(new Blob(['pdf'], { type: 'application/pdf' }));
    fixture.detectChanges();
    expect(modalClose).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith('blob:schedules', '_blank');
    expect(click).toHaveBeenCalledOnce();
    expect(Array.from(buttons, button => button.disabled)).toEqual([false, false, false]);
    vi.advanceTimersByTime(60_000);
    expect(revokeUrl).toHaveBeenCalledWith('blob:schedules');
    vi.useRealTimers();
  });

  it('reports PDF download failures and restores the buttons', () => {
    service.getAllDates.mockReturnValue(of({ scheduleDateTimes: [{}] }));
    service.downloadSchedulesFile.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelectorAll('.schedule-actions button')[2] as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.scheduleError()).toBe('Unable to download schedules.');
    expect(alerts.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'failed' }));
    expect(modalClose).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.downloadingSchedules()).toBe(false);
  });

  it('filters accounts by name or email and restores the tree without discarding the editor', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    const roles = () =>
      fixture.debugElement
        .queryAll(By.directive(IgxTreeNodeComponent))
        .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
        .filter(node => !node.parentNode);
    const userRole = roles().find(node => node.nativeElement.textContent?.includes('User'))!;
    (userRole.nativeElement.querySelector('.igx-tree-node__toggle-button') as HTMLElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('#account-filter') as HTMLInputElement;
    input.value = '  ADA  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredGroups().map(group => group.role)).toEqual([
      Role.User, Role.Admin,
    ]);
    expect(roles()[0].expanded).toBe(true);
    expect(fixture.componentInstance.filteredGroups()[0].accounts).toEqual([accounts[0]]);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    input.value = 'SAM@EXAMPLE';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredGroups().find(group => group.role === Role.Admin)?.accounts).toEqual([accounts[1]]);
    input.value = 'not-found';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'No matching accounts.',
    );
    (fixture.nativeElement.querySelector('.tree-filter button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredGroups()).toHaveLength(2);
    expect(roles().find(node => node.nativeElement.textContent?.includes('User'))!.expanded).toBe(
      false,
    );
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
  });

  it('keeps a new account draft visible when the filter has no matches', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.setFilter('not-found');
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain('New');
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'No matching accounts.',
    );
  });

  it('offers a contextual Add Account action for the selected account', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-add-account') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Add Account...');
    expect(button.disabled).toBe(true);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    fixture.componentInstance.editor()!.form.markAsDirty();
    button.click();
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    fixture.componentInstance.editor()!.form.markAsPristine();
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(fixture.componentInstance.createParent()?.id).toBe('1');
    expect(
      fixture.debugElement
        .query(By.directive(IgniteCreateAccountComponent))
        .componentInstance.parentAccountId(),
    ).toBe('1');
    expect(fixture.nativeElement.querySelector('.editor-panel').textContent).toContain(
      'Adding a child to ada@example.com',
    );
  });

  it('creates a root account from an empty filtered Admin role and protects an edited draft', () => {
    service.getAll.mockReturnValue(of([]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.setFilter('no match');
    fixture.detectChanges();
    const roles = Array.from(fixture.nativeElement.querySelectorAll('.role-choice')) as HTMLButtonElement[];
    expect(roles.map(role => role.textContent?.trim())).toEqual(['User', 'Admin']);
    const add = fixture.nativeElement.querySelector('.tree-add-account') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    roles[1].click();
    fixture.detectChanges();
    expect(component.selectedRole()).toBe(Role.Admin);
    expect(add.disabled).toBe(false);
    add.click();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    expect(create.model().role).toBe(Role.Admin);
    expect(create.parentAccountId()).toBeNull();
    expect(create.hasChanges()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Spouse');
    create.model.update(model => ({ ...model, role: Role.User }));
    expect(create.hasChanges()).toBe(true);
    component.selectRole(Role.User);
    expect(component.panel()).toBe('create');
    expect(component.error()).toContain('discard');
    component.discardCreateAccount();
    fixture.detectChanges();
    expect(component.selectedRole()).toBe(Role.Admin);
  });

  it.each([Role.User, Role.Admin])('creates a parentless %s account using the selected role', role => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectRole(role);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.tree-add-account') as HTMLButtonElement).click();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    expect(create.model().role).toBe(role);
    create.model.update(model => ({ ...model, title: 'Ms', firstName: 'New', lastName: 'User', email: 'new@example.com', dob: '1990-02-12', password: 'secret1', confirmPassword: 'secret1' }));
    create.termsAccepted.set(true);
    create.save();
    expect(service.create).toHaveBeenCalledWith(expect.objectContaining({ role, spouseAccountId: null }));
    expect(service.create.mock.calls[0][0]).not.toHaveProperty('parentAccountId');
  });

  it('confirms deletion of the selected account and keeps the tree unchanged on cancellation', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-delete') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    button.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.deleteDialog()?.isOpen).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('ada@example.com (Ada Smith)');
    fixture.componentInstance.cancelDelete();
    expect(service.delete).not.toHaveBeenCalled();
    expect(fixture.componentInstance.accounts()).toHaveLength(2);
  });

  it('confirms bulk deletion of non-administrators and supports cancellation', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const button = fixture.nativeElement.querySelector('.tree-delete-all') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Delete All Accounts');
    expect(
      (
        fixture.nativeElement.querySelector('.tree-delete') as HTMLButtonElement
      ).textContent?.trim(),
    ).toBe('Delete Account');
    button.click();
    fixture.detectChanges();
    expect(component.deleteDialog()?.isOpen).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Delete all non-administrator accounts');
    expect(fixture.nativeElement.textContent).toContain(
      'Administrator accounts and your session will be retained',
    );
    expect(service.deleteAllUserAccounts).not.toHaveBeenCalled();
    component.cancelDelete();
    component.deleteAllAccounts();
    expect(service.deleteAllUserAccounts).not.toHaveBeenCalled();
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    component.editor()!.form.markAsDirty();
    component.confirmDeleteAll();
    expect(component.pendingDeleteAll()).toBe(false);
    expect(component.error()).toContain('Save or discard');
    component.editor()!.form.markAsPristine();
    const response = new Subject<Account[]>();
    service.deleteAllUserAccounts.mockReturnValue(response);
    component.confirmDeleteAll();
    component.deleteAccount();
    fixture.detectChanges();
    expect(service.deleteAllUserAccounts).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(true);
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('1');
    response.next([accounts[1]]);
    fixture.detectChanges();
    expect(component.accounts()).toEqual([accounts[1]]);
    expect(component.selectedAccount()).toBeNull();
    expect(component.deleting()).toBe(false);
    expect(button.disabled).toBe(true);
  });

  it('disables bulk deletion when only administrators remain', () => {
    service.getAll.mockReturnValue(of([accounts[1]]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.tree-delete-all') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fixture.componentInstance.confirmDeleteAll();
    expect(fixture.componentInstance.pendingDeleteAll()).toBe(false);
  });

  it('preserves accounts and reports a rejected bulk deletion', () => {
    service.deleteAllUserAccounts.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: 'Cannot delete an account with child accounts',
          }),
      ),
    );
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.confirmDeleteAll();
    fixture.componentInstance.deleteAccount();
    fixture.detectChanges();
    expect(fixture.componentInstance.accounts()).toEqual(accounts);
    expect(fixture.componentInstance.error()).toBe('Cannot delete an account with child accounts');
    expect(fixture.componentInstance.deleting()).toBe(false);
    expect(
      (fixture.nativeElement.querySelector('.tree-delete-all') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('deletes only after confirmation and blocks navigation while deletion is pending', () => {
    const request = new Subject<object>();
    service.delete.mockReturnValue(request);
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.confirmDelete();
    fixture.componentInstance.deleteAccount();
    fixture.detectChanges();
    expect(service.delete).toHaveBeenCalledWith('1');
    expect(fixture.componentInstance.panelBusy()).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('.tree-delete') as HTMLButtonElement).disabled,
    ).toBe(true);
    fixture.componentInstance.selectAccount(accounts[1]);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    service.getAll.mockReturnValue(of([accounts[1]]));
    request.next({});
    fixture.detectChanges();
    expect(fixture.componentInstance.accounts()).toEqual([accounts[1]]);
    expect(fixture.componentInstance.selectedAccount()).toBeNull();
    expect(fixture.componentInstance.panelBusy()).toBe(false);
    expect(fixture.nativeElement.querySelector('.editor-panel').textContent).toContain(
      'Select an account',
    );
  });

  it('preserves the account after a failed deletion and blocks deletion of unsaved edits or drafts', () => {
    service.delete.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    fixture.componentInstance.confirmDelete();
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    expect(fixture.componentInstance.pendingDelete()).toBeNull();
    fixture.componentInstance.editor()!.form.markAsPristine();
    fixture.componentInstance.confirmDelete();
    fixture.componentInstance.deleteAccount();
    fixture.detectChanges();
    expect(fixture.componentInstance.error()).toContain('failed');
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(fixture.componentInstance.accounts()).toHaveLength(2);
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    expect(
      (fixture.nativeElement.querySelector('.tree-delete') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('expands a collapsed role using its indicator while an account is selected', async () => {
    TestBed.inject(TreeSelectionService).remember('2', {
      expandedRoles: ['Admin'],
      expandedAccounts: [],
      scrollTop: 0,
    });
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const role = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(node => !node.parentNode && node.nativeElement.textContent?.includes('User'))!;
    expect(role.expanded).toBe(false);
    const indicator = role.nativeElement.querySelector(
      '.igx-tree-node__toggle-button',
    ) as HTMLElement;
    indicator.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(role.expanded).toBe(false);
    indicator.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(role.expanded).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('ada@example.com');
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
  });

  it('collapses and reopens the selected account role using its indicator', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const role = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(node => !node.parentNode && node.nativeElement.textContent?.includes('User'))!;
    const indicator = role.nativeElement.querySelector(
      '.igx-tree-node__toggle-button',
    ) as HTMLElement;
    indicator.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    indicator.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(role.expanded).toBe(false);
    indicator.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    indicator.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(role.expanded).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('ada@example.com');
  });

  it('expands the restored selected account role and allows it to be reopened', async () => {
    TestBed.inject(TreeSelectionService).remember('1', {
      expandedRoles: ['Admin'],
      expandedAccounts: [],
      scrollTop: 0,
    });
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const role = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(node => !node.parentNode && node.nativeElement.textContent?.includes('User'))!;
    expect(role.expanded).toBe(true);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    const indicator = role.nativeElement.querySelector(
      '.igx-tree-node__toggle-button',
    ) as HTMLElement;
    indicator.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    indicator.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(role.expanded).toBe(false);
    indicator.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    indicator.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(role.expanded).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('ada@example.com');
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
  });

  it('opens creation beside the tree and protects and discards unsaved changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    component.editor()!.form.markAsDirty();
    const button = Array.from(fixture.nativeElement.querySelectorAll('.tree-panel button')).find(
      item => (item as HTMLButtonElement).textContent?.trim() === 'Add Account...',
    ) as HTMLButtonElement;
    expect(fixture.nativeElement.querySelector('.tree-scroll').contains(button)).toBe(false);
    expect(fixture.nativeElement.querySelector('.tree-scroll igx-tree')).toBeTruthy();
    button.click();
    expect(component.panel()).toBe('account');
    expect(component.error()).toContain('Save or discard');
    component.editor()!.form.markAsPristine();
    component.selectRole(Role.User);
    fixture.detectChanges();
    const tree = fixture.nativeElement.querySelector('igx-tree');
    button.click();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    expect(
      fixture.nativeElement.querySelector('.editor-panel app-ignite-create-account'),
    ).toBeTruthy();
    expect(fixture.nativeElement.querySelector('igx-tree')).toBe(tree);
    expect(button.disabled).toBe(true);
    const draft = Array.from(fixture.debugElement.queryAll(By.directive(IgxTreeNodeComponent)))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(
        node =>
          node.parentNode &&
          node.nativeElement.querySelector('button')?.textContent?.trim() === 'New',
      )!;
    expect(draft.parentNode?.nativeElement.textContent).toContain('User');
    const draftButtons = Array.from(
      draft.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    expect(draftButtons.map(item => item.textContent?.trim())).toEqual(['New']);
    create.model.update(value => ({ ...value, firstName: 'New' }));
    component.selectAccount(accounts[1]);
    component.openAccountWorkflow(accounts[1], 'functions');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.openWorkflow('tasks');
    expect(component.panel()).toBe('create');
    expect(component.selectedRole()).toBe(Role.User);
    expect(navigate).not.toHaveBeenCalled();
    expect(component.error()).toContain('discard');
    create.busy.set(true);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    component.discardCreateAccount();
    expect(component.panel()).toBe('create');
    create.busy.set(false);
    fixture.detectChanges();
    const discard = Array.from(fixture.nativeElement.querySelectorAll('.editor-panel button')).find(
      item => (item as HTMLButtonElement).textContent?.trim() === 'Discard',
    ) as HTMLButtonElement;
    discard.click();
    fixture.detectChanges();
    expect(component.panel()).toBe('account');
    expect(component.selectedRole()).toBe(Role.User);
    expect(
      Array.from(fixture.nativeElement.querySelectorAll('.tree-panel button')).some(
        item => (item as HTMLButtonElement).textContent?.trim() === 'New',
      ),
    ).toBe(false);
  }, 15000);

  it('refreshes accounts after an embedded creation without navigating', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    const added = { ...accounts[0], id: '3', firstName: 'New', email: 'new@example.com' };
    service.create.mockReturnValue(of(added));
    service.getAll.mockReturnValue(of([...accounts, added]));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    create.model.set({
      title: 'Ms',
      firstName: 'New',
      lastName: 'Smith',
      email: 'new@example.com',
      dob: '1990-02-12',
      phoneNumber: '',
      role: Role.User,
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    create.termsAccepted.set(true);
    create.save();
    fixture.detectChanges();
    expect(service.create).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(fixture.componentInstance.accounts()).toContainEqual(added);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('3');
    expect(fixture.nativeElement.querySelector('.tree-panel').textContent).toContain(
      'new@example.com (New Smith)',
    );
  });

  it('reveals and highlights the newly created account in the tree panel', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.tree-scroll') as HTMLElement;
    Object.defineProperty(panel, 'clientHeight', { configurable: true, value: 100 });
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 } as DOMRect);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('account-choice') &&
        this.textContent?.includes('new@example.com')
        ? ({ top: 250, bottom: 280 } as DOMRect)
        : ({ top: 0, bottom: 0 } as DOMRect);
    });
    const added = { ...accounts[0], id: '3', email: 'new@example.com' };
    service.getAll.mockReturnValue(of([...accounts, added]));
    fixture.componentInstance.accountCreated({
      id: '3',
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'new@example.com',
      dob: '12-02-1990',
      phoneNumber: '',
      role: Role.User,
    });
    fixture.detectChanges();
    const button = Array.from(panel.querySelectorAll('button')).find(item =>
      item.textContent?.includes('new@example.com'),
    )!;
    expect(button.classList.contains('selected')).toBe(true);
    expect(button.getAttribute('aria-current')).toBe('true');
    expect(panel.scrollTop).toBe(180);
  });

  it('highlights a saved placeholder without changing a later selection after refresh', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    const response = new Subject<Account[]>();
    service.getAll.mockReturnValue(response);
    fixture.componentInstance.accountCreated({
      id: null,
      title: 'Ms',
      firstName: 'New',
      lastName: 'Smith',
      email: 'new@example.com',
      dob: '12-02-1990',
      phoneNumber: '',
      role: Role.User,
    });
    fixture.detectChanges();
    const placeholder = fixture.nativeElement.querySelector(
      '.tree-panel span.selected',
    ) as HTMLElement;
    expect(placeholder.textContent).toContain('new@example.com');
    expect(placeholder.getAttribute('aria-current')).toBe('true');
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    expect(placeholder.classList.contains('selected')).toBe(false);
    response.next([
      ...accounts,
      { ...accounts[0], id: '3', firstName: 'New', email: 'new@example.com' },
    ]);
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.nativeElement.querySelector('.tree-panel .selected')?.textContent).toContain(
      'sam@example.com',
    );
  });

  it('keeps the draft on validation or save failure and removes it when discarded', () => {
    service.getAll.mockReturnValue(of([]));
    service.create.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    create.save();
    expect(service.create).not.toHaveBeenCalled();
    create.model.set({
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'ada@example.com',
      dob: '1990-02-12',
      phoneNumber: '',
      role: Role.Admin,
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    create.termsAccepted.set(true);
    fixture.detectChanges();
    create.save();
    fixture.detectChanges();
    expect(create.error()).toBe('failed');
    expect(fixture.componentInstance.panel()).toBe('create');
    expect(fixture.nativeElement.querySelector('.tree-panel').textContent).toContain('New');
    const draft = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(
        node =>
          node.parentNode &&
          node.nativeElement.querySelector('button')?.textContent?.trim() === 'New',
      )!;
    expect(draft.parentNode?.nativeElement.textContent).toContain('Admin');
    fixture.componentInstance.discardCreateAccount();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.role-choice')).toHaveLength(2);
  });

  it('keeps the saved account visible if refreshing the list fails', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    service.create.mockReturnValue(of({ ...accounts[0], id: '3', email: 'new@example.com' }));
    service.getAll.mockReturnValue(throwError(() => new Error('failed')));
    create.model.set({
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'new@example.com',
      dob: '1990-02-12',
      phoneNumber: '',
      role: Role.User,
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    create.termsAccepted.set(true);
    create.save();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-panel').textContent).toContain(
      'new@example.com (Ada Smith)',
    );
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('3');
    expect(fixture.componentInstance.error()).toContain('could not be refreshed');
  });

  it('creates a child through the toolbar and keeps it under its parent', async () => {
    const child = {
      ...accounts[0],
      id: '3',
      parentAccountId: '1',
      firstName: 'Child',
      email: 'child@example.com',
    };
    service.create.mockReturnValue(of(child));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.tree-scroll .account-actions')).toBeNull();
    const accountButton = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.tree-scroll button.account-choice',
      ) as NodeListOf<HTMLButtonElement>,
    ).find(button => button.textContent?.includes('ada@example.com'))!;
    accountButton.click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.tree-add-account') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.createParent()?.id).toBe('1');
    expect(fixture.nativeElement.querySelector('.editor-panel').textContent).toContain(
      'Adding a child to ada@example.com',
    );
    expect(accountButton.closest('igx-tree-node')?.classList.contains('show-draft-toggle')).toBe(
      true,
    );
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    const emailInput = fixture.nativeElement.querySelector(
      'app-ignite-create-account input[type="email"]',
    ) as HTMLInputElement;
    expect(emailInput.value).toBe('ada@example.com');
    expect(create.hasChanges()).toBe(false);
    emailInput.value = child.email;
    emailInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(create.model().email).toBe(child.email);
    create.model.update(value => ({
      ...value,
      title: 'Ms',
      firstName: 'Child',
      lastName: 'Smith',
      dob: '1990-02-12',
      password: 'secret1',
      confirmPassword: 'secret1',
    }));
    create.termsAccepted.set(true);
    service.getAll.mockReturnValue(of([...accounts, child]));
    create.save();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentAccountId: '1', email: child.email }),
    );
    const nodes = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>);
    const childNode = nodes.find(node => node.data?.id === '3')!;
    expect(childNode.parentNode?.data?.id).toBe('1');
    expect(childNode.parentNode?.expanded).toBe(true);
    const parentNode = nodes.find(node => node.data?.id === '1')!;
    expect(childNode.nativeElement.closest('.igx-tree-node__group')?.parentElement).toBe(
      parentNode.nativeElement,
    );
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('3');
    const toggle = parentNode.nativeElement.querySelector(
      '.igx-tree-node__toggle-button',
    ) as HTMLElement;
    toggle.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).not.toContain(
      'child@example.com',
    );
    toggle.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'child@example.com',
    );
  });

  it('does not invent a parent relationship when the server does not save it', () => {
    const child = {
      ...accounts[0],
      id: '3',
      firstName: 'Child',
      email: 'ada@example.com',
      dob: '13-02-1990',
    };
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount(accounts[0]);
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    service.create.mockReturnValue(of(child));
    service.getAll.mockReturnValue(of([...accounts, child]));
    create.model.update(value => ({
      ...value,
      title: 'Ms',
      firstName: 'Child',
      lastName: 'Smith',
      dob: '1990-02-13',
      password: 'secret1',
      confirmPassword: 'secret1',
    }));
    create.termsAccepted.set(true);
    create.save();
    fixture.detectChanges();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        parentAccountId: '1',
        email: 'ada@example.com',
        dob: '13-02-1990',
      }),
    );
    expect(
      fixture.componentInstance.accounts().find(account => account.id === '3')?.parentAccountId,
    ).toBeUndefined();
    expect(fixture.componentInstance.error()).toContain(
      'parent relationship could not be confirmed',
    );
    expect(fixture.componentInstance.error()).toContain('Do not create it again');
  });

  it('confirms the parent after refresh when the creation response omits it', () => {
    const child = { ...accounts[0], id: '3', firstName: 'Child', email: 'ada@example.com' };
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount(accounts[0]);
    const response = new Subject<Account[]>();
    service.getAll.mockReturnValue(response);
    fixture.componentInstance.accountCreated({ ...child, id: '3' });
    expect(fixture.componentInstance.error()).toContain(
      'parent relationship could not be confirmed',
    );
    response.next([...accounts, { ...child, parentAccountId: '1' }]);
    expect(fixture.componentInstance.error()).toBe('');
    expect(fixture.componentInstance.selectedAccount()?.parentAccountId).toBe('1');
  });

  it('shows all descendants when filtering by their parent email', async () => {
    const child = {
      ...accounts[0],
      id: '3',
      parentAccountId: '1',
      firstName: 'Child',
      email: 'child@example.com',
    };
    const grandchild = {
      ...accounts[0],
      id: '4',
      parentAccountId: '3',
      firstName: 'Grandchild',
      email: 'grandchild@example.com',
    };
    const unrelated = {
      ...accounts[0],
      id: '5',
      firstName: 'Unrelated',
      email: 'unrelated@example.com',
    };
    service.getAll.mockReturnValue(of([...accounts, child, grandchild, unrelated]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.setFilter('ada@example.com');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const nodes = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>);
    const parentNode = nodes.find(node => node.data?.id === '1')!;
    const childNode = nodes.find(node => node.data?.id === '3')!;
    const grandchildNode = nodes.find(node => node.data?.id === '4')!;
    expect(parentNode.expanded).toBe(true);
    expect(childNode.expanded).toBe(true);
    expect(childNode.parentNode?.data?.id).toBe('1');
    expect(grandchildNode.parentNode?.data?.id).toBe('3');
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'child@example.com',
    );
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'grandchild@example.com',
    );
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).not.toContain(
      'unrelated@example.com',
    );
  });

  it('shows direct-child counts and toggles branches without selecting accounts', async () => {
    const child = {
      ...accounts[0],
      id: '3',
      parentAccountId: '1',
      firstName: 'Child',
      email: 'child@example.com',
    };
    const sibling = {
      ...accounts[0],
      id: '4',
      parentAccountId: '1',
      firstName: 'Sibling',
      email: 'sibling@example.com',
    };
    const grandchild = {
      ...accounts[0],
      id: '5',
      parentAccountId: '3',
      firstName: 'Grandchild',
      email: 'grandchild@example.com',
    };
    service.getAll.mockReturnValue(of([...accounts, child, sibling, grandchild]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const nodes = () =>
      fixture.debugElement
        .queryAll(By.directive(IgxTreeNodeComponent))
        .map(item => item.componentInstance as IgxTreeNodeComponent<Account>);
    const parent = nodes().find(node => node.data?.id === '1')!;
    const leaf = nodes().find(node => node.data?.id === '2')!;
    const disclosure = parent.nativeElement.querySelector(
      ':scope > .igx-tree-node__wrapper .child-disclosure',
    ) as HTMLButtonElement;
    expect(parent.expanded).toBe(false);
    expect(disclosure.textContent?.trim()).toBe('2');
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(disclosure.getAttribute('aria-label')).toContain('2 children');
    expect(
      leaf.nativeElement.querySelector(':scope > .igx-tree-node__wrapper .child-disclosure'),
    ).toBeNull();
    const treeKeydown = vi.fn();
    fixture.nativeElement.querySelector('igx-tree').addEventListener('keydown', treeKeydown);
    const keydown = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    expect(disclosure.dispatchEvent(keydown)).toBe(true);
    expect(treeKeydown).not.toHaveBeenCalled();
    disclosure.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    disclosure.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(parent.expanded).toBe(true);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.componentInstance.selectedAccount()).toBeNull();
    const childNode = nodes().find(node => node.data?.id === '3')!;
    const nested = childNode.nativeElement.querySelector(
      ':scope > .igx-tree-node__wrapper .child-disclosure',
    ) as HTMLButtonElement;
    expect(nested.textContent?.trim()).toBe('1');
    expect(nested.getAttribute('aria-label')).toContain('1 child');
    nested.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(childNode.expanded).toBe(true);
    expect(fixture.componentInstance.selectedAccount()).toBeNull();
    disclosure.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(parent.expanded).toBe(false);
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    fixture.componentInstance.setFilter('grandchild');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const filteredParent = nodes().find(node => node.data?.id === '1')!;
    expect(
      filteredParent.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .child-disclosure')
        ?.textContent?.trim(),
    ).toBe('2');
  });

  it('reveals children when selecting a parent and still allows collapsing its branch', async () => {
    const child = {
      ...accounts[0],
      id: '3',
      parentAccountId: '1',
      firstName: 'Child',
      dob: '13-02-1990',
    };
    service.getAll.mockReturnValue(of([...accounts, child]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const parentNode = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>)
      .find(node => node.data?.id === '1')!;
    expect(parentNode.expanded).toBe(false);
    const label = parentNode.nativeElement.querySelector(
      ':scope > .igx-tree-node__wrapper button.account-choice',
    ) as HTMLButtonElement;
    label.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(parentNode.expanded).toBe(true);
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).toContain(
      'Child Smith',
    );
    const toggle = parentNode.nativeElement.querySelector(
      ':scope > .igx-tree-node__wrapper .igx-tree-node__toggle-button',
    ) as HTMLElement;
    toggle.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(parentNode.expanded).toBe(false);
    expect(fixture.nativeElement.querySelector('.tree-scroll').textContent).not.toContain(
      'Child Smith',
    );
    label.click();
    fixture.detectChanges();
    expect(parentNode.expanded).toBe(true);
  });

  it('filters nested accounts with their ancestors and allows children at any depth', async () => {
    const child = {
      ...accounts[0],
      id: '3',
      parentAccountId: '1',
      firstName: 'Child',
      email: 'child@example.com',
    };
    const grandchild = {
      ...accounts[0],
      id: '4',
      parentAccountId: '3',
      firstName: 'Grandchild',
      email: 'grandchild@example.com',
    };
    service.getAll.mockReturnValue(of([...accounts, child, grandchild]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.setFilter('grandchild');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const nodes = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>);
    const grandchildNode = nodes.find(node => node.data?.id === '4')!;
    expect(grandchildNode.parentNode?.data?.id).toBe('3');
    expect(grandchildNode.parentNode?.parentNode?.data?.id).toBe('1');
    expect(grandchildNode.parentNode?.expanded).toBe(true);
    expect(
      grandchildNode.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .tree-account-icon')
        ?.classList.contains('parent-icon'),
    ).toBe(false);
    expect(
      grandchildNode.parentNode?.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .tree-account-icon')
        ?.classList.contains('parent-icon'),
    ).toBe(true);
    expect(
      grandchildNode.parentNode?.parentNode?.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .tree-account-icon')
        ?.classList.contains('parent-icon'),
    ).toBe(true);
    expect(fixture.componentInstance['tree']()!.nodes.map(node => node.data?.id ?? 'role')).toEqual(
      ['role', '1', '3', '4', 'role'],
    );
    expect(
      fixture.componentInstance
        .filteredGroups()
        .flatMap(group => group.accounts)
        .map(account => account.id),
    ).toEqual(['1']);
    fixture.componentInstance.openCreateAccount(grandchild);
    fixture.detectChanges();
    expect(fixture.componentInstance.createParent()?.id).toBe('4');
    expect(
      fixture.debugElement
        .query(By.directive(IgniteCreateAccountComponent))
        .componentInstance.parentAccountId(),
    ).toBe('4');
  });

  it('preserves API order in the tree across sibling branches', async () => {
    const child = { ...accounts[0], id: '3', parentAccountId: '1', firstName: 'Child' };
    const grandchild = { ...accounts[0], id: '4', parentAccountId: '3', firstName: 'Grandchild' };
    const siblingRoot = { ...accounts[0], id: '5', firstName: 'Zoe' };
    const siblingChild = { ...accounts[0], id: '6', parentAccountId: '1', firstName: 'Zara' };
    service.getAll.mockReturnValue(of([...accounts, child, grandchild, siblingRoot, siblingChild]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance['tree']()!.nodes.map(node => node.data?.id ?? 'role')).toEqual(
      ['role', '1', '3', '4', '6', '5', 'role', '2'],
    );
    fixture.componentInstance.setFilter('example.com');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const nodes = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>);
    const rootWithoutChildren = nodes.find(node => node.data?.id === '5')!;
    const childWithoutChildren = nodes.find(node => node.data?.id === '6')!;
    expect(
      rootWithoutChildren.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .tree-account-icon')
        ?.classList.contains('parent-icon'),
    ).toBe(true);
    expect(
      childWithoutChildren.nativeElement
        .querySelector(':scope > .igx-tree-node__wrapper .tree-account-icon')
        ?.classList.contains('parent-icon'),
    ).toBe(false);
  });

  it('confirms and deletes descendants and clears spouse links even if refresh fails', () => {
    const child = { ...accounts[0], id: '3', parentAccountId: '1' };
    const grandchild = { ...accounts[0], id: '4', parentAccountId: '3', role: Role.Admin };
    const survivor = { ...accounts[1], spouseAccountId: '3' };
    service.getAll.mockReturnValue(of([accounts[0], survivor, child, grandchild]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.confirmDelete();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('all its descendants');
    expect(fixture.nativeElement.textContent).toContain('administrator descendants');
    expect(service.delete).not.toHaveBeenCalled();
    service.getAll.mockReturnValue(throwError(() => new Error('offline')));
    fixture.componentInstance.deleteAccount();
    expect(service.delete).toHaveBeenCalledWith('1');
    expect(fixture.componentInstance.accounts()).toEqual([{ ...survivor, spouseAccountId: null }]);
    expect(fixture.componentInstance.error()).toContain('could not be refreshed');
  });

  it('prevents non-admin subtree and bulk deletion', () => {
    const child = { ...accounts[0], id: '3', parentAccountId: '1' };
    service.getAll.mockReturnValue(of([...accounts, child]));
    service.isAdmin.mockReturnValue(false);
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.confirmDelete();
    expect(fixture.componentInstance.error()).toContain('Only an administrator');
    expect(fixture.componentInstance.pendingDelete()).toBeNull();
    expect(
      (fixture.nativeElement.querySelector('.tree-delete-all') as HTMLButtonElement).disabled,
    ).toBe(true);
    fixture.componentInstance.confirmDeleteAll();
    expect(fixture.componentInstance.pendingDeleteAll()).toBe(false);
    expect(service.delete).not.toHaveBeenCalled();
    expect(service.deleteAllUserAccounts).not.toHaveBeenCalled();
  });

  it('explains a parent deletion conflict returned by the server', () => {
    service.delete.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { message: 'Cannot delete an account with child accounts' },
          }),
      ),
    );
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.confirmDelete();
    fixture.componentInstance.deleteAccount();
    expect(fixture.componentInstance.error()).toContain('child accounts');
    expect(fixture.componentInstance.accounts()).toEqual(accounts);
  });

  it('explains a spouse deletion conflict returned by the server', () => {
    service.delete.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { message: 'Cannot delete an account referenced as a spouse' },
          }),
      ),
    );
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.confirmDelete();
    fixture.componentInstance.deleteAccount();
    expect(fixture.componentInstance.error()).toContain('referenced as a spouse');
    expect(fixture.componentInstance.accounts()).toEqual(accounts);
  });

  it('switches an untouched child draft to another parent but protects an edited draft', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreateAccount(accounts[0]);
    fixture.detectChanges();
    const create = fixture.debugElement.query(By.directive(IgniteCreateAccountComponent))
      .componentInstance as IgniteCreateAccountComponent;
    expect(create.model().email).toBe(accounts[0].email);
    expect(create.hasChanges()).toBe(false);
    fixture.componentInstance.openCreateAccount(accounts[1]);
    fixture.detectChanges();
    expect(fixture.componentInstance.createParent()?.id).toBe('2');
    expect(create.parentAccountId()).toBe('2');
    expect(create.model().email).toBe(accounts[1].email);
    expect(create.hasChanges()).toBe(false);
    fixture.componentInstance.openCreateAccount();
    fixture.detectChanges();
    expect(create.model().email).toBe('');
    expect(create.hasChanges()).toBe(false);
    fixture.componentInstance.openCreateAccount(accounts[1]);
    fixture.detectChanges();
    expect(create.model().email).toBe(accounts[1].email);
    create.model.update(value => ({ ...value, email: '' }));
    expect(create.hasChanges()).toBe(true);
    fixture.componentInstance.openCreateAccount(accounts[0]);
    expect(fixture.componentInstance.createParent()?.id).toBe('2');
    create.model.update(value => ({ ...value, email: accounts[1].email, firstName: 'Draft' }));
    fixture.componentInstance.openCreateAccount(accounts[0]);
    expect(fixture.componentInstance.createParent()?.id).toBe('2');
    expect(fixture.componentInstance.error()).toContain('discard');
  });

  it('protects unsaved changes when opening child creation', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    fixture.componentInstance.openCreateAccount(accounts[1]);
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    expect(fixture.componentInstance.createParent()).toBeNull();
  });

  it('keeps task and schedule workflows out of account tree nodes', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .filter(node => !!node.data)
      .forEach(node => node.expand());
    fixture.detectChanges();
    await fixture.whenStable();
    const treeText = fixture.nativeElement.querySelector('.tree-scroll').textContent;
    expect(treeText).not.toContain('Tasks I can do');
    expect(treeText).not.toContain('Schedules');
    expect(
      new Set(
        Array.from(
          fixture.nativeElement.querySelectorAll('.tree-scroll button.account-choice:not(.role-choice)'),
          button => (button as HTMLButtonElement).textContent?.trim(),
        ),
      ),
    ).toEqual(new Set(['ada@example.com (Ada Smith)', 'sam@example.com (Sam Jones)']));
  });

  it('switches the editor panels from the Ignite tabs', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    const tabs = fixture.debugElement.query(By.directive(IgxTabsComponent))
      .componentInstance as IgxTabsComponent;
    expect(
      Array.from(fixture.nativeElement.querySelectorAll('igx-tab-header'), header =>
        (header as HTMLElement).textContent?.trim(),
      ),
    ).toEqual(['Edit account', 'Tasks I can do', 'Unavailability', 'Schedules']);
    tabs.selectedIndex = 1;
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('functions');
    expect(fixture.debugElement.query(By.directive(IgniteFunctionComponent))).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-unavailability')).toBeNull();
    tabs.selectedIndex = 2;
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('unavailability');
    expect(fixture.debugElement.query(By.directive(UnavailabilityTabComponent))).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-unavailability')).not.toBeNull();
    tabs.selectedIndex = 3;
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('schedules');
    expect(
      fixture.debugElement.query(By.directive(IgniteScheduleAllocatorComponent)),
    ).not.toBeNull();
    tabs.selectedIndex = 0;
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(fixture.componentInstance.editor()).toBeDefined();
  }, 15000);

  it('uses the account editor heading structure across account tabs', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('app-ignite-account-edit > h2')?.textContent?.trim(),
    ).toBe('Edit account');
    for (const [panel, title] of [
      ['functions', 'Tasks I can do'],
      ['unavailability', 'Periods of unavailability'],
      ['schedules', 'Schedules'],
    ] as const) {
      fixture.componentInstance.openAccountWorkflow(accounts[0], panel);
      fixture.detectChanges();
      const container = fixture.nativeElement.querySelector('.editor-tab-panel') as HTMLElement;
      expect(container.querySelector('h2')?.textContent?.trim()).toBe(title);
      expect(container.querySelector('p')).toBeTruthy();
      if (panel !== 'unavailability') {
        expect(container.querySelector('h3.editor-section-heading')).toBeTruthy();
        expect(container.querySelectorAll('h1')).toHaveLength(0);
      }
    }
  }, 15000);

  it('loads the selected account and blocks navigation during unavailability changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const fresh = {
      ...new Account(),
      ...accounts[0],
      schedules: [{ date: '17-09-2026 14:30', userFunction: 'Reader' }],
    };
    service.getById.mockReturnValueOnce(of(fresh));
    fixture.componentInstance.openAccountWorkflow(accounts[0], 'unavailability');
    fixture.detectChanges();
    const tab = fixture.debugElement.query(By.directive(UnavailabilityTabComponent))
      .componentInstance as UnavailabilityTabComponent;
    expect(tab.accountId()).toBe('1');
    expect(tab.editor()?.schedules()).toEqual(fresh.schedules);
    tab.editor()!.busy.set(true);
    fixture.detectChanges();
    fixture.componentInstance.openAccountWorkflow(accounts[1], 'functions');
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(fixture.componentInstance.panel()).toBe('unavailability');
    tab.editor()!.busy.set(false);
    fixture.componentInstance.openAccountWorkflow(accounts[1], 'unavailability');
    fixture.detectChanges();
    const other = fixture.debugElement.query(By.directive(UnavailabilityTabComponent))
      .componentInstance as UnavailabilityTabComponent;
    expect(other).not.toBe(tab);
    expect(other.accountId()).toBe('2');
    expect(fixture.nativeElement.textContent).toContain(
      'Unavailability is not available for administrator accounts',
    );
  });

  it('switches accounts within a workflow and returns to the account editor', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const tree = fixture.nativeElement.querySelector('igx-tree');
    fixture.componentInstance.openAccountWorkflow(accounts[0], 'functions');
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(IgniteFunctionComponent))
      .componentInstance as IgniteFunctionComponent;
    expect(first.id).toBe('1');
    fixture.componentInstance.openAccountWorkflow(accounts[1], 'functions');
    fixture.detectChanges();
    const second = fixture.debugElement.query(By.directive(IgniteFunctionComponent))
      .componentInstance as IgniteFunctionComponent;
    expect(second).not.toBe(first);
    expect(second.id).toBe('2');
    expect(service.getById).toHaveBeenLastCalledWith('2');
    expect(
      Array.from(
        fixture.nativeElement.querySelectorAll(
          'app-account-functions button, app-account-functions a',
        ),
        item => (item as HTMLElement).textContent?.trim(),
      ),
    ).not.toContain('Back');
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(fixture.componentInstance.editor()!.account().id).toBe('2');
    expect(fixture.nativeElement.querySelector('igx-tree')).toBe(tree);
  });

  it('blocks switching while a workflow is busy and stops schedules when leaving', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.openAccountWorkflow(accounts[0], 'schedules');
    fixture.detectChanges();
    const schedules = fixture.debugElement.query(By.directive(IgniteScheduleAllocatorComponent))
      .componentInstance as IgniteScheduleAllocatorComponent;
    expect(
      Array.from(
        fixture.nativeElement.querySelectorAll(
          'app-ignite-account-schedules button, app-ignite-account-schedules a',
        ),
        item => (item as HTMLElement).textContent?.trim(),
      ),
    ).not.toContain('Back');
    const connection = vi.mocked(signalR.HubConnectionBuilder.prototype.build).mock.results[0]
      .value as signalR.HubConnection;
    await fixture.whenStable();
    schedules.busy.set(true);
    fixture.detectChanges();
    fixture.componentInstance.openAccountWorkflow(accounts[1], 'functions');
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.componentInstance.selectAccount(accounts[0]);
    expect(fixture.componentInstance.panel()).toBe('schedules');
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    schedules.busy.set(false);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    expect(fixture.componentInstance.panel()).toBe('account');
    expect(connection.stop).toHaveBeenCalled();
  });

  it.each(['tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots'])(
    'restores the selected account after returning from %s',
    async path => {
      const fixture = TestBed.createComponent(MainTreeComponent);
      fixture.detectChanges();
      fixture.componentInstance.selectAccount(accounts[0]);
      fixture.detectChanges();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fixture.componentInstance.openWorkflow(path);
      expect(navigate).toHaveBeenCalledWith(['/accounts/tree', path]);
      fixture.destroy();

      const updated = { ...accounts[0], firstName: 'Updated' };
      service.getAll.mockReturnValue(of([updated, accounts[1]]));
      const returned = TestBed.createComponent(MainTreeComponent);
      returned.detectChanges();
      await returned.whenStable();
      returned.detectChanges();
      expect(returned.componentInstance.selectedAccount()).toBe(updated);
      expect(returned.componentInstance.editor()!.form.controls.firstName.value).toBe('Updated');
      const selected = returned.nativeElement.querySelector(
        '.account-choice.selected',
      ) as HTMLButtonElement;
      expect(selected.textContent).toContain('Updated');
      expect(selected.getAttribute('aria-current')).toBe('true');
      const node = returned.debugElement
        .queryAll(By.directive(IgxTreeNodeComponent))
        .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
        .find(item => item.data?.id === updated.id);
      expect(node?.active).toBe(true);
    },
  );

  it.each(['tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots'])(
    'restores expanded nodes and scroll after returning from %s',
    async path => {
      const fixture = TestBed.createComponent(MainTreeComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const nodes = fixture.debugElement
        .queryAll(By.directive(IgxTreeNodeComponent))
        .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>);
      const ada = nodes.find(node => node.data?.id === '1')!;
      const sam = nodes.find(node => node.data?.id === '2')!;
      ada.expand();
      sam.parentNode!.expanded = false;
      fixture.detectChanges();
      fixture.componentInstance.selectAccount(accounts[0]);
      fixture.detectChanges();
      const panel = fixture.nativeElement.querySelector('.tree-scroll') as HTMLElement;
      panel.scrollTop = 137;
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fixture.componentInstance.openWorkflow(path);
      fixture.destroy();

      const response = new Subject<Account[]>();
      service.getAll.mockReturnValue(response);
      const returned = TestBed.createComponent(MainTreeComponent);
      returned.detectChanges();
      response.next(accounts);
      returned.detectChanges();
      await returned.whenStable();
      returned.detectChanges();
      const restored = returned.debugElement
        .queryAll(By.directive(IgxTreeNodeComponent))
        .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>);
      const restoredAda = restored.find(node => node.data?.id === '1')!;
      expect(returned.componentInstance.selectedAccount()?.id).toBe('1');
      expect(restoredAda.parentNode?.expanded).toBe(true);
      expect(restoredAda.expanded).toBe(true);
      expect(restored.filter(node => !node.parentNode).some(node => !node.expanded)).toBe(true);
      expect((returned.nativeElement.querySelector('.tree-scroll') as HTMLElement).scrollTop).toBe(
        137,
      );
    },
  );

  it('clears the entire remembered tree view when the signed-in user changes', () => {
    const selection = TestBed.inject(TreeSelectionService);
    selection.remember('1', { expandedRoles: ['User'], expandedAccounts: ['1'], scrollTop: 137 });
    service.account.next(accounts[0]);
    expect(selection.takeState()).toBeNull();
  });

  it('clears a remembered selection if the account was removed', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('import-accounts');
    fixture.destroy();
    service.getAll.mockReturnValue(of([accounts[1]]));
    const returned = TestBed.createComponent(MainTreeComponent);
    expect(returned.componentInstance.selectedAccount()).toBeNull();
  });

  it('retains the selection after a failed reload until accounts can be loaded', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('tasks');
    fixture.destroy();
    service.getAll.mockReturnValueOnce(throwError(() => new Error('failed')));
    const failed = TestBed.createComponent(MainTreeComponent);
    expect(failed.componentInstance.selectedAccount()).toBeNull();
    failed.destroy();
    const returned = TestBed.createComponent(MainTreeComponent);
    expect(returned.componentInstance.selectedAccount()?.id).toBe('1');
  });

  it('does not remember a selection when navigation is blocked', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('tasks');
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(TreeSelectionService).take()).toBeNull();
  });

  it('clears remembered selection on logout or a change of signed-in account', () => {
    const selection = TestBed.inject(TreeSelectionService);
    selection.remember('1');
    service.account.next(null);
    service.account.next(accounts[1]);
    expect(selection.take()).toBeNull();
    selection.remember('1');
    service.account.next({ ...accounts[1] });
    expect(selection.take()).toBe('1');
    selection.remember('1');
    service.account.next(accounts[0]);
    expect(selection.take()).toBeNull();
  });

  it('navigates to administration workflows and protects unsaved account changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const paths = ['tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots'];
    paths.forEach(path => {
      fixture.componentInstance.openWorkflow(path);
      expect(navigate).toHaveBeenLastCalledWith(['/accounts/tree', path]);
    });
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    navigate.mockClear();
    fixture.componentInstance.openWorkflow('tasks');
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toContain('Save or discard');
  });

  it('groups accounts by role in API order and renders the selected account', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.groups().map(group => group.role)).toEqual(['User', 'Admin']);
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    expect(buttons.map(button => button.textContent?.trim())).toContain(
      'ada@example.com (Ada Smith)',
    );
    buttons.find(button => button.textContent?.includes('Ada'))?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.editor() instanceof IgniteAccountEditComponent).toBe(true);
    expect(fixture.nativeElement.querySelector('app-ignite-account-edit') !== null).toBe(true);
    expect(fixture.nativeElement.querySelector('app-ignite-first-last input').value).toBe('Ada');
    expect(
      fixture.nativeElement.querySelector('app-ignite-email-and-dob input[type="date"]').value,
    ).toBe('1990-02-12');
  });

  it('switches accounts after a complete pointer click without marking the editor dirty', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    for (const name of ['Sam', 'Ada', 'Sam']) {
      const button = buttons.find(item => item.textContent?.includes(name))!;
      button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      button.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
      button.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(fixture.componentInstance.editor()!.form.dirty).toBe(false);
      expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe(name);
      expect(fixture.componentInstance.error()).toBe('');
    }
  });

  it('discards edits before switching accounts and blocks switching during save', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    editor.discardChanges();
    expect(editor.form.controls.firstName.value).toBe('Ada');
    component.selectAccount(accounts[1]);
    fixture.detectChanges();
    expect(editor.form.controls.firstName.value).toBe('Sam');
    editor.form.controls.firstName.setValue('Samuel');
    editor.form.markAsDirty();
    const response = new Subject<Account>();
    service.update.mockReturnValue(response);
    editor.save();
    expect(editor.saving()).toBe(true);
    expect(editor.form.disabled).toBe(true);
    component.selectAccount(accounts[0]);
    expect(component.selectedAccount()?.id).toBe('2');
    response.next({ ...accounts[1], firstName: 'Samuel' });
    expect(editor.saving()).toBe(false);
    expect(component.accounts().find(account => account.id === '2')?.firstName).toBe('Samuel');
  });

  it('uses available account information when a name or email is missing', () => {
    const component = TestBed.createComponent(MainTreeComponent).componentInstance;
    expect(component.accountLabel({ ...accounts[0], firstName: '', lastName: '' })).toBe(
      'ada@example.com',
    );
    expect(component.accountLabel({ ...accounts[0], email: '' })).toBe('Ada Smith');
    expect(component.accountLabel({ ...accounts[0], email: '', firstName: '', lastName: '' })).toBe(
      'Unnamed account',
    );
  });

  it('updates the editor when an account tree node becomes active', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    const ada = buttons.find(button => button.textContent?.includes('Ada'))!;
    const sam = buttons.find(button => button.textContent?.includes('Sam'))!;
    ada.click();
    fixture.detectChanges();
    const samHeader = sam
      .closest('igx-tree-node')!
      .querySelector('.igx-tree-node__content') as HTMLElement;
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Sam');
  });

  it('keeps the active account and editor synchronized while scrolling', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    const ada = buttons.find(button => button.textContent?.includes('Ada'))!;
    ada.click();
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.tree-scroll') as HTMLElement;
    panel.scrollTop = 100;
    panel.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Ada');
    expect(ada.classList.contains('selected')).toBe(true);
  });

  it('updates the editor when keyboard navigation activates another account', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    const ada = buttons.find(button => button.textContent?.includes('Ada'))!;
    const adaHeader = ada
      .closest('igx-tree-node')!
      .querySelector('.igx-tree-node__content') as HTMLElement;
    expect(fixture.componentInstance['tree']()!.nodes.map(node => node.data?.id ?? 'role')).toEqual(
      ['role', '1', 'role', '2'],
    );
    adaHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    adaHeader.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Sam');
  });

  it('does not render workflow child nodes under accounts', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const accountNodes = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .filter(node => !!node.data);
    expect(accountNodes).toHaveLength(2);
    for (const node of accountNodes) {
      expect(node.nativeElement.querySelector('igx-tree-node')).toBeNull();
    }
  });

  it('restores the active account if an unsaved edit or save blocks tree activation', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.account-choice'),
    ) as HTMLButtonElement[];
    const ada = buttons.find(button => button.textContent?.includes('Ada'))!;
    const sam = buttons.find(button => button.textContent?.includes('Sam'))!;
    ada.click();
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    const samHeader = sam
      .closest('igx-tree-node')!
      .querySelector('.igx-tree-node__content') as HTMLElement;
    const adaNode = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .find(item => item.componentInstance.data?.id === '1')!
      .componentInstance as IgxTreeNodeComponent<Account>;
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(editor.form.controls.firstName.value).toBe('Changed');
    expect(adaNode.active).toBe(true);
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    const response = new Subject<Account>();
    service.update.mockReturnValue(response);
    editor.save();
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(adaNode.active).toBe(true);
    response.next({ ...accounts[0], firstName: 'Changed' });
  });

  it('keeps the tree scroll position after a rejected save and blocked pointer selections', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.email.setValue('existing@example.com');
    editor.form.markAsDirty();
    service.update.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { message: 'Another account already uses this email and date of birth.' },
          }),
      ),
    );
    editor.save();
    fixture.detectChanges();
    expect(editor.error()).toContain('Another account');
    const panel = fixture.nativeElement.querySelector('.tree-scroll') as HTMLElement;
    panel.scrollTop = 137;
    const samNode = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account>)
      .find(node => node.data?.id === '2')!;
    const header = samNode.nativeElement.querySelector('.igx-tree-node__wrapper') as HTMLElement;
    const focus = vi.spyOn(header, 'focus').mockImplementation(() => {
      panel.scrollTop = 500;
    });
    const content = samNode.nativeElement.querySelector('.igx-tree-node__content') as HTMLElement;
    const button = content.querySelector('button') as HTMLButtonElement;
    const roleHeader = fixture.debugElement
      .queryAll(By.directive(IgxTreeNodeComponent))
      .map(item => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
      .find(node => !node.parentNode)!
      .nativeElement.querySelector('.igx-tree-node__wrapper') as HTMLElement;
    for (const target of [content, button, header, roleHeader]) {
      const pointer = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
      const mouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
      target.dispatchEvent(pointer);
      target.dispatchEvent(mouse);
      expect(mouse.defaultPrevented).toBe(true);
      button.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(pointer.defaultPrevented).toBe(true);
      expect(focus).not.toHaveBeenCalled();
      expect(panel.scrollTop).toBe(137);
      expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
      expect(editor.form.controls.email.value).toBe('existing@example.com');
      expect(editor.error()).toContain('Another account');
      expect(fixture.componentInstance.error()).toBe('');
      expect(fixture.nativeElement.querySelector('.accounts-panel > .error')).toBeNull();
    }
    editor.discardChanges();
    fixture.detectChanges();
    content.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
    fixture.detectChanges();
    expect(focus).toHaveBeenCalled();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
  });

  it('keeps labels inside populated and empty fields when focused', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount({ ...accounts[0], dob: '' });
    fixture.detectChanges();
    for (const selector of [
      'app-ignite-first-last input',
      'app-ignite-title-phone input[type="tel"]',
      'app-ignite-password input',
    ]) {
      const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
      const group = input.closest('igx-input-group')!;
      const label = input.labels?.[0];
      expect(label).toBeTruthy();
      expect(group.contains(label ?? null)).toBe(true);
      input.dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
      expect(group.classList.contains('igx-input-group--focused')).toBe(true);
      input.dispatchEvent(new FocusEvent('blur'));
    }
    const date = fixture.nativeElement.querySelector(
      'app-ignite-email-and-dob input[type="date"]',
    ) as HTMLInputElement;
    expect(date.labels?.[0]?.textContent?.trim()).toBe('DOB');
  });

  it('associates Ignite UI labels with phone, role and date controls', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const labels = fixture.debugElement.queryAll(By.directive(IgxLabelDirective));
    const phone = fixture.nativeElement.querySelector(
      'app-ignite-title-phone input[type="tel"]',
    ) as HTMLInputElement;
    expect(phone.labels?.[0]?.textContent?.trim()).toBe('Phone number');
    expect(phone.closest('igx-input-group')?.classList.contains('igx-input-group--required')).toBe(
      false,
    );
    expect(labels.some(item => item.nativeElement === phone.labels?.[0])).toBe(true);
    expect(fixture.nativeElement.querySelector('igx-select label')?.textContent?.trim()).toBe(
      'Role',
    );
  });

  it('hides role and spouse controls for child accounts without changing existing data', () => {
    const child = {
      ...accounts[0],
      id: 'child',
      parentAccountId: '1',
      spouseAccountId: '2',
      role: Role.Admin,
    };
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(child);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    expect(fixture.nativeElement.querySelector('.role-row')).toBeNull();
    expect(fixture.nativeElement.querySelector('#spouse-filter')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Changing a spouse');
    expect(editor.form.controls.role.value).toBe(Role.Admin);
    expect(editor.form.controls.spouseAccountId.value).toBe('2');
    editor.form.controls.firstName.setValue('Updated');
    service.update.mockReturnValue(of({ ...child, firstName: 'Updated' }));
    editor.save();
    expect(service.update).toHaveBeenCalledWith(
      'child',
      expect.objectContaining({ firstName: 'Updated', role: Role.Admin }),
    );
    expect(service.update.mock.calls[0][1]).not.toHaveProperty('spouseAccountId');
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.role-row')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#spouse-filter')).toBeTruthy();
  });

  it('displays the account role and updates it when a different role is selected', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const select = fixture.debugElement.query(By.directive(IgxSelectComponent))
      .componentInstance as IgxSelectComponent;
    const input = fixture.nativeElement.querySelector(
      'igx-select input[role="combobox"]',
    ) as HTMLInputElement;
    expect(input.value).toBe(Role.User);
    const admin = select.items.find(item => item.value === Role.Admin);
    expect(admin).toBeTruthy();
    select.selectItem(admin!);
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    expect(fixture.componentInstance.editor()!.form.controls.role.value).toBe(Role.Admin);
    expect(fixture.componentInstance.editor()!.form.dirty).toBe(true);
  });

  it('keeps the role label associated with the selector when focused', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const label = fixture.nativeElement.querySelector(
      '.role-select label[igxLabel]',
    ) as HTMLLabelElement;
    const input = fixture.nativeElement.querySelector(
      '.role-select input[role="combobox"]',
    ) as HTMLInputElement;
    expect(label.closest('igx-input-group')).toBe(input.closest('igx-input-group'));
    expect(input.getAttribute('aria-labelledby')).toBe(label.id);
    input.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(input.getAttribute('aria-labelledby')).toBe(label.id);
  });

  it('updates the displayed role when switching accounts and discarding a role change', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const tree = fixture.componentInstance;
    tree.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      'igx-select input[role="combobox"]',
    ) as HTMLInputElement;
    expect(input.value).toBe(Role.User);
    tree.selectAccount(accounts[1]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    const select = fixture.debugElement.query(By.directive(IgxSelectComponent))
      .componentInstance as IgxSelectComponent;
    select.selectItem(select.items.find(item => item.value === Role.User)!);
    fixture.detectChanges();
    expect(input.value).toBe(Role.User);
    tree.editor()!.discardChanges();
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    expect(tree.editor()!.form.dirty).toBe(false);
  });

  it('edits, discards and clears a spouse using only other top-level accounts', async () => {
    const child = { ...accounts[0], id: 'child', parentAccountId: '1' };
    service.getAll.mockReturnValue(of([accounts[0], accounts[1], child]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount({ ...accounts[0], spouseAccountId: '2' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    const select = fixture.debugElement.queryAll(By.directive(IgxSelectComponent))[1]
      .componentInstance as IgxSelectComponent;
    expect(select.items.map(item => item.value)).toEqual(['', '2']);
    expect(editor.form.controls.spouseAccountId.value).toBe('2');
    expect(select.value).toBe('2');
    expect(select.selectedItem?.value).toBe('2');
    select.selectItem(select.items.find(item => item.value === '')!);
    fixture.detectChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('');
    expect(editor.form.dirty).toBe(true);
    fixture.componentInstance.accounts.set([...fixture.componentInstance.accounts()]);
    fixture.detectChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('');
    expect(editor.form.dirty).toBe(true);
    editor.discardChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('2');
    select.selectItem(select.items.find(item => item.value === '')!);
    service.update.mockReturnValue(of({ ...accounts[0] }));
    editor.save();
    expect(service.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ spouseAccountId: null }),
    );
    expect(editor.form.controls.spouseAccountId.value).toBe('');
    expect(fixture.componentInstance.selectedAccount()?.spouseAccountId).toBeNull();
  });

  it('filters spouse choices by name or email without changing the selected spouse', async () => {
    const selected = { ...accounts[0], spouseAccountId: '2' };
    const candidate = {
      ...accounts[0],
      id: '3',
      firstName: 'Pat',
      lastName: 'Brown',
      email: 'pat@example.com',
    };
    service.getAll.mockReturnValue(of([selected, accounts[1], candidate]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(selected);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    const input = fixture.nativeElement.querySelector('#spouse-filter') as HTMLInputElement;
    expect(input.labels?.[0]?.textContent?.trim()).toBe('Spouse Filter');
    expect(input.placeholder).toBe('Search spouse options');
    const group = input.closest('[role="group"]');
    expect(group?.getAttribute('aria-label')).toBe('Spouse selection and filter');
    expect(group?.querySelector('[formControlName="spouseAccountId"]')).toBeTruthy();
    const select = fixture.debugElement.queryAll(By.directive(IgxSelectComponent))[1]
      .componentInstance as IgxSelectComponent;
    const filter = async (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await filter('  BROWN  ');
    expect(select.items.map(item => item.value)).toEqual(['', '2', '3']);
    expect(select.value).toBe('2');
    expect(editor.form.dirty).toBe(false);
    select.selectItem(select.items.find(item => item.value === '3')!);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('3');
    expect(select.items.map(item => item.value)).toEqual(['', '3']);
    await filter('sam@example.com');
    expect(select.items.map(item => item.value)).toEqual(['', '2', '3']);
    expect(select.value).toBe('3');
    await filter('no match');
    expect(select.items.map(item => item.value)).toEqual(['', '3']);
    select.selectItem(select.items.find(item => item.value === '')!);
    fixture.detectChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('');
    await filter('');
    expect(select.items.map(item => item.value)).toEqual(['', '2', '3']);
    editor.discardChanges();
    fixture.detectChanges();
    expect(editor.form.controls.spouseAccountId.value).toBe('2');
    await filter('brown');
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#spouse-filter') as HTMLInputElement).value).toBe(
      '',
    );
  });

  it('refreshes both sides after changing a spouse and protects the refresh', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const refreshed = new Subject<Account[]>();
    service.getAll.mockReturnValue(refreshed);
    service.update.mockReturnValue(of({ ...accounts[0], spouseAccountId: '2' }));
    component.editor()!.form.controls.spouseAccountId.setValue('2');
    component.editor()!.save();
    expect(component.panelBusy()).toBe(true);
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('1');
    refreshed.next([
      { ...accounts[0], spouseAccountId: '2' },
      { ...accounts[1], spouseAccountId: '1' },
    ]);
    fixture.detectChanges();
    expect(component.panelBusy()).toBe(false);
    component.selectAccount(component.accounts().find(account => account.id === '2')!);
    fixture.detectChanges();
    expect(component.editor()!.form.controls.spouseAccountId.value).toBe('1');
  });

  it('reports a failed refresh after a spouse is saved', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    service.getAll.mockReturnValue(throwError(() => new Error('network')));
    service.update.mockReturnValue(of({ ...accounts[0], spouseAccountId: '2' }));
    fixture.componentInstance.editor()!.form.controls.spouseAccountId.setValue('2');
    fixture.componentInstance.editor()!.save();
    expect(fixture.componentInstance.error()).toContain(
      'spouse relationships could not be refreshed',
    );
    expect(fixture.componentInstance.selectedAccount()?.spouseAccountId).toBe('2');
  });

  it('shows a reciprocal child spouse and preserves it when editing another field', async () => {
    const child = {
      ...accounts[0],
      id: 'child',
      parentAccountId: '2',
      firstName: 'Child',
      spouseAccountId: '1',
    };
    const root = { ...accounts[0], spouseAccountId: 'child' };
    service.getAll.mockReturnValue(of([root, accounts[1], child]));
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectAccount(root);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    const select = fixture.debugElement.queryAll(By.directive(IgxSelectComponent))[1]
      .componentInstance as IgxSelectComponent;
    expect(select.items.map(item => item.value)).toEqual(['', '2', 'child']);
    expect(editor.form.controls.spouseAccountId.value).toBe('child');
    editor.form.controls.firstName.setValue('Updated');
    service.update.mockReturnValue(of({ ...root, firstName: 'Updated' }));
    editor.save();
    expect(service.update.mock.calls[0][1]).not.toHaveProperty('spouseAccountId');
  });

  it('protects unsaved changes and saves using the existing date format', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    const titlePhone = fixture.debugElement.query(By.directive(IgniteTitlePhone))
      .componentInstance as IgniteTitlePhone;
    editor.form.controls.phoneNumber.setValue('');
    expect(titlePhone.form.phone().valid()).toBe(true);
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('1');
    expect(component.error()).toContain('Save or discard');
    service.update.mockReturnValue(of({ ...accounts[0], firstName: 'Changed' }));
    editor.save();
    expect(service.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ firstName: 'Changed', phoneNumber: '', dob: '12-02-1990' }),
    );
    expect(service.update.mock.calls[0][1]).not.toHaveProperty('password');
    expect(component.accounts().find(account => account.id === '1')?.firstName).toBe('Changed');
    expect(editor.form.dirty).toBe(false);
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('2');
  });

  it('rejects invalid input and preserves edits when saving fails', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    editor.form.controls.email.setValue('invalid');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.email.setValue('valid@example.com');
    editor.form.markAsDirty();
    service.update.mockReturnValue(throwError(() => new Error('failed')));
    editor.save();
    expect(editor.error()).toContain('Unable to save');
    expect(editor.form.controls.email.value).toBe('valid@example.com');
    expect(editor.form.dirty).toBe(true);
  });

  it('shows duplicate account validation errors and keeps the edits', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.email.setValue('existing@example.com');
    editor.form.markAsDirty();
    const message =
      'Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.';
    service.update.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { message },
          }),
      ),
    );

    editor.save();
    fixture.detectChanges();
    expect(editor.error()).toBe(message);
    expect(fixture.nativeElement.textContent).toContain(editor.error());
    expect(editor.form.controls.email.value).toBe('existing@example.com');
    expect(editor.form.enabled).toBe(true);
    expect(editor.form.dirty).toBe(true);
    expect(editor.saving()).toBe(false);
  });

  it('does not expose server error details when saving fails', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    service.update.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 500, error: { message: 'Sensitive details' } }),
      ),
    );

    editor.save();
    fixture.detectChanges();
    expect(editor.error()).toBe(
      'The server could not complete the request. Please try again later.',
    );
    expect(
      fixture.nativeElement.querySelector('app-ignite-account-edit [role="alert"]').textContent,
    ).not.toContain('Sensitive details');
    expect(editor.form.controls.firstName.value).toBe('Changed');
    expect(editor.form.dirty).toBe(true);
    expect(editor.form.enabled).toBe(true);
  });

  it('validates and saves optional password changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.password.setValue('short');
    editor.form.controls.confirmPassword.setValue('short');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.password.setValue('longenough');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.confirmPassword.setValue('longenough');
    editor.save();
    expect(service.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ password: 'longenough', confirmPassword: 'longenough' }),
    );
    expect(editor.form.controls.password.value).toBe('');
  });

  it('identifies password fields as new passwords and protects intentional edits', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    await fixture.whenStable();
    const inputs = Array.from(
      fixture.nativeElement.querySelectorAll('app-ignite-password input[type="password"]'),
    ) as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(inputs.every(input => input.autocomplete === 'new-password')).toBe(true);
    expect(fixture.componentInstance.editor()!.form.pristine).toBe(true);
    inputs[0].value = 'new-password';
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.editor()!.form.dirty).toBe(true);
    fixture.componentInstance.selectAccount(accounts[0]);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.componentInstance.error()).toContain('Save or discard');
  });
});
