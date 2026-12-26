import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
  private readonly createWorkbook = inject(TIME_SLOT_WORKBOOK_EXPORTER);
  readonly dialog = viewChild(IgxDialogComponent);
  readonly tasks = signal<AgentTaskConfig[]>([]);
  readonly slots = signal<TimeSlotsTasksDTO[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly pendingDelete = signal<TimeSlotsTasksDTO | null>(null);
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

  get hasAssignedTasks(): boolean {
    return Object.values(this.counts.controls).some(control => (control.value ?? 0) > 0);
  }

  constructor() {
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
    this.error.set('');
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
          if (selected) this.select(selected);
        },
        error: () => this.error.set('Unable to save the time slot.'),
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
    this.pendingDelete.set(slot);
    this.dialog()?.open();
  }
  delete(): void {
    const slot = this.pendingDelete();
    this.dialog()?.close();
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
}
