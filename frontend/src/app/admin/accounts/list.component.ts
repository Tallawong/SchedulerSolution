import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSort, Sort, SortDirection, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource,
  MatTable,
  MatColumnDef,
  MatHeaderCellDef,
  MatHeaderCell,
  MatCellDef,
  MatCell,
  MatHeaderRowDef,
  MatHeaderRow,
  MatRowDef,
  MatRow,
} from '@angular/material/table';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import { first } from 'rxjs/operators';
import { Account, Role } from 'src/app/entities';
import { AccountService, AlertService } from 'src/app/services';
import { NgbdModalConfirmComponent } from './ngbd-modal-confirm/ngbd-modal-confirm.component';
import { NgbdModalOptionsComponent } from './ngbd-modal-options/ngbd-modal-options.component';
import { NgClass } from '@angular/common';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

const COLUMNS_SCHEMA = [
  {
    key: 'name',
    type: 'text',
    label: 'Name',
  },
  {
    key: 'email',
    type: 'text',
    label: 'Email',
  },
  {
    key: 'dob',
    type: 'text',
    label: 'DOB',
  },
  {
    key: 'role',
    type: 'text',
    label: 'Role',
  },
  {
    key: 'action',
    type: 'text',
    label: 'Action',
  },
];

@Component({
  templateUrl: 'list.component.html',
  styleUrls: ['./list.component.less'],
  imports: [
    RouterLink,
    RouterLinkActive,
    NgClass,
    MatFormField,
    MatLabel,
    MatInput,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatSortHeader,
    MatCellDef,
    MatCell,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatPaginator,
  ],
})
export class ListComponent implements OnInit, AfterViewInit {
  private modalService = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private scheduleAvailabilityRequest?: Subscription;
  @ViewChild('paginator') paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;

  dataSource: MatTableDataSource<Account> = new MatTableDataSource<Account>([]);
  displayedColumns: string[] = COLUMNS_SCHEMA.map((col) => col.key);
  columnsSchema = COLUMNS_SCHEMA;

  accounts = signal<Account[]>([]);
  readonly hasSchedules = signal(false);
  autoEmail: boolean = false;
  isDeleting: boolean = false;

  static pageSize: number;
  static pageIndex: number;

  generatingSchedules: boolean = false;
  uploadProgress: number = 0;
  downloadingSchedules: boolean = false;

  constructor(
    private accountService: AccountService,
    private alertService: AlertService,
    private router: Router,
  ) {}
  ngOnInit() {
    this.refreshScheduleAvailability();
  }
  ngAfterViewInit(): void {
    setTimeout(() => {
      this.dataSource = new MatTableDataSource();
      this.dataSource.paginator = this.paginator;
      this.dataSource.sort = this.sort;

      this.refreshList();
    }, 0);
  }

  onRowSelected(contact: Account, event: MouseEvent) {
    if (event.ctrlKey) {
      if (contact.highlighted) {
        contact.highlighted = false;
        return;
      }
    }
    this.selectRow(contact);
  }
  private sortInAscNameOrder() {
    const sortState: Sort = { active: 'name', direction: 'asc' };
    this.sort.active = sortState.active;
    this.sort.direction = sortState.direction;
    this.sort.sortChange.emit(sortState);
  }
  private selectRow(contact: Account) {
    for (let index = 0; index < this.accounts().length; index++) {
      const element = this.accounts()[index];
      if (element.highlighted) element.highlighted = false;

      if (this.isSameAccount(contact, element)) {
        const pageNumber = Math.floor(index / this.paginator.pageSize);
        this.paginator.pageIndex = pageNumber;

        this.paginator.page.next({
          pageIndex: pageNumber,
          pageSize: this.paginator.pageSize,
          length: this.paginator.length,
        } as PageEvent);
      }
    }
    contact.highlighted = true;
  }
  isSameAccount(a1: Account, a2: Account): boolean {
    console.assert(a1 != null && a2 != null, 'One of the accounts is null');
    return a1.email == a2.email && a1.dob == a2.dob;
  }

  /* I am not sure if we need 'input' parameter - keep it for now*/
  applyFilter(input: HTMLInputElement) {
    let filterValue = input.value;
    filterValue = filterValue.trim(); // Remove whitespace
    filterValue = filterValue.toLowerCase(); // Datasource defaults to lowercase matches
    this.dataSource.filter = filterValue;
  }

