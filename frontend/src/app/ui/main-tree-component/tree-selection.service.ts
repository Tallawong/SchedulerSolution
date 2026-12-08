import { Injectable, inject } from '@angular/core';
import { AccountService } from '../../services';

export interface TreeViewState {
  selectedId: string | null;
  expandedRoles: string[];
  expandedAccounts: string[];
  scrollTop: number;
}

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
