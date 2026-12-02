import { Component, OnInit, ViewChild } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { TimeHandler } from '../core/helpers/time.handler';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import { Constants } from '../core/helpers/constants';
import { DateTime } from 'luxon';
import { toDateTime } from '../core/helpers/date-time';
import { MatFormField, MatLabel, MatHint, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

@Component({
  selector: 'app-dob',
  templateUrl: './dob.component.html',
  styleUrls: ['./dob.component.less'],
  imports: [
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatDatepickerInput,
    MatHint,
    MatDatepickerToggle,
    MatSuffix,
    MatDatepicker,
  ],
})
export class DOBComponent implements OnInit {
  @ViewChild(MatDatepicker) datepicker!: MatDatepicker<DateTime>;

  DATE_FORMAT = Constants.dateFormat;
  form!: FormGroup;

  constructor(private formBuilder: FormBuilder) {}
  ngOnInit(): void {
    this.form = this.formBuilder.group({
      dob: ['', [Validators.required, TimeHandler.dateValidator]],
    });
  }
  // convenience getter for easy access to form fields
  get f() {
    return this.form.controls;
  }

  setDOB(date: Date) {
    this.form.patchValue({ dob: toDateTime(date) });
  }
  getDOB(): Date {
    return toDateTime(this.f['dob'].value).toJSDate();
  }
}
