import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterModule } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';
import { Account, Role } from './entities';
import { AccountService } from './services/account/account.service';
import { AccountsNavigationService } from './accounts.management/accounts-navigation.service';

@Component({ selector: 'alert', standalone: true, template: '' })
class AlertStubComponent {}

describe('App', () => {
  let logoutCalls: number;
  let account: BehaviorSubject<Account | null>;

  beforeEach(async () => {
    logoutCalls = 0;
    account = new BehaviorSubject<Account | null>(null);
    await TestBed.configureTestingModule({
      imports: [CommonModule, RouterModule.forRoot([]), AlertStubComponent, App],
      providers: [
        {
          provide: AccountService,
          useValue: {
            account: account.asObservable(),
            get accountValue() {
              return account.value;
            },
            logout: () => {
              logoutCalls++;
              account.next(null);
            },
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should destroy the app before change detection', () => {
    const fixture = TestBed.createComponent(App);
    expect(() => fixture.destroy()).not.toThrow();
  });

  it('should render the shell without authenticated navigation when logged out', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.app-container')).toBeTruthy();
    expect(compiled.querySelector('nav')).toBeNull();
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
  });

  it('should delegate logout to the account service', () => {
    const fixture = TestBed.createComponent(App);
    fixture.componentInstance.logout();
    expect(logoutCalls).toBe(1);
  });

  it.each([
    [Role.Admin, []],
    [Role.User, ['User']],
  ])('omits Profile from navigation for role %s', async (role, expectedLinks) => {
    const signedIn = new Account();
    signedIn.role = role;
    account.next(signedIn);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();

    const nav = fixture.nativeElement.querySelector('nav') as HTMLElement;
    expect(Array.from(nav.querySelectorAll('a')).map((link) => link.textContent?.trim())).toEqual(expectedLinks);
    expect(nav.querySelector('a[href="/profile"]')).toBeNull();
    const tabs = Array.from(nav.querySelectorAll<HTMLButtonElement>('.admin-tab'));
    expect(tabs.map((button) => button.textContent?.trim())).toEqual(role === Role.Admin
      ? ['Accounts', 'Define Tasks', 'Define Time Slot', 'Import Accounts', 'Import Time Slots'] : []);
    expect(Array.from(nav.querySelectorAll('button')).at(-1)?.textContent?.trim()).toBe('Logout');
  });

  it('uses shared guarded navigation for administrator tabs', async () => {
    const signedIn = new Account();
    signedIn.role = Role.Admin;
    account.next(signedIn);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const navigation = TestBed.inject(AccountsNavigationService);
    const select = vi.spyOn(navigation, 'select').mockImplementation(() => {});
    const tabs = fixture.nativeElement.querySelectorAll('.admin-tab') as NodeListOf<HTMLButtonElement>;
    tabs[1].click();
    expect(select).toHaveBeenCalledWith('tasks');
    navigation.setPage(fixture, { busy: () => true });
    fixture.detectChanges();
    expect(Array.from(tabs).every((button) => button.disabled)).toBe(true);
  });

  it('logs out from the navigation button without issuing a competing route change', async () => {
    const signedIn = new Account();
    signedIn.role = Role.User;
    account.next(signedIn);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('nav button');

    expect(button).not.toBeNull();
    expect(button.type).toBe('button');
    expect(button.textContent).toContain('Logout');
    button.click();
    fixture.detectChanges();

    expect(logoutCalls).toBe(1);
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });
});
