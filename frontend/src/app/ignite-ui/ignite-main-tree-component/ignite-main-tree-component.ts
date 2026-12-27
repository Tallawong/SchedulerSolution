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
import { NgTemplateOutlet } from '@angular/common';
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
import { Subscription, finalize, first, firstValueFrom } from 'rxjs';
import { Account, Role } from '../../entities';
import { getErrorMessage } from '../../core/helpers/error-message';
import { AccountService, AlertService } from '../../services';
import { NgbdModalOptionsComponent } from '../../accounts.management/ngbd-modal-options/ngbd-modal-options.component';
import { IgniteAccountEditComponent } from '../ignite-edit-account-component/ignite-edit-account.component';
import { IgniteFunctionComponent } from '../ignite-function-component/ignite-function.component';
import {
  CreatedAccount,
  IgniteCreateAccountComponent,
} from '../ignite-create-account-component/ignite-create-account.component';
import { IgniteScheduleAllocatorComponent } from '../ignite-schedule-allocator-component/ignite-schedule-allocator.component';
import { UnavailabilityTabComponent } from '../unavailability-component/unavailability-tab.component';
import { TreeSelectionService, TreeViewState } from './tree-selection.service';
import { ACCOUNT_WORKBOOK_EXPORTER, accountExportRows } from './account-tree-export';

