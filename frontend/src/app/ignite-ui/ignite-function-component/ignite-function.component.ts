import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IgxButtonDirective, IgxCellTemplateDirective, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxPaginatorComponent, IgxSelectComponent, IgxSelectItemComponent, IRowSelectionEventArgs } from 'igniteui-angular';
import { first, finalize, forkJoin } from 'rxjs';
import { toDateTime } from '../../core/helpers/date-time';
import { Account, Role } from '../../entities';
import { AgentTaskConfig } from '../../entities/agenttaskconfig';
import { Task } from '../../entities/task';
import { AccountService, AlertService } from '../../services';
import { UnavailabilityComponent } from '../unavailability-component/unavailability.component';

@Component({
  selector: 'app-account-functions',
  host: { '[class.embedded]': '!!accountId()' },
  imports: [ReactiveFormsModule, IgxButtonDirective, IgxCellTemplateDirective, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxPaginatorComponent, IgxSelectComponent, IgxSelectItemComponent, UnavailabilityComponent],
  templateUrl: './ignite-function.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IgniteFunctionComponent implements OnInit {
  private readonly service = inject(AccountService);
  private readonly alerts = inject(AlertService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly accountId = input<string | null>(null);
  readonly dialog = viewChild<IgxDialogComponent>('dialog');
  get id(): string { return this.accountId() ?? this.route.snapshot.paramMap.get('id') ?? ''; }
  readonly account = signal<Account | null>(null);
  readonly possibleTasks = signal<AgentTaskConfig[]>([]);
  readonly userTasks = signal<Task[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly pendingDelete = signal<Task | null>(null);
  readonly pendingUpdate = signal<Task | null>(null);
  readonly affectedAccounts = signal<Account[]>([]);
  readonly isLoggedAsAdmin = this.service.isAdmin();
  readonly form = new FormGroup({
    function: new FormControl('', { nonNullable: true, validators: Validators.required }),
    preferredTime: new FormControl(new Date().toTimeString().slice(0, 5), { nonNullable: true, validators: Validators.required }),
    groupTask: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    this.form.controls.function.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onTaskChanged());
  }

  ngOnInit(): void {
    forkJoin({ account: this.service.getById(this.id).pipe(first()), tasks: this.service.getAllAgentTaskConfigs().pipe(first()) }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ account, tasks }) => {
        this.account.set(account);
        this.userTasks.set(account.userFunctions.slice());
        this.possibleTasks.set(tasks);
        this.form.controls.function.setValue(tasks[0]?.agentTaskStr ?? '');
        this.loading.set(false);
      },
      error: (error) => { this.loading.set(false); this.error.set('Unable to load account tasks.'); this.alerts.error(error); },
    });
  }

  get isAdmin(): boolean { return this.account()?.role === Role.Admin; }
  get isGroupTaskSelected(): boolean { return this.possibleTasks().some((task) => task.agentTaskStr === this.form.controls.function.value && task.isGroup); }

  onTaskChanged(): void {
    const group = this.isGroupTaskSelected ? this.userTasks().find((task) => task.userFunction === this.form.controls.function.value)?.group ?? '' : '';
    this.form.controls.groupTask.setValue(group);
  }

  select(task: Task): void {
    const time = toDateTime(task.preferredTime, 'H:mm');
    this.form.setValue({ function: task.userFunction, groupTask: task.group ?? '', preferredTime: time.isValid ? time.toFormat('HH:mm') : '' });
  }

  rowSelectionChanging(event: IRowSelectionEventArgs): void {
    const task = event.newSelection[0] as Task | undefined;
    if (task) this.select(task);
  }

  onAddTask(): void {
    if (this.busy() || !this.isLoggedAsAdmin || this.isAdmin) return;
    this.form.markAllAsTouched();
    if (this.form.invalid || (this.isGroupTaskSelected && !this.form.controls.groupTask.value.trim())) return;
    const values = this.form.getRawValue();
    const task: Task = { userFunction: values.function, preferredTime: values.preferredTime, group: this.isGroupTaskSelected ? values.groupTask : '', isGroup: this.isGroupTaskSelected, highlighted: false, isDeleting: false };
    this.alerts.clear();
    this.error.set('');
    this.busy.set(true);
    this.service.testAddFunction(this.id, task).pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (accounts) => {
        if (accounts?.length) { this.affectedAccounts.set(accounts); this.pendingUpdate.set(task); this.busy.set(false); this.dialog()?.open(); }
        else this.save(task);
      },
      error: (error) => { this.busy.set(false); this.alerts.error(error); this.error.set('Unable to check the task.'); },
    });
  }

  confirmUpdate(): void { const task = this.pendingUpdate(); this.dialog()?.close(); this.pendingUpdate.set(null); if (task) this.save(task); }
  private save(task: Task): void {
    this.busy.set(true);
    this.service.addFunction(this.id, task).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (account) => { this.account.set(account); this.userTasks.set(account.userFunctions.slice()); const saved = account.userFunctions.find((item) => item.userFunction === task.userFunction && item.group === task.group); if (saved) this.select(saved); },
      error: (error) => { this.alerts.error(error); this.error.set('Unable to save the task.'); },
    });
  }
  confirmDelete(task: Task): void { if (this.busy() || !this.isLoggedAsAdmin) return; this.pendingDelete.set(task); this.dialog()?.open(); }
  closeDialog(): void { this.dialog()?.close(); this.pendingDelete.set(null); this.pendingUpdate.set(null); }
  delete(): void {
    const task = this.pendingDelete();
    this.closeDialog();
    if (!task || this.busy()) return;
    this.busy.set(true); this.error.set('');
    this.service.deleteFunction(this.id, task).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (account) => { this.account.set(account); this.userTasks.set(account.userFunctions.slice()); },
      error: (error) => { this.alerts.error(error); this.error.set('Unable to delete the task.'); },
    });
  }
}
