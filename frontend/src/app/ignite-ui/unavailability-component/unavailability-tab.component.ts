import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IgxButtonDirective } from 'igniteui-angular';
import { first } from 'rxjs';
import { Account, Role } from '../../entities';
import { AccountService } from '../../services';
import { UnavailabilityComponent } from './unavailability.component';

@Component({
  selector: 'app-unavailability-tab',
  imports: [IgxButtonDirective, UnavailabilityComponent],
  template: `
    @if (loading()) { <p role="status">Loading account...</p> }
    @else if (error()) {
      <p role="alert">{{ error() }}</p>
      <button igxButton="flat" type="button" (click)="load()">Retry</button>
    } @else if (account(); as selected) {
      @if (selected.role === adminRole) { <p>Unavailability is not available for administrator accounts.</p> }
      @else { <app-unavailability [accountId]="selected.id" [schedules]="selected.schedules" [embedded]="true" /> }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UnavailabilityTabComponent implements OnInit {
  private readonly service = inject(AccountService);
  private readonly destroyRef = inject(DestroyRef);
  readonly accountId = input.required<string>();
  readonly editor = viewChild(UnavailabilityComponent);
  readonly account = signal<Account | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly adminRole = Role.Admin;

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.service.getById(this.accountId()).pipe(first(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: account => { this.account.set(account); this.loading.set(false); },
      error: () => { this.loading.set(false); this.error.set('Unable to load account schedules.'); },
    });
  }
}
