import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { AccountService } from '../../services/account/account.service';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const accountService = inject(AccountService);

  return next(req).pipe(
    catchError((err: unknown) => {
      console.error('HTTP request failed:', err instanceof HttpErrorResponse ? `HTTP ${err.status}` : 'Unknown error');
      if (isHttpErrorResponse(err)) {
        // Revocation is best-effort: a stale token must not start another logout
        // while the original logout request is still being processed.
        // A 403 means the account is authenticated but not permitted to use
        // this endpoint. It must not discard the user's session.
        if (
          err.status === 401 &&
          accountService.accountValue &&
          !req.url.split('?')[0].endsWith('/Accounts/revoke-token')
        ) {
          accountService.logout();
        }
      }
      return throwError(() => err);
    }),
  );
};

function isHttpErrorResponse(err: unknown): err is HttpErrorResponse {
  return err instanceof HttpErrorResponse;
}
