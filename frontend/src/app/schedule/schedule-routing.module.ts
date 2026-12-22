import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { ScheduleFunctionComponent } from './schedule-function.component';
import { ScheduleLayoutComponent } from './schedule-layout.component';
import { ScheduleComponent } from './schedule.component';
import { ScheduleListComponent } from './schedule-list.component';

const routes: Routes = [
  //{ path: 'nav', component: ScheduleLayoutComponent },
  {
    path: '',
    component: ScheduleLayoutComponent,
    children: [
      { path: '', component: ScheduleListComponent },
      { path: 'function/:id', component: ScheduleFunctionComponent },
      { path: 'schedules/:id', component: ScheduleComponent },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class ScheduleRoutingModule {}