  private refreshScheduleAvailability() {
    this.scheduleAvailabilityRequest?.unsubscribe();
    this.hasSchedules.set(false);
    this.scheduleAvailabilityRequest = this.accountService
      .getAllDates()
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dates) => this.hasSchedules.set(dates.scheduleDateTimes.length > 0),
        error: (error) => this.alertService.error(error),
      });
  }

  private refreshList() {
    this.accountService
      .getAll()
      .pipe(first())
      .subscribe((accounts) => {
        this.accounts.set(accounts);
        this.dataSource.data = this.accounts();
        this.paginator.pageIndex = ListComponent.pageIndex;
        this.paginator.pageSize = ListComponent.pageSize;

        // Initial sort by 'name' is asc order
        this.sortInAscNameOrder();
      });
    this.accountService
      .getAutoEmail()
      .pipe(first())
      .subscribe((autoEmail: boolean) => {
        this.autoEmail = autoEmail;
      });
  }

  deleteAccount(id: string) {
    // Reset alerts on delete
    this.alertService.clear();

    const modalRef = this.modalService.open(NgbdModalConfirmComponent);
    modalRef.componentInstance.titleStr = 'User Account Deletion';
    modalRef.componentInstance.bodyQuestionStr =
      'Are you sure you want to delete user account profile?';
    modalRef.componentInstance.bodyInfoStr =
      'All information associated with the user profile will be permanently deleted (except Administrator accounts).';
    modalRef.result
      .then(() => {
        const account = this.accounts().find((x) => x.id === id);
        if (!account) return;
        account.isDeleting = true;
        this.accountService
          .delete(id)
          .pipe(first())
          .subscribe({
            next: () => {
              this.refreshList();
              this.refreshScheduleAvailability();
            },
            complete: () => {
              //this.alertService.info("Data Saved");
            },
            error: (error) => {
              this.alertService.error(error);
            },
          });
      })
      .catch(() => {
        this.alertService.clear();
      });
  }

  public get RoleAdminEnum() {
    return Role.Admin;
  }
  public onDeleteAllUserAccounts() {
    // Reset alerts on delete
    this.alertService.clear();

    const modalRef = this.modalService.open(NgbdModalConfirmComponent);
    modalRef.componentInstance.titleStr = 'User Accounts Deletion';
    modalRef.componentInstance.bodyQuestionStr =
      'Are you sure you want to delete user account profiles?';
    modalRef.componentInstance.bodyInfoStr =
      'All information associated with the user profiles will be permanently deleted (except Administrator accounts) (except Administrator accounts).';

    modalRef.result
      .then(() => {
        const modalRef = this.modalService.open(NgbdModalOptionsComponent, {
          backdrop: 'static',
          centered: true,
          windowClass: 'modalClass',
          keyboard: false,
        });

        this.accountService
          .deleteAllUserAccounts()
          .pipe(first())
          .subscribe({
            next: (accounts) => {
              this.refreshList();
              this.refreshScheduleAvailability();
              console.log(accounts);
            },
            complete: () => {
              //this.alertService.info("Done");
              this.isDeleting = false;
              modalRef.close();
            },
            error: (error) => {
              this.alertService.error(error);
              this.isDeleting = false;
              modalRef.close();
            },
          });
      })
      .catch(() => {
        this.isDeleting = false;
      });
  }
  public onChangeAutoEmail(event: Event) {
    this.accountService
      .setAutoEmail((event.target as HTMLInputElement).checked)
      .pipe(first())
      .subscribe({
        next: (autoEmail: boolean) => {
          //tr.click();
          this.autoEmail = autoEmail;
        },
        complete: () => {
          //this.alertService.info("Done");
        },
        error: (error) => {
          this.alertService.error(error);
        },
      });
  }
  public get Role() {
    return Role;
  }
  generateSchedules() {
    this.alertService.clear();
    this.generatingSchedules = true;
    const modalRef = this.modalService.open(NgbdModalOptionsComponent, {
      backdrop: 'static',
      centered: true,
      windowClass: 'modalClass',
      keyboard: false,
    });

    this.accountService
      .generateSchedules()
      .pipe(first())
      .subscribe({
        complete: () => {
          this.refreshScheduleAvailability();
          this.generatingSchedules = false;
          this.changeDetector.markForCheck();
          modalRef.close();
        },
        error: (error) => {
          modalRef.close();
          this.alertService.error(error);
          this.refreshScheduleAvailability();
          this.generatingSchedules = false;
          this.changeDetector.markForCheck();
        },
      });
  }
  downloadSchedules() {
    this.downloadingSchedules = true;

    const modalRef = this.modalService.open(NgbdModalOptionsComponent, {
      backdrop: 'static',
      centered: true,
      windowClass: 'modalClass',
      keyboard: false,
    });

    this.accountService.downloadSchedulesFile().subscribe({
      next: (data) => {
        const file = new Blob([data], { type: 'application/pdf' });
        const fileURL = URL.createObjectURL(file);

        // if you want to open PDF in new tab
        window.open(fileURL);
        const a = document.createElement('a');
        a.href = fileURL;
        a.target = '_blank';
        a.download = 'Schedules.pdf';
        document.body.appendChild(a);
        a.click();
      },
      complete: () => {
        //this.router.navigate(['../'], { relativeTo: this.route });
        this.downloadingSchedules = false;
        this.changeDetector.markForCheck();
        modalRef.close();
      },
      error: (error) => {
        this.alertService.error(error);
        this.downloadingSchedules = false;
        this.changeDetector.markForCheck();
        modalRef.close();
      },
    });
  }
  onChangePageSettings(event: PageEvent) {
    ListComponent.pageSize = event.pageSize;
    ListComponent.pageIndex = event.pageIndex;
  }

  sortData($event: Sort) {
    if ($event.active == this.displayedColumns[0]) {
      // name
      this.accounts().sort((a, b) => {
        if ($event.direction == ('asc' as SortDirection)) {
          return a.role.localeCompare(b.role) == 0
            ? a.firstName.localeCompare(b.firstName)
            : a.role.localeCompare(b.role);
        } else {
          return b.role.localeCompare(a.role) == 0
            ? b.firstName.localeCompare(a.firstName)
            : b.role.localeCompare(a.role);
        }
      });
    } else if ($event.active == this.displayedColumns[1]) {
      // email
      this.accounts().sort((a, b) => {
        if ($event.direction == ('asc' as SortDirection)) {
          return Number(a.email) - Number(b.email);
        } else {
          return Number(b.email) - Number(a.email);
        }
      });
    }
  }
  get pageSize() {
    return ListComponent.pageSize;
  }
  get pageIndex() {
    return ListComponent.pageIndex;
  }
}
