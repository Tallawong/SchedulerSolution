import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import * as signalR from '@microsoft/signalr';
import { IgxGridComponent, SortingDirection } from 'igniteui-angular';
import { of } from 'rxjs';
import { Account, Role } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { FunctionComponent } from './function.component';
import { ScheduleAllocatorComponent } from './schedule.allocator.component';

describe('Account Ignite editors', () => {
  const task = { functionId: 1, userFunction: 'Greeter', preferredTime: '08:30', group: '', isGroup: false, highlighted: false, isDeleting: false };
  const account = { ...new Account(), id: 'account-2', firstName: 'Ada', role: Role.User, userFunctions: [task], schedules: [] };
  let service: { getById: ReturnType<typeof vi.fn>; getAllAgentTaskConfigs: ReturnType<typeof vi.fn>; isAdmin: ReturnType<typeof vi.fn>; testAddFunction: ReturnType<typeof vi.fn>; addFunction: ReturnType<typeof vi.fn>; addSchedule: ReturnType<typeof vi.fn>; deleteSchedule: ReturnType<typeof vi.fn> };
  const connection = { on: vi.fn(), start: vi.fn(() => Promise.resolve()), stop: vi.fn(() => Promise.resolve()) };

  beforeEach(() => {
    Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    service = { getById: vi.fn(() => of(account)), getAllAgentTaskConfigs: vi.fn(() => of([{ agentTaskStr: 'Greeter', isGroup: false }])), isAdmin: vi.fn(() => true), testAddFunction: vi.fn(() => of([])), addFunction: vi.fn(() => of(account)), addSchedule: vi.fn(() => of(account)), deleteSchedule: vi.fn(() => of(account)) };
    vi.spyOn(signalR.HubConnectionBuilder.prototype, 'build').mockReturnValue(connection as unknown as signalR.HubConnection);
    TestBed.configureTestingModule({ providers: [provideAnimations(), provideRouter([{ path: 'accounts', loadChildren: () => import('../../admin/accounts/accounts.module').then((m) => m.AccountsModule) }]), { provide: AccountService, useValue: service }, { provide: AlertService, useValue: { clear: vi.fn(), error: vi.fn() } }] });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('loads the selected account for functions and submits its task', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', FunctionComponent);
    expect(service.getById).toHaveBeenCalledWith('account-2');
    expect(component.account()?.firstName).toBe('Ada');
    expect(Array.from(harness.routeNativeElement?.querySelectorAll('button, a') ?? [], (item) => item.textContent?.trim())).not.toContain('Back');
    component.form.patchValue({ function: 'Greeter', preferredTime: '14:45' });
    component.onAddTask();
    expect(service.testAddFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Greeter', preferredTime: '14:45' }));
    expect(service.addFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ preferredTime: '14:45' }));
    expect(service.addFunction.mock.calls[0][1]).not.toHaveProperty('functionId');
  });

  it('selects only the chosen assigned function and loads its values', async () => {
    const tasks = [
      task,
      { ...task, functionId: 2, userFunction: 'Reader', preferredTime: '09:45' },
      { ...task, functionId: 3, userFunction: 'Choir', preferredTime: '10:15', group: 'A', isGroup: true },
    ];
    service.getById.mockReturnValue(of({ ...account, userFunctions: tasks }));
    service.getAllAgentTaskConfigs.mockReturnValue(of(tasks.map((item) => ({ agentTaskStr: item.userFunction, isGroup: item.isGroup }))));
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', FunctionComponent);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const grid = harness.fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    expect(grid.primaryKey).toBe('functionId');
    const cells = Array.from(harness.routeNativeElement!.querySelectorAll('igx-grid .igx-grid__td')) as HTMLElement[];
    cells.find((cell) => cell.textContent?.trim() === 'Reader')!.click();
    harness.detectChanges();
    expect(grid.selectedRows).toEqual([2]);
    expect(component.form.getRawValue()).toEqual({ function: 'Reader', preferredTime: '09:45', groupTask: '' });
    cells.find((cell) => cell.textContent?.trim() === 'Choir')!.click();
    harness.detectChanges();
    expect(grid.selectedRows).toEqual([3]);
    expect(component.form.getRawValue()).toEqual({ function: 'Choir', preferredTime: '10:15', groupTask: 'A' });
  });

  it('requires confirmation before updating group members', async () => {
    service.getAllAgentTaskConfigs.mockReturnValue(of([{ agentTaskStr: 'Choir', isGroup: true }]));
    service.testAddFunction.mockReturnValue(of([{ ...account, id: 'other' }]));
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', FunctionComponent);
    component.form.patchValue({ function: 'Choir', groupTask: 'A', preferredTime: '10:00' });
    component.onAddTask();
    expect(service.addFunction).not.toHaveBeenCalled();
    expect(component.affectedAccounts()[0].id).toBe('other');
    component.confirmUpdate();
    expect(service.addFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ group: 'A', isGroup: true }));
  });

  it('loads the selected account for schedules and cleans up its live connection', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/schedules', ScheduleAllocatorComponent);
    expect(service.getById).toHaveBeenCalledWith('account-2');
    expect(component.account()?.firstName).toBe('Ada');
    expect(Array.from(harness.routeNativeElement?.querySelectorAll('button, a') ?? [], (item) => item.textContent?.trim())).not.toContain('Back');
    component.form.patchValue({ scheduledDate: new Date(2026, 0, 2, 10, 30), function: 'Greeter' });
    component.onAddSchedule();
    expect(service.addSchedule).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Greeter', accountId: 'account-2' }));
    harness.fixture.destroy();
    expect(connection.stop).toHaveBeenCalled();
  });

  it('sorts schedule dates chronologically and rejects duplicates', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/schedules', ScheduleAllocatorComponent);
    const first = { date: '02-01-2026 10:30', userFunction: 'Greeter', scheduleGroup: '' } as import('../../entities/schedule').Schedule;
    const second = { date: '01-12-2026 10:30', userFunction: 'Greeter', scheduleGroup: '' } as import('../../entities/schedule').Schedule;
    expect(component.dateSorting.sort([second, first], 'date', SortingDirection.Asc)).toEqual([first, second]);
    expect(component.dateSorting.sort([first, second], 'date', SortingDirection.Desc)).toEqual([second, first]);
    component.schedules.set([first]);
    component.form.patchValue({ scheduledDate: new Date(2026, 0, 2, 10, 30), function: 'Greeter' });
    component.onAddSchedule();
    expect(service.addSchedule).not.toHaveBeenCalled();
    expect(component.error()).toContain('already exists');
  });
});
