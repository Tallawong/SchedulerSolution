import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterEveryRender, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { IgxTreeComponent, IgxTreeNode, IgxTreeNodeComponent } from 'igniteui-angular';
import { first } from 'rxjs';
import { Account } from '../../entities';
import { AccountService } from '../../services';
import { IgniteAccountEditComponent } from '../../core/ignite-controls/ignite-account-edit.component';
import { FunctionComponent } from '../ignite-admin/function.component';
import { ScheduleAllocatorComponent } from '../ignite-admin/schedule.allocator.component';
import { TreeSelectionService, TreeViewState } from './tree-selection.service';

@Component({
  selector: 'app-main-tree',
  imports: [IgxTreeComponent, IgxTreeNodeComponent, IgniteAccountEditComponent, FunctionComponent, ScheduleAllocatorComponent],
  templateUrl: './main-tree-component.html',
  styleUrl: './main-tree-component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainTreeComponent {
  private readonly accountService = inject(AccountService);
  private readonly treeSelection = inject(TreeSelectionService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly editor = viewChild(IgniteAccountEditComponent);
  private readonly functionsEditor = viewChild(FunctionComponent);
  private readonly schedulesEditor = viewChild(ScheduleAllocatorComponent);
  private readonly tree = viewChild(IgxTreeComponent);
  private readonly treePanel = viewChild<ElementRef<HTMLElement>>('treePanel');
  private readonly roleNodes = viewChildren<IgxTreeNodeComponent<undefined>>('roleNode');
  private readonly accountNodes = viewChildren<IgxTreeNodeComponent<Account>>('accountNode');
  private pendingScrollTop: number | null = null;
  readonly restoredState = signal<TreeViewState | null>(null);

  readonly accounts = signal<Account[]>([]);
  readonly selectedAccount = signal<Account | null>(null);
  readonly panel = signal<'account' | 'functions' | 'schedules'>('account');
  readonly panelBusy = computed(() => !!this.editor()?.saving() || !!this.functionsEditor()?.busy() || !!this.schedulesEditor()?.busy());
  readonly loading = signal(true);
  readonly error = signal('');
  readonly groups = computed(() => {
    const grouped = new Map<string, Account[]>();
    for (const account of this.accounts()) {
      const role = account.role || 'Unassigned';
      const accounts = grouped.get(role) ?? [];
      accounts.push(account);
      grouped.set(role, accounts);
    }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([role, accounts]) => ({
      role,
      accounts: accounts.sort((a, b) => this.accountName(a).localeCompare(this.accountName(b))),
    }));
  });

  constructor() {
    afterEveryRender(() => {
      const panel = this.treePanel()?.nativeElement;
      if (panel && !this.loading() && this.pendingScrollTop !== null) {
        panel.scrollTop = this.pendingScrollTop;
        this.pendingScrollTop = null;
      }
    });
    this.accountService.getAll().pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (accounts) => {
        this.accounts.set(accounts);
        const state = this.treeSelection.takeState();
        this.restoredState.set(state);
        this.pendingScrollTop = state?.scrollTop ?? null;
        this.selectedAccount.set(accounts.find((account) => account.id === state?.selectedId) ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.error.set('Unable to load accounts.');
      },
    });
  }

  accountName(account: Account): string {
    return [account.firstName, account.lastName].filter(Boolean).join(' ') || account.email || 'Unnamed account';
  }

  accountLabel(account: Account): string {
    const name = [account.firstName, account.lastName].filter(Boolean).join(' ');
    return account.email ? (name ? `${account.email} (${name})` : account.email) : name || 'Unnamed account';
  }

  accountNodeActivated(node: IgxTreeNode<Account | undefined>): void {
    if (!node.data) return;
    const account = node.data;
    if (account.id !== this.selectedAccount()?.id) this.selectAccount(account);
    const selectedId = this.selectedAccount()?.id;
    if (selectedId && account?.id !== selectedId) {
      const selectedNode = this.tree()?.findNodes(selectedId, (id, candidate) => candidate.data?.id === id)?.[0];
      if (selectedNode) selectedNode.active = true;
    }
  }

  selectAccount(account: Account): void {
    if (this.panelBusy()) return;
    if (this.selectedAccount()?.id === account.id && this.panel() === 'account') return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before selecting another account.');
      return;
    }
    this.selectedAccount.set(account);
    this.panel.set('account');
    this.error.set('');
  }

  private rememberTree(selectedId: string | null): void {
    const groups = this.groups();
    this.treeSelection.remember(selectedId, {
      expandedRoles: this.roleNodes().flatMap((node, index) => node.expanded && groups[index] ? [groups[index].role] : []),
      expandedAccounts: this.accountNodes().flatMap((node) => node.expanded && node.data ? [node.data.id] : []),
      scrollTop: this.treePanel()?.nativeElement.scrollTop ?? 0,
    });
  }

  accountSaved(account: Account): void {
    this.accounts.update((accounts) => accounts.map((item) => item.id === account.id ? account : item));
    this.selectedAccount.set(account);
    this.error.set('');
  }

  openWorkflow(path: string): void {
    if (this.panelBusy()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.rememberTree(this.selectedAccount()?.id ?? null);
    void this.router.navigate(['/accounts/tree', path]);
  }

  openAccountWorkflow(account: Account, path: 'functions' | 'schedules'): void {
    if (this.panelBusy()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.selectedAccount.set(account);
    this.panel.set(path);
    this.error.set('');
  }

  activateWorkflowKey(event: KeyboardEvent, account: Account, path: 'functions' | 'schedules'): void {
    event.stopPropagation();
    if (event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    this.openAccountWorkflow(account, path);
  }
}
