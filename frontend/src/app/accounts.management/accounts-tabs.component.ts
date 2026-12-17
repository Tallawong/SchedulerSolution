import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MainTreeComponent } from '../ignite-ui/ignite-main-tree-component/ignite-main-tree-component';
import { AccountsNavigationService } from './accounts-navigation.service';

@Component({
  selector: 'app-accounts-tabs',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet (activate)="activate($event)" (deactivate)="navigation.clearPage(this)" />`,
})
export class AccountsTabsComponent implements OnDestroy {
  readonly navigation = inject(AccountsNavigationService);

  activate(page: unknown): void {
    if (page instanceof MainTreeComponent) {
      this.navigation.setPage(this, { busy: () => page.panelBusy(), openWorkflow: (path) => page.openWorkflow(path) });
    } else if (page && typeof page === 'object' && 'busy' in page && typeof page.busy === 'function') {
      const busy = page.busy.bind(page);
      this.navigation.setPage(this, { busy: () => !!busy() });
    } else {
      this.navigation.clearPage(this);
    }
  }

  ngOnDestroy(): void {
    this.navigation.clearPage(this);
  }
}
