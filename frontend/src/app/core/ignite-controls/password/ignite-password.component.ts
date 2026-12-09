import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { PasswordConfirm, buildPasswordSection } from '../../controls/password/password.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-password',
  imports: [FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<div class="fields">
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-password'">Password</label><input igxInput [id]="id + '-password'" type="password" autocomplete="new-password" [formField]="form.password" /></igx-input-group>
    @if (showErrors() && form.password().invalid() && form.password().touched()) { <div class="error" role="alert">@for (error of form.password().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-confirm'">Confirm Password</label><input igxInput [id]="id + '-confirm'" type="password" autocomplete="new-password" [formField]="form.confirmPassword" /></igx-input-group>
    @if (showErrors() && form.confirmPassword().invalid() && form.confirmPassword().touched()) { <div class="error" role="alert">@for (error of form.confirmPassword().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
  </div>`,
})
export class IgnitePasswordComponent {
  readonly id = uniqueId();
  readonly showErrors = input(true);
  loading = false;
  readonly model = model<PasswordConfirm>({ password: '', confirmPassword: '' });
  readonly form = form(this.model, buildPasswordSection);
}
