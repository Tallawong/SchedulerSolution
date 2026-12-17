import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterEveryRender,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import {
  IgxDialogComponent,
  IgxInputDirective,
  IgxInputGroupComponent,
  IgxLabelDirective,
  IgxTreeComponent,
  IgxTreeNode,
  IgxTreeNodeComponent,
} from 'igniteui-angular';
import {
  IgxTabContentComponent,
  IgxTabHeaderComponent,
  IgxTabHeaderLabelDirective,
  IgxTabItemComponent,
  IgxTabsComponent,
  ITabsSelectedIndexChangingEventArgs,
} from 'igniteui-angular/tabs';
import { Subscription, finalize, first } from 'rxjs';
import { Account, Role } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { NgbdModalOptionsComponent } from '../../accounts.management/ngbd-modal-options/ngbd-modal-options.component';
import { IgniteAccountEditComponent } from '../ignite-edit-account-component/ignite-edit-account.component';
import { IgniteFunctionComponent } from '../ignite-function-component/ignite-function.component';
import {
  CreatedAccount,
  IgniteCreateAccountComponent,
} from '../ignite-create-account-component/ignite-create-account.component';
import { IgniteScheduleAllocatorComponent } from '../ignite-schedule-allocator-component/ignite-schedule-allocator.component';
import { TreeSelectionService, TreeViewState } from './tree-selection.service';

