import { Component, Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { IgxInputGroupComponent, IgxSelectComponent } from 'igniteui-angular';
import { AccountService } from '../../services/account/account.service';
import { IgniteAcceptTermsComponent, IgniteEmailAndDobComponent, IgniteFirstLastComponent, IgniteHomeComponent, IgniteHonorificsComponent, IgniteMobileNumberComponent, IgnitePasswordComponent, IgniteRegistrationSkeletonComponent, IgniteScheduleDateTimeComponent, IgniteTitlePhoneComponent } from './index';

@Component({
  imports: [IgniteRegistrationSkeletonComponent],
  template: `<app-ignite-registration-skeleton title="Register" [loading]="loading()"><span reg-header>Header</span><div reg-body>Body</div><div class="reg-footer">Footer</div></app-ignite-registration-skeleton>`,
})
class ShellHost { readonly loading = signal(false); }

describe('Ignite control copies', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [IgniteAcceptTermsComponent, IgniteEmailAndDobComponent, IgniteFirstLastComponent, IgniteHomeComponent, IgniteHonorificsComponent, IgniteMobileNumberComponent, IgnitePasswordComponent, IgniteRegistrationSkeletonComponent, IgniteScheduleDateTimeComponent, IgniteTitlePhoneComponent, ShellHost],
    providers: [provideAnimations(), { provide: AccountService, useValue: { accountValue: { firstName: 'Ada' } } }],
  }));

  it('renders all form controls and retains their validators', () => {
    const first = TestBed.createComponent(IgniteFirstLastComponent);
    first.detectChanges();
    expect(first.nativeElement.querySelectorAll('input[igxInput]').length).toBe(2);
    first.componentInstance.model.set({ first: 'Ada Smith', last: '' });
    expect(first.componentInstance.form.first().invalid()).toBe(true);
    expect(first.componentInstance.form.last().invalid()).toBe(true);
    const components: Type<unknown>[] = [IgniteEmailAndDobComponent, IgniteMobileNumberComponent, IgnitePasswordComponent, IgniteTitlePhoneComponent];
    for (const component of components) {
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('input[igxInput]')).toBeTruthy();
    }
  });

  it('uses outlined groups for shared edit fields', () => {
    const components: Type<unknown>[] = [IgniteFirstLastComponent, IgniteEmailAndDobComponent, IgniteMobileNumberComponent, IgnitePasswordComponent, IgniteTitlePhoneComponent];
    for (const component of components) {
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();
      const groups = fixture.debugElement.queryAll(By.directive(IgxInputGroupComponent));
      expect(groups.length).toBeGreaterThan(0);
      expect(groups.every((group) => group.componentInstance.type === 'border')).toBe(true);
    }
  });

  it('updates the terms signal form from the Ignite checkbox', async () => {
    const fixture = TestBed.createComponent(IgniteAcceptTermsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
    input.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.model().acceptTerms).toBe(true);
    expect(fixture.componentInstance.form.acceptTerms().valid()).toBe(true);
  });

  it('keeps the DOB label associated with the date input inside its Ignite group', () => {
    const fixture = TestBed.createComponent(IgniteEmailAndDobComponent);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input[type="date"]') as HTMLInputElement;
    const label = input.labels?.[0];
    expect(label?.textContent?.trim()).toBe('DOB');
    expect(input.closest('igx-input-group')?.contains(label ?? null)).toBe(true);
    expect(label?.hasAttribute('igxLabel')).toBe(true);
    expect(fixture.debugElement.queryAll(By.directive(IgxInputGroupComponent))[1].componentInstance.type).toBe('border');
  });

  it('keeps an empty date neutral until touched and clears its error after correction', async () => {
    const fixture = TestBed.createComponent(IgniteEmailAndDobComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input[type="date"]') as HTMLInputElement;
    const group = input.closest('igx-input-group')!;
    expect(fixture.componentInstance.form.dob().invalid()).toBe(true);
    expect(fixture.componentInstance.form.dob().dirty()).toBe(false);
    expect(fixture.componentInstance.form.dob().touched()).toBe(false);
    expect(group.classList.contains('igx-input-group--invalid')).toBe(false);
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(group.classList.contains('igx-input-group--invalid')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Date of birth is required');
    input.value = '2000-01-02';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.model().dob).toBe('2000-01-02');
    expect(group.classList.contains('igx-input-group--invalid')).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('Date of birth is required');
  });

  it('renders the title selector and binds the selected value', async () => {
    const fixture = TestBed.createComponent(IgniteHonorificsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.model.set({ salutation: 'Ms' });
    fixture.detectChanges();
    expect(fixture.componentInstance.form.salutation().value()).toBe('Ms');
    expect(fixture.nativeElement.querySelector('igx-select')).toBeTruthy();
    expect(fixture.debugElement.query(By.directive(IgxSelectComponent)).componentInstance.type).toBe('border');
  });

  it('keeps shell projections and loading indicator', () => {
    const fixture = TestBed.createComponent(ShellHost);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.lp-body').textContent).toContain('Body');
    expect(fixture.nativeElement.querySelector('.lp-actions').textContent).toContain('Footer');
    fixture.componentInstance.loading.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('igx-circular-bar')).toBeTruthy();
  });

  it('shows the signed-in account on the home copy', () => {
    const fixture = TestBed.createComponent(IgniteHomeComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Hi Ada!');
  });

  it('combines local date and time and preserves CVA behavior', () => {
    const fixture = TestBed.createComponent(IgniteScheduleDateTimeComponent);
    const component = fixture.componentInstance;
    const changes: (Date | null)[] = [];
    component.registerOnChange((value) => changes.push(value));
    component.dateChange.subscribe((event) => expect(event.value).toEqual(changes.at(-1)));
    component.writeValue(new Date(2026, 8, 17, 14, 35));
    expect(changes).toHaveLength(0);
    expect(component.dateControl.value?.toFormat('yyyy-MM-dd')).toBe('2026-09-17');
    expect(component.timeControl.value?.toFormat('HH:mm')).toBe('14:35');
    component.datePickerControl.setValue(new Date(2026, 8, 22));
    expect(changes.at(-1)).toEqual(new Date(2026, 8, 22, 14, 35));
    component.timePickerControl.setValue(new Date(2026, 8, 22, 8, 5));
    expect(changes.at(-1)).toEqual(new Date(2026, 8, 22, 8, 5));
    component.timePickerControl.setValue(null);
    expect(changes.at(-1)).toBeNull();
    component.setDisabledState(true);
    expect(component.dateControl.disabled && component.timeControl.disabled).toBe(true);
    component.setDisabledState(false);
    expect(component.dateControl.enabled && component.timeControl.enabled).toBe(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('igx-date-picker')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('igx-time-picker')).toBeTruthy();
    const groups = fixture.debugElement.queryAll(By.directive(IgxInputGroupComponent));
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.componentInstance.type === 'border')).toBe(true);
  });
});
