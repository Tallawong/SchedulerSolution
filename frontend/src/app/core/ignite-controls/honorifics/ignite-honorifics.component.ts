import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { IgxLabelDirective, IgxSelectComponent, IgxSelectItemComponent } from 'igniteui-angular';
import { HonorificsData } from '../../controls/honorifics/honorifics.component';
import { inputStyles } from '../control-styles';

@Component({
  selector: 'app-ignite-honorifics',
  imports: [FormField, IgxSelectComponent, IgxSelectItemComponent, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<igx-select type="border" [formField]="form.salutation"><label igxLabel>Title</label>
    <igx-select-item value="">Select</igx-select-item><igx-select-item value="Mr">Mr</igx-select-item><igx-select-item value="Mrs">Mrs</igx-select-item><igx-select-item value="Miss">Miss</igx-select-item><igx-select-item value="Ms">Ms</igx-select-item>
  </igx-select>`,
})
export class IgniteHonorificsComponent {
  loading = false;
  readonly model = model<HonorificsData>({ salutation: '' });
  readonly form = form(this.model, (d) => required(d.salutation, { message: 'Salutation is required' }));
}
