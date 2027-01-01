import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { environment } from '../../../environments/environment';
import { Schedule } from '../../entities/schedule';
import { UnavailabilityComponent } from './unavailability.component';

describe('UnavailabilityComponent', () => {
  const url = `${environment.apiUrl}/Accounts/account-1/unavailability`;
  const period = { id: 1, accountId: 'account-1', start: '2026-09-17T14:00', end: '2026-09-17T16:00' };

  beforeEach(() => TestBed.configureTestingModule({ providers: [provideAnimations(), provideHttpClient(), provideHttpClientTesting()] }));

  it('saves and deletes periods and warns about existing assignments within the range', () => {
    const fixture = TestBed.createComponent(UnavailabilityComponent);
    fixture.componentRef.setInput('accountId', 'account-1');
    fixture.componentRef.setInput('schedules', [
      { date: '17-09-2026 14:00', userFunction: 'Reader' },
      { date: '17-09-2026 16:00', userFunction: 'Choir' },
    ] as Schedule[]);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(url).flush([]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.form.setValue({ start: period.end, end: period.start });
    expect(component.validRange).toBe(false);
    component.add();
    http.expectNone(request => request.method === 'POST');
    component.form.setValue({ start: period.start, end: period.end });
    component.add();
    const request = http.expectOne(url);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ start: period.start, end: period.end });
    request.flush(period);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Existing assignments overlap');
    expect(fixture.nativeElement.textContent).toContain('Reader');
    expect(fixture.nativeElement.textContent).not.toContain('Choir');
    component.remove(period);
    const deletion = http.expectOne(`${url}/1`);
    expect(deletion.request.method).toBe('DELETE');
    deletion.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No unavailability periods recorded');
    http.verify();
  });

  it('shows loading and save failures instead of losing data', () => {
    const fixture = TestBed.createComponent(UnavailabilityComponent);
    fixture.componentRef.setInput('accountId', 'account-1');
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(url).flush([period]);
    fixture.componentInstance.form.setValue({ start: period.start, end: '2026-09-17T17:00' });
    fixture.componentInstance.add();
    http.expectOne(url).flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unable to save the unavailability period');
    expect(fixture.componentInstance.periods()).toEqual([period]);
    http.verify();
  });

  it('fills From and Until from a clicked row without adding a duplicate', () => {
    const fixture = TestBed.createComponent(UnavailabilityComponent);
    fixture.componentRef.setInput('accountId', 'account-1');
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(url).flush([period]);
    fixture.detectChanges();
    const row: HTMLLIElement = fixture.nativeElement.querySelector('.period-list > li');
    row.click();
    fixture.detectChanges();
    const inputs: NodeListOf<HTMLInputElement> = fixture.nativeElement.querySelectorAll('input');
    expect([inputs[0].value, inputs[1].value]).toEqual([period.start, period.end]);
    expect(row.classList).toContain('selected');
    expect(fixture.nativeElement.querySelector('.add-button').disabled).toBe(true);
    fixture.componentInstance.add();
    row.click();
    fixture.detectChanges();
    expect([inputs[0].value, inputs[1].value]).toEqual(['', '']);
    expect(row.classList).not.toContain('selected');
    http.verify();
  });

  it('retries a failed load without presenting an empty list', () => {
    const fixture = TestBed.createComponent(UnavailabilityComponent);
    fixture.componentRef.setInput('accountId', 'account-1');
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(url).flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unable to load unavailability periods');
    expect(fixture.nativeElement.textContent).not.toContain('No unavailability periods recorded');
    fixture.nativeElement.querySelector('button').click();
    http.expectOne(url).flush([period]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('17-09-2026 14:00');
    http.verify();
  });
});
