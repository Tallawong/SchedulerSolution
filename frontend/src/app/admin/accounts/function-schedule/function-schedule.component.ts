import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  signal,
} from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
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
import { ActivatedRoute, Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { first } from 'rxjs/operators';
import { Account } from 'src/app/entities';
import { AgentTaskConfig } from 'src/app/entities/agenttaskconfig';
import { FunctionScheduleData } from 'src/app/entities/functionscheduledata';
import { Schedule } from 'src/app/entities/schedule';
import { User } from 'src/app/entities/user';
import { AccountService, AlertService } from 'src/app/services';
import { Constants } from 'src/app/core/helpers/constants';
import { NgbdModalOptionsComponent } from '../ngbd-modal-options/ngbd-modal-options.component';
import { NgbdModalConfirmComponent } from '../ngbd-modal-confirm/ngbd-modal-confirm.component';
import { MatInput } from '@angular/material/input';
import { NgClass } from '@angular/common';

const COLUMNS_SCHEMA = [
  {
    key: 'firstName',
    type: 'text',
    label: 'First Name',
  },
  {
    key: 'secondName',
    type: 'text',
    label: 'SecondName',
  },
  {
    key: 'email',
    type: 'text',
    label: 'E-mail',
  },
  {
    key: 'dob',
    type: 'text',
    label: 'DateOfBirth',
  },
  {
    key: 'group',
    type: 'text',
    label: 'ScheduleGroup',
  },
  {
    key: 'action',
    type: 'button',
    label: 'Action',
  },
];

@Component({
  selector: 'app-function-schedule',
  templateUrl: './function-schedule.component.html',
  styleUrls: ['./function-schedule.component.less'],
  imports: [
    ReactiveFormsModule,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatSortHeader,
    MatCellDef,
    MatCell,
    MatInput,
    NgClass,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatPaginator,
  ],
})
export class FunctionScheduleComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('paginator') paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;
  @ViewChild(`element`) dateCtrl?: ElementRef;

  @Input() functionStr: string = '';
  @Input() dateTimeStr: string = '';

  @Output() schedulesUpdatedEmitter: EventEmitter<FunctionScheduleData>;

  dateFormat = Constants.dateFormat;
  dateTimeFormat = Constants.dateTimeFormat;
  form!: FormGroup;
  displayedColumns: string[] = COLUMNS_SCHEMA.map((col) => col.key);
  columnsSchema = COLUMNS_SCHEMA;

  /* Busy cursor flags */
  isAdding: boolean = false;
  accountsLoaded: boolean = false;

  dataSource: MatTableDataSource<User> = new MatTableDataSource<User>([]);
  users = signal<User[]>([]);
  selectedUser4Function: User | undefined;

  titlePrefix: string = '';
  groupTasks: AgentTaskConfig[] = [];
  isInitializing: boolean = true;
  string2UserMap: Map<string, User> = new Map<string, User>();
  possibleUsersMap: Map<string, User> = new Map<string, User>();

  static pageSize: number;

  constructor(
    private accountService: AccountService,
    private route: ActivatedRoute,
    private router: Router,
    private formBuilder: FormBuilder,
    private alertService: AlertService,
    private modalService: NgbModal,
  ) {
    this.schedulesUpdatedEmitter = new EventEmitter<FunctionScheduleData>();
  }

  ngOnInit(): void {
    this.isInitializing = true;

    this.form = this.formBuilder.group({
      selectedUser: ['', [Validators.required]],
    });

    this.accountService
      .getAllAgentTaskConfigs()
      .pipe(first())
      .subscribe({
        next: (groupTasks: AgentTaskConfig[]) => {
          this.groupTasks = groupTasks;
          const atc = this.groupTasks.find((tcs) => {
            return tcs.agentTaskStr == this.functionStr;
          });
          console.assert(atc != undefined, 'TaskConfig not found for task:' + this.functionStr);
          if (atc?.isGroup) {
            this.titlePrefix = 'Group ';
          }
          this.isInitializing = false;
        },
        complete: () => {
          this.isInitializing = false;
        },
        error: (error) => {
          this.alertService.error(error);
          this.isInitializing = false;
        },
      });
  }
  ngAfterViewInit(): void {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
    this.dataSource = new MatTableDataSource();
    this.refreshAccounts(() => {});
  }
  ngOnDestroy() {
    console.log('Called');
  }

  get accounts4DateAndFunction(): User[] {
    return Array.from(this.string2UserMap.values());
  }
  get possibleUsers(): User[] {
    return Array.from(this.possibleUsersMap.values());
  }

  get possibleUserStrings(): string[] {
    return Array.from(this.possibleUsersMap.keys());
  }
  private refreshAccounts(callback: () => void) {
    this.accountsLoaded = false;
    this.accountService
      .getAll() //getSchedules4Date(this.dateTimeStr) //getAll()
      .pipe(first())
      .subscribe({
        next: (accounts: Account[]) => {
          this.createString2UserMap(accounts);
          this.createPossibleUsersMap(accounts);
        },
        complete: () => {
          this.accountsLoaded = true;
          /* Notify parent that we got data from server - possibly from adding new schedule from this pannel */
          // var funcSchedData: FunctionScheduleData = {
          //   userFunction: this.functionStr,
          //   date: this.dateTimeStr,
          //   accounts: this.accounts4DateAndFunction
          // }
          //this.schedulesUpdatedEmitter.emit(funcSchedData);
          this.accountsLoaded = true;
          if (callback != undefined) {
            callback();
          }
        },
        error: (error) => {
          this.alertService.error(error);
          this.accountsLoaded = true;
        },
      });
  }

  private createString2UserMap(accounts: Account[]) {
    this.string2UserMap.clear();

    let selected: string = '';
    accounts.map((a) =>
      a.schedules
        .filter((s) => s.userFunction == this.functionStr && s.date == this.dateTimeStr)
        .map((s) => {
          let str = a.firstName + '/' + a.lastName + '/' + a.email + '/' + a.dob;
          if (s.scheduleGroup.length != 0) {
            str = str + '/' + s.scheduleGroup;
          }
          const user: User = {
            id: a.id,
            firstName: a.firstName,
            lastName: a.lastName,
            email: a.email,
            function: this.functionStr,
            scheduleGroup: s.scheduleGroup,
            date: this.dateTimeStr,
            dob: a.dob,
            isDeleting: false,
            highlighted: false,
          };

          if (!this.string2UserMap.has(str)) {
            this.string2UserMap.set(str, user);
            if (selected.length <= 0) {
              selected = str;
            }
          }
        }),
    );

    this.f['selectedUser'].setValue(selected);
    if (this.dateCtrl) {
      // /* Trigger atrificially  `onChangeUser` */
      const event = new CustomEvent('change', { detail: selected }); //new Event("HTMLEvents", {"bubbles":true, "cancelable":false});
      (this.dateCtrl.nativeElement as HTMLInputElement).dispatchEvent(event);
    }

    this.users.set([...this.string2UserMap.values()]);
    this.dataSource.data = this.users();
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
  }

  private createPossibleUsersMap(accounts: Account[]) {
    this.possibleUsersMap.clear();
    accounts.map((a) =>
      a.userFunctions
        .filter((f) => f.userFunction == this.functionStr)
        .map((f) => {
          const user: User = {
            id: a.id,
            firstName: a.firstName,
            lastName: a.lastName,
            email: a.email,
            function: this.functionStr,
            scheduleGroup: f.group,
            date: this.dateTimeStr,
            dob: a.dob,
            isDeleting: false,
            highlighted: false,
          };
          let str = user.firstName + '/' + user.lastName + '/' + user.email + '/' + user.dob;
          if (f.isGroup) {
            str = str + '/' + user.scheduleGroup;
          }
          this.possibleUsersMap.set(str, user);
        }),
    );
  }
  setCurrentDateTime(dateTime: string) {
    this.dateTimeStr = dateTime;
    this.refreshAccounts(() => {});
    console.log('Called for: for:' + this.functionStr + ' New datetime is:' + dateTime);
  }

  get f() {
    return this.form.controls;
  }

  onModelChange(value: string) {
    console.log(value);
  }

  onChangeUser(event: Event) {
    const valueSelected = (event.target as HTMLInputElement).value;
    this.selectedUser4Function = this.possibleUsersMap.get(valueSelected);
    if (this.selectedUser4Function != undefined) {
      // Fix up the date
      this.selectedUser4Function.date = this.dateTimeStr;
    }
  }
  /* I am not sure if we need 'input' parameter - keep it for now*/
  onApplyFilter(input: HTMLInputElement) {
    let filterValue = input.value;
    filterValue = filterValue.trim(); // Remove whitespace
    filterValue = filterValue.toLowerCase(); // Datasource defaults to lowercase matches
    this.dataSource.filter = filterValue;
  }
  onAddSchedule() {
    this.alertService.clear();
    const selectedUser = this.selectedUser4Function;
    if (!selectedUser) {
      this.alertService.warn('Select a user before adding a schedule.');
      return;
    }

    const existing: User[] = this.users().filter((u) => {
      return (
        u.date == selectedUser.date &&
        u.function == selectedUser.function &&
        u.scheduleGroup == selectedUser.scheduleGroup &&
        u.email == selectedUser.email
      );
    });
    console.assert(
      existing.length <= 1,
      'We have double ' + selectedUser.firstName + ' user for the same user: ' + selectedUser.email,
    );
    if (existing.length > 0) {
      this.alertService.warn(
        selectedUser.email +
          ' is already ' +
          selectedUser.function +
          (existing[0].scheduleGroup.length > 0
            ? ' for group agent ' + existing[0].scheduleGroup
            : ''),
      );
      this.selectRow(existing[0]);
      return;
    }

    // Reset alerts on submit
    this.alertService.clear();
    this.addSchedule(selectedUser);
  }
  public addSchedule(user: User) {
    const schedule2Add: Schedule = {
      accountId: user.id,
      date: this.dateTimeStr,
      newDate: this.dateTimeStr,
      dob: user.dob,
      required: true,
      deleting: false,
      userAvailability: true,
      scheduleGroup: user.scheduleGroup,
      userFunction: this.functionStr,
      newUserFunction: this.functionStr,
      email: user.email,
    };
    this.isAdding = true;
    this.accountService
      .addSchedule(user.id, schedule2Add)
      .pipe(first())
      .subscribe({
        next: () => {
          this.refreshAccounts(() => {
            /* Notify parent that we got data from server - possibly from adding new schedule from this pannel */
            this.notifyParentOnChange();
          });
        },
        complete: () => {
          this.isAdding = false;
        },
        error: (error) => {
          this.alertService.error(error);
          this.isAdding = false;
        },
      });
  }
  private notifyParentOnChange() {
    const funcSchedData: FunctionScheduleData = {
      userFunction: this.functionStr,
      date: this.dateTimeStr,
      accounts: this.accounts4DateAndFunction,
    };
    this.schedulesUpdatedEmitter.emit(funcSchedData);
  }

  // onDeleteSchedules(event: MouseEvent) {
  //   // Reset alerts on submit
  //   this.alertService.clear();

  //   Array.from(this.string2UserMap.values()).forEach(user => {
  //     console.log("FunctionScheduleComponent deleting email:" + user.email + " functionStr:" + this.functionStr + " dateStr:" + this.dateTimeStr);
  //     this.onDeleteSchedule(event, user);
  //   });
  // }

  onDeleteSchedule(event: MouseEvent, user: User) {
    // rowIndex is table index
    // Reset alerts on delete
    this.alertService.clear();

    // First display confirmation dialog box ...
    const modalRef = this.modalService.open(NgbdModalConfirmComponent);
    modalRef.componentInstance.titleStr = 'Schedules Deletion';
    modalRef.componentInstance.bodyQuestionStr = 'Are you sure you want to delete schedules?';
    modalRef.componentInstance.bodyInfoStr =
      'All information associated with the schedules will be permanently deleted.';

    modalRef.result
      .then(() => {
        user.isDeleting = true;

        // ... then display busy cursor

        const modalRef = this.modalService.open(NgbdModalOptionsComponent, {
          backdrop: 'static',
          centered: true,
          windowClass: 'modalClass',
          keyboard: false,
        });

        const schedule2Delete: Schedule = {
          accountId: user.id,
          date: this.dateTimeStr,
          newDate: this.dateTimeStr,
          dob: user.dob,
          required: true,
          deleting: false,
          userAvailability: true,
          scheduleGroup: user.scheduleGroup,
          userFunction: this.functionStr,
          newUserFunction: this.functionStr,
          email: user.email,
        };
        this.accountService
          .deleteSchedule(user.id, schedule2Delete)
          .pipe(first())
          .subscribe({
            next: () => {
              console.log(
                'FunctionScheduleComponent functionStr:' +
                  this.functionStr +
                  ' dateStr:' +
                  this.dateTimeStr +
                  ' deleted',
              );
              this.refreshAccounts(() => {
                /* Notify parent that we got data from server - possibly from adding new schedule from this pannel */
                this.notifyParentOnChange();
              });
            },
            complete: () => {
              modalRef.close();
              //this.alertService.info("Data Saved");
            },
            error: (error) => {
              this.alertService.error(error);
            },
          });
      })
      .catch((error) => {
        this.alertService.error(error);
      });
  }
  onRowSelected(user: User, event: MouseEvent) {
    if (event.ctrlKey) {
      if (user.highlighted) {
        user.highlighted = false;
        return;
      }
    }
    this.selectRow(user);
  }
  private selectRow(user: User) {
    for (let index = 0; index < this.users().length; index++) {
      const element = this.users()[index];
      if (element.highlighted) element.highlighted = false;

      if (this.isSameUser(user, element)) {
        const pageNumber = Math.floor(index / this.paginator.pageSize);
        this.paginator.pageIndex = pageNumber;

        this.paginator.page.next({
          pageIndex: pageNumber,
          pageSize: this.paginator.pageSize,
          length: this.paginator.length,
        });
      }
    }
    user.highlighted = true;
  }
  isSameUser(u1: User, u2: User): boolean {
    console.assert(u1 != null && u2 != null, 'One or both of the user slots is/are null');
    return (
      u1.date == u2.date &&
      u1.function == u2.function &&
      u1.scheduleGroup == u2.scheduleGroup &&
      u1.email == u2.email
    );
  }

  onChangePageProperties(event: PageEvent) {
    FunctionScheduleComponent.pageSize = event.pageSize;
  }
  get pageSize() {
    return FunctionScheduleComponent.pageSize;
  }
  unselect() {
    this.f['selectedUser'].setValue(null);
    this.dataSource.data = [];
  }
}
