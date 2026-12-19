import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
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
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    logoutCalls = 0;
    account = new BehaviorSubject<Account | null>(null);
    await TestBed.configureTestingModule({
      imports: [CommonModule, RouterModule.forRoot([]), AlertStubComponent, App],
      providers: [
        provideAnimations(),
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

  afterEach(() => vi.unstubAllGlobals());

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
    const tabs = Array.from(nav.querySelectorAll<HTMLElement>('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(role === Role.Admin
      ? ['Accounts', 'Define Tasks', 'Define Time Slots', 'Import Accounts', 'Import Time Slots', 'Logout'] : []);
    if (role === Role.User) expect(nav.querySelector('.logout-action')?.textContent?.trim()).toBe('Logout');
  });

  it('uses shared guarded navigation for administrator tabs', async () => {
    const signedIn = new Account();
    signedIn.role = Role.Admin;
    account.next(signedIn);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const navigation = TestBed.inject(AccountsNavigationService);
    navigation.activePath.set('');
    fixture.detectChanges();
    await fixture.whenStable();
    const select = vi.spyOn(navigation, 'select').mockImplementation(() => {});
    const tabs = fixture.nativeElement.querySelectorAll('[role="tab"]') as NodeListOf<HTMLElement>;
    tabs[1].click();
    expect(select).toHaveBeenCalledWith('tasks');
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');
    navigation.activePath.set('tasks');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    navigation.setPage(fixture, { busy: () => true });
    fixture.detectChanges();
    expect(Array.from(tabs).slice(0, -1).every((tab) => tab.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(tabs[tabs.length - 1].getAttribute('aria-disabled')).toBe('false');
  });

  it.each([Role.Admin, Role.User])('logs out role %s from the navigation without issuing a competing route change', async (role) => {
    const signedIn = new Account();
    signedIn.role = role;
    account.next(signedIn);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const button: HTMLElement = role === Role.Admin
      ? Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]') as NodeListOf<HTMLElement>).at(-1)!
      : fixture.nativeElement.querySelector('nav .logout-action');

    expect(button).not.toBeNull();
    expect(button.textContent).toContain('Logout');
    button.click();
    fixture.detectChanges();

    expect(logoutCalls).toBe(1);
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });
});
