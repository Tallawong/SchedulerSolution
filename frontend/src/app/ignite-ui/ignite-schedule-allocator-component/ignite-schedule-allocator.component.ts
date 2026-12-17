import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import * as signalR from '@microsoft/signalr';
import { IgxButtonDirective, IgxCellTemplateDirective, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxLabelDirective, IgxPaginatorComponent, IgxSelectComponent, IgxSelectItemComponent, IRowSelectionEventArgs, SortingDirection } from 'igniteui-angular';
import { first, finalize, forkJoin } from 'rxjs';
import { environment } from 'src/environments/environment';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { IgniteScheduleDateTimeComponent } from '../../core/ignite-controls/schedule-date-time/ignite-schedule-date-time.component';
import { Account, Role } from '../../entities';
import { AgentTaskConfig } from '../../entities/agenttaskconfig';
import { Schedule } from '../../entities/schedule';
import { AccountService, AlertService } from '../../services';

@Component({
  selector: 'app-ignite-account-schedules',
  host: { '[class.embedded]': '!!accountId()' },
  imports: [ReactiveFormsModule, IgniteScheduleDateTimeComponent, IgxButtonDirective, IgxCellTemplateDirective, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxLabelDirective, IgxPaginatorComponent, IgxSelectComponent, IgxSelectItemComponent],
  templateUrl: './ignite-schedule-allocator.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IgniteScheduleAllocatorComponent implements OnInit {
  private readonly service = inject(AccountService);
  private readonly alerts = inject(AlertService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly accountId = input<string | null>(null);
  readonly dialog = viewChild(IgxDialogComponent);
  get id(): string { return this.accountId() ?? this.route.snapshot.paramMap.get('id') ?? ''; }
  readonly account = signal<Account | null>(null);
  readonly agentTaskConfigs = signal<AgentTaskConfig[]>([]);
  readonly schedules = signal<Schedule[]>([]);
  readonly uniqueTasks = signal<string[]>([]);
  readonly uniqueGroups = signal<string[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly pendingDelete = signal<Schedule | null>(null);
  readonly isLoggedAsAdmin = this.service.isAdmin();
  readonly dateSorting = {
    sort: (data: Schedule[], _field: string, direction: SortingDirection): Schedule[] => {
      if (direction === SortingDirection.None) return data;
      const factor = direction === SortingDirection.Asc ? 1 : -1;
      return [...data].sort((a, b) => factor * (toDateTime(a.date, Constants.dateTimeFormat).toMillis() - toDateTime(b.date, Constants.dateTimeFormat).toMillis()));
    },
  };
  readonly form = new FormGroup({
    scheduledDate: new FormControl<Date | null>(new Date(), Validators.required),
    function: new FormControl('', { nonNullable: true, validators: Validators.required }),
    groupTask: new FormControl('', { nonNullable: true }),
  });
  private readonly connection = new signalR.HubConnectionBuilder().configureLogging(signalR.LogLevel.Information).withUrl(environment.apiUrl + '/update').build();

  constructor() {
    this.form.controls.function.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.setupGroupTaskCtrl());
  }

  ngOnInit(): void {
    this.load(true);
    this.connection.on('SendUpdate', () => this.load(false));
    void this.connection.start().then(() => {
      if (this.destroyRef.destroyed) void this.connection.stop().catch((error: unknown) => console.error(error));
    }).catch((error: unknown) => console.error(error));
    this.destroyRef.onDestroy(() => { void this.connection.stop().catch((error: unknown) => console.error(error)); });
  }
  get isAdmin(): boolean { return this.account()?.role === Role.Admin; }
  get isGroupTaskSelected(): boolean { return this.agentTaskConfigs().some((task) => task.agentTaskStr === this.form.controls.function.value && task.isGroup); }

  private load(initial: boolean): void {
    forkJoin({ account: this.service.getById(this.id).pipe(first()), tasks: this.service.getAllAgentTaskConfigs().pipe(first()) }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ account, tasks }) => {
        this.account.set(account); this.agentTaskConfigs.set(tasks);
        this.schedules.set(account.schedules.slice().sort((a, b) => toDateTime(a.date, Constants.dateTimeFormat).toMillis() - toDateTime(b.date, Constants.dateTimeFormat).toMillis()));
        this.uniqueTasks.set([...new Set(account.userFunctions.map((task) => task.userFunction))]);
        if (initial || !this.uniqueTasks().includes(this.form.controls.function.value)) this.form.controls.function.setValue(this.uniqueTasks()[0] ?? '');
        this.setupGroupTaskCtrl(); this.loading.set(false);
      },
      error: (error) => { this.loading.set(false); this.error.set('Unable to load account schedules.'); this.alerts.error(error); },
    });
  }
  private setupGroupTaskCtrl(): void {
    const groups = [...new Set((this.account()?.userFunctions ?? []).filter((task) => task.isGroup && task.userFunction === this.form.controls.function.value).map((task) => task.group))];
    this.uniqueGroups.set(groups);
    if (!groups.includes(this.form.controls.groupTask.value)) this.form.controls.groupTask.setValue(groups[0] ?? '');
  }
  select(schedule: Schedule): void {
    const date = toDateTime(schedule.date, Constants.dateTimeFormat);
    this.form.controls.scheduledDate.setValue(date.isValid ? date.toJSDate() : null);
    this.form.controls.function.setValue(schedule.userFunction);
    this.form.controls.groupTask.setValue(schedule.scheduleGroup ?? '');
  }
  rowSelectionChanging(event: IRowSelectionEventArgs): void { const schedule = event.newSelection[0] as Schedule | undefined; if (schedule) this.select(schedule); }
  onAddSchedule(): void {
    const account = this.account();
    if (!account || !this.isLoggedAsAdmin || this.isAdmin || this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid || (this.isGroupTaskSelected && !this.form.controls.groupTask.value)) return;
    const values = this.form.getRawValue();
    const date = toDateTime(values.scheduledDate).set({ second: 0, millisecond: 0 }).toFormat(Constants.dateTimeFormat);
    const group = this.isGroupTaskSelected ? values.groupTask : '';
    if (this.schedules().some((item) => item.date === date && item.userFunction === values.function && item.scheduleGroup === group)) { this.error.set('This schedule already exists.'); return; }
    const schedule: Schedule = { accountId: account.id, date, newDate: date, dob: account.dob, required: true, deleting: false, userAvailability: true, scheduleGroup: group, userFunction: values.function, newUserFunction: values.function, email: account.email };
    this.busy.set(true); this.error.set(''); this.alerts.clear();
    this.service.addSchedule(this.id, schedule).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => { this.account.set(updated); this.schedules.set(updated.schedules.slice()); const saved = updated.schedules.find((item) => item.date === date && item.userFunction === values.function && item.scheduleGroup === group); if (saved) this.select(saved); },
      error: (error) => { this.alerts.error(error); this.error.set('Unable to add the schedule.'); },
    });
  }
  confirmDelete(schedule: Schedule): void { if (this.busy() || !this.isLoggedAsAdmin) return; this.pendingDelete.set(schedule); this.dialog()?.open(); }
  delete(): void {
    const schedule = this.pendingDelete(); this.dialog()?.close(); this.pendingDelete.set(null);
    if (!schedule || this.busy()) return;
    this.busy.set(true); this.error.set('');
    this.service.deleteSchedule(this.id, schedule).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.load(false),
      error: (error) => { this.alerts.error(error); this.error.set('Unable to delete the schedule.'); },
    });
  }
}
