import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IgxButtonDirective, IgxLinearProgressBarComponent } from 'igniteui-angular';
import { finalize } from 'rxjs';
import { AccountService, AlertService } from '../../services';

@Component({
  selector: 'app-ignite-import',
  imports: [RouterLink, IgxButtonDirective, IgxLinearProgressBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ignite-import.component.html',
  styleUrl: '../ignite-admin/ignite-admin.css',
})
export class IgniteImportComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(AccountService);
  private readonly alerts = inject(AlertService);
  private readonly destroyRef = inject(DestroyRef);
  readonly isAccounts = this.route.snapshot.data['importType'] === 'accounts';
  readonly file = signal<File | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');

  selectFile(event: Event): void {
    this.file.set((event.target as HTMLInputElement).files?.[0] ?? null);
    this.error.set('');
  }

  upload(): void {
    const file = this.file();
    if (!file || this.busy()) return;
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.type === 'application/x-msdownload') {
      this.error.set('File must be an .xlsx file type.');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    this.error.set('');
    this.alerts.clear();
    this.busy.set(true);
    const request = this.isAccounts ? this.service.uploadAccountsFile(data) : this.service.uploadTimeSlotsFile(data);
    request.pipe(finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      complete: () => { this.alerts.info('Done'); void this.router.navigate(['/accounts/tree']); },
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse) {
          const body: unknown = error.error;
          const message = typeof body === 'string'
            ? body
            : body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string'
              ? body.detail
              : body && typeof body === 'object' && 'title' in body && typeof body.title === 'string'
                ? body.title
                : '';
          this.error.set(message || `Import failed (HTTP ${error.status}).`);
        } else {
          this.error.set('Unable to import the file.');
        }
      }
    });
  }
}
