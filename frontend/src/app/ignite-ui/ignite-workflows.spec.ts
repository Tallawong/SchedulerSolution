/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HttpErrorResponse, HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import {
  IgxGridComponent,
  IgxPaginatorComponent,
  IgxSelectComponent,
  SortingDirection,
} from 'igniteui-angular';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import {
  IgniteAcceptTermsComponent,
  IgniteEmailAndDobComponent,
  IgniteFirstLastComponent,
  IgniteHonorificsComponent,
  IgniteMobileNumberComponent,
  IgnitePasswordComponent,
} from '../core/ignite-controls';
import { IgniteScheduleDateTimeComponent } from '../core/ignite-controls/schedule-date-time/ignite-schedule-date-time.component';
import { Role } from '../entities';
import { AccountService, AlertService } from '../services';
import { IgniteCreateAccountComponent } from './ignite-create-account-component/ignite-create-account.component';
import { IgniteImportComponent } from './ignite-import-component/ignite-import.component';
import { IgniteTasksComponent } from './ignite-tasks-component/ignite-tasks.component';
import { IgniteTimeSlotsComponent } from './ignite-time-slots-component/ignite-time-slots.component';
import { TIME_SLOT_WORKBOOK_EXPORTER } from './ignite-time-slots-component/time-slot-export';
const createTimeSlotWorkbook = vi.fn();

