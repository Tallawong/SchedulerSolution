import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { AgentTaskDefinitionComponent } from './agent-task-definition/agent-task-definition.component';
import { MainSchedulerComponent } from './main-scheduler/main-scheduler.component';
import { TimeSlotTasksEditorComponent } from './time-slot-tasks-editor/time-slot-tasks-editor.component';
import { UploadAccountsComponent } from './upload-accounts/upload-accounts.component';
const loadTree = () =>
  import('../../ui/main-tree-component/main-tree-component').then((x) => x.MainTreeComponent);
const loadFunctions = () =>
  import('../../ui/function-component/function.component').then((x) => x.FunctionComponent);
const loadSchedules = () =>
  import('../../ui/schedule-allocator-component/schedule.allocator.component').then((x) => x.ScheduleAllocatorComponent);
const loadTabs = () =>
  import('./accounts-tabs.component').then((x) => x.AccountsTabsComponent);

const routes: Routes = [
  { path: '', loadComponent: loadTabs, children: [{ path: '', pathMatch: 'full', loadComponent: loadTree }] },
  { path: 'tree/:id/functions', loadComponent: loadFunctions },
  { path: 'tree/:id/schedules', loadComponent: loadSchedules },
  {
    path: 'tree',
    loadComponent: loadTabs,
    children: [
      { path: '', pathMatch: 'full', loadComponent: loadTree },
      {
        path: 'tasks',
        loadComponent: () =>
          import('../../ui/ignite-tasks-component/ignite-tasks.component').then((x) => x.IgniteTasksComponent),
      },
      {
        path: 'time-slots',
        loadComponent: () =>
          import('../../ui/ignite-time-slots-component/ignite-time-slots.component').then((x) => x.IgniteTimeSlotsComponent),
      },
      {
        path: 'create-account',
        loadComponent: () =>
          import('../../ui/ignite-create-account-component/ignite-create-account.component').then(
            (x) => x.IgniteCreateAccountComponent,
          ),
      },
      {
        path: 'import-accounts',
        data: { importType: 'accounts' },
        loadComponent: () =>
          import('../../ui/ignite-import-component/ignite-import.component').then((x) => x.IgniteImportComponent),
      },
      {
        path: 'import-time-slots',
        data: { importType: 'time-slots' },
        loadComponent: () =>
          import('../../ui/ignite-import-component/ignite-import.component').then((x) => x.IgniteImportComponent),
      },
    ],
  },
  {
    path: 'add-edit',
    loadChildren: () => import('./add.edit/add.edit.module').then((x) => x.AddEditModule),
  },
  {
    path: 'import-accounts',
    component: UploadAccountsComponent,
  },
  {
    path: 'import-timeslots-tasks',
    loadChildren: () =>
      import('./upload-timeslots-tasks/upload-timeslots-tasks.module').then(
        (x) => x.UploadTimeslotsTasksModule,
      ),
  },
  { path: 'function/:id', loadComponent: loadFunctions },
  { path: 'schedule/:id', loadComponent: loadSchedules },
  { path: 'schedule-modify', component: MainSchedulerComponent },
  { path: 'timeslotstasks-edit', component: TimeSlotTasksEditorComponent },
  { path: 'agenttaskdefinition-edit', component: AgentTaskDefinitionComponent },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AccountsRoutingModule {}
