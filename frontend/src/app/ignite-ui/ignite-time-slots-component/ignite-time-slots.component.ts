import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterEveryRender,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IgxButtonDirective,
  IgxCellTemplateDirective,
  IgxColumnComponent,
  IgxDialogComponent,
  IgxGridComponent,
  IgxInputDirective,
  IgxInputGroupComponent,
  IgxLabelDirective,
  IgxPaginatorComponent,
  IRowSelectionEventArgs,
  SortingDirection,
} from 'igniteui-angular';
import { first, finalize, forkJoin } from 'rxjs';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { IgniteScheduleDateTimeComponent } from '../../core/ignite-controls/schedule-date-time/ignite-schedule-date-time.component';
import { AgentTaskConfig } from '../../entities/agenttaskconfig';
import { TimeSlotsTasksDTO } from '../../entities/timeslotstasksDTO';
import { AccountService } from '../../services';
import { TIME_SLOT_WORKBOOK_EXPORTER } from './time-slot-export';

const SLOT_ROW_HEIGHT = 40;
// The selection cell enforces a 50px minimum plus the row border at the app's density.
const SLOT_ROW_STRIDE = 51;
// Space for the grid's column header and paginator at the app's standard density.
const GRID_CHROME_HEIGHT = 110;
const STACKED_MIN_ROWS_PER_PAGE = 5;

