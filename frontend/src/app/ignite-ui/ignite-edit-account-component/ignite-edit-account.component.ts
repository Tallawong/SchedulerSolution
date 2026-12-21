import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnChanges, SimpleChanges, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { IgxButtonDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxSelectComponent, IgxSelectItemComponent } from 'igniteui-angular';
import { first } from 'rxjs';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { getErrorMessage } from '../../core/helpers/error-message';
import { Account, Role } from '../../entities';
import { AccountService } from '../../services';
import { FirstLast } from '../../core/controls/first-last/first-last.model';
import { EmailAndDob } from '../../core/controls/email-dob/email-dob.model';
import { PasswordConfirm } from '../../core/controls/password/password.model';
import { TitlePhone } from '../../core/controls/title-phone/title-phone.model';
import { IgniteFirstLastComponent } from '../../core/ignite-controls/first-last/ignite-first-last.component';
import { IgniteEmailAndDobComponent } from '../../core/ignite-controls/email-dob/ignite-email-dob.component';
import { IgnitePasswordComponent } from '../../core/ignite-controls/password/ignite-password.component';
import { IgniteTitlePhone } from '../../core/ignite-controls/title-phone/ignite-title-phone';

function passwordsMatch(control: AbstractControl): ValidationErrors | null {
  return control.get('password')?.value === control.get('confirmPassword')?.value ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-ignite-account-edit',
  imports: [ReactiveFormsModule, IgxButtonDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective, IgxSelectComponent, IgxSelectItemComponent, IgniteFirstLastComponent, IgniteEmailAndDobComponent, IgnitePasswordComponent, IgniteTitlePhone],
  templateUrl: './ignite-edit-account.component.html',
  styleUrl: './ignite-edit-account.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IgniteAccountEditComponent implements OnChanges {
  private readonly accountService = inject(AccountService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder).nonNullable;

  readonly account = input.required<Account>();
  readonly accounts = input<Account[]>([]);
  readonly spouseAccounts = computed(() => this.accounts().filter(account =>
    account.id !== this.account().id && (!account.parentAccountId || account.id === this.account().spouseAccountId),
  ));
  readonly spouseFilter = signal('');
  private readonly selectedSpouseId = signal('');
  readonly filteredSpouseAccounts = computed(() => {
    const term = this.spouseFilter().trim().toLocaleLowerCase();
    return this.spouseAccounts().filter(account =>
      account.id === this.selectedSpouseId() ||
      `${account.firstName} ${account.lastName} (${account.email})`.toLocaleLowerCase().includes(term),
    );
  });
  readonly saved = output<Account>();
  readonly saving = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly roles = Object.values(Role);
  readonly titlePhone = signal<TitlePhone>({ title: '', phone: '' });
  readonly firstLast = signal<FirstLast>({ first: '', last: '' });
  readonly emailDob = signal<EmailAndDob>({ email: '', dob: '' });
  readonly passwordPair = signal<PasswordConfirm>({ password: '', confirmPassword: '' });
  readonly form = this.formBuilder.group({
    title: ['', Validators.required],
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    phoneNumber: [''],
    role: [Role.User, Validators.required],
    dob: ['', Validators.required],
    spouseAccountId: [''],
    password: ['', Validators.minLength(6)],
    confirmPassword: [''],
  }, { validators: passwordsMatch });

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.selectedSpouseId.set(this.form.controls.spouseAccountId.value);
      this.syncPairs();
    });
  }

  updateTitlePhone(value: TitlePhone): void { this.updateFields({ title: value.title, phoneNumber: value.phone }); }
  updateFirstLast(value: FirstLast): void { this.updateFields({ firstName: value.first, lastName: value.last }); }
  updateEmailDob(value: EmailAndDob): void { this.updateFields(value); }
  updatePassword(value: PasswordConfirm): void { this.updateFields(value); }

  private updateFields(values: Partial<ReturnType<typeof this.form.getRawValue>>): void {
    if (this.saving()) return;
    const current = this.form.getRawValue();
    if (Object.entries(values).every(([key, value]) => current[key as keyof typeof current] === value)) return;
    this.form.patchValue(values);
    this.form.markAsDirty();
  }

  private syncPairs(): void {
    const value = this.form.getRawValue();
    this.titlePhone.set({ title: value.title, phone: value.phoneNumber });
    this.firstLast.set({ first: value.firstName, last: value.lastName });
    this.emailDob.set({ email: value.email, dob: value.dob });
    this.passwordPair.set({ password: value.password, confirmPassword: value.confirmPassword });
  }

  ngOnChanges(changes: SimpleChanges): void {
    const change = changes['account'];
    if (!change || (!change.firstChange && change.previousValue?.id === change.currentValue?.id)) return;
    this.spouseFilter.set('');
    this.resetForm(this.account());
    this.error.set('');
    this.message.set('');
  }

  discardChanges(): void {
    if (this.saving()) return;
    this.resetForm(this.account());
    this.error.set('');
    this.message.set('');
  }

  save(): void {
    if (this.saving()) return;
    this.error.set('');
    this.message.set('');
    const values = this.form.getRawValue();
    const dob = toDateTime(values.dob);
    if (this.form.invalid || !dob.isValid) {
      this.form.markAllAsTouched();
      this.error.set('Enter valid values for all required fields. Passwords must match and be at least 6 characters.');
      return;
    }
    const { password, confirmPassword, spouseAccountId, ...properties } = values;
    const account = this.account();
    const spouseChanged = spouseAccountId !== (account.spouseAccountId ?? '');
    const request = {
      ...properties,
      ...(spouseChanged ? { spouseAccountId: spouseAccountId || null } : {}),
      dob: dob.toFormat(Constants.dateFormat),
      ...(password ? { password, confirmPassword } : {}),
    };
    this.saving.set(true);
    this.form.disable();
    this.accountService.update(account.id, request).pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        const saved = {
          ...account,
          ...updated,
          ...(spouseChanged ? { spouseAccountId: spouseAccountId || null } : {}),
        };
        this.form.enable();
        this.resetForm(saved);
        this.saving.set(false);
        this.message.set('Account updated successfully.');
        this.saved.emit(saved);
      },
      error: (error: unknown) => {
        this.form.enable();
        this.saving.set(false);
        const message = error instanceof HttpErrorResponse
          ? getErrorMessage(error, 'Unable to save the account.')
          : 'Unable to save the account.';
        this.error.set(/[.!?]$/.test(message) ? message : `${message}.`);
      },
    });
  }

  private resetForm(account: Account): void {
    const dob = toDateTime(account.dob, Constants.dateFormat);
    this.form.reset({
      title: account.title ?? '',
      firstName: account.firstName ?? '',
      lastName: account.lastName ?? '',
      email: account.email ?? '',
      phoneNumber: account.phoneNumber ?? '',
      role: account.role ?? Role.User,
      dob: dob.isValid ? dob.toISODate() ?? '' : '',
      spouseAccountId: account.spouseAccountId ?? '',
      password: '',
      confirmPassword: '',
    });
  }
}
