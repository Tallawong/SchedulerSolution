import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountService } from '../services';

@Component({
  selector: 'app-schedule-list',
  imports: [RouterLink],
  template: `
    <div class="p-4">
      <h1>User Properties</h1>
      @if (account; as user) {
        <p>Choose a property for {{ user.firstName }}.</p>
        <div class="d-flex gap-2">
          <a [routerLink]="['/schedule/function', user.id]" class="btn btn-primary">Tasks</a>
          <a [routerLink]="['/schedule/schedules', user.id]" class="btn btn-primary">Schedules</a>
        </div>
      }
    </div>
  `,
})
export class ScheduleListComponent {
  readonly account = inject(AccountService).accountValue;
}
