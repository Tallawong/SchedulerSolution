import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { first } from 'rxjs/operators';
import { Account, Role } from '../entities';
import { AgentTaskConfig } from '../entities/agenttaskconfig';
import { Task } from '../entities/task';
import { AccountService, AlertService } from '../services';

@Component({
  templateUrl: 'schedule-function.component.html',
  imports: [ReactiveFormsModule, RouterLink],
})
export class ScheduleFunctionComponent implements OnInit {
  id: string;
  account!: Account;
  form!: FormGroup;
  userFunctionIndexer: number = 0;

  userFunctions: Task[] = [];
  functions: AgentTaskConfig[] = [];
  submitted = false;
  isLoggedAsAdmin: boolean = false;

  isLoaded: boolean = false;
  constructor(
    private accountService: AccountService,
    private alertService: AlertService,
    private formBuilder: FormBuilder,
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef,
  ) {
    this.id = this.accountService.accountValue?.id ?? '';

    this.isLoggedAsAdmin = this.accountService.isAdmin();
  }

  ngOnInit(): void {
    this.form = this.formBuilder.group({
      function: ['', [Validators.required, this.functionValidator]],
    });

    if (!this.id) {
      this.router.navigate(['/account/login']);
      return;
    }
    this.accountService
      .getById(this.id)
      .pipe(first())
      .subscribe({
        next: (account) => {
          this.account = account;
          this.isLoaded = true;
          this.accountService
            .getAllAgentTaskConfigs()
            .pipe(first())
            .subscribe({
              next: (value: AgentTaskConfig[]) => {
                this.functions = value;

                this.userFunctions = account.userFunctions.slice();

                console.log(this.account + this.id);
                this.f['function'].setValue(this.functions[0] ?? '');

                this.userFunctionIndexer =
                  account.userFunctions.length > 0
                    ? account.userFunctions[account.userFunctions.length - 1].functionId ?? 0
                    : 0;
                this.cdr.markForCheck();
              },
              error: (error) => {
                this.alertService.error(error);
              },
            });
        },
        error: (error) => {
          this.alertService.error(error);
        },
      });
  }
  // convenience getter for easy access to form fields
  get f() {
    return this.form.controls;
  }

  functionValidator(control: FormControl): { [s: string]: boolean } | null {
    if (control.value === '') {
      return { invalidFunction: true };
    }
    return null;
  }

  get isAdmin() {
    return this.account?.role == Role.Admin;
  }
}
