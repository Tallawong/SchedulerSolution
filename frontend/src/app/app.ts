import { afterEveryRender, Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Account } from './entities/account';
import { Role } from './entities/role';
import { AccountService } from './services/account/account.service';
import { TestService } from './services/test/test.service';
import { NgClass } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AlertComponent } from './core/components/alert/alert.component';
import { AccountsNavigationService } from './accounts.management/accounts-navigation.service';
import { IgxTabContentComponent, IgxTabHeaderComponent, IgxTabHeaderLabelDirective, IgxTabItemComponent, IgxTabsComponent, ITabsSelectedIndexChangingEventArgs } from 'igniteui-angular/tabs';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrls: ['./app.css'],
  imports: [NgClass, RouterLink, RouterLinkActive, RouterOutlet, AlertComponent, IgxTabsComponent, IgxTabItemComponent, IgxTabHeaderComponent, IgxTabHeaderLabelDirective, IgxTabContentComponent],
})
export class App {
  readonly Role = Role;
  readonly accountsNavigation = inject(AccountsNavigationService);
  readonly selectedTabIndex = computed(() => this.accountsNavigation.tabs.findIndex((tab) => tab.path === this.accountsNavigation.activePath()));
  private readonly tabs = viewChild(IgxTabsComponent);
  // Application initializers finish before Angular creates the root component.
  readonly isLoaded = true;

  private readonly accountService = inject(AccountService);
  private readonly usersService = inject(TestService);
  private readonly currentAccount = toSignal(this.accountService.account, {
    initialValue: this.accountService.accountValue,
  });

  get account(): Account | null {
    return this.currentAccount();
  }

  constructor() {
    afterEveryRender(() => {
      const tabs = this.tabs();
      if (tabs && tabs.selectedIndex !== this.selectedTabIndex()) tabs.selectedIndex = this.selectedTabIndex();
    });
    // TODO JD TEST
    console.log('usersService', this.usersService);
    this.usersService.getProductInfo();
  }

  selectTab(event: ITabsSelectedIndexChangingEventArgs): void {
    if (event.newIndex === this.selectedTabIndex()) return;
    event.cancel = true;
    if (event.newIndex === this.accountsNavigation.tabs.length) {
      this.logout();
      return;
    }
    const tab = this.accountsNavigation.tabs[event.newIndex];
    if (tab) this.accountsNavigation.select(tab.path);
  }

  logout(): void {
    this.accountService.logout();
  }
}
