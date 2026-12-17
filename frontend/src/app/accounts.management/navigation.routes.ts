import { Route, Routes } from '@angular/router';

import { AgentTaskDefinitionComponent } from './agent-task-definition/agent-task-definition.component';
import { MainSchedulerComponent } from './main-scheduler/main-scheduler.component';
import { TimeSlotTasksEditorComponent } from './time-slot-tasks-editor/time-slot-tasks-editor.component';
const loadTree = () =>
  import('../ignite-ui/ignite-main-tree-component/ignite-main-tree-component').then((x) => x.MainTreeComponent);
const loadFunctions = () =>
  import('../ignite-ui/ignite-function-component/ignite-function.component').then((x) => x.IgniteFunctionComponent);
const loadSchedules = () =>
  import('../ignite-ui/ignite-schedule-allocator-component/ignite-schedule-allocator.component').then((x) => x.IgniteScheduleAllocatorComponent);
const loadAccountPageHost = () =>
  import('./accounts-tabs.component').then((x) => x.AccountsTabsComponent);
const loadImport = () =>
  import('../ignite-ui/ignite-import-component/ignite-import.component').then((x) => x.IgniteImportComponent);
const treeLanding = (): Route => ({ path: '', pathMatch: 'full', loadComponent: loadTree });

export const routes: Routes = [
  { path: '', loadComponent: loadAccountPageHost, children: [treeLanding()] },
  { path: 'tree/:id/functions', loadComponent: loadFunctions },
  { path: 'tree/:id/schedules', loadComponent: loadSchedules },
  {
    path: 'tree',
    loadComponent: loadAccountPageHost,
    children: [
      treeLanding(),
      {
        path: 'tasks',
        loadComponent: () =>
          import('../ignite-ui/ignite-tasks-component/ignite-tasks.component').then((x) => x.IgniteTasksComponent),
      },
      {
        path: 'time-slots',
        loadComponent: () =>
          import('../ignite-ui/ignite-time-slots-component/ignite-time-slots.component').then((x) => x.IgniteTimeSlotsComponent),
      },
      {
        path: 'create-account',
        loadComponent: () =>
          import('../ignite-ui/ignite-create-account-component/ignite-create-account.component').then(
            (x) => x.IgniteCreateAccountComponent,
          ),
      },
      {
        path: 'import-accounts',
        data: { importType: 'accounts' },
        loadComponent: loadImport,
      },
      {
        path: 'import-time-slots',
        data: { importType: 'time-slots' },
        loadComponent: loadImport,
      },
    ],
  },
  { path: 'function/:id', loadComponent: loadFunctions },
  { path: 'schedule/:id', loadComponent: loadSchedules },
  { path: 'schedule-modify', component: MainSchedulerComponent },
  { path: 'timeslotstasks-edit', component: TimeSlotTasksEditorComponent },
  { path: 'agenttaskdefinition-edit', component: AgentTaskDefinitionComponent },
];
