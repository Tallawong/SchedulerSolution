import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IgxButtonDirective, IgxCheckboxComponent, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxCellTemplateDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxPaginatorComponent, IRowSelectionEventArgs } from 'igniteui-angular';
import { first, finalize } from 'rxjs';
import { AgentTaskConfig } from '../../entities/agenttaskconfig';
import { AccountService } from '../../services';

@Component({
  selector: 'app-ignite-tasks',
  imports: [ReactiveFormsModule, RouterLink, IgxButtonDirective, IgxCheckboxComponent, IgxColumnComponent, IgxDialogComponent, IgxGridComponent, IgxCellTemplateDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxPaginatorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ignite-tasks.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
})
export class IgniteTasksComponent {
  private readonly service = inject(AccountService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder).nonNullable;
  readonly dialog = viewChild(IgxDialogComponent);
  readonly tasks = signal<AgentTaskConfig[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly pendingDelete = signal<AgentTaskConfig | null>(null);
  readonly form = this.fb.group({ name: ['', Validators.required], isGroup: [false] });

  constructor() {
    this.service.getAllAgentTaskConfigs().pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (tasks) => { this.tasks.set(tasks); this.loading.set(false); },
      error: () => { this.error.set('Unable to load tasks.'); this.loading.set(false); },
    });
  }

  select(task: AgentTaskConfig): void {
    this.form.setValue({ name: task.agentTaskStr, isGroup: task.isGroup });
  }

  rowSelectionChanging(event: IRowSelectionEventArgs): void {
    if (this.busy()) { event.cancel = true; return; }
    const task = event.newSelection[0] as AgentTaskConfig | undefined;
    if (task) this.select(task);
  }

  save(): void {
    if (this.busy() || this.form.invalid) { this.form.markAllAsTouched(); return; }
    const { name, isGroup } = this.form.getRawValue();
    const task: AgentTaskConfig = { agentTaskStr: name, isGroup, highlighted: true, isDeleting: false };
    this.busy.set(true);
    this.error.set('');
    this.service.updateAgentTaskConfig(name, task).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (tasks) => this.tasks.set(tasks),
      error: () => this.error.set('Unable to save the task.'),
    });
  }

  confirmDelete(task: AgentTaskConfig): void { this.pendingDelete.set(task); this.dialog()?.open(); }
  delete(): void {
    const task = this.pendingDelete();
    this.dialog()?.close();
    if (!task || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.service.deleteAgentTaskConfig(task.agentTaskStr).pipe(first(), finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.tasks.update((tasks) => tasks.filter((item) => item.agentTaskStr !== task.agentTaskStr)); this.pendingDelete.set(null); },
      error: () => this.error.set('Unable to delete the task.'),
    });
  }
}
