import { ChangeDetectorRef, Component, computed, inject, OnDestroy, OnInit, signal, viewChild, WritableSignal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { IGX_CARD_DIRECTIVES, IGX_GRID_DIRECTIVES, IGX_INPUT_GROUP_DIRECTIVES, IGX_PAGINATOR_DIRECTIVES, IGX_SELECT_DIRECTIVES, IGX_TABS_DIRECTIVES, IgxButtonDirective, IgxChipComponent, IgxDialogComponent, IgxIconComponent, IgxPaginatorComponent, IgxSnackbarComponent, IGridCellEventArgs } from 'igniteui-angular';
import { Subject, takeUntil } from 'rxjs';
import { Router } from '@angular/router';
import { AccountService, AlertService } from '../../services';
import { Account } from '../../entities';
import { CellDetails, CellDetailsDialogComponent } from './cell-details-dialog.component';

@Component({
  imports: [ReactiveFormsModule, IgxButtonDirective, IgxChipComponent, IgxDialogComponent, IgxIconComponent, IgxSnackbarComponent, IGX_CARD_DIRECTIVES, IGX_GRID_DIRECTIVES, IGX_INPUT_GROUP_DIRECTIVES, IGX_PAGINATOR_DIRECTIVES, IGX_SELECT_DIRECTIVES, IGX_TABS_DIRECTIVES, CellDetailsDialogComponent],
  selector: 'app-main-list-component',
  styleUrl: './main-list-component.css',
  templateUrl: './main-list-component.html',
})
export class MainListComponent implements OnInit, OnDestroy {
  private readonly destroy$ = new Subject<void>();
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly paginator = viewChild(IgxPaginatorComponent);
  private readonly rowDetailsDialog = viewChild.required<IgxDialogComponent>('rowDetailsDialog');
  private readonly searchTerm = signal('');
  private changeDetectorRef: ChangeDetectorRef = inject(ChangeDetectorRef);
  public accounts: WritableSignal<Account[]> = signal<Account[]>([]);
  public readonly filteredAccounts = computed(() => {
    const term = this.searchTerm();
    const accounts = this.accounts();
    if (!term) return accounts;

    return accounts.filter(account =>
      [`${account.firstName} ${account.lastName}`, account.email, account.dob, account.role]
        .some(value => value != null && String(value).toLowerCase().includes(term)),
    );
  });
  public readonly selectedCell = signal<CellDetails | null>(null);
  public readonly selectedRow = signal<Account | null>(null);
  public readonly pageSizes = [10, 25, 50, 100];
  public readonly searchQuery = new FormControl('', { nonNullable: true });
  public readonly category = new FormControl<string | null>(null);
  public readonly status = new FormControl<string | null>(null);

  constructor(
    private accountService: AccountService,
    private alertService: AlertService,
    private router: Router,
  ) { }

  onCellSelected(event: IGridCellEventArgs): void {
    this.selectedCell.set({
      column: event.cell.column.header || event.cell.column.field,
      value: event.cell.value == null ? '(empty)' : String(event.cell.value),
    });
  }

  onRowDoubleClick(event: IGridCellEventArgs): void {
    const account = this.accounts().find(row => row.id === event.cell.row.key);
    if (!account) return;

    this.selectedRow.set(account);
    this.rowDetailsDialog().open();
  }

  clearSelectedCell(): void {
    this.selectedCell.set(null);
  }

  ngOnInit(): void {
    this.searchQuery.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(value => {
      this.searchTerm.set(value.trim().toLowerCase());
      this.clearSelectedCell();
      this.paginator()?.paginate(0);
    });

    this.accountService.getAll().pipe(takeUntil(this.destroy$)).subscribe(

      data => {
        this.accounts.set(data.map(a => ({
          ...a,
          fullName: `${a.firstName} ${a.lastName}`
        })));
        let test = this.accounts();
        //this.accounts = newArray;
        this.changeDetectorRef.markForCheck();
      }
    );
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
