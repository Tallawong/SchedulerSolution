import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { IGX_GRID_DIRECTIVES, IGX_TABS_DIRECTIVES, IgxIconComponent } from 'igniteui-angular';
import { Subject, takeUntil } from 'rxjs';
import { Router } from '@angular/router';
import { AccountService, AlertService } from '../../services';
import { Account } from '../../entities';

@Component({
  imports: [IgxIconComponent, IGX_GRID_DIRECTIVES, IGX_TABS_DIRECTIVES],
  selector: 'app-main-scheduler-component',
  styleUrl: './main-scheduler-component.css',
  templateUrl: './main-scheduler-component.html',
})
export class MainSchedulerComponent implements OnInit, OnDestroy {
  private readonly destroy$ = new Subject<void>();
  private readonly cdr = inject(ChangeDetectorRef);
  private changeDetectorRef: ChangeDetectorRef = inject(ChangeDetectorRef);
  public accounts: WritableSignal<Account[]> = signal<Account[]>([]);

  constructor(
    private accountService: AccountService,
    private alertService: AlertService,
    private router: Router,
  ) { }

  ngOnInit(): void {
    this.accountService.getAll().pipe(takeUntil(this.destroy$)).subscribe(

      data => {
        this.accounts.set(data.map(a => ({
          ...a,
          fullName: `${a.firstName} ${a.lastName}`
        })));
        let test = this.accounts();
        //this.accounts = newArray;
        this.changeDetectorRef.markForCheck();
      }
    );
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