@Component({
  selector: 'app-main-tree',
  imports: [
    NgTemplateOutlet,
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
    UnavailabilityTabComponent,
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
  private readonly createAccountWorkbook = inject(ACCOUNT_WORKBOOK_EXPORTER);
  readonly editor = viewChild(IgniteAccountEditComponent);
  readonly deleteDialog = viewChild(IgxDialogComponent);
  private readonly createEditor = viewChild(IgniteCreateAccountComponent);
  private readonly functionsEditor = viewChild(IgniteFunctionComponent);
  private readonly schedulesEditor = viewChild(IgniteScheduleAllocatorComponent);
  private readonly unavailabilityEditor = viewChild(UnavailabilityTabComponent);
  private readonly tree = viewChild(IgxTreeComponent);
  private readonly accountsView = viewChild<ElementRef<HTMLElement>>('accountsView');
  private readonly treePanel = viewChild<ElementRef<HTMLElement>>('treePanel');
  private readonly roleNodes = viewChildren<IgxTreeNodeComponent<undefined>>('roleNode');
  private readonly accountNodes = viewChildren<IgxTreeNodeComponent<Account>>('accountNode');
  private readonly pendingAccountNode =
    viewChild<IgxTreeNodeComponent<undefined>>('pendingAccountNode');
  private pendingScrollTop: number | null = null;
  private pendingExpandedRole: string | null = null;
  private pendingCreatedScroll: { id: string | null } | null = null;
  private pendingFilterExpansion = false;
  filterExpandedAccounts: string[] | null = null;
  private pendingExpandedAccounts = new Set<string>();
  private lastDraftRole: Role | null = null;
  private scheduleAvailabilityRequest?: Subscription;
  private guardedTreePanel: HTMLElement | null = null;
  private viewportObserver?: ResizeObserver;
  private readonly updateViewHeight = (): void => {
    const view = this.accountsView()?.nativeElement;
    if (!view) return;
    const top = Math.max(0, view.getBoundingClientRect().top + window.scrollY);
    const height = `${Math.max(0, window.innerHeight - top - 16)}px`;
    if (view.style.getPropertyValue('--accounts-available-height') !== height)
      view.style.setProperty('--accounts-available-height', height);
  };
  private readonly guardTreePointer = (event: MouseEvent): void => {
    if (!(event.target instanceof Element) || !event.target.closest('.igx-tree-node__wrapper')) return;
    if (!this.panelBusy() && !this.editor()?.form.dirty && !this.createEditor()?.hasChanges()) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.panelBusy() || event.target.closest('.igx-tree-node__toggle-button') || this.editor()?.error()) return;
    this.error.set(this.createEditor()?.hasChanges()
      ? 'Create the account or discard your changes before leaving.'
      : 'Save or discard your changes before selecting another account.');
  };
  readonly restoredState = signal<TreeViewState | null>(null);

  readonly hasSchedules = signal(false);
  readonly generatingSchedules = signal(false);
  readonly downloadingSchedules = signal(false);
  readonly exportingAccounts = signal(false);
  readonly scheduleError = signal('');
  readonly accounts = signal<Account[]>([]);
  readonly selectedAccount = signal<Account | null>(null);
  readonly selectedRole = signal<Role | null>(null);
  readonly createRole = signal(Role.User);
  readonly createParent = signal<Account | null>(null);
  readonly panel = signal<'account' | 'functions' | 'unavailability' | 'schedules' | 'create'>('account');
  readonly editorTabIndex = computed(() =>
    this.panel() === 'functions' ? 1 : this.panel() === 'unavailability' ? 2 : this.panel() === 'schedules' ? 3 : 0,
  );
  readonly pendingAccount = signal<CreatedAccount | null>(null);
  readonly pendingAccountSelected = signal(false);
  readonly pendingDelete = signal<Account | null>(null);
  readonly pendingDeleteAll = signal(false);
  readonly hasDeletableAccounts = computed(() => this.accounts().some(account => account.role !== Role.Admin));
  readonly deleting = signal(false);
  readonly refreshingAccounts = signal(false);
  readonly draftRole = computed(() => this.createEditor()?.model().role ?? Role.User);
  readonly panelBusy = computed(
    () =>
      this.refreshingAccounts() ||
      this.deleting() ||
      this.generatingSchedules() ||
      this.downloadingSchedules() ||
      this.exportingAccounts() ||
      !!this.editor()?.saving() ||
      !!this.createEditor()?.busy() ||
      !!this.functionsEditor()?.busy() ||
      !!this.schedulesEditor()?.busy() ||
      !!this.unavailabilityEditor()?.editor()?.busy(),
  );
  readonly loading = signal(true);
  readonly error = signal('');
  readonly filter = signal('');
  readonly filterTerm = computed(() => this.filter().trim().toLocaleLowerCase());
  readonly filterExpandedRoles = signal<string[] | null>(null);
  readonly childrenByParent = computed(() => {
    const children = new Map<string, Account[]>();
    for (const account of this.accounts()) {
      if (!account.parentAccountId) continue;
      const siblings = children.get(account.parentAccountId) ?? [];
      siblings.push(account);
      children.set(account.parentAccountId, siblings);
    }
    // TEMP: preserve the API order while investigating account-tree sorting.
    return children;
  });
  readonly visibleAccountIds = computed(() => {
    const term = this.filterTerm();
    if (!term) return null;
    const accounts = new Map(this.accounts().map(account => [account.id, account]));
    const visible = new Set<string>();
    const visitedDescendants = new Set<string>();
    for (const account of accounts.values()) {
      if (!this.accountLabel(account).toLocaleLowerCase().includes(term)) continue;
      let current: Account | undefined = account;
      while (current && !visible.has(current.id)) {
        visible.add(current.id);
        current = current.parentAccountId ? accounts.get(current.parentAccountId) : undefined;
      }
      const descendants = [account];
      while (descendants.length) {
        const descendant = descendants.pop()!;
        if (visitedDescendants.has(descendant.id)) continue;
        visitedDescendants.add(descendant.id);
        visible.add(descendant.id);
        descendants.push(...(this.childrenByParent().get(descendant.id) ?? []));
      }
    }
    const parent = this.createParent();
    let current = this.panel() === 'create' && parent ? parent : undefined;
    while (current && !visible.has(current.id)) {
      visible.add(current.id);
      current = current.parentAccountId ? accounts.get(current.parentAccountId) : undefined;
    }
    return visible;
  });
  readonly groups = computed(() => {
    const grouped = new Map<string, Account[]>();
    const ids = new Set(this.accounts().map(account => account.id));
    for (const account of this.accounts()) {
      if (account.parentAccountId && ids.has(account.parentAccountId)) continue;
      const role = account.role || 'Unassigned';
      const accounts = grouped.get(role) ?? [];
      accounts.push(account);
      grouped.set(role, accounts);
    }
    for (const role of Object.values(Role)) {
      if (!grouped.has(role)) grouped.set(role, []);
    }
    const pending = this.pendingAccount();
    if (pending && !pending.parentAccountId && !grouped.has(pending.role)) grouped.set(pending.role, []);
    const draftRole = this.panel() === 'create' && !this.createParent() ? this.draftRole() : null;
    if (draftRole && !grouped.has(draftRole)) grouped.set(draftRole, []);
    // TEMP: preserve the API order while investigating account-tree sorting.
    return [...grouped.entries()].map(([role, accounts]) => ({ role, accounts }));
  });
  readonly filteredGroups = computed(() => {
    const visible = this.visibleAccountIds();
    if (!visible) return this.groups();
    return this.groups()
      .map(group => ({ ...group, accounts: group.accounts.filter(account => visible.has(account.id)) }))
      .filter(
        group =>
          group.accounts.length > 0 ||
          group.role === Role.User || group.role === Role.Admin ||
          (this.panel() === 'create' && !this.createParent() && group.role === this.draftRole()) ||
          (!this.pendingAccount()?.parentAccountId && group.role === this.pendingAccount()?.role),
      );
  });
  readonly hasMatchingAccounts = computed(() => {
    const term = this.filterTerm();
    return this.accounts().some(account => account.role !== Role.Admin && this.accountLabel(account).toLocaleLowerCase().includes(term));
  });

  visibleChildren(account: Account): Account[] {
    const visible = this.visibleAccountIds();
    return (this.childrenByParent().get(account.id) ?? []).filter(child => !visible || visible.has(child.id));
  }

  setFilter(value: string): void {
    if (!this.filterTerm() && value.trim()) {
      const groups = this.filteredGroups();
      this.filterExpandedRoles.set(
        this.roleNodes().flatMap((node, index) =>
          node.expanded && groups[index] ? [groups[index].role] : [],
        ),
      );
      this.filterExpandedAccounts = this.accountNodes().flatMap(node =>
        node.expanded && node.data ? [node.data.id] : [],
      );
    }
    this.filter.set(value);
    this.pendingFilterExpansion = true;
  }

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.guardedTreePanel?.removeEventListener('pointerdown', this.guardTreePointer, true);
      this.guardedTreePanel?.removeEventListener('mousedown', this.guardTreePointer, true);
      if (this.viewportObserver) {
        this.viewportObserver.disconnect();
        window.removeEventListener('resize', this.updateViewHeight);
      }
    });
    afterEveryRender(() => {
      if (!this.viewportObserver && this.accountsView()) {
        this.viewportObserver = new ResizeObserver(this.updateViewHeight);
        this.viewportObserver.observe(document.body);
        window.addEventListener('resize', this.updateViewHeight);
      }
      this.updateViewHeight();
      const treePanel = this.treePanel()?.nativeElement;
      if (treePanel && treePanel !== this.guardedTreePanel) {
        this.guardedTreePanel?.removeEventListener('pointerdown', this.guardTreePointer, true);
        this.guardedTreePanel?.removeEventListener('mousedown', this.guardTreePointer, true);
        treePanel.addEventListener('pointerdown', this.guardTreePointer, true);
        treePanel.addEventListener('mousedown', this.guardTreePointer, true);
        this.guardedTreePanel = treePanel;
      }
      if (this.pendingFilterExpansion) {
        const expandedRoles = this.filterExpandedRoles() ?? [];
        this.roleNodes().forEach((node, index) => {
          node.expanded =
            !!this.filterTerm() || expandedRoles.includes(this.filteredGroups()[index]?.role);
        });
        this.accountNodes().forEach(node => {
          node.expanded = !!this.filterTerm() || !!(node.data && this.filterExpandedAccounts?.includes(node.data.id));
        });
        this.pendingFilterExpansion = false;
      }
      for (const node of this.accountNodes()) {
        if (node.data && this.pendingExpandedAccounts.has(node.data.id)) {
          node.expanded = true;
          this.pendingExpandedAccounts.delete(node.data.id);
        }
      }
      const draftRole = this.panel() === 'create' && !this.createParent() ? this.draftRole() : null;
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
    if (node.data.id !== this.selectedAccount()?.id) this.selectAccount(node.data);
    const selectedRoleIndex = this.filteredGroups().findIndex(group => group.role === this.selectedRole());
    const selectedNode = this.selectedRole()
      ? this.roleNodes()[selectedRoleIndex]
      : this.accountNodes().find(item => item.data?.id === this.selectedAccount()?.id);
    if (selectedNode && selectedNode !== node) selectedNode.active = true;
  }

  selectRole(role: string): void {
    if ((role !== Role.User && role !== Role.Admin) || this.panelBusy()) return;
    if (this.selectedRole() === role && this.panel() === 'account') return;
    if (this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.editor()?.form.dirty) {
      if (!this.editor()?.error()) this.error.set('Save or discard your changes before selecting another account.');
      return;
    }
    this.selectedAccount.set(null);
    this.selectedRole.set(role);
    this.pendingAccountSelected.set(false);
    this.createParent.set(null);
    this.panel.set('account');
    this.error.set('');
  }

  addAccount(): void {
    if (this.loading() || this.pendingAccountSelected() || this.panel() === 'create' || this.panelBusy()) return;
    if (this.selectedAccount()) this.openCreateAccount(this.selectedAccount());
    else if (this.selectedRole()) this.openCreateAccount();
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
    else if (event.newIndex === 2) this.openAccountWorkflow(account, 'unavailability');
    else if (event.newIndex === 3) this.openAccountWorkflow(account, 'schedules');
    event.cancel = this.editorTabIndex() !== event.newIndex;
  }

  selectTreeAccount(account: Account, node: IgxTreeNodeComponent<Account>): void {
    this.selectAccount(account);
    if (this.selectedAccount()?.id === account.id && this.panel() === 'account' && this.childrenByParent().has(account.id)) {
      node.expanded = true;
    }
  }

  selectAccount(account: Account): void {
    if (this.panelBusy()) return;
    if (this.selectedAccount()?.id === account.id && this.panel() === 'account') return;
    if (this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.editor()?.form.dirty) {
      if (!this.editor()?.error()) this.error.set('Save or discard your changes before selecting another account.');
      return;
    }
    this.selectedAccount.set(account);
    this.selectedRole.set(null);
    this.pendingAccountSelected.set(false);
    this.panel.set('account');
    this.createParent.set(null);
    this.error.set('');
  }

  isAdmin(): boolean { return this.accountService.isAdmin(); }

  private descendantIds(id: string): Set<string> {
    const ids = new Set([id]);
    const pending = [id];
    while (pending.length) {
      for (const child of this.childrenByParent().get(pending.pop()!) ?? []) {
        if (!ids.has(child.id)) {
          ids.add(child.id);
          pending.push(child.id);
        }
      }
    }
    return ids;
  }

  confirmDelete(): void {
    const account = this.selectedAccount();
    if (!account || this.panel() === 'create' || this.pendingAccountSelected() || this.panelBusy())
      return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before deleting the account.');
      return;
    }
    if (this.childrenByParent().has(account.id) && !this.isAdmin()) {
      this.error.set('Only an administrator can delete an account with child accounts.');
      return;
    }
    this.error.set('');
    this.pendingDelete.set(account);
    this.deleteDialog()?.open();
  }

  confirmDeleteAll(): void {
    if (this.panelBusy() || this.panel() === 'create' || this.pendingAccountSelected() || !this.hasDeletableAccounts() || !this.isAdmin()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before deleting accounts.');
      return;
    }
    this.error.set('');
    this.pendingDelete.set(null);
    this.pendingDeleteAll.set(true);
    this.deleteDialog()?.open();
  }

  deleteAllAccounts(): void {
    const confirmed = this.pendingDeleteAll();
    this.cancelDelete();
    if (!confirmed || this.panelBusy() || this.panel() === 'create' || !this.hasDeletableAccounts() || !this.isAdmin()) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before deleting accounts.');
      return;
    }
    this.deleting.set(true);
    this.error.set('');
    this.accountService.deleteAllUserAccounts()
      .pipe(first(), finalize(() => this.deleting.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: accounts => {
          this.accounts.set(accounts);
          this.selectedAccount.set(null);
          this.pendingAccount.set(null);
          this.pendingAccountSelected.set(false);
          this.panel.set('account');
        },
        error: (error: unknown) => {
          const message = getErrorMessage(error, 'Unable to delete accounts.');
          this.error.set(message);
        },
      });
  }

  cancelDelete(): void {
    this.deleteDialog()?.close();
    this.pendingDelete.set(null);
    this.pendingDeleteAll.set(false);
  }

  deleteAccount(): void {
    if (this.pendingDeleteAll()) {
      this.deleteAllAccounts();
      return;
    }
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
    if (this.childrenByParent().has(account.id) && !this.isAdmin()) {
      this.error.set('Only an administrator can delete an account with child accounts.');
      return;
    }
    const deletingIds = this.descendantIds(account.id);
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
          this.accounts.update(accounts => accounts.filter(item => !deletingIds.has(item.id)).map(item =>
            item.spouseAccountId && deletingIds.has(item.spouseAccountId) ? { ...item, spouseAccountId: null } : item));
          this.selectedAccount.set(null);
          this.panel.set('account');
          this.refreshingAccounts.set(true);
          this.accountService.getAll().pipe(first(), finalize(() => this.refreshingAccounts.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
            next: accounts => this.accounts.set(accounts),
            error: () => this.error.set('Account deleted, but the account list could not be refreshed. Reload before making further changes.'),
          });
          this.refreshScheduleAvailability();
        },
        error: (error: unknown) => {
          this.error.set(getErrorMessage(error, 'Unable to delete the account.'));
        },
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
    const spouseChanged = (this.selectedAccount()?.spouseAccountId ?? null) !== (account.spouseAccountId ?? null);
    this.accounts.update(accounts =>
      accounts.map(item => (item.id === account.id ? account : item)),
    );
    this.selectedAccount.set(account);
    this.error.set('');
    if (!spouseChanged) return;
    this.refreshingAccounts.set(true);
    this.accountService.getAll().pipe(first(), finalize(() => this.refreshingAccounts.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: accounts => this.accounts.set(accounts),
      error: () => this.error.set('Account saved, but spouse relationships could not be refreshed. Reload the account list before making further changes.'),
    });
  }

  openCreateAccount(parent: Account | null = null): void {
    if (this.panelBusy()) return;
    if (this.panel() === 'create' && this.createEditor()?.hasChanges()) {
      this.error.set('Create the account or discard your changes before leaving.');
      return;
    }
    if (this.panel() === 'create' && this.createParent()?.id === parent?.id) return;
    if (this.editor()?.form.dirty) {
      this.error.set('Save or discard your changes before leaving the account editor.');
      return;
    }
    this.createParent.set(parent);
    this.createRole.set(parent ? Role.User : this.selectedRole() ?? Role.User);
    if (parent) {
      this.selectedAccount.set(parent);
      this.selectedRole.set(null);
      this.revealAccount(parent);
    }
    this.panel.set('create');
    this.pendingAccountSelected.set(false);
    if (!parent) this.pendingExpandedRole = this.createRole();
    this.error.set('');
  }

  private revealAccount(account: Account): void {
    const accounts = new Map(this.accounts().map(item => [item.id, item]));
    let current: Account | undefined = account;
    const visited = new Set<string>();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      this.pendingExpandedAccounts.add(current.id);
      if (!current.parentAccountId || !accounts.has(current.parentAccountId)) {
        this.pendingExpandedRole = current.role || 'Unassigned';
      }
      current = current.parentAccountId ? accounts.get(current.parentAccountId) : undefined;
    }
  }

  discardCreateAccount(): void {
    if (this.panelBusy()) return;
    this.panel.set('account');
    this.createParent.set(null);
    this.error.set('');
  }

  accountCreated(created: CreatedAccount): void {
    const parent = this.createParent();
    const parentWarning = 'Account created, but its parent relationship could not be confirmed. Do not create it again; check the saved account.';
    this.setFilter('');
    this.panel.set('account');
    this.createParent.set(null);
    this.selectedRole.set(null);
    this.error.set(parent && created.parentAccountId !== parent.id ? parentWarning : '');
    if (parent) this.revealAccount(parent);
    else this.pendingExpandedRole = created.role;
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
            this.error.set(parent && created.parentAccountId !== parent.id ? parentWarning : 'Account created, but the account list has not yet been refreshed.');
            return;
          }
          const selectSaved = created.id
            ? this.selectedAccount()?.id === created.id
            : this.pendingAccountSelected();
          this.accounts.set(accounts);
          this.pendingAccount.set(null);
          this.pendingAccountSelected.set(false);
          if (parent) this.error.set(saved.parentAccountId === parent.id ? '' : parentWarning);
          if (selectSaved) {
            this.selectedAccount.set(saved);
            if (!created.id) this.pendingCreatedScroll = { id: saved.id };
          }
        },
        error: () =>
          this.error.set(parent && created.parentAccountId !== parent.id ? parentWarning : 'Account created, but the account list could not be refreshed.'),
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

  async exportAccounts(): Promise<void> {
    if (this.loading() || this.panelBusy() || !this.isAdmin() || !this.hasMatchingAccounts()) return;
    const term = this.filterTerm();
    this.exportingAccounts.set(true);
    this.error.set('');
    try {
      const accounts = await firstValueFrom(this.accountService.getAll().pipe(takeUntilDestroyed(this.destroyRef)));
      if (this.destroyRef.destroyed) return;
      const rows = accountExportRows(accounts, term, account => this.accountLabel(account));
      if (!rows.length) throw new Error('No matching non-administrator accounts remain to export.');
      const data = await this.createAccountWorkbook(rows);
      if (this.destroyRef.destroyed) return;
      const url = URL.createObjectURL(new Blob([data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Accounts.xlsx';
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
        }
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.alertService.error(error);
        this.error.set('Unable to export accounts to Excel.');
      }
    } finally {
      if (!this.destroyRef.destroyed) this.exportingAccounts.set(false);
    }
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

  openAccountWorkflow(account: Account, path: 'functions' | 'unavailability' | 'schedules'): void {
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
    this.selectedRole.set(null);
    this.pendingAccountSelected.set(false);
    this.panel.set(path);
    this.error.set('');
  }

}
