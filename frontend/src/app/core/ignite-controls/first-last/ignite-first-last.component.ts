import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormField, form, required, validate } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { FirstLast } from '../../controls/first-last/first-last.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-first-last',
  imports: [FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<div class="fields">
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-first'">First Name</label><input igxInput [id]="id + '-first'" [formField]="form.first" /></igx-input-group>
    @if (showErrors() && form.first().invalid() && form.first().touched()) { <div class="error" role="alert">@for (error of form.first().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-last'">Last Name</label><input igxInput [id]="id + '-last'" [formField]="form.last" /></igx-input-group>
    @if (showErrors() && form.last().invalid() && form.last().touched()) { <div class="error" role="alert">@for (error of form.last().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
  </div>`,
})
export class IgniteFirstLastComponent {
  readonly id = uniqueId();
  readonly showErrors = input(true);
  loading = false;
  readonly model = model<FirstLast>({ first: '', last: '' });
  readonly form = form(this.model, (d) => {
    required(d.first, { message: 'First name is required' });
    required(d.last, { message: 'Last name is required' });
    validate(d.first, ({ value }) => value().includes(' ') ? { kind: 'no-spaces', message: 'No spaces allowed' } : null);
    validate(d.last, ({ value }) => value().includes(' ') ? { kind: 'no-spaces', message: 'No spaces allowed' } : null);
  });
}
