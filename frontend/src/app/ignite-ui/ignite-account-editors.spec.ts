/// <reference types="node" />

import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import * as signalR from '@microsoft/signalr';
import { IgxDatePickerComponent, IgxGridComponent, IgxInputGroupComponent, IgxPaginatorComponent, IgxSelectComponent, IgxTimePickerComponent, SortingDirection } from 'igniteui-angular';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { of } from 'rxjs';
import { Account, Role } from '../entities';
import { AccountService, AlertService } from '../services';
import { IgniteFunctionComponent } from './ignite-function-component/ignite-function.component';
import { IgniteScheduleAllocatorComponent } from './ignite-schedule-allocator-component/ignite-schedule-allocator.component';

const sharedStyles = readFileSync(resolve('src/styles.css'), 'utf8');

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
    TestBed.configureTestingModule({ providers: [provideAnimations(), provideRouter([{ path: 'accounts', loadChildren: () => import('../accounts.management/navigation.routes').then((m) => m.routes) }]), { provide: AccountService, useValue: service }, { provide: AlertService, useValue: { clear: vi.fn(), error: vi.fn() } }] });
  });

  it('applies shared centered, rounded action-button rules to Functions buttons', async () => {
    const fixture = TestBed.createComponent(IgniteFunctionComponent);
    fixture.componentRef.setInput('accountId', 'account-2');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .filter((button) => ['Add/Update', 'Delete'].includes(button.textContent?.trim() ?? ''));
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Add/Update', 'Delete']);
    const style = document.createElement('style');
    style.textContent = sharedStyles;
    document.head.appendChild(style);
    document.body.appendChild(fixture.nativeElement);
    try {
      const rules = Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => 'selectorText' in rule && 'style' in rule);
      for (const button of buttons) {
        const matchingRules = rules.filter((rule) => button.matches(rule.selectorText));
        expect(matchingRules.some((rule) => rule.style.alignItems === 'center' && rule.style.justifyContent === 'center')).toBe(true);
        expect(matchingRules.some((rule) => rule.style.borderRadius === 'var(--app-button-radius)' && rule.style.paddingBlock === '0px' && rule.style.lineHeight === 'normal')).toBe(true);
      }
    } finally {
      fixture.nativeElement.remove();
      style.remove();
    }
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('loads the selected account for functions and submits its task', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', IgniteFunctionComponent);
    expect(service.getById).toHaveBeenCalledWith('account-2');
    expect(component.account()?.firstName).toBe('Ada');
    const form = harness.fixture.debugElement.query(By.css('.function-fields'));
    expect(form.query(By.directive(IgxSelectComponent)).componentInstance.type).toBe('border');
    expect(form.query(By.css('igx-input-group:has(input[type="time"])')).injector.get(IgxInputGroupComponent).type).toBe('border');
    expect(form.nativeElement.querySelector('button[type="submit"]')?.previousElementSibling?.querySelector('input[type="time"]')).toBeTruthy();
    expect(Array.from(harness.routeNativeElement?.querySelectorAll('button, a') ?? [], (item) => item.textContent?.trim())).not.toContain('Back');
    component.form.patchValue({ function: 'Greeter', preferredTime: '14:45' });
    component.onAddTask();
    expect(service.testAddFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Greeter', preferredTime: '14:45' }));
    expect(service.addFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ preferredTime: '14:45' }));
    expect(service.addFunction.mock.calls[0][1]).not.toHaveProperty('functionId');
  });

  it('paginates assigned functions and submits a group task in the embedded editor', async () => {
    const tasks = Array.from({ length: 11 }, (_, index) => ({ ...task, functionId: index + 1, userFunction: `Task ${index + 1}` }));
    service.getById.mockReturnValue(of({ ...account, userFunctions: tasks }));
    service.getAllAgentTaskConfigs.mockReturnValue(of([{ agentTaskStr: 'Group task', isGroup: true }]));
    const fixture = TestBed.createComponent(IgniteFunctionComponent);
    fixture.componentRef.setInput('accountId', 'account-2');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent)).componentInstance as IgxPaginatorComponent;
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    expect(grid.allowFiltering).toBe(true);
    expect(paginator.perPage).toBe(5);
    expect(paginator.totalRecords).toBe(11);
    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    expect(fixture.nativeElement.querySelector('#function-group')).toBeTruthy();
    fixture.componentInstance.form.patchValue({ preferredTime: '14:45', groupTask: 'A' });
    fixture.componentInstance.onAddTask();
    expect(service.addFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Group task', group: 'A', isGroup: true }));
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
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', IgniteFunctionComponent);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const grid = harness.fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    expect(grid.primaryKey).toBe('functionId');
    expect(grid.rowHeight).toBe(40);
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
    const component = await harness.navigateByUrl('/accounts/tree/account-2/functions', IgniteFunctionComponent);
    component.form.patchValue({ function: 'Choir', groupTask: 'A', preferredTime: '10:00' });
    harness.detectChanges();
    const addButton = harness.routeNativeElement!.querySelector('.function-fields > button[type="submit"]')!;
    expect(addButton.previousElementSibling?.querySelector('#function-group')).toBeTruthy();
    component.onAddTask();
    expect(service.addFunction).not.toHaveBeenCalled();
    expect(component.affectedAccounts()[0].id).toBe('other');
    component.confirmUpdate();
    expect(service.addFunction).toHaveBeenCalledWith('account-2', expect.objectContaining({ group: 'A', isGroup: true }));
  });

  it('loads the selected account for schedules and cleans up its live connection', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/schedules', IgniteScheduleAllocatorComponent);
    expect(service.getById).toHaveBeenCalledWith('account-2');
    expect(component.account()?.firstName).toBe('Ada');
    expect(Array.from(harness.routeNativeElement?.querySelectorAll('button, a') ?? [], (item) => item.textContent?.trim())).not.toContain('Back');
    const top = harness.routeNativeElement!.querySelector('.schedule-top')!;
    expect(top.querySelector('.schedule-intro #schedules-heading')?.textContent?.trim()).toBe('Schedules');
    expect(top.querySelector('.schedule-intro .schedule-heading')?.textContent).toContain('Ada');
    expect(top.querySelector(':scope > .schedule-form')).toBeTruthy();
    const entry = harness.routeNativeElement!.querySelector('.schedule-entry')!;
    expect(entry.querySelector('.schedule-entry-fields app-ignite-schedule-date-time')).toBeTruthy();
    expect(entry.querySelector('.schedule-entry-fields igx-select')).toBeTruthy();
    const addButton = entry.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(addButton.textContent?.trim()).toBe('Add');
    expect(addButton.parentElement).toBe(entry);
    component.form.patchValue({ scheduledDate: new Date(2026, 0, 2, 10, 30), function: 'Greeter' });
    component.onAddSchedule();
    expect(service.addSchedule).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Greeter', accountId: 'account-2' }));
    harness.fixture.destroy();
    expect(connection.stop).toHaveBeenCalled();
  });

  it('uses outlined date, time, task and group controls in schedules', async () => {
    service.getAllAgentTaskConfigs.mockReturnValue(of([{ agentTaskStr: 'Choir', isGroup: true }]));
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/schedules', IgniteScheduleAllocatorComponent);
    component.form.patchValue({ function: 'Choir' });
    harness.detectChanges();
    expect(harness.fixture.debugElement.query(By.directive(IgxDatePickerComponent)).componentInstance.type).toBe('border');
    expect(harness.fixture.debugElement.query(By.directive(IgxTimePickerComponent)).componentInstance.type).toBe('border');
    const form = harness.fixture.debugElement.query(By.css('.schedule-form'));
    const selects = form.queryAll(By.directive(IgxSelectComponent));
    expect(selects).toHaveLength(2);
    expect(selects.every((select) => select.componentInstance.type === 'border')).toBe(true);
  });

  it('paginates assigned schedules and submits a group schedule in the embedded editor', async () => {
    const schedules = Array.from({ length: 11 }, (_, index) => ({ date: `${String(index + 1).padStart(2, '0')}-09-2026 10:30`, userFunction: 'Choir', scheduleGroup: 'A' } as import('../entities/schedule').Schedule));
    service.getById.mockReturnValue(of({ ...account, userFunctions: [{ ...task, userFunction: 'Choir', group: 'A', isGroup: true }], schedules }));
    service.getAllAgentTaskConfigs.mockReturnValue(of([{ agentTaskStr: 'Choir', isGroup: true }]));
    const fixture = TestBed.createComponent(IgniteScheduleAllocatorComponent);
    fixture.componentRef.setInput('accountId', 'account-2');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent)).componentInstance as IgxPaginatorComponent;
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    expect(grid.allowFiltering).toBe(true);
    expect(paginator.perPage).toBe(5);
    expect(paginator.totalRecords).toBe(11);
    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    expect(fixture.debugElement.query(By.css('.schedule-form')).queryAll(By.directive(IgxSelectComponent))).toHaveLength(2);
    fixture.componentInstance.form.patchValue({ scheduledDate: new Date(2027, 0, 2, 10, 30) });
    fixture.componentInstance.onAddSchedule();
    expect(service.addSchedule).toHaveBeenCalledWith('account-2', expect.objectContaining({ userFunction: 'Choir', scheduleGroup: 'A' }));
  });

  it('uses the shared compact grid theme for assigned schedules', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/accounts/tree/account-2/schedules', IgniteScheduleAllocatorComponent);
    const grid = harness.routeNativeElement!.querySelector('section[aria-labelledby="schedules-list-heading"] igx-grid')!;
    const style = document.createElement('style');
    style.textContent = sharedStyles;
    document.head.appendChild(style);
    document.body.appendChild(harness.fixture.nativeElement);
    try {
      const rules = Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => 'selectorText' in rule && 'style' in rule);
      const theme = rules.find((rule) => rule.style.getPropertyValue('--igx-grid-header-background') === '#eef1f5');
      expect(theme).toBeDefined();
      expect(grid.matches(theme!.selectorText)).toBe(true);
      expect(harness.fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance.rowHeight).toBe(40);
      expect(theme!.style.getPropertyValue('--igx-grid-row-odd-background')).toBe('#fff');
      expect(theme!.style.getPropertyValue('--igx-grid-row-selected-background')).toBe('#dbeafe');
      expect(theme!.style.getPropertyValue('--igx-grid-row-border-width')).toBe('1px');
      expect(theme!.style.getPropertyValue('--igx-grid-body-column-border-color-odd')).toBe('#cbd3dd');
      const functionsPanel = document.createElement('section');
      functionsPanel.className = 'slot-panel';
      functionsPanel.setAttribute('aria-labelledby', 'functions-list-heading');
      functionsPanel.innerHTML = '<igx-grid></igx-grid>';
      document.body.appendChild(functionsPanel);
      expect(functionsPanel.querySelector('igx-grid')!.matches(theme!.selectorText)).toBe(true);
      functionsPanel.remove();
    } finally {
      harness.fixture.nativeElement.remove();
      style.remove();
    }
  });

  it('sorts schedule dates chronologically and rejects duplicates', async () => {
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/accounts/tree/account-2/schedules', IgniteScheduleAllocatorComponent);
    const first = { date: '02-01-2026 10:30', userFunction: 'Greeter', scheduleGroup: '' } as import('../entities/schedule').Schedule;
    const second = { date: '01-12-2026 10:30', userFunction: 'Greeter', scheduleGroup: '' } as import('../entities/schedule').Schedule;
    expect(component.dateSorting.sort([second, first], 'date', SortingDirection.Asc)).toEqual([first, second]);
    expect(component.dateSorting.sort([first, second], 'date', SortingDirection.Desc)).toEqual([second, first]);
    component.schedules.set([first]);
    component.form.patchValue({ scheduledDate: new Date(2026, 0, 2, 10, 30), function: 'Greeter' });
    component.onAddSchedule();
    expect(service.addSchedule).not.toHaveBeenCalled();
    expect(component.error()).toContain('already exists');
  });
});
