import { ChangeDetectionStrategy, Component, DestroyRef, forwardRef, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ControlValueAccessor, FormControl, NG_VALIDATORS, NG_VALUE_ACCESSOR, ReactiveFormsModule, ValidationErrors, Validator } from '@angular/forms';
import { IgxDatePickerComponent, IgxLabelDirective, IgxTimePickerComponent } from 'igniteui-angular';
import type { IgxInputGroupType } from 'igniteui-angular/input-group';
import { DateTime } from 'luxon';
import { toDateTime } from '../../helpers/date-time';

@Component({
  selector: 'app-ignite-schedule-date-time',
  imports: [ReactiveFormsModule, IgxDatePickerComponent, IgxTimePickerComponent, IgxLabelDirective],
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => IgniteScheduleDateTimeComponent), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => IgniteScheduleDateTimeComponent), multi: true },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="schedule-date-time">
    <div><igx-date-picker [type]="inputType()" inputFormat="dd-MM-yyyy" displayFormat="dd-MM-yyyy" placeholder="DD-MM-YYYY" [formControl]="datePickerControl" (focusout)="markTouched()"><label igxLabel>Schedule date</label></igx-date-picker>
      <small>DD-MM-YYYY</small>
      @if (datePickerControl.invalid && datePickerControl.touched) { <div class="error" role="alert">Enter a valid schedule date</div> }
    </div>
    <div><igx-time-picker [type]="inputType()" inputFormat="HH:mm" displayFormat="HH:mm" placeholder="HH:mm" [formControl]="timePickerControl" (focusout)="markTouched()"><label igxLabel>Schedule time</label></igx-time-picker>
      <small>HH:mm (24-hour)</small>
      @if (timePickerControl.invalid && timePickerControl.touched) { <div class="error" role="alert">Enter a valid schedule time</div> }
    </div>
  </div>`,
  styles: [`:host { display: block; } .schedule-date-time { display: flex; flex-wrap: wrap; gap: 1rem; } .schedule-date-time > div { flex: 1 1 10rem; min-width: 0; } .error { color: #a11b1b; }`],
})
export class IgniteScheduleDateTimeComponent implements ControlValueAccessor, Validator {
  private readonly destroyRef = inject(DestroyRef);
  readonly inputType = input<IgxInputGroupType>('border');
  readonly dateChange = output<{ value: Date | null }>();
  readonly dateControl = new FormControl<DateTime | null>(null);
  readonly timeControl = new FormControl<DateTime | null>(null);
  readonly datePickerControl = new FormControl<Date | null>(null);
  readonly timePickerControl = new FormControl<Date | null>(null);
  private onChange: (value: Date | null) => void = () => {};
  private onTouched: () => void = () => {};
  private onValidatorChange: () => void = () => {};

  constructor() {
    this.bindPicker(this.dateControl, this.datePickerControl);
    this.bindPicker(this.timeControl, this.timePickerControl);
  }

  private bindPicker(control: FormControl<DateTime | null>, picker: FormControl<Date | null>): void {
    control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      picker.setValue(value?.isValid ? value.toJSDate() : null, { emitEvent: false });
      this.updateValue();
    });
    picker.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      control.setValue(value instanceof Date && !Number.isNaN(value.getTime()) ? DateTime.fromJSDate(value) : null);
    });
    control.statusChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onValidatorChange());
    picker.statusChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onValidatorChange());
  }

  writeValue(value: Date | DateTime | string | null): void {
    const parsed = toDateTime(value);
    const valid = parsed.isValid ? parsed : null;
    this.dateControl.setValue(valid, { emitEvent: false });
    this.timeControl.setValue(valid, { emitEvent: false });
    this.datePickerControl.setValue(valid?.toJSDate() ?? null, { emitEvent: false });
    this.timePickerControl.setValue(valid?.toJSDate() ?? null, { emitEvent: false });
  }
  registerOnChange(fn: (value: Date | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  registerOnValidatorChange(fn: () => void): void { this.onValidatorChange = fn; }
  setDisabledState(disabled: boolean): void {
    for (const control of [this.dateControl, this.timeControl, this.datePickerControl, this.timePickerControl]) {
      if (disabled) control.disable({ emitEvent: false });
      else control.enable({ emitEvent: false });
    }
  }
  validate(): ValidationErrors | null {
    return this.dateControl.invalid || this.timeControl.invalid || this.datePickerControl.invalid || this.timePickerControl.invalid ? { scheduleDateTime: true } : null;
  }
  markTouched(): void { this.onTouched(); }
  private updateValue(): void {
    const date = this.dateControl.value;
    const time = this.timeControl.value;
    const value = date?.isValid && time?.isValid && !this.validate()
      ? date.set({ hour: time.hour, minute: time.minute, second: 0, millisecond: 0 }).toJSDate()
      : null;
    this.onChange(value);
    this.onValidatorChange();
    this.dateChange.emit({ value });
  }
}
