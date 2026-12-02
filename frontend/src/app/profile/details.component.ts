import { Component } from '@angular/core';

import { AccountService } from '../services';
import { RouterLink } from '@angular/router';

@Component({
  templateUrl: 'details.component.html',
  imports: [RouterLink],
})
export class DetailsComponent {
  get account() {
    return this.accountService.accountValue;
  }

  constructor(private accountService: AccountService) {}
}
