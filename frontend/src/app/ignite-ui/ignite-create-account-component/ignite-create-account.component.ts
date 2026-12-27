import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnChanges,
  OnInit,
  SimpleChanges,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { email, form, FormField, minLength, required, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import {
  IgxButtonDirective,
  IgxLabelDirective,
  IgxSelectComponent,
  IgxSelectItemComponent,
} from 'igniteui-angular';
import { first, finalize } from 'rxjs';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { getErrorMessage } from '../../core/helpers/error-message';
import { Account, Role } from '../../entities';
import { AccountService } from '../../services';
import {
  IgniteAcceptTermsComponent,
  IgniteEmailAndDobComponent,
  IgniteFirstLastComponent,
  IgniteHonorificsComponent,
  IgniteMobileNumberComponent,
  IgnitePasswordComponent,
} from '../../core/ignite-controls';
import { HonorificsData } from '../../core/controls/honorifics/honorifics.component';
import { MobileNumber } from '../../core/controls/mobile-number/mobile-number.model';
import { FirstLast } from '../../core/controls/first-last/first-last.model';
import { EmailAndDob } from '../../core/controls/email-dob/email-dob.model';
import { PasswordConfirm } from '../../core/controls/password/password.model';

export interface CreatedAccount {
  id: string | null;
  parentAccountId?: string | null;
  spouseAccountId?: string | null;
  title: string;
  firstName: string;
  lastName: string;
  email: string;
  dob: string;
  phoneNumber: string;
  role: Role;
}

@Component({
  selector: 'app-ignite-create-account',
  imports: [
    FormField,
    ReactiveFormsModule,
    IgxButtonDirective,
    IgxLabelDirective,
    IgxSelectComponent,
    IgxSelectItemComponent,
    IgniteHonorificsComponent,
    IgniteMobileNumberComponent,
    IgniteFirstLastComponent,
    IgniteEmailAndDobComponent,
    IgnitePasswordComponent,
    IgniteAcceptTermsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ignite-create-account.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
})
export class IgniteCreateAccountComponent implements OnInit, OnChanges {
  private readonly service = inject(AccountService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly emailDob = viewChild(IgniteEmailAndDobComponent);
  private readonly initialEmail = signal('');
  private readonly initialRoleValue = signal(Role.User);
  readonly embedded = input(false);
  readonly initialRole = input(Role.User);
  readonly parentAccountId = input<string | null>(null);
  readonly parentEmail = input<string | null>(null);
  readonly accounts = input<Account[]>([]);
  readonly standaloneAccounts = signal<Account[]>([]);
  readonly spouseAccounts = computed(() =>
    (this.embedded() ? this.accounts() : this.standaloneAccounts()).filter(
      account => !account.parentAccountId,
    ),
  );
  readonly spouseControl = new FormControl('', { nonNullable: true });
  readonly spouseId = signal('');
  readonly accountsLoading = signal(false);
  readonly accountsError = signal('');
  readonly created = output<CreatedAccount>();
  readonly cancelled = output<void>();
  readonly roles = Object.values(Role);
  readonly model = signal({
    title: '',
    firstName: '',
    lastName: '',
    email: '',
    dob: '',
    phoneNumber: '',
    role: Role.User,
    password: '',
    confirmPassword: '',
  });
  readonly form = form(this.model, path => {
    required(path.title);
    required(path.firstName);
    required(path.lastName);
    required(path.email);
    email(path.email);
    required(path.dob);
    validate(path.dob, ({ value }) =>
      !value() || toDateTime(value()).isValid ? null : { kind: 'invalidDate' },
    );
    required(path.role);
    required(path.password);
    minLength(path.password, 6);
    validate(path.confirmPassword, ({ value }) =>
      value() === this.model().password ? null : { kind: 'mustMatch' },
    );
  });
  readonly busy = signal(false);
  readonly error = signal('');
  readonly termsAccepted = signal(false);
  readonly hasChanges = computed(() => {
    const { role, email: emailValue, ...values } = this.model();
    return (
      role !== this.initialRoleValue() ||
      emailValue !== this.initialEmail() ||
      Object.values(values).some(value => value !== '') ||
      !!this.spouseId() ||
      this.termsAccepted()
    );
  });

  constructor() {
    this.spouseControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.spouseId.set(value));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['initialRole']) {
      this.initialRoleValue.set(this.initialRole());
      this.model.update(model => ({ ...model, role: this.initialRole() }));
    }
    if (changes['parentAccountId']) {
      const email = this.parentAccountId() ? (this.parentEmail() ?? '') : '';
      this.initialEmail.set(email);
      this.model.update(model => ({ ...model, email }));
      if (this.parentAccountId()) this.spouseControl.setValue('');
    }
  }

  ngOnInit(): void {
    if (!this.embedded()) this.loadAccounts();
  }

  loadAccounts(): void {
    this.accountsError.set('');
    this.accountsLoading.set(true);
    this.service
      .getAll()
      .pipe(
        first(),
        finalize(() => this.accountsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: accounts => this.standaloneAccounts.set(accounts),
        error: () => this.accountsError.set('Unable to load accounts for the spouse list.'),
      });
  }

  updateTitle(value: HonorificsData): void {
    this.model.update(model => ({ ...model, title: value.salutation }));
  }
  updatePhone(value: MobileNumber): void {
    this.model.update(model => ({ ...model, phoneNumber: value.phoneNumber }));
  }
  updateName(value: FirstLast): void {
    this.model.update(model => ({ ...model, firstName: value.first, lastName: value.last }));
  }
  updateEmailDob(value: EmailAndDob): void {
    this.model.update(model => ({ ...model, ...value }));
  }
  updatePassword(value: PasswordConfirm): void {
    this.model.update(model => ({ ...model, ...value }));
  }

  save(): void {
    if (this.busy() || this.accountsLoading() || this.accountsError()) return;
    if (this.form().invalid() || !this.termsAccepted()) {
      this.form().markAsTouched();
      this.emailDob()?.form.dob().markAsTouched();
      this.error.set(
        !this.termsAccepted()
          ? 'Accept the terms before creating an account.'
          : 'Enter valid values for all required fields. Passwords must match and be at least 6 characters.',
      );
      return;
    }
    const parentAccountId = this.parentAccountId();
    const values = { ...this.model(), ...(parentAccountId ? { role: Role.User } : {}) };
    const spouseAccountId = parentAccountId ? null : this.spouseId() || null;
    this.error.set('');
    this.busy.set(true);
    this.service
      .create({
        ...values,
        spouseAccountId,
        dob: toDateTime(values.dob).toFormat(Constants.dateFormat),
        ...(parentAccountId ? { parentAccountId } : {}),
      })
      .pipe(
        first(),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: account => {
          const savedParentId =
            'parentAccountId' in account && typeof account.parentAccountId === 'string'
              ? account.parentAccountId
              : null;
          if (this.embedded())
            this.created.emit({
              id: account.id ?? null,
              parentAccountId: savedParentId,
              spouseAccountId,
              title: account.title ?? values.title,
              firstName: account.firstName ?? values.firstName,
              lastName: account.lastName ?? values.lastName,
              email: account.email ?? values.email,
              dob: account.dob ?? toDateTime(values.dob).toFormat(Constants.dateFormat),
              phoneNumber: account.phoneNumber ?? values.phoneNumber,
              role: values.role,
            });
          else void this.router.navigate(['/accounts/tree']);
        },
        error: (error: unknown) =>
          this.error.set(getErrorMessage(error, 'Unable to create the account.')),
      });
  }
}