@Component({
  selector: 'app-ignite-time-slots',
  host: { class: 'time-slots' },
  imports: [
    ReactiveFormsModule,
    IgniteScheduleDateTimeComponent,
    IgxButtonDirective,
    IgxCellTemplateDirective,
    IgxColumnComponent,
    IgxDialogComponent,
    IgxGridComponent,
    IgxInputDirective,
    IgxInputGroupComponent,
    IgxLabelDirective,
    IgxPaginatorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ignite-time-slots.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
})
export class IgniteTimeSlotsComponent {
  private readonly service = inject(AccountService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly paginator = viewChild(IgxPaginatorComponent);
  private readonly createWorkbook = inject(TIME_SLOT_WORKBOOK_EXPORTER);
  private readonly page = viewChild<ElementRef<HTMLElement>>('slotPage');
  private readonly gridElement = viewChild<IgxGridComponent, ElementRef<HTMLElement>>('slotGrid', { read: ElementRef });
  private readonly grid = viewChild<IgxGridComponent>('slotGrid');
  private viewportObserver?: ResizeObserver;
  readonly dialog = viewChild(IgxDialogComponent);
  readonly tasks = signal<AgentTaskConfig[]>([]);
  readonly slots = signal<TimeSlotsTasksDTO[]>([]);
  readonly rowHeight = SLOT_ROW_HEIGHT;
  readonly pageSize = signal(STACKED_MIN_ROWS_PER_PAGE);
  readonly pageSizeOptions = computed(() => [this.pageSize()]);
  readonly gridHeight = computed(() => `${GRID_CHROME_HEIGHT + this.pageSize() * SLOT_ROW_STRIDE}px`);
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly generationMessage = signal('');
  readonly saveMessage = signal('');
  readonly pendingDelete = signal<TimeSlotsTasksDTO | null>(null);
  readonly pendingDeleteAll = signal(false);
  readonly generationYear = new FormControl<number | null>(new Date().getFullYear(), [Validators.required, Validators.min(1), Validators.max(9999), Validators.pattern(/^\d+$/)]);
  readonly date = new FormControl<Date | null>(new Date(), Validators.required);
  readonly counts = new FormGroup<Record<string, FormControl<number | null>>>({});
  readonly dateSorting = {
    sort: (
      data: TimeSlotsTasksDTO[],
      _field: string,
      direction: SortingDirection,
    ): TimeSlotsTasksDTO[] => {
      if (direction === SortingDirection.None) return data;
      const factor = direction === SortingDirection.Asc ? 1 : -1;
      return [...data].sort(
        (a, b) =>
          factor *
          (toDateTime(a.date, Constants.dateTimeFormat).toMillis() -
            toDateTime(b.date, Constants.dateTimeFormat).toMillis()),
      );
    },
  };
  readonly sortedSlots = computed(() => this.dateSorting.sort(this.slots(), 'date', SortingDirection.Asc));

  get hasAssignedTasks(): boolean {
    return Object.values(this.counts.controls).some(control => (control.value ?? 0) > 0);
  }

  private readonly updatePageSize = (): void => {
    const page = this.page()?.nativeElement;
    const grid = this.gridElement()?.nativeElement;
    if (!page || !grid) return;
    const panel = grid.parentElement;
    if (!panel) return;
    const bottomSpacing = [panel, page, page.parentElement].reduce((total, element) => {
      if (!element) return total;
      const styles = getComputedStyle(element);
      return total + (parseFloat(styles.paddingBottom) || 0) + (parseFloat(styles.borderBottomWidth) || 0) + (parseFloat(styles.marginBottom) || 0);
    }, 0);
    const gridTop = grid.getBoundingClientRect().top + window.scrollY;
    const available = window.innerHeight - gridTop - bottomSpacing;
    const minRows = window.innerWidth <= 1120 ? STACKED_MIN_ROWS_PER_PAGE : 1;
    this.pageSize.set(Math.max(minRows, Math.floor((available - GRID_CHROME_HEIGHT) / SLOT_ROW_STRIDE)));
  };

  constructor() {
    afterEveryRender(() => {
      const page = this.page()?.nativeElement;
      if (!page) return;
      if (!this.viewportObserver) {
        this.viewportObserver = new ResizeObserver(this.updatePageSize);
        this.viewportObserver.observe(page);
        window.addEventListener('resize', this.updatePageSize);
      }
      this.updatePageSize();
    });
    this.destroyRef.onDestroy(() => {
      if (this.viewportObserver) {
        this.viewportObserver.disconnect();
        window.removeEventListener('resize', this.updatePageSize);
      }
    });
    forkJoin({
      tasks: this.service.getAllAgentTaskConfigs().pipe(first()),
      slots: this.service.getTimeSlotsTasks().pipe(first()),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ tasks, slots }) => {
          this.tasks.set(tasks);
          for (const task of tasks)
            this.counts.addControl(
              task.agentTaskStr,
              new FormControl<number | null>(0, [
                Validators.required,
                Validators.min(0),
                Validators.max(10),
                Validators.pattern(/^\d+$/),
              ]),
            );
          this.slots.set(slots);
          this.loaded.set(true);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Unable to load time slots and tasks.');
          this.loading.set(false);
        },
      });
  }

  select(slot: TimeSlotsTasksDTO): void {
    const parsed = toDateTime(slot.date, Constants.dateTimeFormat);
    this.date.setValue(parsed.isValid ? parsed.toJSDate() : null);
    const words = slot.tasks.split(' ').filter(Boolean);
    for (const task of this.tasks())
      this.counts.controls[task.agentTaskStr].setValue(
        words.filter(word => word === task.agentTaskStr).length,
      );
  }

  rowSelectionChanging(event: IRowSelectionEventArgs): void {
    if (this.busy()) {
      event.cancel = true;
      return;
    }
    const slot = event.newSelection[0] as TimeSlotsTasksDTO | undefined;
    if (slot) this.select(slot);
  }

  resetEmptyCount(event: Event, taskName: string): void {
    const input = event.target as HTMLInputElement;
    if (input.value === '' && !input.validity.badInput) {
      input.value = '0';
      this.counts.controls[taskName].setValue(0);
    }
  }

  save(): void {
    if (this.busy() || this.date.invalid || this.counts.invalid || !this.hasAssignedTasks) {
      this.date.markAsTouched();
      this.counts.markAllAsTouched();
      return;
    }
    const date = toDateTime(this.date.value);
    if (!date.isValid) {
      this.error.set('Enter a valid date and time.');
      return;
    }
    const names = this.tasks().flatMap(
      task =>
        Array(this.counts.controls[task.agentTaskStr].value ?? 0).fill(
          task.agentTaskStr,
        ) as string[],
    );
    const slot: TimeSlotsTasksDTO = {
      date: date.toFormat(Constants.dateTimeFormat),
      tasks: names.join(' '),
      highlighted: false,
      isDeleting: false,
    };
    const existed = this.slots().some(item => item.date === slot.date);
    this.error.set('');
    this.saveMessage.set('');
    this.busy.set(true);
    this.service
      .setTimeSlotsTasks(slot)
      .pipe(
        first(),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: slots => {
          this.slots.set(slots);
          const selected = slots.find(item => item.date === slot.date);
          if (!selected) return;
          this.select(selected);
          this.saveMessage.set(`${existed ? 'Updated' : 'Added'} time slot ${slot.date}.`);
          afterNextRender(() => this.reveal(slot.date), { injector: this.injector });
        },
        error: () => this.error.set('Unable to save the time slot.'),
      });
  }

  // Slots are ordered by date, so a saved one is often on a page other than the visible one.
  private reveal(date: string): void {
    const grid = this.grid();
    const paginator = this.paginator();
    if (!grid || !paginator) return;
    const rows: TimeSlotsTasksDTO[] = grid.filteredSortedData ?? this.sortedSlots();
    const index = rows.findIndex(row => row.date === date);
    if (index < 0) return;
    paginator.page = Math.floor(index / this.pageSize());
    grid.selectRows([date], true);
  }

  generateWeekends(): void {
    const year = this.generationYear.value;
    if (this.busy() || !this.loaded() || this.generationYear.invalid || year === null) {
      this.generationYear.markAsTouched();
      return;
    }
    this.error.set('');
    this.generationMessage.set('');
    this.busy.set(true);
    this.document.body.classList.add('time-slots-waiting');
    this.service.generateWeekendTimeSlots(year)
      .pipe(first(), finalize(() => {
        this.document.body.classList.remove('time-slots-waiting');
        this.busy.set(false);
      }), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: slots => {
          this.slots.set(slots);
          this.generationMessage.set(`Weekend time slots for ${year} are saved. Existing slots were preserved.`);
        },
        error: () => this.error.set('Unable to confirm weekend time slot generation. Reload the page to check saved slots. If the problem persists, check the server weekend schedule configuration.'),
      });
  }

  openImport(): void {
    if (this.busy()) return;
    void this.router.navigate(['/accounts/tree', 'import-time-slots']);
  }

  async exportSlots(): Promise<void> {
    if (this.busy() || this.loading() || !this.slots().length) return;
    const slots = this.slots().map(slot => ({ ...slot }));
    this.error.set('');
    this.busy.set(true);
    try {
      const data = await this.createWorkbook(slots);
      const url = URL.createObjectURL(
        new Blob([data], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'TimeSlots.xlsx';
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
        }
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch {
      this.error.set('Unable to export time slots to Excel.');
    } finally {
      this.busy.set(false);
    }
  }

  confirmDelete(slot: TimeSlotsTasksDTO): void {
    if (this.busy()) return;
    this.saveMessage.set('');
    this.pendingDeleteAll.set(false);
    this.pendingDelete.set(slot);
    this.dialog()?.open();
  }

  confirmDeleteAll(): void {
    if (this.busy() || !this.loaded() || !this.slots().length) return;
    this.saveMessage.set('');
    this.pendingDelete.set(null);
    this.pendingDeleteAll.set(true);
    this.dialog()?.open();
  }

  cancelDelete(): void {
    this.dialog()?.close();
    this.clearPendingDelete();
  }

  clearPendingDelete(): void {
    this.pendingDelete.set(null);
    this.pendingDeleteAll.set(false);
  }

  delete(): void {
    if (this.pendingDeleteAll()) {
      this.deleteAll();
      return;
    }
    const slot = this.pendingDelete();
    this.cancelDelete();
    if (!slot || this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    this.service
      .deleteTimeSlotsTasks(slot)
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () =>
          this.service
            .getTimeSlotsTasks()
            .pipe(
              first(),
              finalize(() => this.busy.set(false)),
              takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
              next: slots => {
                this.slots.set(slots);
                this.pendingDelete.set(null);
              },
              error: () =>
                this.error.set('Time slot deleted, but the list could not be refreshed.'),
            }),
        error: () => {
          this.busy.set(false);
          this.error.set('Unable to delete the time slot.');
        },
      });
  }

  private deleteAll(): void {
    const confirmed = this.pendingDeleteAll();
    this.cancelDelete();
    if (!confirmed || this.busy() || !this.loaded() || !this.slots().length) return;
    this.error.set('');
    this.generationMessage.set('');
    this.busy.set(true);
    this.document.body.classList.add('time-slots-waiting');
    this.service.deleteAllTimeSlots()
      .pipe(first(), finalize(() => {
        this.document.body.classList.remove('time-slots-waiting');
        this.busy.set(false);
      }), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.grid()?.deselectAllRows(false);
          this.slots.set([]);
          this.counts.reset(Object.fromEntries(this.tasks().map(task => [task.agentTaskStr, 0])));
        },
        error: () => this.error.set('Unable to confirm deletion of all time slots. Reload the page to check the saved slots.'),
      });
  }
}
