import { BrowserModule, bootstrapApplication } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';

import { provideRouter, withDebugTracing, RouterModule } from '@angular/router';
import { routes, AppRoutingModule } from './app/app-routing-module';
import {
  provideBrowserGlobalErrorListeners,
  provideAppInitializer,
  inject,
  importProvidersFrom,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { accountApiInterceptor } from './app/services/account/account-api.interceptor';
import { jwtInterceptor } from './app/core/helpers/jwt.interceptor';
import { errorInterceptor } from './app/core/helpers/error.interceptor';
import { provideApi } from './app/shared/openapi-api-client/provide-api';
import { environment } from './environments/environment';
import { initializeApp } from './app/core/helpers/app.initializer';
import { AccountService } from './app/services/account/account.service';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { App } from './app/app';

bootstrapApplication(App, {
  providers: [
    importProvidersFrom(
      CommonModule,
      BrowserModule,
      FormsModule,
      ReactiveFormsModule,
      AppRoutingModule,
      RouterModule,
    ),
    provideRouter(routes, withDebugTracing()),
    provideAnimations(),
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([accountApiInterceptor, jwtInterceptor, errorInterceptor])),
    provideApi({ basePath: environment.apiUrl, withCredentials: true }),
    provideAppInitializer(() => initializeApp(inject(AccountService))()),
  ],
}).catch((err) => console.error(err));
