import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { IgxCheckboxComponent } from 'igniteui-angular';
import { AcceptTerms, buildAcceptTermsSection } from '../../controls/accept-terms/accept-terms.model';
import { inputStyles } from '../control-styles';

@Component({
  selector: 'app-ignite-accept-terms',
  imports: [FormField, IgxCheckboxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [inputStyles],
  template: `<igx-checkbox [formField]="form.acceptTerms">I accept the terms</igx-checkbox>
    @if (form.acceptTerms().invalid() && form.acceptTerms().touched()) { <div class="error" role="alert">@for (error of form.acceptTerms().errors(); track error.kind) { <span>{{ error.message }}</span> }</div> }`,
})
export class IgniteAcceptTermsComponent {
  loading = false;
  readonly model = model<AcceptTerms>({ acceptTerms: false });
  readonly form = form(this.model, buildAcceptTermsSection);
}
