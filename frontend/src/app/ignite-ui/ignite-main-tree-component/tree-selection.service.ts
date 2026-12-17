import { Injectable, inject } from '@angular/core';
import { AccountService } from '../../services';

export interface TreeViewState {
  selectedId: string | null;
  expandedRoles: string[];
  expandedAccounts: string[];
  scrollTop: number;
}

/**
 * Temporarily retains the selected account, expanded nodes, and scroll position
 * for restoring the Accounts tree after navigation. State is cleared when
 * consumed or when the signed-in account changes or signs out.
 *
 * Admin layouts were checked against a 1366 × 768 desktop viewport; panel
 * dimensions are controlled by their styles, not by this service.
 */
@Injectable({ providedIn: 'root' })
export class TreeSelectionService {
  private readonly accountService = inject(AccountService);
  private state: TreeViewState | null = null;
  private ownerId: string | null = null;

  constructor() {
    this.accountService.account.subscribe((account) => {
      if (!account || (this.ownerId !== null && this.ownerId !== account.id)) {
        this.state = null;
      }
      this.ownerId = account?.id ?? null;
    });
  }

  remember(id: string | null, view?: Omit<TreeViewState, 'selectedId'>): void {
    this.state = { selectedId: id, expandedRoles: view?.expandedRoles.slice() ?? [], expandedAccounts: view?.expandedAccounts.slice() ?? [], scrollTop: view?.scrollTop ?? 0 };
  }

  take(): string | null {
    return this.takeState()?.selectedId ?? null;
  }

  takeState(): TreeViewState | null {
    const state = this.state;
    this.state = null;
    return state;
  }
}
