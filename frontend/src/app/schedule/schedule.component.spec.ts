import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';

import { ScheduleComponent } from './schedule.component';
import { ScheduleModule } from './schedule.module';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import * as signalR from '@microsoft/signalr';

@Component({ template: '' })
class LoginStubComponent {}

describe('ScheduleComponent', () => {
  let component: ScheduleComponent;
  let fixture: ComponentFixture<ScheduleComponent>;

  beforeEach(async () => {
    vi.spyOn(signalR.HubConnection.prototype, 'start').mockResolvedValue();
    await TestBed.configureTestingModule({
      imports: [ScheduleModule],
      providers: [provideRouter([{ path: 'account/login', component: LoginStubComponent }]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ScheduleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates and redirects to login when there is no account', async () => {
    expect(component).toBeTruthy();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/account/login');
  });
});
