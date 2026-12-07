import { Component, model } from '@angular/core';
import { form, FormField, FormRoot } from '@angular/forms/signals';
import { buildAccountSection, TitlePhone as TitlePhoneModel } from './title-phone.model';

@Component({
  imports: [FormField, FormRoot],
  selector: 'app-title-phone',
  styleUrl: './title-phone.css',
  templateUrl: './title-phone.html',
})
export class TitlePhone {
  readonly model = model<TitlePhoneModel>({ title: '', phone: '' });

  readonly form = form(this.model, buildAccountSection);
}
