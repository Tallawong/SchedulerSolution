import { MainTreeComponent } from '../ignite-ui/ignite-main-tree-component/ignite-main-tree-component';
import { IgniteFunctionComponent } from '../ignite-ui/ignite-function-component/ignite-function.component';
import { IgniteImportComponent } from '../ignite-ui/ignite-import-component/ignite-import.component';
import { IgniteScheduleAllocatorComponent } from '../ignite-ui/ignite-schedule-allocator-component/ignite-schedule-allocator.component';
import { AccountsTabsComponent } from './accounts-tabs.component';
import { routes } from './navigation.routes';
import { MainSchedulerComponent as ScheduleEditorComponent } from './main-scheduler/main-scheduler.component';

describe('account navigation routes', () => {
  it('routes the accounts landing page to the main tree', async () => {
    const landing = routes.find((route) => route.path === '');
    const tree = routes.find((route) => route.path === 'tree');
    expect(await landing?.loadComponent?.()).toBe(AccountsTabsComponent);
    expect(await landing?.children?.find((route) => route.path === '')?.loadComponent?.()).toBe(MainTreeComponent);
    expect(await tree?.loadComponent?.()).toBe(AccountsTabsComponent);
    expect(await tree?.children?.find((route) => route.path === '')?.loadComponent?.()).toBe(MainTreeComponent);
  });

  it('groups the tree workflows and keeps import route data on each leaf', async () => {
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
    expect(routes.map((route) => route.path)).toEqual([
      '', 'tree/:id/functions', 'tree/:id/schedules', 'tree',
      'function/:id', 'schedule/:id', 'schedule-modify',
      'timeslotstasks-edit', 'agenttaskdefinition-edit',
    ]);
    for (const path of ['tree/:id/functions', 'function/:id']) {
      expect(await routes.find((route) => route.path === path)?.loadComponent?.()).toBe(IgniteFunctionComponent);
    }
    for (const path of ['tree/:id/schedules', 'schedule/:id']) {
      expect(await routes.find((route) => route.path === path)?.loadComponent?.()).toBe(IgniteScheduleAllocatorComponent);
    }
  });

  it('keeps schedule modification routed to the existing editor', () => {
    expect(routes.find((route) => route.path === 'schedule-modify')?.component).toBe(
      ScheduleEditorComponent,
    );
  });
});
