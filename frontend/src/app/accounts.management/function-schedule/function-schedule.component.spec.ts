import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FunctionScheduleComponent } from './function-schedule.component';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatPaginator } from '@angular/material/paginator';
import { vi } from 'vitest';
import { User } from '../../entities/user';
import { AlertService } from '../../services';

describe('FunctionScheduleComponent', () => {
  let component: FunctionScheduleComponent;
  let fixture: ComponentFixture<FunctionScheduleComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FunctionScheduleComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(FunctionScheduleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('allows different accounts with the same email to have the same assignment', () => {
    const first: User = { id: '1', firstName: 'First', lastName: 'Person', email: 'shared@example.test', dob: '01-01-2000', date: '01-01-2027', function: 'Reader', scheduleGroup: '', isDeleting: false, highlighted: false };
    const second: User = { ...first, id: '2', firstName: 'Second', dob: '02-01-2000' };
    component.users.set([first]);
    component.selectedUser4Function = second;
    const addSchedule = vi.spyOn(component, 'addSchedule').mockImplementation(() => {});

    component.onAddSchedule();

    expect(component.isSameUser(first, second)).toBe(false);
    expect(addSchedule).toHaveBeenCalledExactlyOnceWith(second);
  });

  it('rejects a duplicate assignment for the same account', () => {
    const user: User = { id: '1', firstName: 'First', lastName: 'Person', email: 'shared@example.test', dob: '01-01-2000', date: '01-01-2027', function: 'Reader', scheduleGroup: '', isDeleting: false, highlighted: false };
    const paginator = TestBed.createComponent(MatPaginator);
    paginator.detectChanges();
    component.paginator = paginator.componentInstance;
    component.users.set([user]);
    component.selectedUser4Function = { ...user };
    const addSchedule = vi.spyOn(component, 'addSchedule').mockImplementation(() => {});
    const warn = vi.spyOn(TestBed.inject(AlertService), 'warn');

    component.onAddSchedule();

    expect(addSchedule).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(user.highlighted).toBe(true);
  });
});
