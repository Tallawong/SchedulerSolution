import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IgxCircularProgressBarComponent } from 'igniteui-angular';
import { RegisterRequest } from '../../../dto/requests/register-request';

@Component({
  selector: 'app-ignite-registration-skeleton',
  imports: [IgxCircularProgressBarComponent],
  templateUrl: './ignite-registration-skeleton.component.html',
  styleUrl: './ignite-registration-skeleton.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IgniteRegistrationSkeletonComponent {
  readonly title = input('');
  readonly subTitle = input('', { alias: 'sub-title' });
  readonly loading = input(false);
  readonly errMsgAlert = input('');
  readonly succMsgAlert = input('');
  readonly onSubmit = output<RegisterRequest>();
  readonly cancel = output<boolean>();
  readonly register = output<boolean>();

  onCancel(): void { this.cancel.emit(true); }
  onRegister(): void { this.register.emit(true); }
}
