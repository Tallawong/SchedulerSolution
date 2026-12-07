import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { EmailAndDob, buildEmailAndDobSection } from '../../controls/email-dob/email-dob.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-email-and-dob',
  imports: [FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles, `
    .date-field igx-input-group { position: relative; }
    :host .date-field igx-input-group label[igxLabel] { position: absolute; z-index: 1; inset: 4px auto auto 8px; translate: none; transform: none; margin: 0; font-size: 0.75rem; line-height: 1rem; }
    :host .date-field igx-input-group input[igxInput] { box-sizing: border-box; height: var(--size); min-height: 0; padding: 18px 8px 2px; line-height: normal; }
  `],
  template: `<div class="fields">
    <div><igx-input-group><label igxLabel [for]="id + '-email'">Email</label><input igxInput [id]="id + '-email'" type="email" [formField]="form.email" /></igx-input-group>
    @if (form.email().invalid() && form.email().touched()) { <div class="error" role="alert">@for (error of form.email().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
    <div class="date-field"><igx-input-group><label igxLabel [for]="id + '-dob'">DOB</label><input igxInput [id]="id + '-dob'" type="date" [formField]="form.dob" /></igx-input-group>
    @if (form.dob().invalid() && form.dob().touched()) { <div class="error" role="alert">@for (error of form.dob().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
  </div>`,
})
export class IgniteEmailAndDobComponent {
  readonly id = uniqueId();
  loading = false;
  readonly model = model<EmailAndDob>({ email: '', dob: '' });
  readonly form = form(this.model, buildEmailAndDobSection);
}