describe('Ignite workflows', () => {
  const task = { agentTaskStr: 'Reader', isGroup: false, highlighted: false, isDeleting: false };
  const slot = {
    date: '17-09-2026 14:35',
    tasks: 'Reader Reader',
    highlighted: false,
    isDeleting: false,
  };
  const hasBack = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('a, button')).some(
      control => control.textContent?.trim() === 'Back',
    );
  let service: {
    getAllAgentTaskConfigs: ReturnType<typeof vi.fn>;
    updateAgentTaskConfig: ReturnType<typeof vi.fn>;
    deleteAgentTaskConfig: ReturnType<typeof vi.fn>;
    getTimeSlotsTasks: ReturnType<typeof vi.fn>;
    setTimeSlotsTasks: ReturnType<typeof vi.fn>;
    generateWeekendTimeSlots: ReturnType<typeof vi.fn>;
    deleteTimeSlotsTasks: ReturnType<typeof vi.fn>;
    deleteAllTimeSlots: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    getAll: ReturnType<typeof vi.fn>;
    uploadAccountsFile: ReturnType<typeof vi.fn>;
    uploadTimeSlotsFile: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    createTimeSlotWorkbook.mockReset().mockResolvedValue(new ArrayBuffer(8));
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
    service = {
      getAllAgentTaskConfigs: vi.fn(() => of([task])),
      updateAgentTaskConfig: vi.fn(() => of([task])),
      deleteAgentTaskConfig: vi.fn(() => of(null)),
      getTimeSlotsTasks: vi.fn(() => of([slot])),
      setTimeSlotsTasks: vi.fn(() => of([slot])),
      generateWeekendTimeSlots: vi.fn(() => of([slot])),
      deleteTimeSlotsTasks: vi.fn(() => of(null)),
      deleteAllTimeSlots: vi.fn(() => of(undefined)),
      create: vi.fn(() => of({})),
      getAll: vi.fn(() => of([])),
      uploadAccountsFile: vi.fn(() => of(new HttpResponse({ status: 200 }))),
      uploadTimeSlotsFile: vi.fn(() => of(new HttpResponse({ status: 200 }))),
    };
    TestBed.configureTestingModule({
      providers: [
        provideAnimations(),
        provideRouter([]),
        { provide: AccountService, useValue: service },
        { provide: AlertService, useValue: { clear: vi.fn(), info: vi.fn() } },
        { provide: TIME_SLOT_WORKBOOK_EXPORTER, useValue: createTimeSlotWorkbook },
      ],
    });

    afterEach(() => vi.unstubAllGlobals());
  });

  it('loads, saves and deletes agent tasks', () => {
    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.tasks()).toEqual([task]);
    component.select(task);
    component.save();
    expect(service.updateAgentTaskConfig).toHaveBeenCalledWith(
      'Reader',
      expect.objectContaining({ isGroup: false }),
    );
    component.pendingDelete.set(task);
    component.delete();
    expect(service.deleteAgentTaskConfig).toHaveBeenCalledWith('Reader');
    expect(component.tasks()).toEqual([]);
  });

  it('paginates tasks within the responsive editor layout', async () => {
    const tasks = Array.from({ length: 11 }, (_, index) => ({
      ...task,
      agentTaskStr: `Task ${index + 1}`,
    }));
    service.getAllAgentTaskConfigs.mockReturnValueOnce(of(tasks));
    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const workspace = fixture.nativeElement.querySelector('.task-workspace') as HTMLElement;
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent))
      .componentInstance as IgxPaginatorComponent;
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    expect(workspace.querySelectorAll(':scope > .task-panel')).toHaveLength(2);
    expect(styles).toMatch(
      /\.task-workspace\s*\{[^}]*grid-template-columns:\s*minmax\(0, 2fr\) minmax\(0, 3fr\)/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 900px\)\s*\{\s*\.task-workspace\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/,
    );
    expect(paginator.perPage).toBe(5);
    expect(paginator.totalRecords).toBe(11);
    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    expect(fixture.componentInstance.tasks()).toEqual(tasks);
  });

  it('places Excel actions together and prevents navigation during export', async () => {
    let complete!: (value: ArrayBuffer) => void;
    const generate = createTimeSlotWorkbook;
    generate.mockReturnValue(new Promise(resolve => (complete = resolve)));
    const createUrl = vi.fn(() => 'blob:slots');
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createUrl;
        static override revokeObjectURL = vi.fn();
      },
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll(
      '.time-slot-excel-actions button',
    ) as NodeListOf<HTMLButtonElement>;
    expect(Array.from(buttons, button => button.textContent?.trim())).toEqual([
      'Export to Excel',
      'Import from Excel',
    ]);
    buttons[1].click();
    expect(navigate).toHaveBeenCalledWith(['/accounts/tree', 'import-time-slots']);
    navigate.mockClear();
    buttons[0].click();
    fixture.detectChanges();
    expect(generate).toHaveBeenCalledWith([slot]);
    expect(Array.from(buttons, button => button.disabled)).toEqual([true, true]);
    buttons[1].click();
    expect(navigate).not.toHaveBeenCalled();
    complete(new ArrayBuffer(8));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(click).toHaveBeenCalledOnce();
    expect(createUrl).toHaveBeenCalledOnce();
    expect(Array.from(buttons, button => button.disabled)).toEqual([false, false]);
    fixture.componentInstance.slots.set([]);
    fixture.detectChanges();
    expect(buttons[0].disabled).toBe(true);
    generate.mockRestore();
    click.mockRestore();
    navigate.mockRestore();
  });

  it('reports Excel generation errors and restores its actions', async () => {
    const generate = createTimeSlotWorkbook.mockRejectedValue(new Error('failed'));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('.time-slot-excel-actions button') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Unable to export time slots',
    );
    expect(fixture.componentInstance.busy()).toBe(false);
    generate.mockRestore();
  });

  it('saves missing weekend slots on request and updates the list after success', () => {
    const response = new Subject<(typeof slot)[]>();
    service.generateWeekendTimeSlots.mockReturnValue(response);
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const button = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find(item => item.textContent?.trim() === 'Generate weekend slots')!;
    expect(service.generateWeekendTimeSlots).not.toHaveBeenCalled();
    expect(fixture.componentInstance.generationYear.value).toBe(new Date().getFullYear());
    fixture.componentInstance.generationYear.setValue(2028);
    fixture.detectChanges();
    button.click();
    fixture.detectChanges();
    expect(service.generateWeekendTimeSlots).toHaveBeenCalledWith(2028);
    expect(button.disabled).toBe(true);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('#weekend-year') as HTMLInputElement).readOnly,
    ).toBe(true);
    expect(fixture.componentInstance.slots()).toEqual([slot]);
    const weekend = { ...slot, date: '01-01-2028 06:00', tasks: '' };
    response.next([slot, weekend]);
    response.complete();
    fixture.detectChanges();
    expect(fixture.componentInstance.slots()).toEqual([slot, weekend]);
    expect(fixture.nativeElement.textContent).toContain('Existing slots were preserved.');
    expect(button.disabled).toBe(false);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
  });

  it.each([null, 0, 10000, 2026.5])('rejects invalid weekend generation year %s', year => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    fixture.componentInstance.generationYear.setValue(year);
    fixture.detectChanges();
    const button = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find(item => item.textContent?.trim() === 'Generate weekend slots')!;
    expect(button.disabled).toBe(true);
    fixture.componentInstance.generateWeekends();
    fixture.detectChanges();
    expect(service.generateWeekendTimeSlots).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
      'whole year',
    );
  });

  it('reports an uncertain generation failure without discarding the displayed slots', () => {
    service.generateWeekendTimeSlots.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    fixture.componentInstance.generateWeekends();
    fixture.detectChanges();
    expect(fixture.componentInstance.slots()).toEqual([slot]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Reload the page',
    );
    expect(fixture.componentInstance.busy()).toBe(false);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
  });

  it('confirms all-pages deletion, supports cancel, and clears selection and counts only on success', async () => {
    const response = new Subject<void>();
    service.deleteAllTimeSlots.mockReturnValue(response);
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    grid.selectRows([slot.date]);
    component.select(slot);
    fixture.detectChanges();
    expect(grid.selectedRows).toContain(slot.date);
    expect(component.counts.controls['Reader'].value).toBe(2);
    const button = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find(item => item.textContent?.trim() === 'Delete All Time Slots')!;
    button.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('across every page and year');
    expect(fixture.nativeElement.textContent).toContain('assigned tasks');
    component.cancelDelete();
    component.delete();
    expect(service.deleteAllTimeSlots).not.toHaveBeenCalled();
    expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
    component.confirmDeleteAll();
    component.delete();
    fixture.detectChanges();
    expect(service.deleteAllTimeSlots).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(true);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(true);
    expect(component.slots()).toEqual([slot]);
    expect(component.counts.controls['Reader'].value).toBe(2);
    response.next();
    response.complete();
    fixture.detectChanges();
    expect(component.slots()).toEqual([]);
    expect(component.counts.controls['Reader'].value).toBe(0);
    expect(grid.selectedRows).toEqual([]);
    expect(button.disabled).toBe(true);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
    component.confirmDeleteAll();
    component.delete();
    expect(service.deleteAllTimeSlots).toHaveBeenCalledOnce();
  });

  it('preserves displayed slots and task counts when bulk deletion fails', () => {
    service.deleteAllTimeSlots.mockReturnValue(throwError(() => new Error('failed')));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.select(slot);
    component.confirmDeleteAll();
    component.delete();
    fixture.detectChanges();
    expect(component.slots()).toEqual([slot]);
    expect(component.counts.controls['Reader'].value).toBe(2);
    expect(component.busy()).toBe(false);
    expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Reload the page',
    );
  });

  it.each(['generate', 'delete'])(
    'restores the wait cursor when the component is destroyed during %s',
    operation => {
      service.generateWeekendTimeSlots.mockReturnValue(NEVER);
      service.deleteAllTimeSlots.mockReturnValue(NEVER);
      const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
      fixture.detectChanges();
      if (operation === 'generate') {
        fixture.componentInstance.generateWeekends();
      } else {
        fixture.componentInstance.confirmDeleteAll();
        fixture.componentInstance.delete();
      }
      expect(document.body.classList.contains('time-slots-waiting')).toBe(true);
      fixture.destroy();
      expect(document.body.classList.contains('time-slots-waiting')).toBe(false);
    },
  );

  it('paginates time slots while preserving task counts', async () => {
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 365);
    TestBed.overrideComponent(IgniteScheduleDateTimeComponent, { set: { template: '' } });
    const tasks = [
      'Reader',
      'Greeter',
      'Choir',
      'Cleaner',
      'Music',
      'Hospitality',
      'Steward',
      'Welcome',
    ].map(agentTaskStr => ({ ...task, agentTaskStr }));
    const slots = Array.from({ length: 11 }, (_, index) => ({
      ...slot,
      date: `${String(index + 1).padStart(2, '0')}-09-2026 10:30`,
      tasks: 'Reader Choir',
    }));
    service.getAllAgentTaskConfigs.mockReturnValueOnce(of(tasks));
    service.getTimeSlotsTasks.mockReturnValueOnce(of(slots));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent))
      .componentInstance as IgxPaginatorComponent;
    expect(
      fixture.nativeElement.querySelectorAll('.slot-fields input[type="number"]'),
    ).toHaveLength(8);
    expect(paginator.perPage).toBe(5);
    expect(paginator.totalRecords).toBe(11);
    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    fixture.componentInstance.select(slots[5]);
    expect(fixture.componentInstance.counts.controls['Reader'].value).toBe(1);
    expect(fixture.componentInstance.counts.controls['Choir'].value).toBe(1);
    fixture.componentInstance.save();
    expect(service.setTimeSlotsTasks).toHaveBeenCalledWith(
      expect.objectContaining({ date: slots[5].date, tasks: 'Reader Choir' }),
    );
  });

  it('shows Add/Update without Back, including while loading', () => {
    service.getAllAgentTaskConfigs.mockReturnValueOnce(NEVER);
    const loadingFixture = TestBed.createComponent(IgniteTasksComponent);
    loadingFixture.detectChanges();
    expect(hasBack(loadingFixture.nativeElement)).toBe(false);
    loadingFixture.destroy();

    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    const actions = fixture.nativeElement.querySelector('.task-actions') as HTMLElement;
    expect(actions.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Add/Update');
    expect(hasBack(fixture.nativeElement)).toBe(false);
  });

  it('resizes Time Slots pagination to fit the viewport and retains all records', async () => {
    const slots = Array.from({ length: 11 }, (_, index) => ({
      ...slot,
      date: `${String(index + 1).padStart(2, '0')}-09-2026 14:35`,
    }));
    service.getTimeSlotsTasks.mockReturnValueOnce(of(slots));
    vi.stubGlobal('innerWidth', 1440);
    vi.stubGlobal('innerHeight', 900);
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const grid = fixture.nativeElement.querySelector('igx-grid') as HTMLElement;
    const page = fixture.nativeElement.querySelector('.time-slot-page') as HTMLElement;
    const panel = grid.parentElement!;
    const host = page.parentElement!;
    vi.stubGlobal('scrollY', 0);
    for (const element of [panel, page, host]) {
      element.style.paddingBottom = '0px';
      element.style.borderBottomWidth = '0px';
      element.style.marginBottom = '0px';
    }
    vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue({ top: 580 } as DOMRect);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent))
      .componentInstance as IgxPaginatorComponent;
    expect(paginator.perPage).toBe(4);
    expect(fixture.componentInstance.rowHeight).toBe(40);
    expect(fixture.componentInstance.gridHeight()).toBe('314px');
    expect(paginator.totalRecords).toBe(11);
    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    vi.stubGlobal('innerHeight', 700);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(paginator.perPage).toBe(1);
    expect(paginator.totalRecords).toBe(11);
    vi.stubGlobal('innerHeight', 1200);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(paginator.perPage).toBe(10);
    expect(fixture.componentInstance.gridHeight()).toBe('620px');
    vi.stubGlobal('innerWidth', 800);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(paginator.perPage).toBe(10);
    vi.stubGlobal('innerHeight', 700);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(paginator.perPage).toBe(5);
    expect(fixture.componentInstance.slots()).toEqual(slots);
    fixture.destroy();
  }, 15000);

  it('uses the same top spacing for Time Slots and Define Tasks', () => {
    const timeSlots = TestBed.createComponent(IgniteTimeSlotsComponent);
    const tasks = TestBed.createComponent(IgniteTasksComponent);
    timeSlots.detectChanges();
    tasks.detectChanges();
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    expect(timeSlots.nativeElement.classList.contains('time-slots')).toBe(true);
    expect(styles).toMatch(/:host\s*\{[^}]*margin:\s*16px/);
    expect(styles).toMatch(/\.admin-page\s*\{[^}]*padding:\s*24px/);
    expect(styles).not.toMatch(/:host\(\.time-slots\)\s*\{[^}]*margin(?:-top)?:/);
    expect(styles).not.toMatch(/\.admin-page\.slot-page\s*\{[^}]*padding(?:-top)?:/);
  });

  it('uses the shared heading sizes for Time Slots and Agent Tasks', () => {
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    expect(styles).toMatch(
      /\.schedule-heading,\s*\.function-heading,\s*\.task-heading\s*\{[^}]*font-size:\s*35px/,
    );
    expect(styles).not.toMatch(
      /\.time-slot-page\s+\.slot-page-heading\s*>\s*h1\s*\{[^}]*font-size:/,
    );
    expect(styles).not.toMatch(/\.time-slot-page\s+\.schedule-heading\s*\{[^}]*font-size:/);
  });

  it('uses the same gap between the Time Slots and Define Tasks panels', () => {
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    const slotFormRule = styles.match(/\.slot-page \.form-section\.slot-panel\s*\{([^}]*)\}/);
    expect(styles).toMatch(/\.form-section\s*\{\s*margin:\s*24px 0\s*;/);
    expect(slotFormRule).not.toBeNull();
    expect(slotFormRule![1]).not.toMatch(/margin(?:-bottom)?\s*:/);
  });

  it('separates the Time Slots action row from its controls', () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const heading = fixture.nativeElement.querySelector(
      '.time-slot-page .slot-form-heading',
    ) as HTMLElement;
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    expect(heading.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Add/Update');
    expect(heading.nextElementSibling?.classList.contains('slot-layout')).toBe(true);
    expect(styles).toMatch(/\.time-slot-page\s+\.slot-form-heading\s*\{[^}]*margin-bottom:\s*8px/);
  });

  it('aligns the Time Slots actions to the right', () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const page = fixture.nativeElement.querySelector('.time-slot-page') as HTMLElement;
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    expect(page.querySelector('.slot-page-heading > button')).toBeNull();
    expect(page.querySelector('.slot-form-heading > button')?.textContent?.trim()).toBe(
      'Add/Update',
    );
    expect(styles).toMatch(/\.time-slot-page\s+\.slot-page-heading\s*\{[^}]*max-width:\s*none/);
    expect(styles).toMatch(
      /\.time-slot-page\s+\.slot-form-heading\s*>\s*button\s*\{[^}]*justify-self:\s*end/,
    );
  });

  it('uses the shared grid style for Time Slot Dates', () => {
    const timeSlots = TestBed.createComponent(IgniteTimeSlotsComponent);
    timeSlots.detectChanges();
    const grid = timeSlots.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    const styles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
    const sharedStyles = readFileSync(resolve('src/styles.css'), 'utf8');
    expect(grid.rowHeight).toBe(40);
    expect(grid.rowSelection).toBe('single');
    expect(styles).not.toContain('slot-dates-grid');
    expect(sharedStyles).toContain('--igx-grid-header-size: 40px');
    expect(sharedStyles).toContain('--igx-grid-row-odd-background: #fff');
    expect(sharedStyles).toContain('--igx-grid-row-even-background: #fff');
    expect(sharedStyles).toContain('--igx-grid-row-border-color: #cbd3dd');
    expect(sharedStyles).toContain('--igx-grid-body-column-border-color-odd: #cbd3dd');
  });

  it('updates the task form when grid rows are selected', async () => {
    const group = { ...task, agentTaskStr: 'Choir', isGroup: true };
    service.getAllAgentTaskConfigs.mockReturnValue(of([task, group]));
    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    expect(grid.rowSelection).toBe('single');
    const cells = Array.from(
      fixture.nativeElement.querySelectorAll('igx-grid .igx-grid__td'),
    ) as HTMLElement[];
    cells.find(cell => cell.textContent?.trim() === 'Choir')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.form.getRawValue()).toEqual({ name: 'Choir', isGroup: true });
    expect((fixture.nativeElement.querySelector('#task-name') as HTMLInputElement).value).toBe(
      'Choir',
    );
    cells.find(cell => cell.textContent?.trim() === 'Reader')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.form.getRawValue()).toEqual({
      name: 'Reader',
      isGroup: false,
    });
  });

  it('keeps task deletion independent of row selection', async () => {
    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('igx-grid button'),
    ) as HTMLButtonElement[];
    const remove = buttons.find(button => button.textContent?.trim() === 'Delete')!;
    expect(buttons.some(button => button.textContent?.trim() === 'Edit')).toBe(false);
    expect(remove).toBeTruthy();
    fixture.componentInstance.form.controls.name.setValue('Unchanged');
    remove.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.pendingDelete()).toEqual(task);
    expect(fixture.componentInstance.form.controls.name.value).toBe('Unchanged');
  });

  it('handles pointer interaction with task deletion and confirms deletion', async () => {
    const fixture = TestBed.createComponent(IgniteTasksComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const findAction = (text: string) =>
      Array.from(fixture.nativeElement.querySelectorAll('igx-grid button')).find(
        button => (button as HTMLButtonElement).textContent?.trim() === text,
      ) as HTMLButtonElement;
    const remove = findAction('Delete');
    const cell = remove.closest('igx-grid-cell')!;
    const cellPointer = vi.fn();
    cell.addEventListener('pointerdown', cellPointer);
    cell.addEventListener('pointerup', cellPointer);
    remove.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(remove.isConnected).toBe(true);
    remove.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    expect(cellPointer).not.toHaveBeenCalled();
    remove.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.pendingDelete()).toEqual(task);
    expect(fixture.componentInstance.dialog()?.isOpen).toBe(true);
    fixture.componentInstance.delete();
    expect(service.deleteAgentTaskConfig).toHaveBeenCalledWith('Reader');
  });

  it('shows Time Slots Add/Update without Back, including while loading', () => {
    service.getAllAgentTaskConfigs.mockReturnValueOnce(NEVER);
    const loadingFixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    loadingFixture.detectChanges();
    expect(hasBack(loadingFixture.nativeElement)).toBe(false);
    loadingFixture.destroy();

    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const actions = fixture.nativeElement.querySelector('.slot-actions') as HTMLElement;
    expect(actions.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Add/Update');
    expect(hasBack(fixture.nativeElement)).toBe(false);
  });

  it('renders each stored task as a badge without changing task counts', async () => {
    const displayedSlot = { ...slot, tasks: 'Reader  Choir Reader' };
    service.getTimeSlotsTasks.mockReturnValue(of([displayedSlot]));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const badges = Array.from(
      fixture.nativeElement.querySelectorAll('.slot-task-badge'),
    ) as HTMLElement[];
    expect(badges.map(badge => badge.textContent?.trim())).toEqual(['Reader', 'Choir', 'Reader']);
    expect(fixture.nativeElement.querySelector('.slot-task-list')?.getAttribute('tabindex')).toBe(
      '0',
    );
    expect(fixture.componentInstance.slots()[0].tasks).toBe(displayedSlot.tasks);
  });

  it('restores counts and serializes a time slot', () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.select(slot);
    expect(component.counts.controls['Reader'].value).toBe(2);
    component.save();
    expect(service.setTimeSlotsTasks).toHaveBeenCalledWith(
      expect.objectContaining({ date: slot.date, tasks: slot.tasks }),
    );
    component.pendingDelete.set(slot);
    component.delete();
    expect(service.deleteTimeSlotsTasks).toHaveBeenCalledWith(slot);
    expect(service.getTimeSlotsTasks).toHaveBeenCalledTimes(2);
  });

  it('updates the displayed time slots in chronological order without changing response order', async () => {
    const earlier = { ...slot, date: '31-12-2025 23:30' };
    const sameDayEarlier = { ...slot, date: '02-01-2026 09:00' };
    const sameDayLater = { ...slot, date: '02-01-2026 10:30' };
    const later = { ...slot, date: '01-12-2026 10:30' };
    const response = [later, sameDayLater, earlier, sameDayEarlier];
    service.getTimeSlotsTasks.mockReturnValue(of(response));
    service.setTimeSlotsTasks.mockReturnValue(of(response));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    const expected = [earlier, sameDayEarlier, sameDayLater, later];
    expect(grid.data).toEqual(expected);
    component.select(sameDayLater);
    component.save();
    fixture.detectChanges();
    expect(service.setTimeSlotsTasks).toHaveBeenCalled();
    expect(grid.data).toEqual(expected);
    expect(component.slots()).toEqual(response);
    grid.sort({ fieldName: 'date', dir: SortingDirection.Desc, ignoreCase: true });
    fixture.detectChanges();
    expect(grid.sortingExpressions[0].dir).toBe(SortingDirection.Desc);
    component.save();
    fixture.detectChanges();
    expect(grid.sortingExpressions[0].dir).toBe(SortingDirection.Desc);
  });

  it('sorts Time Slot dates chronologically and enables sorting on data columns', () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    const earlier = { ...slot, date: '02-01-2026 10:30', tasks: 'Reader' };
    const later = { ...slot, date: '01-12-2026 10:30', tasks: 'Cleaner' };
    expect(grid.getColumnByName('date')?.sortable).toBe(true);
    expect(grid.getColumnByName('date')?.sortStrategy).toBe(component.dateSorting);
    expect(grid.getColumnByName('tasks')?.sortable).toBe(true);
    expect(component.dateSorting.sort([later, earlier], 'date', SortingDirection.Asc)).toEqual([
      earlier,
      later,
    ]);
    expect(component.dateSorting.sort([earlier, later], 'date', SortingDirection.Desc)).toEqual([
      later,
      earlier,
    ]);
    const original = [later, earlier];
    expect(component.dateSorting.sort(original, 'date', SortingDirection.None)).toBe(original);
  });

  it('updates Time Slot controls when grid rows are selected', async () => {
    const other = { ...slot, date: '18-09-2026 09:15', tasks: 'Cleaner Reader' };
    service.getAllAgentTaskConfigs.mockReturnValue(
      of([task, { ...task, agentTaskStr: 'Cleaner' }]),
    );
    service.getTimeSlotsTasks.mockReturnValue(of([slot, other]));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent))
      .componentInstance as IgxGridComponent;
    expect(grid.rowSelection).toBe('single');
    const cells = Array.from(
      fixture.nativeElement.querySelectorAll('igx-grid .igx-grid__td'),
    ) as HTMLElement[];
    cells.find(cell => cell.textContent?.trim() === other.date)!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.date.value?.getHours()).toBe(9);
    expect(fixture.componentInstance.date.value?.getMinutes()).toBe(15);
    expect(fixture.componentInstance.date.value?.getDate()).toBe(18);
    expect(fixture.componentInstance.counts.getRawValue()).toEqual({ Reader: 1, Cleaner: 1 });
    expect((fixture.nativeElement.querySelector('#task-count-0') as HTMLInputElement).value).toBe(
      '1',
    );
    cells.find(cell => cell.textContent?.trim() === slot.date)!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.date.value?.getDate()).toBe(17);
    expect(fixture.componentInstance.date.value?.getHours()).toBe(14);
    expect(fixture.componentInstance.counts.getRawValue()).toEqual({ Reader: 2, Cleaner: 0 });
  });

  it('keeps Time Slot actions independent of row selection', async () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.counts.controls['Reader'].setValue(7);
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('igx-grid button'),
    ) as HTMLButtonElement[];
    expect(buttons.some(button => button.textContent?.trim() === 'Edit')).toBe(false);
    const remove = buttons.find(button => button.textContent?.trim() === 'Delete')!;
    const cell = remove.closest('igx-grid-cell')!;
    const pointer = vi.fn();
    cell.addEventListener('pointerdown', pointer);
    cell.addEventListener('pointerup', pointer);
    remove.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    remove.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    remove.click();
    fixture.detectChanges();
    expect(pointer).not.toHaveBeenCalled();
    expect(component.pendingDelete()).toEqual(slot);
    expect(component.counts.controls['Reader'].value).toBe(7);
    component.dialog()?.close();
  });

  it('does not change Time Slot selection while busy', async () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.counts.controls['Reader'].setValue(7);
    component.busy.set(true);
    fixture.detectChanges();
    const cell = Array.from(fixture.nativeElement.querySelectorAll('igx-grid .igx-grid__td')).find(
      element => (element as HTMLElement).textContent?.trim() === slot.date,
    ) as HTMLElement;
    cell.click();
    fixture.detectChanges();
    expect(component.counts.controls['Reader'].value).toBe(7);
  });

  it('submits Time Slot changes when Add/Update is clicked', async () => {
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const cell = Array.from(fixture.nativeElement.querySelectorAll('igx-grid .igx-grid__td')).find(
      element => (element as HTMLElement).textContent?.trim() === slot.date,
    ) as HTMLElement;
    cell.click();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      '.slot-actions button[type="submit"]',
    ) as HTMLButtonElement;
    expect(button.parentElement?.querySelector('h2')?.textContent?.trim()).toBe('Date & Tasks');
    expect(button.disabled).toBe(false);
    button.click();
    expect(service.setTimeSlotsTasks).toHaveBeenCalledWith(
      expect.objectContaining({ date: slot.date, tasks: slot.tasks }),
    );
  });

  it('shows and confirms a saved Time Slot that sorts onto another page', async () => {
    const existing = Array.from({ length: 20 }, (_, i) => ({
      ...slot,
      date: `${String(i + 1).padStart(2, '0')}-01-2027 09:00`,
    }));
    const added = { ...slot, date: '15-03-2027 09:00' };
    service.getTimeSlotsTasks.mockReturnValue(of(existing));
    service.setTimeSlotsTasks.mockReturnValue(of([added, ...existing]));
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.date.setValue(new Date(2027, 2, 15, 9, 0));
    component.counts.controls['Reader'].setValue(1);

    component.save();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.slot-save-message').textContent).toContain(
      'Added time slot 15-03-2027 09:00.',
    );
    const selected = fixture.nativeElement.querySelector(
      'igx-grid-row[aria-selected="true"]',
    ) as HTMLElement | null;
    expect(selected?.textContent).toContain(added.date);
  });

  it('enables Time Slot submission only when at least one valid task count is positive', () => {
    service.getAllAgentTaskConfigs.mockReturnValue(
      of([task, { ...task, agentTaskStr: 'Cleaner' }]),
    );
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const button = fixture.nativeElement.querySelector(
      '.slot-actions button[type="submit"]',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    component.save();
    expect(service.setTimeSlotsTasks).not.toHaveBeenCalled();
    component.counts.controls['Cleaner'].setValue(1);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    component.counts.controls['Reader'].setValue(-1);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    component.save();
    expect(service.setTimeSlotsTasks).not.toHaveBeenCalled();
    component.counts.controls['Reader'].setValue(0);
    component.counts.controls['Cleaner'].setValue(0);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
  });

  it('resets each cleared task count to zero without masking invalid counts', () => {
    service.getAllAgentTaskConfigs.mockReturnValue(
      of([
        { ...task, agentTaskStr: 'Cleaner' },
        { ...task, agentTaskStr: 'MAS' },
      ]),
    );
    const fixture = TestBed.createComponent(IgniteTimeSlotsComponent);
    fixture.detectChanges();
    const inputs = Array.from(
      fixture.nativeElement.querySelectorAll('.slot-fields input'),
    ) as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    for (const [index, name] of ['Cleaner', 'MAS'].entries()) {
      const input = inputs[index];
      input.value = '10';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(fixture.componentInstance.counts.controls[name].value).toBe(10);
      input.value = '1';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(fixture.componentInstance.counts.controls[name].value).toBe(1);
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.value).toBe('0');
      expect(fixture.componentInstance.counts.controls[name].value).toBe(0);
      expect(fixture.componentInstance.counts.controls[name].valid).toBe(true);
    }
    inputs[0].value = '11';
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    expect(fixture.componentInstance.counts.controls['Cleaner'].invalid).toBe(true);
    inputs[0].value = '1.5';
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    expect(fixture.componentInstance.counts.controls['Cleaner'].invalid).toBe(true);
  });

  it('shows Create Account without Back in the account panel', () => {
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector(
      '.admin-page form.task-panel',
    ) as HTMLFormElement;
    const fields = panel.querySelector('.create-fields') as HTMLFieldSetElement;
    const confirmation = panel.querySelector('.create-confirmation') as HTMLFieldSetElement;
    const actions = confirmation.querySelector('.task-actions') as HTMLElement;
    const buttons = actions.querySelectorAll('button');
    expect(fields.querySelector('app-ignite-password')).toBeTruthy();
    expect(fields.querySelector('app-ignite-accept-terms')).toBeNull();
    expect(confirmation.querySelector('app-ignite-accept-terms')).toBeTruthy();
    expect(Array.from(buttons, button => button.textContent?.trim())).toEqual(['Save Changes']);
    expect(hasBack(fixture.nativeElement)).toBe(false);
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(buttons[0].disabled).toBe(true);
  });

  it('shows role and spouse for root accounts and hides them for children', () => {
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.create-role-row igx-select')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('Spouse');
    fixture.componentInstance.spouseControl.setValue('other-account');
    fixture.componentRef.setInput('parentAccountId', 'parent-id');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.create-role-row')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Spouse');
    expect(fixture.nativeElement.textContent).not.toContain('Choosing a spouse');
    expect(fixture.componentInstance.spouseId()).toBe('');
    expect(fixture.componentInstance.model().role).toBe(Role.User);
    fixture.componentRef.setInput('parentAccountId', null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.create-role-row igx-select')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('Spouse');
  });

  it('selects a top-level spouse when creating an account', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    service.getAll.mockReturnValue(
      of([
        { id: 'root', firstName: 'Sam', lastName: 'Jones', email: 'sam@example.com' },
        {
          id: 'child',
          parentAccountId: 'root',
          firstName: 'Child',
          lastName: 'Jones',
          email: 'child@example.com',
        },
      ]),
    );
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const select = fixture.debugElement
      .queryAll(By.directive(IgxSelectComponent))
      .find(item => item.nativeElement.querySelector('label')?.textContent?.trim() === 'Spouse')!
      .componentInstance as IgxSelectComponent;
    expect(select.items.map(item => item.value)).toEqual(['', 'root']);
    select.selectItem(select.items.find(item => item.value === 'root')!);
    fixture.detectChanges();
    expect(component.hasChanges()).toBe(true);
    component.model.set({
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'ada@example.com',
      dob: '1990-02-12',
      phoneNumber: '',
      role: Role.User,
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    component.termsAccepted.set(true);
    component.save();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ spouseAccountId: 'root' }),
    );
  });

  it('reports and retries failure to load spouse choices', () => {
    service.getAll
      .mockReturnValueOnce(throwError(() => new Error('network')))
      .mockReturnValueOnce(of([]));
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Unable to load accounts for the spouse list.',
    );
    expect(
      (fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    fixture.componentInstance.loadAccounts();
    fixture.detectChanges();
    expect(fixture.componentInstance.accountsError()).toBe('');
    expect(
      (fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('submits children with the User role even if the previous form role was Admin', () => {
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('parentAccountId', 'parent-id');
    fixture.componentRef.setInput('parentEmail', 'ada@example.com');
    const component = fixture.componentInstance;
    component.model.set({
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
    component.termsAccepted.set(true);
    const created = vi.fn();
    component.created.subscribe(created);
    fixture.detectChanges();
    component.spouseControl.setValue('other-account');
    component.save();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        parentAccountId: 'parent-id',
        role: Role.User,
        spouseAccountId: null,
      }),
    );
    expect(created).toHaveBeenCalledWith(
      expect.objectContaining({ role: Role.User, spouseAccountId: null }),
    );
  });

  it('validates account creation and sends the expected date format', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.save();
    expect(service.create).not.toHaveBeenCalled();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(
      fixture.nativeElement
        .querySelector('app-ignite-email-and-dob .date-field igx-input-group')
        .classList.contains('igx-input-group--invalid'),
    ).toBe(true);
    expect(fixture.nativeElement.querySelector('app-ignite-email-and-dob').textContent).toContain(
      'Date of birth is required',
    );
    fixture.debugElement
      .query(By.directive(IgniteHonorificsComponent))
      .componentInstance.model.set({ salutation: 'Ms' });
    fixture.debugElement
      .query(By.directive(IgniteMobileNumberComponent))
      .componentInstance.model.set({ phoneNumber: '123456789' });
    fixture.debugElement
      .query(By.directive(IgniteFirstLastComponent))
      .componentInstance.model.set({ first: 'Ada', last: 'Smith' });
    fixture.debugElement
      .query(By.directive(IgniteEmailAndDobComponent))
      .componentInstance.model.set({ email: 'ada@example.com', dob: '1990-02-12' });
    fixture.debugElement
      .query(By.directive(IgnitePasswordComponent))
      .componentInstance.model.set({ password: 'secret1', confirmPassword: 'secret1' });
    fixture.detectChanges();
    component.save();
    expect(service.create).not.toHaveBeenCalled();
    expect(component.error()).toContain('Accept the terms');
    fixture.debugElement
      .query(By.directive(IgniteAcceptTermsComponent))
      .componentInstance.model.set({ acceptTerms: true });
    fixture.detectChanges();
    component.save();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Ms',
        firstName: 'Ada',
        lastName: 'Smith',
        dob: '12-02-1990',
        email: 'ada@example.com',
        role: Role.User,
        phoneNumber: '123456789',
      }),
    );
  });

  it.each([
    [
      400,
      'Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.',
      'Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.',
    ],
    [400, { message: 'Parent account does not exist' }, 'Parent account does not exist'],
    [400, { errors: { Email: ['Invalid email'] } }, 'Email: Invalid email'],
    [400, {}, 'Unable to create the account.'],
    [
      500,
      'Internal database details',
      'The server could not complete the request. Please try again later.',
    ],
    [0, null, 'Unable to connect to the server. Please check your connection and try again.'],
  ])('shows account creation HTTP %s errors in the form', (status, body, expected) => {
    service.create.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status, error: body })),
    );
    const fixture = TestBed.createComponent(IgniteCreateAccountComponent);
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('parentAccountId', 'parent-id');
    fixture.componentRef.setInput('parentEmail', 'ada@example.com');
    const component = fixture.componentInstance;
    component.model.set({
      title: 'Ms',
      firstName: 'Ada',
      lastName: 'Smith',
      email: 'ada@example.com',
      dob: '1990-02-12',
      phoneNumber: '',
      role: Role.User,
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    component.termsAccepted.set(true);
    fixture.detectChanges();
    component.save();
    fixture.detectChanges();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentAccountId: 'parent-id' }),
    );
    expect(
      (fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement).textContent?.trim(),
    ).toBe(expected);
    expect(component.busy()).toBe(false);
  });

  it.each([
    ['accounts', 'Excel workbook (.xlsx)'],
    ['time-slots', 'Excel workbook (.xlsx)'],
  ] as const)('provides a clear accessible file label for %s', (type, expectedLabel) => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: type } } },
    });
    const fixture = TestBed.createComponent(IgniteImportComponent);
    fixture.detectChanges();
    const label = fixture.nativeElement.querySelector(
      'label[for="import-file"]',
    ) as HTMLLabelElement;
    const input = fixture.nativeElement.querySelector('#import-file') as HTMLInputElement;
    expect(label.control).toBe(input);
    expect(label.textContent?.trim()).toBe(expectedLabel);
    expect(label.classList.contains('visually-hidden')).toBe(false);
    const panel = fixture.nativeElement.querySelector('.import-panel') as HTMLElement;
    expect(panel.contains(input)).toBe(true);
    expect(hasBack(fixture.nativeElement)).toBe(false);
    expect(panel.querySelector('.import-controls button')?.textContent?.trim()).toBe('Import');
    expect(panel.querySelector('.import-file-frame')?.contains(input)).toBe(true);
    expect(
      panel.querySelector('.import-file-frame .import-controls button')?.textContent?.trim(),
    ).toBe('Import');
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(input.disabled).toBe(true);
  });

  it.each(['accounts', 'time-slots'] as const)(
    'keeps import instructions compact and type-specific for %s',
    type => {
      TestBed.overrideProvider(ActivatedRoute, {
        useValue: { snapshot: { data: { importType: type } } },
      });
      const fixture = TestBed.createComponent(IgniteImportComponent);
      fixture.detectChanges();
      const page = fixture.nativeElement.querySelector('.import-page') as HTMLElement;
      const guidance = page.querySelector('details.import-guidance') as HTMLDetailsElement;
      expect(guidance.open).toBe(false);
      expect(guidance.querySelector('summary')?.textContent?.trim()).toBe(
        'Spreadsheet requirements',
      );
      expect(page.textContent).toContain(
        type === 'accounts'
          ? 'Non-administrator accounts will be replaced'
          : 'All existing time slots will be replaced',
      );
      expect(page.textContent?.includes('earlier worksheet row numbers')).toBe(type === 'accounts');
      expect(page.textContent?.includes('column B')).toBe(type === 'time-slots');
    },
  );

  it.each([
    ['accounts', 'uploadAccountsFile'],
    ['time-slots', 'uploadTimeSlotsFile'],
  ] as const)('uploads the %s spreadsheet to its endpoint', (type, method) => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: type } } },
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const component = TestBed.createComponent(IgniteImportComponent).componentInstance;
    component.file.set(new File(['data'], 'import.xlsx'));
    component.upload();
    expect(service[method]).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(
      type === 'accounts' ? ['/accounts/tree'] : ['/accounts/tree', 'time-slots'],
    );
  });

  it('sends the development text-password option only when explicitly selected', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: 'accounts' } } },
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(IgniteImportComponent);
    fixture.detectChanges();
    const checkbox = fixture.nativeElement.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('not enforced automatically');
    fixture.componentInstance.file.set(new File(['data'], 'import.xlsx'));
    fixture.componentInstance.upload();
    expect((service.uploadAccountsFile.mock.calls[0][0] as FormData).has('useTestPassword')).toBe(
      false,
    );
    checkbox.click();
    fixture.componentInstance.upload();
    expect((service.uploadAccountsFile.mock.calls[1][0] as FormData).get('useTestPassword')).toBe(
      'true',
    );
  });

  it('does not report success when the upload ends without a response', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: 'accounts' } } },
    });
    service.uploadAccountsFile.mockReturnValue(of());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const component = TestBed.createComponent(IgniteImportComponent).componentInstance;
    component.file.set(new File(['data'], 'import.xlsx'));
    component.upload();
    expect(navigate).not.toHaveBeenCalled();
    expect(component.error()).toContain('Unable to import');
    expect(component.busy()).toBe(false);
  });

  it.each(['accounts', 'time-slots'])('shows the selected filename for %s', type => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: type } } },
    });
    const fixture = TestBed.createComponent(IgniteImportComponent);
    fixture.componentInstance.fileName.set('import.xlsx');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Selected file: import.xlsx');
  });

  it.each([
    ['Invalid spreadsheet', 'Invalid spreadsheet'],
    [{ detail: 'Missing task', title: 'Bad request' }, 'Missing task'],
    [{ title: 'Bad request' }, 'Bad request'],
    [{}, 'Import failed (HTTP 400).'],
  ])('reports HTTP import errors from %o', (body, expected) => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: 'time-slots' } } },
    });
    service.uploadTimeSlotsFile.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: body })),
    );
    const component = TestBed.createComponent(IgniteImportComponent).componentInstance;
    component.file.set(new File(['data'], 'import.xlsx'));
    component.upload();
    expect(component.error()).toBe(expected);
    expect(component.busy()).toBe(false);
  });

  it.each([
    ['accounts', 'uploadAccountsFile'],
    ['time-slots', 'uploadTimeSlotsFile'],
  ] as const)(
    'retains the selected %s file after failure and allows corrected same-name reselection',
    (type, method) => {
      TestBed.overrideProvider(ActivatedRoute, {
        useValue: { snapshot: { data: { importType: type } } },
      });
      const request = new Subject<HttpEvent<unknown>>();
      service[method].mockReturnValueOnce(request);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const fixture = TestBed.createComponent(IgniteImportComponent);
      fixture.detectChanges();
      const component = fixture.componentInstance;
      const input = fixture.nativeElement.querySelector('#import-file') as HTMLInputElement;
      const button = fixture.nativeElement.querySelector(
        '.import-controls button',
      ) as HTMLButtonElement;
      const select = (file: File) => {
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        input.dispatchEvent(new Event('change'));
        fixture.detectChanges();
      };
      select(new File(['original'], 'import.xlsx'));
      component.upload();
      request.next({ type: HttpEventType.UploadProgress, loaded: 1 });
      fixture.detectChanges();
      expect(component.busy()).toBe(true);
      expect(input.disabled).toBe(true);
      expect(button.disabled).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      request.error(new HttpErrorResponse({ status: 400, error: 'Invalid spreadsheet' }));
      fixture.detectChanges();
      expect(component.busy()).toBe(false);
      expect(component.file()?.name).toBe('import.xlsx');
      expect(component.fileName()).toBe('import.xlsx');
      expect(button.disabled).toBe(false);
      expect(fixture.nativeElement.textContent).toContain('Selected file: import.xlsx');
      expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
        'Invalid spreadsheet',
      );
      expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
        'Correct the spreadsheet and choose it again',
      );
      expect(input.files?.[0]?.name).toBe('import.xlsx');
      const corrected = new File(['corrected'], 'import.xlsx');
      const click = vi.spyOn(input, 'click').mockImplementation(() => {});
      component.chooseCorrectedFile();
      fixture.detectChanges();
      expect(input.value).toBe('');
      expect(component.file()).toBeNull();
      expect(component.fileName()).toBe('import.xlsx');
      expect(button.disabled).toBe(true);
      expect(click).toHaveBeenCalledOnce();
      service[method].mockReturnValueOnce(of(new HttpResponse({ status: 200 })));
      select(corrected);
      expect(component.error()).toBe('');
      expect(button.disabled).toBe(false);
      component.upload();
      expect(service[method]).toHaveBeenCalledTimes(2);
      expect((service[method].mock.calls[1][0] as FormData).get('file')).toBe(corrected);
      expect(navigate).toHaveBeenCalledWith(
        type === 'accounts' ? ['/accounts/tree'] : ['/accounts/tree', 'time-slots'],
      );
    },
  );

  it('reports import failures and rejects invalid files', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { data: { importType: 'accounts' } } },
    });
    const component = TestBed.createComponent(IgniteImportComponent).componentInstance;
    component.file.set(new File(['data'], 'bad.exe'));
    component.upload();
    expect(service.uploadAccountsFile).not.toHaveBeenCalled();
    service.uploadAccountsFile.mockReturnValue(throwError(() => new Error('failed')));
    component.file.set(new File(['data'], 'import.xlsx'));
    component.upload();
    expect(component.error()).toContain('Unable to import');
    expect(component.busy()).toBe(false);
  });
});
