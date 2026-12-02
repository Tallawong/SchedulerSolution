import { AfterViewInit, Component, Inject, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { first } from 'rxjs/operators';
import { MustMatch } from 'src/app/core/helpers';

import { toDateTime } from '../../../core/helpers/date-time';
import { Account, Role } from 'src/app/entities';
import { Task } from 'src/app/entities/task';
import { AccountService, AlertService } from 'src/app/services';
import { Constants } from 'src/app/core/helpers/constants';
import { firstValueFrom } from 'rxjs';
import { ColorConfig, TestService } from 'src/app/services/test/test.service';
import { USERS_SERVICE_CONFIG_TOKEN } from 'src/app/services/test/test.tokens';
import { NgClass } from '@angular/common';
import { MatFormField, MatLabel, MatHint, MatSuffix, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import {
  MatDatepickerInput,
  MatDatepickerToggle,
  MatDatepicker,
} from '@angular/material/datepicker';

@Component({
  templateUrl: './add-edit.component.html',
  styleUrls: ['./add-edit.component.less'],
  imports: [
    ReactiveFormsModule,
    NgClass,
    MatFormField,
    MatLabel,
    MatInput,
    MatDatepickerInput,
    MatHint,
    MatDatepickerToggle,
    MatSuffix,
    MatDatepicker,
    MatError,
    RouterLink,
  ],
})
export class AddEditComponent implements OnInit, AfterViewInit {
  DATE_FORMAT = Constants.dateFormat;

  form!: FormGroup;
  id: string = '';
  isAddMode: boolean = true;
  loading = false;
  submitted = false;
  roles: string[] = [];
  account: Account = new Account();
  userFunctions: Task[] = [];
  isLoaded: boolean = false;
  countryCodes: number[] = [];

  constructor(
    private formBuilder: FormBuilder,
    private route: ActivatedRoute,
    private router: Router,
    private accountService: AccountService,
    private alertService: AlertService,

    /* @Inject(USERS_SERVICE_TOKEN)  */ private usersService: TestService,
    @Inject(USERS_SERVICE_CONFIG_TOKEN) private config: ColorConfig,
  ) {
    this.roles = Object.values(Role).filter((value) => typeof value === 'string') as string[];

    // TODO JD TEST
    usersService.getProductInfo();
    console.log(config.apiUrl);
    // TODO JD TEST END
  }
  ngAfterViewInit(): void {}

  async ngOnInit() {
    this.id = this.route.snapshot.params['id'];
    this.isAddMode = !this.id;

    this.form = this.formBuilder.group(
      {
        title: ['', Validators.required],
        firstName: ['', Validators.required],
        lastName: ['', Validators.required],
        email: ['', [Validators.required, Validators.email]],
        role: [this.roles[0], Validators.required],
        dob: ['', [Validators.required /* , TimeHandler.dateValidator */]],
        password: [
          '',
          [
            Validators.minLength(6),
            this.isAddMode ? Validators.required : Validators.nullValidator,
          ],
        ],
        scheduleGroup: ['', [Validators.nullValidator]],
        confirmPassword: [''],
        phoneNumber: ['', []],
      },
      {
        validators: [MustMatch('password', 'confirmPassword')],
      },
    );

    if (!this.isAddMode) {
      // this.accountService.getById(this.id)
      //     .pipe(first())
      //     .subscribe({
      //         next: (x) => {
      //             // Edit mode
      //             this.account = x; // initial account
      //             this.form.patchValue(x);
      //             this.form.get('dob').setValue(toDateTime(this.account.dob, Constants.dateFormat));
      //         }, complete: () => {
      //             this.isLoaded = true;
      //         },
      //         error: error => {
      //             console.error(error);
      //         }
      //     });

      /* One way of converting observable into Promise and handling the Promise */
      const observable = this.accountService.getById(this.id);
      try {
        const value = await firstValueFrom(observable);
        // Edit mode
        this.account = value; // initial account
        this.form.patchValue(value);
        this.form.patchValue({ dob: toDateTime(this.account.dob, Constants.dateFormat) });
        this.isLoaded = true;
      } catch (error) {
        console.error(error);
      }

      /* Second way of converting observable into Promise and handling the Promise*/
      /* firstValueFrom(observable).then((value) => {
                // Edit mode
                this.account = value; // initial account
                this.form.patchValue(value);
                this.form.get('dob').setValue(toDateTime(this.account.dob));
                this.isLoaded = true;
            }).catch((error) => {
                console.error(error);
            });*/
    }
  }
  // convenience getter for easy access to form fields
  get f() {
    return this.form.controls;
  }

  onSubmit() {
    this.submitted = true;

    // Reset alerts on submit
    this.alertService.clear();

    // Stop here if form is invalid
    if (this.form.invalid) {
      return;
    }

    this.loading = true;

    if (this.isAddMode) {
      this.createAccount();
    } else {
      this.updateAccount();
    }
  }

  private createAccount() {
    const account: Account = new Account();
    account.title = this.f['title'].value;
    account.firstName = this.f['firstName'].value;
    account.lastName = this.f['lastName'].value;
    account.email = this.f['email'].value;
    account.role = this.f['role'].value;
    account.dob = toDateTime(this.f['dob'].value).toFormat(Constants.dateFormat);
    account.password = this.f['password'].value;
    account.confirmPassword = this.f['confirmPassword'].value;
    account.phoneNumber = this.f['phoneNumber'].value;

    this.accountService
      .create(account)
      .pipe(first())
      .subscribe({
        next: () => {
          this.router.navigate(['../..'], { relativeTo: this.route });
        },
        complete: () => {
          //this.alertService.info("Data Saved");
        },
        error: (error) => {
          this.alertService.error(error);
          this.loading = false;
        },
      });
  }

  private updateAccount() {
    const account: Account = new Account();

    account.title = this.f['title'].value;
    account.firstName = this.f['firstName'].value;
    account.lastName = this.f['lastName'].value;
    account.email = this.f['email'].value;
    account.role = this.f['role'].value;
    account.dob = toDateTime(this.f['dob'].value).toFormat(Constants.dateFormat);
    account.password = this.f['password'].value;
    account.confirmPassword = this.f['confirmPassword'].value;
    account.phoneNumber = this.f['phoneNumber'].value;

    this.accountService
      .update(this.id, account)
      .pipe(first())
      .subscribe({
        next: () => {
          this.alertService.clear();
          //this.router.navigate(['../../../'], { relativeTo: this.route });
          this.loading = false;
        },
        complete: () => {
          //this.alertService.info("Data Saved");
        },
        error: (error) => {
          this.alertService.error(error);
          this.loading = false;
        },
      });
  }
  public get Role() {
    return Role;
  }
  get isAdmin() {
    return this.account.role == Role.Admin;
  }
}
