import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';

import { Alert, AlertType } from '../../entities';
import { ViewportScroller } from '@angular/common';
import { getErrorMessage } from '../../core/helpers/error-message';

@Injectable({ providedIn: 'root' })
export class AlertService {
  private subject = new Subject<Alert>();
  private defaultId = 'default-alert';

  constructor(private scroller: ViewportScroller) {}

  // enable subscribing to alerts observable
  onAlert(id = this.defaultId): Observable<Alert> {
    return this.subject.asObservable().pipe(filter((x) => x && x.id === id));
  }

  // convenience methods
  success(message: string, options?: Partial<Alert>) {
    this.alert(new Alert({ ...options, type: AlertType.Success, message }));
  }

  error(error: unknown, options?: Partial<Alert>) {
    const message = getErrorMessage(error);
    this.alert(new Alert({ ...options, type: AlertType.Error, message }));
  }

  info(message: string, options?: Partial<Alert>) {
    this.alert(new Alert({ ...options, type: AlertType.Info, message }));
  }

  warn(message: string, options?: Partial<Alert>) {
    this.alert(new Alert({ ...options, type: AlertType.Warning, message }));
  }

  // core alert method
  alert(alert: Alert) {
    alert.id = alert.id || this.defaultId;
    alert.autoClose = alert.autoClose === undefined ? true : alert.autoClose;
    this.subject.next(alert);
    this.scroller.scrollToAnchor('pageStart');
  }

  // clear alerts
  clear(id = this.defaultId) {
    this.subject.next(new Alert({ id }));
  }
}
