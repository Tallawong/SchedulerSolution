import { TestBed } from '@angular/core/testing';
import { ROUTES } from '@angular/router';
import { MainTreeComponent } from '../../ui/main-tree-component/main-tree-component';
import { AccountsRoutingModule } from './accounts-routing.module';
import { MainSchedulerComponent as ScheduleEditorComponent } from './main-scheduler/main-scheduler.component';

describe('AccountsRoutingModule', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AccountsRoutingModule] });
  });

  it('routes the accounts landing page to the main tree', async () => {
    const routes = TestBed.inject(ROUTES).flat();

    expect(await routes.find((route) => route.path === '')?.loadComponent?.()).toBe(MainTreeComponent);
  });

  it('keeps schedule modification routed to the existing editor', () => {
    const routes = TestBed.inject(ROUTES).flat();

    expect(routes.find((route) => route.path === 'schedule-modify')?.component).toBe(
      ScheduleEditorComponent,
    );
  });
});
