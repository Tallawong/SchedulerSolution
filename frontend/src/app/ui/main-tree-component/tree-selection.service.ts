import { Injectable, inject } from '@angular/core';
import { AccountService } from '../../services';

@Injectable({ providedIn: 'root' })
export class TreeSelectionService {
  private readonly accountService = inject(AccountService);
  private selectedId: string | null = null;
  private ownerId: string | null = null;

  constructor() {
    this.accountService.account.subscribe((account) => {
      if (!account || (this.ownerId !== null && this.ownerId !== account.id)) {
        this.selectedId = null;
      }
      this.ownerId = account?.id ?? null;
    });
  }

  remember(id: string | null): void {
    this.selectedId = id;
  }

  take(): string | null {
    const id = this.selectedId;
    this.selectedId = null;
    return id;
  }
}
