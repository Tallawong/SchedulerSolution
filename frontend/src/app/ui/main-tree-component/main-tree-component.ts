import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { IgxButtonDirective, IgxTreeComponent, IgxTreeNode, IgxTreeNodeComponent } from 'igniteui-angular';
import { first } from 'rxjs';
import { Account } from '../../entities';
import { AccountService } from '../../services';
import { IgniteAccountEditComponent } from '../../core/ignite-controls/ignite-account-edit.component';
import { TreeSelectionService } from './tree-selection.service';

@Component({
  selector: 'app-main-tree',
  imports: [IgxButtonDirective, IgxTreeComponent, IgxTreeNodeComponent, IgniteAccountEditComponent],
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
  private readonly tree = viewChild(IgxTreeComponent);

  readonly accounts = signal<Account[]>([]);
  readonly selectedAccount = signal<Account | null>(null);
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
    this.accountService.getAll().pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (accounts) => {
        this.accounts.set(accounts);
        const selectedId = this.treeSelection.take();
        this.selectedAccount.set(accounts.find((account) => account.id === selectedId) ?? null);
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
    const account = node.data;
    if (account) this.selectAccount(account);
    const selectedId = this.selectedAccount()?.id;
    if (selectedId && account?.id !== selectedId) {
      const selectedNode = this.tree()?.findNodes(selectedId, (id, candidate) => candidate.data?.id === id)?.[0];
      if (selectedNode) selectedNode.active = true;
    }
  }

  selectAccount(account: Account): void {
    if (this.selectedAccount()?.id === account.id || this.editor()?.saving()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before selecting another account.');
      return;
    }
    this.selectedAccount.set(account);
    this.error.set('');
  }

  accountSaved(account: Account): void {
    this.accounts.update((accounts) => accounts.map((item) => item.id === account.id ? account : item));
    this.selectedAccount.set(account);
    this.error.set('');
  }

  openWorkflow(path: string): void {
    if (this.editor()?.saving()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.treeSelection.remember(this.selectedAccount()?.id ?? null);
    void this.router.navigate(['/accounts/tree', path]);
  }
}
