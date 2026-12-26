import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { IgxInputDirective, IgxInputGroupComponent, IgxLabelDirective } from 'igniteui-angular';
import { TitlePhone as TitlePhoneModel, buildAccountSection } from '../../controls/title-phone/title-phone.model';
import { inputStyles, uniqueId } from '../control-styles';

@Component({
  selector: 'app-ignite-title-phone',
  imports: [FormField, IgxInputGroupComponent, IgxInputDirective, IgxLabelDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<div class="fields">
    <div><igx-input-group type="border"><label igxLabel [for]="id + '-title'">Title</label><input igxInput [id]="id + '-title'" [formField]="form.title" /></igx-input-group>
    @if (showErrors() && form.title().invalid() && form.title().touched()) { <div class="error" role="alert">@for (error of form.title().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
    <div><igx-input-group type="border" [class.igx-input-group--required]="phoneRequired()"><label igxLabel [for]="id + '-phone'">Phone number</label><input igxInput [id]="id + '-phone'" type="tel" [formField]="form.phone" /></igx-input-group>
    @if (showErrors() && form.phone().invalid() && form.phone().touched()) { <div class="error" role="alert">@for (error of form.phone().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }</div>
  </div>`,
})
export class IgniteTitlePhone {
  readonly id = uniqueId();
  readonly showErrors = input(true);
  readonly phoneRequired = input(true);
  readonly model = model<TitlePhoneModel>({ title: '', phone: '' });
  readonly form = form(this.model, a => buildAccountSection(a, this.phoneRequired()));
}

export { IgniteTitlePhone as IgniteTitlePhoneComponent };
