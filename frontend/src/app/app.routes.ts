import { Routes } from '@angular/router';
import { HomeComponent } from './core/controls/home/home.component';
import { AuthGuard } from './core/helpers/auth.guard';
import { FloatingSchedulesComponent } from './floating-schedules/floating-schedules.component';

export const routes: Routes = [
  // empty-path (or default)
  {
    path: '',
    component: HomeComponent,
    canActivate: [AuthGuard],
  },
  // Referencing the account feature router:
  {
    path: 'account',
    loadChildren: () => import('./account.access/account.routes').then((m) => m.routes),
  },
  {
    path: 'accounts',
    loadChildren: () => import('./accounts.management/navigation.routes').then((x) => x.routes),
  },
  {
    path: 'schedule',
    canActivate: [AuthGuard],
    loadChildren: () => import('./schedule/schedule.module').then((x) => x.ScheduleModule),
  },
  {
    path: 'floating',
    component: FloatingSchedulesComponent,
  },
  // wildcard route (catch-all route)
  {
    path: '**',
    redirectTo: '',
  },
];

