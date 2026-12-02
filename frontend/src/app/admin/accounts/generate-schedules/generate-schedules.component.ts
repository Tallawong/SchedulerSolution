import {
  AfterViewInit,
  Component,
  EventEmitter,
  OnInit,
  Output,
  QueryList,
  ViewChildren,
} from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { toDateTime } from '../../../core/helpers/date-time';
import { Subscription /* , first */ } from 'rxjs';
import { first } from 'rxjs/operators';
import { AgentTaskConfig } from 'src/app/entities/agenttaskconfig';
import { FunctionScheduleData } from 'src/app/entities/functionscheduledata';
import { User } from 'src/app/entities/user';
import { AccountService, AlertService } from 'src/app/services';
import { Constants } from 'src/app/core/helpers/constants';
import { FunctionScheduleComponent } from '../function-schedule/function-schedule.component';
import { ScheduleDateTimeComponent } from '../../../core/controls/schedule-date-time/schedule-date-time.component';
import { NgClass } from '@angular/common';
import { OrderByDateOrFunctionPipe } from '../../../application-pipes-module/order-by-date-or-function.pipe';

@Component({
  selector: 'app-generate-schedules',
  templateUrl: './generate-schedules.component.html',
  styleUrls: ['./generate-schedules.component.less'],
  imports: [
    ReactiveFormsModule,
    ScheduleDateTimeComponent,
    NgClass,
    FunctionScheduleComponent,
    OrderByDateOrFunctionPipe,
  ],
})
export class GenerateSchedulesComponent implements OnInit, AfterViewInit {
  @ViewChildren('functionSchedule') functionComponents!: QueryList<FunctionScheduleComponent>;
  @Output() schedulesUpdatedEmitter: EventEmitter<FunctionScheduleData>;
  @Output() dateTimeChangedEmitter: EventEmitter<string>;

  dateFormat = Constants.dateFormat;
  dateTimeFormat = Constants.dateTimeFormat;
  form!: FormGroup;
  uploadSub?: Subscription;
  functions: AgentTaskConfig[] = [];
  isLoaded: boolean = false;
  fComponents: FunctionScheduleComponent[] = [];

  static functions2SchedulesMap: Map<FunctionScheduleComponent, User[]> = new Map<
    FunctionScheduleComponent,
    User[]
  >();

  functionsLoaded: boolean = true;
  enableCopyButton: boolean = false;
  enablePasteButton: boolean = false;
  advancedButtonsVisibility: boolean = false;

  constructor(
    private accountService: AccountService,
    private route: ActivatedRoute,
    private router: Router,
    private formBuilder: FormBuilder,
    private alertService: AlertService,
  ) {
    this.schedulesUpdatedEmitter = new EventEmitter<FunctionScheduleData>();
    this.dateTimeChangedEmitter = new EventEmitter<string>();
  }
  ngAfterViewInit(): void {
    this.functionComponents.changes.subscribe((comps: QueryList<FunctionScheduleComponent>) => {
      /* Load `fComponent` array with all `FunctionScheduleComponent` created by html template */
      comps.forEach((element) => {
        this.fComponents.push(element);
      });
      const newMap = new Map<FunctionScheduleComponent, User[]>(
        GenerateSchedulesComponent.functions2SchedulesMap,
      );
      GenerateSchedulesComponent.functions2SchedulesMap.clear();

      newMap.forEach((users, key) => {
        console.log(key);
        this.fComponents.forEach((element) => {
          if (element.functionStr === key.functionStr) {
            GenerateSchedulesComponent.functions2SchedulesMap.set(element, users);
          }
        });
      });
      /* All FunctionScheduleComponent are loaded */
    });
  }

  ngOnInit(): void {
    this.form = this.formBuilder.group({
      scheduledDateTime: [new Date(), Validators.required],
      information: ['', Validators.required],
    });
    this.functionsLoaded = false;
    this.accountService
      .getAllAgentTaskConfigs()
      .pipe(first())
      .subscribe({
        next: (value: AgentTaskConfig[]) => {
          /* Test case */
          /*
          var fakeFunction: UserFunction = {
            id: '',
            userFunction: "Cleaner",
            group: '',
            isGroup : true,
            isDeleting : false,
            highlighted : false
          }
          this.functions.push(fakeFunction);
          */

          /* Create `UserFunction` component for every function that was returned by server*/
          value.forEach((element) => {
            const f: AgentTaskConfig = {
              agentTaskStr: element.agentTaskStr,
              isGroup: element.isGroup,
              isDeleting: false,
              highlighted: false,
            };
            this.functions.push(f);
          });
        },
        complete: () => {
          this.functionsLoaded = true;
        },
        error: (error) => {
          this.alertService.error(error);
          this.functionsLoaded = false;
        },
      });
    this.setCopyPasteButtons();
  }

