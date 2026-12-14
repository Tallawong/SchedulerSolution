import { TestBed } from '@angular/core/testing';
import { ROUTES } from '@angular/router';
import { MainTreeComponent } from '../ui/main-tree-component/main-tree-component';
import { FunctionComponent } from '../ui/function-component/function.component';
import { IgniteImportComponent } from '../ui/ignite-import-component/ignite-import.component';
import { ScheduleAllocatorComponent } from '../ui/schedule-allocator-component/schedule.allocator.component';
import { AccountsTabsComponent } from './accounts-tabs.component';
import { AccountsRoutingModule } from './accounts-routing.module';
import { MainSchedulerComponent as ScheduleEditorComponent } from './main-scheduler/main-scheduler.component';

describe('AccountsRoutingModule', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AccountsRoutingModule] });
  });

  it('routes the accounts landing page to the main tree', async () => {
    const routes = TestBed.inject(ROUTES).flat();

    const landing = routes.find((route) => route.path === '');
    const tree = routes.find((route) => route.path === 'tree');
    expect(await landing?.loadComponent?.()).toBe(AccountsTabsComponent);
    expect(await landing?.children?.find((route) => route.path === '')?.loadComponent?.()).toBe(MainTreeComponent);
    expect(await tree?.loadComponent?.()).toBe(AccountsTabsComponent);
    expect(await tree?.children?.find((route) => route.path === '')?.loadComponent?.()).toBe(MainTreeComponent);
  });

  it('groups the tree workflows and keeps import route data on each leaf', async () => {
    const routes = TestBed.inject(ROUTES).flat();
    const children = routes.find((route) => route.path === 'tree')?.children ?? [];

    expect(children.map((route) => route.path)).toEqual([
      '', 'tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots',
    ]);
    expect(children.find((route) => route.path === 'import-accounts')?.data?.['importType']).toBe('accounts');
    expect(children.find((route) => route.path === 'import-time-slots')?.data?.['importType']).toBe('time-slots');
    expect(await children.find((route) => route.path === 'import-accounts')?.loadComponent?.()).toBe(IgniteImportComponent);
    expect(await children.find((route) => route.path === 'import-time-slots')?.loadComponent?.()).toBe(IgniteImportComponent);
  });

  it('preserves account paths and direct editor aliases', async () => {
    const routes = TestBed.inject(ROUTES).flat();
    expect(routes.map((route) => route.path)).toEqual([
      '', 'tree/:id/functions', 'tree/:id/schedules', 'tree',
      'function/:id', 'schedule/:id', 'schedule-modify',
      'timeslotstasks-edit', 'agenttaskdefinition-edit',
    ]);
    for (const path of ['tree/:id/functions', 'function/:id']) {
      expect(await routes.find((route) => route.path === path)?.loadComponent?.()).toBe(FunctionComponent);
    }
    for (const path of ['tree/:id/schedules', 'schedule/:id']) {
      expect(await routes.find((route) => route.path === path)?.loadComponent?.()).toBe(ScheduleAllocatorComponent);
    }
  });

  it('keeps schedule modification routed to the existing editor', () => {
    const routes = TestBed.inject(ROUTES).flat();

    expect(routes.find((route) => route.path === 'schedule-modify')?.component).toBe(
      ScheduleEditorComponent,
    );
  });
});
