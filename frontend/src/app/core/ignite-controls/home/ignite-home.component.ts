import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IGX_CARD_DIRECTIVES } from 'igniteui-angular';
import { AccountService } from '../../../services/account/account.service';

@Component({
  selector: 'app-ignite-home',
  imports: [IGX_CARD_DIRECTIVES],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<igx-card><igx-card-content><h1>Hi {{ account?.firstName }}!</h1></igx-card-content></igx-card>`,
})
export class IgniteHomeComponent {
  private readonly accountService = inject(AccountService);
  readonly account = this.accountService.accountValue;
}