  onSchedulesUpdated(data: FunctionScheduleData) {
    this.setCopyPasteButtons();
    this.schedulesUpdatedEmitter.emit(data);
  }

  onChangeDateTime() {
    if (this.f['scheduledDateTime'].invalid) return;
    this.fComponents.forEach((element) => {
      console.log('Changing time to: ' + this.getDateTimeStr());
      element.setCurrentDateTime(this.getDateTimeStr());
    });
    this.setCopyPasteButtons();
    this.dateTimeChangedEmitter.emit(this.getDateTimeStr());
  }
  onKeydown() {
    this.onChangeDateTime();
  }
  // convenience getter for easy access to form fields
  get f() {
    return this.form.controls;
  }

  getDateTimeStr(): string {
    return toDateTime(this.f['scheduledDateTime'].value).toFormat(this.dateTimeFormat);
  }
  setCurrentDateTime(dateStr: string) {
    this.f['scheduledDateTime'].setValue(toDateTime(dateStr, Constants.dateTimeFormat).toJSDate());
    // /* Trigger atrificially  `onChangeDateTime` */
    // const event = new CustomEvent("change", { detail: dateStr });
    // (this.dateCtrl.nativeElement as HTMLInputElement).dispatchEvent(
    //   event
    // );
    this.fComponents.forEach((element) => {
      console.log('Changing time to: ' + this.getDateTimeStr());
      element.setCurrentDateTime(this.getDateTimeStr());
    });
    this.setCopyPasteButtons();
    console.log('Generate changing date: ' + dateStr);
  }

  onCopy(): Map<FunctionScheduleComponent, User[]> {
    /* Build an array of accounts schedules to be copied */
    const data = this.copyChildData();
    this.setCopyPasteButtons();
    return data;
  }
  onPaste() {
    //this.functionsLoaded = false;
    this.setCopyPasteButtons();
    for (const entry of GenerateSchedulesComponent.functions2SchedulesMap.entries()) {
      console.log('Key:' + entry[0].dateTimeStr);
      for (let index = 0; index < entry[1].length; index++) {
        console.log('\tValue:' + entry[1][index].firstName);
        /* 
        The entry[1] is an array of Accounts[] for specific `FunctionScheduleComponent`(entry[0]) 
        */
        entry[0].addSchedule(entry[1][index]);
      }
    }
    //this.functionsLoaded = true;
  }
  onClear() {
    GenerateSchedulesComponent.functions2SchedulesMap.clear();
    this.setCopyPasteButtons();
  }
  // onDeleteSchedules(event: MouseEvent, date: ScheduleDateTime) {
  //   this.fComponents.forEach(element => {

  //     /* Make sure the row is selected first so the ``dateTimeStr`` is set up properly.
  //     `functionStr` is set on creation time by this class*/
  //     element.setCurrentDate(this.getDateTimeStr(), () => {
  //       element.onDeleteSchedules(event);
  //     });

  //     console.log("GenerateSchedulesComponent deleting functionStr:" + element.functionStr + " dateStr:" + element.dateTimeStr);
  //   });
  // }

  private copyChildData(): Map<FunctionScheduleComponent, User[]> {
    GenerateSchedulesComponent.functions2SchedulesMap.clear();
    this.fComponents.forEach((element) => {
      GenerateSchedulesComponent.functions2SchedulesMap.set(
        element,
        element.accounts4DateAndFunction,
      );
    });
    return GenerateSchedulesComponent.functions2SchedulesMap;
  }
  private childrenData(): Map<string, User[]> {
    const array: Map<string, User[]> = new Map<string, User[]>();
    this.fComponents.forEach((element) => {
      if (element.accounts4DateAndFunction.length > 0)
        array.set(element.functionStr, element.accounts4DateAndFunction);
    });
    return array;
  }
  areChildrenEmpty(): boolean {
    return this.childrenData().size <= 0;
  }
  isFunc2SchedMapdEmpty(): boolean {
    return GenerateSchedulesComponent.functions2SchedulesMap.size <= 0;
  }
  private setCopyPasteButtons() {
    if (this.isFunc2SchedMapdEmpty())
      this.f['information'].setValue('There is no data in a buffer');
    else this.f['information'].setValue('There is data in a buffer');

    if (this.areChildrenEmpty()) {
      this.enableCopyButton = false;
      this.enablePasteButton = this.isFunc2SchedMapdEmpty() ? false : true;
    } else {
      this.enableCopyButton = true;
      this.enablePasteButton = false;
    }
  }
  unselect() {
    this.fComponents.forEach((element) => {
      element.unselect();
    });
  }
}
