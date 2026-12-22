import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import * as signalR from '@microsoft/signalr';
import { Subject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../app.routes';
import { Account, Role } from '../entities';
import { AccountService, AlertService } from '../services';

describe('User schedule routing', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the user landing page with links for the signed-in account', async () => {
    const account = { ...new Account(), id: 'user-1', firstName: 'Alex', role: Role.User };
    await TestBed.configureTestingModule({
      providers: [provideAnimations(), provideRouter(routes), { provide: AccountService, useValue: { accountValue: account } }],
    }).compileComponents();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/schedule');
    expect(TestBed.inject(Router).url).toBe('/schedule');
    expect(harness.routeNativeElement?.textContent).toContain('Choose a property for Alex');
    const links = Array.from(harness.routeNativeElement?.querySelectorAll('a') ?? []);
    expect(links.map(link => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Tasks', '/schedule/function/user-1'],
      ['Schedules', '/schedule/schedules/user-1'],
    ]);
  });

  it.each([
    ['function', 'Tasks of Alex'],
    ['schedules', 'Schedules for Alex'],
  ])('renders asynchronously loaded user data in %s', async (path, expected) => {
    const account = { ...new Account(), id: 'user-1', firstName: 'Alex', role: Role.User };
    const response = new Subject<Account>();
    vi.spyOn(signalR.HubConnection.prototype, 'start').mockResolvedValue();
    vi.spyOn(signalR.HubConnection.prototype, 'stop').mockResolvedValue();
    await TestBed.configureTestingModule({
      providers: [
        provideAnimations(), provideZonelessChangeDetection(), provideRouter(routes),
        { provide: AccountService, useValue: {
          accountValue: account,
          isAdmin: () => false,
          getById: () => response,
          getAllAgentTaskConfigs: () => of([]),
          getAvailablePoolElementsForAccount: () => of({ schedulePoolElements: [] }),
        } },
        { provide: AlertService, useValue: { error: vi.fn() } },
      ],
    }).compileComponents();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/schedule/${path}/user-1`);
    response.next(account);
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.textContent).toContain(expected);
  });

  it('redirects an unauthenticated visitor to login', async () => {
    await TestBed.configureTestingModule({
      providers: [provideAnimations(), provideRouter(routes), { provide: AccountService, useValue: { accountValue: null, login: vi.fn() } }],
    }).compileComponents();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/schedule');
    expect(TestBed.inject(Router).url).toBe('/account/login?returnUrl=%2Fschedule');
  });
});