@Component({
  selector: 'app-main-tree',
  imports: [
    IgxDialogComponent,
    IgxInputDirective,
    IgxInputGroupComponent,
    IgxLabelDirective,
    IgxTreeComponent,
    IgxTreeNodeComponent,
    IgxTabsComponent,
    IgxTabItemComponent,
    IgxTabHeaderComponent,
    IgxTabHeaderLabelDirective,
    IgxTabContentComponent,
    IgniteAccountEditComponent,
    IgniteCreateAccountComponent,
    IgniteFunctionComponent,
    IgniteScheduleAllocatorComponent,
  ],
  templateUrl: './ignite-main-tree-component.html',
  styleUrl: './ignite-main-tree-component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainTreeComponent {
  private readonly accountService = inject(AccountService);
  private readonly alertService = inject(AlertService);
  private readonly modalService = inject(NgbModal);
  private readonly treeSelection = inject(TreeSelectionService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly editor = viewChild(IgniteAccountEditComponent);
  readonly deleteDialog = viewChild(IgxDialogComponent);
  private readonly createEditor = viewChild(IgniteCreateAccountComponent);
  private readonly functionsEditor = viewChild(IgniteFunctionComponent);
  private readonly schedulesEditor = viewChild(IgniteScheduleAllocatorComponent);
  private readonly tree = viewChild(IgxTreeComponent);
  private readonly treePanel = viewChild<ElementRef<HTMLElement>>('treePanel');
  private readonly roleNodes = viewChildren<IgxTreeNodeComponent<undefined>>('roleNode');
  private readonly accountNodes = viewChildren<IgxTreeNodeComponent<Account>>('accountNode');
  private readonly pendingAccountNode =
    viewChild<IgxTreeNodeComponent<undefined>>('pendingAccountNode');
  private pendingScrollTop: number | null = null;
  private pendingExpandedRole: string | null = null;
  private pendingCreatedScroll: { id: string | null } | null = null;
  private pendingFilterExpansion = false;
  private lastDraftRole: Role | null = null;
  private scheduleAvailabilityRequest?: Subscription;
  readonly restoredState = signal<TreeViewState | null>(null);

  readonly hasSchedules = signal(false);
  readonly generatingSchedules = signal(false);
  readonly downloadingSchedules = signal(false);
  readonly scheduleError = signal('');
  readonly accounts = signal<Account[]>([]);
  readonly selectedAccount = signal<Account | null>(null);
  readonly panel = signal<'account' | 'functions' | 'schedules' | 'create'>('account');
  readonly editorTabIndex = computed(() =>
    this.panel() === 'functions' ? 1 : this.panel() === 'schedules' ? 2 : 0,
  );
  readonly pendingAccount = signal<CreatedAccount | null>(null);
  readonly pendingAccountSelected = signal(false);
  readonly pendingDelete = signal<Account | null>(null);
  readonly deleting = signal(false);
  readonly draftRole = computed(() => this.createEditor()?.model().role ?? Role.User);
  readonly panelBusy = computed(
    () =>
      this.deleting() ||
      this.generatingSchedules() ||
      this.downloadingSchedules() ||
      !!this.editor()?.saving() ||
      !!this.createEditor()?.busy() ||
      !!this.functionsEditor()?.busy() ||
      !!this.schedulesEditor()?.busy(),
  );
  readonly loading = signal(true);
  readonly error = signal('');
  readonly filter = signal('');
  readonly filterTerm = computed(() => this.filter().trim().toLocaleLowerCase());
  readonly filterExpandedRoles = signal<string[] | null>(null);
  readonly groups = computed(() => {
    const grouped = new Map<string, Account[]>();
    for (const account of this.accounts()) {
      const role = account.role || 'Unassigned';
      const accounts = grouped.get(role) ?? [];
      accounts.push(account);
      grouped.set(role, accounts);
    }
    const pendingRole = this.pendingAccount()?.role;
    if (pendingRole && !grouped.has(pendingRole)) grouped.set(pendingRole, []);
    const draftRole = this.panel() === 'create' ? this.draftRole() : null;
    if (draftRole && !grouped.has(draftRole)) grouped.set(draftRole, []);
    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([role, accounts]) => ({
        role,
        accounts: accounts.sort((a, b) => this.accountName(a).localeCompare(this.accountName(b))),
      }));
  });
  readonly filteredGroups = computed(() => {
    const term = this.filterTerm();
    if (!term) return this.groups();
    return this.groups()
      .map(group => ({
        ...group,
        accounts: group.accounts.filter(account =>
          this.accountLabel(account).toLocaleLowerCase().includes(term),
        ),
      }))
      .filter(
        group =>
          group.accounts.length > 0 ||
          (this.panel() === 'create' && group.role === this.draftRole()) ||
          group.role === this.pendingAccount()?.role,
      );
  });
  readonly hasMatchingAccounts = computed(() =>
    this.filteredGroups().some(group => group.accounts.length > 0),
  );

  setFilter(value: string): void {
    if (!this.filterTerm() && value.trim()) {
      const groups = this.filteredGroups();
      this.filterExpandedRoles.set(
        this.roleNodes().flatMap((node, index) =>
          node.expanded && groups[index] ? [groups[index].role] : [],
        ),
      );
    }
    this.filter.set(value);
    this.pendingFilterExpansion = true;
  }

  constructor() {
    afterEveryRender(() => {
      if (this.pendingFilterExpansion) {
        const expandedRoles = this.filterExpandedRoles() ?? [];
        this.roleNodes().forEach((node, index) => {
          node.expanded =
            !!this.filterTerm() || expandedRoles.includes(this.filteredGroups()[index]?.role);
        });
        this.pendingFilterExpansion = false;
      }
      const draftRole = this.panel() === 'create' ? this.draftRole() : null;
      if (draftRole && draftRole !== this.lastDraftRole) this.pendingExpandedRole = draftRole;
      this.lastDraftRole = draftRole;
      if (this.pendingExpandedRole) {
        const index = this.filteredGroups().findIndex(
          group => group.role === this.pendingExpandedRole,
        );
        const node = this.roleNodes()[index];
        if (node) {
          node.expanded = true;
          this.pendingExpandedRole = null;
        }
      }
      const panel = this.treePanel()?.nativeElement;
      if (panel && !this.loading() && this.pendingScrollTop !== null) {
        panel.scrollTop = this.pendingScrollTop;
        this.pendingScrollTop = null;
      }
      const target = this.pendingCreatedScroll;
      if (panel && target) {
        const selected = target.id
          ? this.selectedAccount()?.id === target.id && this.panel() === 'account'
          : this.pendingAccountSelected();
        if (!selected) {
          this.pendingCreatedScroll = null;
        } else {
          const node = target.id
            ? this.accountNodes().find(item => item.data?.id === target.id)
            : this.pendingAccountNode();
          const button = node?.nativeElement.querySelector<HTMLElement>('.account-choice');
          if (node?.parentNode?.expanded && button) {
            const panelRect = panel.getBoundingClientRect();
            const itemRect = button.getBoundingClientRect();
            const top = panelRect.top + panel.clientTop;
            const bottom = top + panel.clientHeight;
            if (itemRect.top < top) panel.scrollTop += itemRect.top - top;
            else if (itemRect.bottom > bottom) panel.scrollTop += itemRect.bottom - bottom;
            this.pendingCreatedScroll = null;
          }
        }
      }
    });
    this.accountService
      .getAll()
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: accounts => {
          this.accounts.set(accounts);
          const state = this.treeSelection.takeState();
          this.restoredState.set(state);
          this.pendingScrollTop = state?.scrollTop ?? null;
          this.selectedAccount.set(
            accounts.find(account => account.id === state?.selectedId) ?? null,
          );
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Unable to load accounts.');
        },
      });
    this.refreshScheduleAvailability();
  }

  accountName(account: Account): string {
    return (
      [account.firstName, account.lastName].filter(Boolean).join(' ') ||
      account.email ||
      'Unnamed account'
    );
  }

  accountLabel(account: Account): string {
    const name = [account.firstName, account.lastName].filter(Boolean).join(' ');
    return account.email
      ? name
        ? `${account.email} (${name})`
        : account.email
      : name || 'Unnamed account';
  }

  accountNodeActivated(node: IgxTreeNode<Account | undefined>): void {
    if (!node.data) return;
    const account = node.data;
    if (account.id !== this.selectedAccount()?.id) this.selectAccount(account);
    const selectedId = this.selectedAccount()?.id;
    if (selectedId && account?.id !== selectedId) {
      const selectedNode = this.tree()?.findNodes(
        selectedId,
        (id, candidate) => candidate.data?.id === id,
      )?.[0];
      if (selectedNode) selectedNode.active = true;
    }
  }

  selectEditorTab(event: ITabsSelectedIndexChangingEventArgs): void {
    if (event.newIndex === this.editorTabIndex()) return;
    const account = this.selectedAccount();
    if (!account || this.panelBusy()) {
      event.cancel = true;
      return;
    }
    if (event.newIndex === 0) this.selectAccount(account);
    else if (event.newIndex === 1) this.openAccountWorkflow(account, 'functions');
    else if (event.newIndex === 2) this.openAccountWorkflow(account, 'schedules');
    event.cancel = this.editorTabIndex() !== event.newIndex;
  }

  selectAccount(account: Account): void {
    if (this.panelBusy()) return;
    if (this.selectedAccount()?.id === account.id && this.panel() === 'account') return;
    if (this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before selecting another account.');
      return;
    }
    this.selectedAccount.set(account);
    this.pendingAccountSelected.set(false);
    this.panel.set('account');
    this.error.set('');
  }

  confirmDelete(): void {
    const account = this.selectedAccount();
    if (!account || this.panel() === 'create' || this.pendingAccountSelected() || this.panelBusy())
      return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before deleting the account.');
      return;
    }
    this.error.set('');
    this.pendingDelete.set(account);
    this.deleteDialog()?.open();
  }

  cancelDelete(): void {
    this.deleteDialog()?.close();
    this.pendingDelete.set(null);
  }

  deleteAccount(): void {
    const account = this.pendingDelete();
    this.cancelDelete();
    if (
      !account ||
      this.panelBusy() ||
      this.selectedAccount()?.id !== account.id ||
      this.panel() === 'create'
    )
      return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before deleting the account.');
      return;
    }
    this.deleting.set(true);
    this.error.set('');
    this.accountService
      .delete(account.id)
      .pipe(
        first(),
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.accounts.update(accounts => accounts.filter(item => item.id !== account.id));
          if (this.selectedAccount()?.id === account.id) {
            this.selectedAccount.set(null);
            this.panel.set('account');
          }
          this.refreshScheduleAvailability();
        },
        error: () => this.error.set('Unable to delete the account.'),
      });
  }

  private rememberTree(selectedId: string | null): void {
    const groups = this.filteredGroups();
    this.treeSelection.remember(selectedId, {
      expandedRoles: this.filterTerm()
        ? (this.filterExpandedRoles() ?? [])
        : this.roleNodes().flatMap((node, index) =>
            node.expanded && groups[index] ? [groups[index].role] : [],
          ),
      expandedAccounts: this.accountNodes().flatMap(node =>
        node.expanded && node.data ? [node.data.id] : [],
      ),
      scrollTop: this.treePanel()?.nativeElement.scrollTop ?? 0,
    });
  }

  accountSaved(account: Account): void {
    this.accounts.update(accounts =>
      accounts.map(item => (item.id === account.id ? account : item)),
    );
    this.selectedAccount.set(account);
    this.error.set('');
  }

  openCreateAccount(): void {
    if (this.panelBusy() || this.panel() === 'create') return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.panel.set('create');
    this.pendingAccountSelected.set(false);
    this.pendingExpandedRole = Role.User;
    this.error.set('');
  }

  discardCreateAccount(): void {
    if (this.panelBusy()) return;
    this.panel.set('account');
    this.error.set('');
  }

  accountCreated(created: CreatedAccount): void {
    this.setFilter('');
    this.panel.set('account');
    this.error.set('');
    this.pendingExpandedRole = created.role;
    this.pendingCreatedScroll = { id: created.id };
    if (created.id) {
      this.pendingAccountSelected.set(false);
      const account = Object.assign(new Account(), created, { id: created.id });
      this.accounts.update(accounts => [
        ...accounts.filter(item => item.id !== account.id),
        account,
      ]);
      this.selectedAccount.set(account);
    } else {
      this.selectedAccount.set(null);
      this.pendingAccount.set(created);
      this.pendingAccountSelected.set(true);
    }
    this.accountService
      .getAll()
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: accounts => {
          const saved = accounts.find(account =>
            created.id
              ? account.id === created.id
              : account.email.toLowerCase() === created.email.toLowerCase() &&
                account.dob === created.dob,
          );
          if (!saved) {
            this.error.set('Account created, but the account list has not yet been refreshed.');
            return;
          }
          const selectSaved = created.id
            ? this.selectedAccount()?.id === created.id
            : this.pendingAccountSelected();
          this.accounts.set(accounts);
          this.pendingAccount.set(null);
          this.pendingAccountSelected.set(false);
          if (selectSaved) {
            this.selectedAccount.set(saved);
            if (!created.id) this.pendingCreatedScroll = { id: saved.id };
          }
        },
        error: () =>
          this.error.set('Account created, but the account list could not be refreshed.'),
      });
  }

  private refreshScheduleAvailability(): void {
    this.scheduleAvailabilityRequest?.unsubscribe();
    this.hasSchedules.set(false);
    this.scheduleAvailabilityRequest = this.accountService.getAllDates()
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: dates => this.hasSchedules.set(dates.scheduleDateTimes.length > 0),
        error: error => {
          this.alertService.error(error);
          this.scheduleError.update(message =>
            [message, 'Unable to check schedule availability.'].filter(Boolean).join(' '),
          );
        },
      });
  }

  generateSchedules(): void {
    if (this.panelBusy()) return;
    this.scheduleAvailabilityRequest?.unsubscribe();
    this.hasSchedules.set(false);
    this.alertService.clear();
    this.scheduleError.set('');
    this.generatingSchedules.set(true);
    const modal = this.modalService.open(NgbdModalOptionsComponent, {
      backdrop: 'static', centered: true, windowClass: 'modalClass', keyboard: false,
    });
    this.accountService.generateSchedules()
      .pipe(first(), finalize(() => {
        this.generatingSchedules.set(false);
        modal.close();
      }), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: generated => {
          if (!generated) this.scheduleError.set('Unable to generate schedules.');
          this.refreshScheduleAvailability();
        },
        error: error => {
          this.alertService.error(error);
          this.scheduleError.set('Unable to generate schedules.');
          this.refreshScheduleAvailability();
        },
      });
  }

  downloadSchedules(): void {
    if (this.panelBusy() || !this.hasSchedules()) return;
    this.alertService.clear();
    this.scheduleError.set('');
    this.downloadingSchedules.set(true);
    const modal = this.modalService.open(NgbdModalOptionsComponent, {
      backdrop: 'static', centered: true, windowClass: 'modalClass', keyboard: false,
    });
    this.accountService.downloadSchedulesFile()
      .pipe(first(), finalize(() => {
        this.downloadingSchedules.set(false);
        modal.close();
      }), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: data => {
          const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
          window.open(url, '_blank');
          const link = document.createElement('a');
          link.href = url;
          link.download = 'Schedules.pdf';
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        error: error => {
          this.alertService.error(error);
          this.scheduleError.set('Unable to download schedules.');
        },
      });
  }

  openScheduleModifier(): void {
    if (!this.hasSchedules()) return;
    this.navigateFromTree(['/accounts/schedule-modify']);
  }

  openWorkflow(path: string): void {
    this.navigateFromTree(['/accounts/tree', path]);
  }

  private navigateFromTree(commands: string[]): void {
    if (this.panelBusy()) return;
    if (this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.rememberTree(this.selectedAccount()?.id ?? null);
    void this.router.navigate(commands);
  }

  openAccountWorkflow(account: Account, path: 'functions' | 'schedules'): void {
    if (this.panelBusy()) return;
    if (this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.selectedAccount.set(account);
    this.pendingAccountSelected.set(false);
    this.panel.set(path);
    this.error.set('');
  }

}
