import { Component, ViewChild, signal } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSort, Sort, MatSortHeader } from '@angular/material/sort';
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
import { toDateTime } from '../../../core/helpers/date-time';
import { first } from 'rxjs/operators';
import { TimeHandler } from 'src/app/core/helpers/time.handler';
import { FunctionScheduleData } from 'src/app/entities/functionscheduledata';
import { ScheduleDateTime } from 'src/app/entities/scheduledatetime';
import { ScheduleDateTimes } from 'src/app/entities/scheduledatetimes';
import { AccountService, AlertService } from 'src/app/services';
import { Constants } from 'src/app/core/helpers/constants';
import { GenerateSchedulesComponent } from '../generate-schedules/generate-schedules.component';
import { NgbdModalOptionsComponent } from '../ngbd-modal-options/ngbd-modal-options.component';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { NgbdModalConfirmComponent } from '../ngbd-modal-confirm/ngbd-modal-confirm.component';
import { RouterLink } from '@angular/router';
import { MatInput } from '@angular/material/input';
import { NgClass } from '@angular/common';
const COLUMNS_SCHEMA = [
  {
    key: 'scheduleDate',
    type: 'text',
    label: 'Date',
  },
  {
    key: 'day',
    type: 'text',
    label: 'Day',
  },
  {
    key: 'delete',
    type: 'text',
    label: 'Delete',
  },
];

@Component({
  selector: 'app-main-scheduler',
  templateUrl: './main-scheduler.component.html',
  styleUrls: ['./main-scheduler.component.less'],
  imports: [
    ReactiveFormsModule,
    RouterLink,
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
    GenerateSchedulesComponent,
  ],
})
export class MainSchedulerComponent {
  @ViewChild(MatPaginator) paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;
  @ViewChild(`scheduleDate`) generateScheduleComponent!: GenerateSchedulesComponent;

  form!: FormGroup;
  list: ScheduleDateTime[] = [];
  futureScheduleDateStrings: string[] = [];

  dateSelected: string = '';
  isLoaded: boolean = false;

  isUsersLoaded: boolean = false;

  displayedColumns: string[] = COLUMNS_SCHEMA.map((col) => col.key);
  columnsSchema = COLUMNS_SCHEMA;
  dataSource: MatTableDataSource<ScheduleDateTime> = new MatTableDataSource();

  futureScheduleDates = signal<ScheduleDateTime[]>([]);

  static pageSize: number;

  constructor(
    private accountService: AccountService,
    private alertService: AlertService,
    private modalService: NgbModal,
    private formBuilder: FormBuilder,
  ) {}
  ngAfterViewInit(): void {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
    this.dataSource = new MatTableDataSource();

    this.getAllDates(() => {});
    console.log('Sorting ngAfterViewInit');
  }

  ngOnInit(): void {
    this.form = this.formBuilder.group({
      dates: ['', [Validators.required, this.dateValidator]],
      allDates: [true, ''],
    });
  }
  onCheckboxChange() {
    this.getAllDates(() => {});
  }

  get f() {
    return this.form.controls;
  }

  getAllDates(callback: () => void) {
    this.isLoaded = false;
    console.log('MainSchedulerComponent:getAllDates');
    this.accountService
      .getAllDates()
      .pipe(first())
      .subscribe({
        next: (value: ScheduleDateTimes) => {
          const oldSelected = this.futureScheduleDates().find(function (item) {
            return item.highlighted;
          });
          this.futureScheduleDateStrings = [];
          this.list = [];
          this.futureScheduleDates.set([]);
          console.assert(this.list.length <= 0, 'list not empty');

          for (let index = 0; index < value.scheduleDateTimes.length; index++) {
            // Add server side dates
            this.list.push(value.scheduleDateTimes[index]);
          }
          // Optionally filter out past date strings
          for (let index = 0; index < this.list.length; index++) {
            const nowMs = Date.now();
            const scheduleServerDate = toDateTime(
              this.list[index].date,
              Constants.dateTimeFormat,
            ).toJSDate();
            const scheduleLocalDateStr = toDateTime(scheduleServerDate).toFormat(
              Constants.dateTimeFormat,
            );
            const scheduleMs = scheduleServerDate.getTime();

            if (this.f['allDates'].value || scheduleMs > nowMs) {
              this.futureScheduleDateStrings.push(
                scheduleLocalDateStr + '/' + this.getDayStrFromDate(scheduleLocalDateStr),
              );

              const futureScheduleDate: ScheduleDateTime = {
                id: this.list[index].id,
                date: scheduleLocalDateStr,
                highlighted: false,
                isDeleting: false,
                day: this.getDayStrFromDate(scheduleLocalDateStr),
              };
              this.futureScheduleDates().push(futureScheduleDate);
            }
          }
          this.dataSource.data = this.futureScheduleDates();
          this.dataSource.paginator = this.paginator;
          this.dataSource.sort = this.sort;
          this.sortInAscDateOrder(); //this.sortInDescDateOrder();

          /* Set up selected row if still exists*/
          /* selected == undefined if user selected and deleted row in Schedules - top screen table */
          if (oldSelected != undefined) {
            const selected = this.futureScheduleDates().find(function (item) {
              return item.id == oldSelected.id;
            });
            if (selected != undefined) {
              selected.highlighted = oldSelected.highlighted;
            }
          }
          this.isLoaded = true;
        },
        complete: () => {
          if (callback != undefined) {
            callback();
          }
        },
        error: (error) => {
          this.alertService.error(error);
          this.isLoaded = true;
        },
      });
  }
  private sortInAscDateOrder() {
    const sortState: Sort = { active: 'scheduleDate', direction: 'asc' };
    this.sort.active = sortState.active;
    this.sort.direction = sortState.direction;
    this.sort.sortChange.emit(sortState);
    console.log('main-scheduler sorting');
  }

