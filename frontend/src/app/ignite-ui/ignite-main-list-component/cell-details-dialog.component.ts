import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';
import { IgxDialogComponent } from 'igniteui-angular';

export interface CellDetails {
  column: string;
  value: string;
}

@Component({
  selector: 'app-cell-details-dialog',
  imports: [IgxDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <igx-dialog #dialog title="Selected cell details" leftButtonLabel="Close" (leftButtonSelect)="dialog.close()">
      @if (details(); as cell) {
        <p><strong>Column:</strong> {{ cell.column }}</p>
        <p><strong>Value:</strong> {{ cell.value }}</p>
      }
    </igx-dialog>
  `,
})
export class CellDetailsDialogComponent {
  readonly details = input<CellDetails | null>(null);
  private readonly dialog = viewChild.required<IgxDialogComponent>('dialog');

  open(): void {
    //this.dialog().open();
  }
}
