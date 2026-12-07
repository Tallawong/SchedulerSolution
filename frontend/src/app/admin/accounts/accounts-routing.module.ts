import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { AgentTaskDefinitionComponent } from './agent-task-definition/agent-task-definition.component';
import { FunctionComponent } from './function.component';
import { MainSchedulerComponent } from './main-scheduler/main-scheduler.component';
import { ScheduleAllocatorComponent } from './schedule.allocator.component';
import { TimeSlotTasksEditorComponent } from './time-slot-tasks-editor/time-slot-tasks-editor.component';
import { UploadAccountsComponent } from './upload-accounts/upload-accounts.component';
import { MainListComponent } from '../../ui/main-list-component/main-list-component';
import { ListComponent } from './list.component';
import { MainTreeComponent } from '../../ui/main-tree-component/main-tree-component';

const routes: Routes = [
  { path: '', component:  MainTreeComponent  /* MainListComponent */ /*ListComponent*/ },
  {
    path: 'tree',
    loadComponent: () =>
      import('../../ui/main-tree-component/main-tree-component').then((x) => x.MainTreeComponent),
  },
  {
    path: 'tree/tasks',
    loadComponent: () =>
      import('../../ui/ignite-admin/ignite-tasks.component').then((x) => x.IgniteTasksComponent),
  },
  {
    path: 'tree/time-slots',
    loadComponent: () =>
      import('../../ui/ignite-admin/ignite-time-slots.component').then((x) => x.IgniteTimeSlotsComponent),
  },
  {
    path: 'tree/create-account',
    loadComponent: () =>
      import('../../ui/ignite-admin/ignite-create-account.component').then(
        (x) => x.IgniteCreateAccountComponent,
      ),
  },
  {
    path: 'tree/import-accounts',
    data: { importType: 'accounts' },
    loadComponent: () =>
      import('../../ui/ignite-admin/ignite-import.component').then((x) => x.IgniteImportComponent),
  },
  {
    path: 'tree/import-time-slots',
    data: { importType: 'time-slots' },
    loadComponent: () =>
      import('../../ui/ignite-admin/ignite-import.component').then((x) => x.IgniteImportComponent),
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
  { path: 'function/:id', component: FunctionComponent },
  { path: 'schedule/:id', component: ScheduleAllocatorComponent },
  { path: 'schedule-modify', component: MainSchedulerComponent },
  { path: 'timeslotstasks-edit', component: TimeSlotTasksEditorComponent },
  { path: 'agenttaskdefinition-edit', component: AgentTaskDefinitionComponent },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AccountsRoutingModule {}