  private sortInDescDateOrder() {
    const sortState: Sort = { active: 'scheduleDate', direction: 'desc' };
    this.sort.active = sortState.active;
    this.sort.direction = sortState.direction;
    this.sort.sortChange.emit(sortState);
    console.log('main-scheduler sorting');
  }

  sortData(sort: Sort) {
    TimeHandler.sortData(this.futureScheduleDates(), sort);
    this.dataSource.data = this.futureScheduleDates();
  }

  getDayStrFromDate(dateStr: string): string {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const date = toDateTime(dateStr, Constants.dateTimeFormat).toJSDate();
    return days[date.getDay()];
  }
  dateValidator(control: FormControl): { [s: string]: boolean } | null {
    const test = control.value.match(/^\d/);
    if (!test) {
      return { invalidDate: true };
    }
    return null;
  }
  onSchedulesUpdated(data: FunctionScheduleData) {
    this.getAllDates(() => {
      const futureScheduleDate = this.futureScheduleDates().find((d) => {
        return d.date == data.date;
      });
      if (futureScheduleDate != undefined) {
        this.selectRow(futureScheduleDate);
      } else {
        // New date - not existing yet
        this.unselect();
      }
    });
  }
  onChangePageProperties(event: PageEvent) {
    MainSchedulerComponent.pageSize = event.pageSize;
  }

  onRowSelected(schedule: ScheduleDateTime, event: MouseEvent) {
    // Reset alerts on delete
    this.alertService.clear();

    if (event.ctrlKey) {
      if (schedule.highlighted) {
        schedule.highlighted = false;
        this.generateScheduleComponent.unselect();
        return;
      }
    }
    this.selectRow(schedule);
  }

  selectRow(scheduleDateTime: ScheduleDateTime) {
    for (let index = 0; index < this.futureScheduleDates().length; index++) {
      const element = this.futureScheduleDates()[index];
      if (element.highlighted) element.highlighted = false;

      if (this.isSameScheduleDateTime(scheduleDateTime, element)) {
        const pageNumber = Math.floor(index / this.paginator.pageSize);
        this.paginator.pageIndex = pageNumber;

        this.paginator.page.next({
          pageIndex: pageNumber,
          pageSize: this.paginator.pageSize,
          length: this.paginator.length,
        });
      }
    }
    scheduleDateTime.highlighted = true;
    if (!scheduleDateTime.isDeleting) {
      /* Trigger `dateTimeChanged` on every `FunctionScheduleComponent` component (via `GenerateSchedulesComponent`) */
      this.generateScheduleComponent.setCurrentDateTime(scheduleDateTime.date);
    }
  }
  isSameScheduleDateTime(s1: ScheduleDateTime, s2: ScheduleDateTime): boolean {
    console.assert(
      s1 != null && s2 != null,
      'One or both of the schedule date-time slots is/are null',
    );
    return s1.date == s2.date;
  }
  dateTimeChanged(date: string) {
    const futureScheduleDate = this.futureScheduleDates().find((d) => {
      return d.date == date;
    });
    this.alertService.clear();
    if (futureScheduleDate != undefined) {
      this.selectRow(futureScheduleDate);
      this.alertService.warn('Schedule(s) for the date: ' + date + ' already exist');
    } else {
      // New date - not existing yet
      this.unselect();
    }
  }

  onDeleteSchedules(event: MouseEvent, date: ScheduleDateTime) {
    // Reset alerts on delete
    this.alertService.clear();

    this.isLoaded = false;

    // First display confirmation dialog box ...
    const modalRef = this.modalService.open(NgbdModalConfirmComponent);
    modalRef.componentInstance.titleStr = 'Schedules Deletion';
    modalRef.componentInstance.bodyQuestionStr = 'Are you sure you want to delete schedules?';
    modalRef.componentInstance.bodyInfoStr =
      'All information associated with the schedules will be permanently deleted.';

    modalRef.result
      .then(() => {
        date.isDeleting = true;

        // ... then display busy cursor
        const modalRef = this.modalService.open(NgbdModalOptionsComponent, {
          backdrop: 'static',
          centered: true,
          windowClass: 'modalClass',
          keyboard: false,
        });
        console.log('MainSchedulerComponent deleting called');
        this.accountService
          .deleteSchedules4Date(date.date) //getAll()
          .pipe(first())
          .subscribe({
            complete: () => {
              console.log('Deleting schedules for date: ' + date.date);
              this.getAllDates(() => {});
              this.generateScheduleComponent.unselect();
              this.isLoaded = true;
              modalRef.close();
              //this.alertService.info("Data Saved");
            },
            error: (error) => {
              this.alertService.error(error);
              this.isLoaded = true;
            },
          });
      })
      .catch((error) => {
        this.alertService.error(error);
      });
  }
  get pageSize() {
    return MainSchedulerComponent.pageSize;
  }
  unselect() {
    for (let index = 0; index < this.futureScheduleDates().length; index++) {
      const element = this.futureScheduleDates()[index];
      if (element.highlighted) element.highlighted = false;
    }
    this.paginator.page.next({
      pageIndex: 0,
      pageSize: this.paginator.pageSize,
      length: this.paginator.length,
    });
  }
}
