import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountService } from '../../services/account/account.service';
import { errorInterceptor } from './error.interceptor';

describe('errorInterceptor', () => {
  const account = { accountValue: {} as object | null, logout: vi.fn() };
  let http: HttpTestingController;
  let client: HttpClient;
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    account.accountValue = {};
    account.logout.mockClear();
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: AccountService, useValue: account },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => {
    http.verify();
    log.mockRestore();
    TestBed.resetTestingModule();
  });

  it.each([
    [401, '/Accounts/data', true, true],
    [401, '/Accounts/data', false, false],
    [401, '/Accounts/revoke-token?token=secret', true, false],
    [403, '/Accounts/data', true, false],
  ])('handles status %s at %s with account=%s', (status, url, signedIn, logout) => {
    account.accountValue = signedIn ? {} : null;
    let received: unknown;
    client.get(url).subscribe({ error: (error: unknown) => (received = error) });
    http.expectOne(url).flush({ message: 'Request failed' }, { status, statusText: 'Error' });
    expect(received).toBeInstanceOf(HttpErrorResponse);
    expect((received as HttpErrorResponse).error).toEqual({ message: 'Request failed' });
    expect(account.logout).toHaveBeenCalledTimes(logout ? 1 : 0);
  });

  it.each([400, 500])('does not log response bodies or request URLs for status %s', (status) => {
    client.get('/test?token=secret').subscribe({ error: () => {} });
    http.expectOne('/test?token=secret').flush({ message: 'secret details' }, { status, statusText: 'Error' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });
});
