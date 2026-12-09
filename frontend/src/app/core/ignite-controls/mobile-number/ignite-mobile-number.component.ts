import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { MobileNumber, buildMobileNumberSection } from '../../controls/mobile-number/mobile-number.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-mobile-number',
  imports: [FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<igx-input-group type="border"><label igxLabel [for]="id">Phone</label><input igxInput [id]="id" type="tel" [formField]="form.phoneNumber" /></igx-input-group>
    @if (form.phoneNumber().invalid() && form.phoneNumber().touched()) { <div class="error" role="alert">@for (error of form.phoneNumber().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }`,
})
export class IgniteMobileNumberComponent {
  readonly id = uniqueId();
  loading = false;
  label = '';
  readonly model = model<MobileNumber>({ phoneNumber: '' });
  readonly form = form(this.model, buildMobileNumberSection);
}
