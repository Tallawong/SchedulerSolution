import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { IgxButtonDirective, IgxLinearProgressBarComponent } from 'igniteui-angular';
import { finalize, first } from 'rxjs';
import { AccountService, AlertService } from '../../services';
import { getErrorMessage } from '../../core/helpers/error-message';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-ignite-import',
  imports: [IgxButtonDirective, IgxLinearProgressBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ignite-import.component.html',
  styleUrl: '../../core/styles/ignite-workflows.css',
})
export class IgniteImportComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(AccountService);
  private readonly alerts = inject(AlertService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  readonly isAccounts = this.route.snapshot.data['importType'] === 'accounts';
  readonly showTestPasswordOption = this.isAccounts && !environment.production;
  readonly useTestPassword = signal(false);
  readonly file = signal<File | null>(null);
  readonly fileName = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly reselectFile = signal(false);

  selectFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(file);
    this.fileName.set(file?.name ?? '');
    this.error.set('');
    this.reselectFile.set(false);
  }

  chooseCorrectedFile(): void {
    if (this.busy()) return;
    const input = this.fileInput()?.nativeElement;
    if (!input) return;
    this.file.set(null);
    input.value = '';
    input.click();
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
    if (this.showTestPasswordOption && this.useTestPassword()) data.append('useTestPassword', 'true');
    this.error.set('');
    this.alerts.clear();
    this.busy.set(true);
    const request = this.isAccounts ? this.service.uploadAccountsFile(data) : this.service.uploadTimeSlotsFile(data);
    request.pipe(
      first(event => event.type === HttpEventType.Response),
      finalize(() => this.busy.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: () => { this.alerts.info('Done'); void this.router.navigate(this.isAccounts ? ['/accounts/tree'] : ['/accounts/tree', 'time-slots']); },
      error: (error: unknown) => {
        this.reselectFile.set(true);
        if (error instanceof HttpErrorResponse) {
          this.error.set(getErrorMessage(error, `Import failed (HTTP ${error.status}).`));
        } else {
          this.error.set('Unable to import the file.');
        }
      }
    });
  }
}
