import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FormField, form } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { EmailAndDob, buildEmailAndDobSection } from '../../controls/email-dob/email-dob.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-email-and-dob',
  imports: [FormsModule, FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<div class="fields">
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-email'">Email</label><input igxInput [id]="id + '-email'" type="email" [formField]="form.email" /></igx-input-group>
    @if (form.email().invalid() && form.email().touched()) { <div class="error" role="alert">@for (error of form.email().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
    <div class="date-field"><igx-input-group type="border"><label igxLabel [for]="id + '-dob'">DOB</label><input igxInput ngDefaultControl [id]="id + '-dob'" type="date" [formField]="form.dob" /></igx-input-group>
    @if (form.dob().invalid() && form.dob().touched()) { <div class="error" role="alert">@for (error of form.dob().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
  </div>`,
})
export class IgniteEmailAndDobComponent {
  readonly id = uniqueId();
  loading = false;
  readonly model = model<EmailAndDob>({ email: '', dob: '' });
  readonly form = form(this.model, buildEmailAndDobSection);
}
