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
    loadChildren: () => import('./account.access/account.routes').then((m) => m.ACCOUNT_ROUTES),
  },
  {
    path: 'accounts',
    loadChildren:() => import('./accounts.management/accounts.module').then((x) => x.AccountsModule),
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

