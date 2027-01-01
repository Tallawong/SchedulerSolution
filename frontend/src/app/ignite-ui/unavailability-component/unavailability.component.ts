import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { IgxButtonDirective } from 'igniteui-angular';
import { first, finalize } from 'rxjs';
import { Constants } from '../../core/helpers/constants';
import { toDateTime } from '../../core/helpers/date-time';
import { Schedule } from '../../entities/schedule';
import { UnavailabilityPeriod } from '../../entities/unavailability-period';
import { UnavailabilityService } from '../../shared/openapi-api-client';

@Component({
  selector: 'app-unavailability',
  host: { '[class.embedded]': 'embedded()' },
  imports: [ReactiveFormsModule, IgxButtonDirective],
  templateUrl: './unavailability.component.html',
  styleUrl: './unavailability.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UnavailabilityComponent implements OnInit {
  private readonly service = inject(UnavailabilityService);
  private readonly destroyRef = inject(DestroyRef);
  readonly accountId = input.required<string>();
  readonly embedded = input(false);
  readonly schedules = input<Schedule[] | null>([]);
  readonly periods = signal<UnavailabilityPeriod[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly form = new FormGroup({
    start: new FormControl('', { nonNullable: true, validators: Validators.required }),
    end: new FormControl('', { nonNullable: true, validators: Validators.required }),
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set('');
    this.service
      .accountsAccountIdUnavailabilityGet(this.accountId())
      .pipe(first(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: periods => {
          this.periods.set(periods);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
          this.error.set('Unable to load unavailability periods.');
        },
      });
  }

  get validRange(): boolean {
    const { start, end } = this.form.getRawValue();
    return !!start && !!end && toDateTime(start).isValid && toDateTime(end).isValid && start < end;
  }

  isSelected(period: UnavailabilityPeriod): boolean {
    const { start, end } = this.form.getRawValue();
    return period.start === start && period.end === end;
  }

  get alreadyRecorded(): boolean {
    return this.periods().some(period => this.isSelected(period));
  }

  select(period: UnavailabilityPeriod): void {
    if (this.busy()) return;
    this.error.set('');
    if (this.isSelected(period)) this.form.reset();
    else this.form.setValue({ start: period.start, end: period.end });
  }

  add(): void {
    this.form.markAllAsTouched();
    if (this.busy() || !this.validRange || this.alreadyRecorded) return;
    this.error.set('');
    this.busy.set(true);
    this.service
      .accountsAccountIdUnavailabilityPost(this.accountId(), this.form.getRawValue())
      .pipe(
        first(),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: period => {
          this.periods.update(periods =>
            [...periods, period].sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id),
          );
          this.form.reset();
        },
        error: () => this.error.set('Unable to save the unavailability period.'),
      });
  }

  remove(period: UnavailabilityPeriod): void {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    this.service
      .accountsAccountIdUnavailabilityIdDelete(this.accountId(), period.id)
      .pipe(
        first(),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => this.periods.update(periods => periods.filter(item => item.id !== period.id)),
        error: () => this.error.set('Unable to delete the unavailability period.'),
      });
  }

  conflicts(period: UnavailabilityPeriod): Schedule[] {
    const start = toDateTime(period.start).toMillis();
    const end = toDateTime(period.end).toMillis();
    return (this.schedules() ?? []).filter(schedule => {
      const date = toDateTime(schedule.date, Constants.dateTimeFormat);
      return date.isValid && date.toMillis() >= start && date.toMillis() < end;
    });
  }

  display(value: string): string {
    return toDateTime(value).toFormat(Constants.dateTimeFormat);
  }
}
