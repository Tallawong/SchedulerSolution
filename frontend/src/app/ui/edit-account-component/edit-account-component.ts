import { ChangeDetectionStrategy, Component, DestroyRef, OnChanges, SimpleChanges, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { IgxButtonDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { first } from 'rxjs';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { Account, Role } from '../../entities';
import { AccountService } from '../../services';

function passwordsMatch(control: AbstractControl): ValidationErrors | null {
  return control.get('password')?.value === control.get('confirmPassword')?.value ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-edit-account',
  imports: [ReactiveFormsModule, IgxButtonDirective, IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective],
  templateUrl: './edit-account-component.html',
  styleUrl: './edit-account-component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditAccountComponent implements OnChanges {
  private readonly accountService = inject(AccountService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder).nonNullable;

  readonly account = input.required<Account>();
  readonly saved = output<Account>();
  readonly saving = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly roles = Object.values(Role);
  readonly form = this.formBuilder.group({
    title: ['', Validators.required],
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    phoneNumber: [''],
    role: [Role.User, Validators.required],
    dob: ['', Validators.required],
    password: ['', Validators.minLength(6)],
    confirmPassword: [''],
  }, { validators: passwordsMatch });

  ngOnChanges(changes: SimpleChanges): void {
    const change = changes['account'];
    if (change && !change.firstChange && change.previousValue?.id === change.currentValue?.id) return;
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
    const { password, confirmPassword, ...properties } = values;
    const request = {
      ...properties,
      dob: dob.toFormat(Constants.dateFormat),
      ...(password ? { password, confirmPassword } : {}),
    };
    const account = this.account();
    this.saving.set(true);
    this.form.disable();
    this.accountService.update(account.id, request).pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        const saved = { ...account, ...updated };
        this.form.enable();
        this.resetForm(saved);
        this.saving.set(false);
        this.message.set('Account updated successfully.');
        this.saved.emit(saved);
      },
      error: () => {
        this.form.enable();
        this.saving.set(false);
        this.error.set('Unable to save the account. Your changes have been kept.');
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
      password: '',
      confirmPassword: '',
    });
  }
}
