import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { IgxDialogComponent, IgxGridComponent, IgxPaginatorComponent, IGridCellEventArgs } from 'igniteui-angular';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { Account } from '../../entities';
import { AccountService, AlertService } from '../../services';
import { CellDetailsDialogComponent } from './cell-details-dialog.component';
import { IgniteMainListComponent } from './ignite-main-list-component';

describe('IgniteMainListComponent', () => {
  let component: IgniteMainListComponent;
  let fixture: ComponentFixture<IgniteMainListComponent>;

  beforeEach(async () => {
    Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
    vi.stubGlobal('ResizeObserver', class {
      observe(): void { }
      unobserve(): void { }
      disconnect(): void { }
    });
    await TestBed.configureTestingModule({
      imports: [IgniteMainListComponent],
      providers: [
        provideAnimations(),
        { provide: AccountService, useValue: { getAll: () => of(Array.from({ length: 30 }, (_, index) => ({ id: `${index}`, firstName: 'Test', lastName: `${index}` } as Account))) } },
        { provide: AlertService, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IgniteMainListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('selects only one row at a time', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const selectors: NodeListOf<HTMLInputElement> = fixture.nativeElement.querySelectorAll('igx-grid-row .igx-grid__cbx-selection input[type="checkbox"]');
    const selectedCount = () => fixture.nativeElement.textContent as string;

    expect(grid.rowSelection).toBe('single');
    expect(selectors.length).toBeGreaterThanOrEqual(2);
    expect(selectedCount()).toContain('Selected rows: 0');

    selectors[0].click();
    fixture.detectChanges();
    expect(grid.selectedRows).toEqual(['0']);
    expect(selectedCount()).toContain('Selected rows: 1');

    selectors[1].click();
    fixture.detectChanges();
    expect(grid.selectedRows).toEqual(['1']);
    expect(selectedCount()).toContain('Selected rows: 1');
  });

  it('opens the details dialog for the selected cell', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const dialog = fixture.debugElement.query(By.directive(CellDetailsDialogComponent)).componentInstance as CellDetailsDialogComponent;
    const open = vi.spyOn(dialog, 'open');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.row-layout_11 .export-csv');
    expect(button.disabled).toBe(true);

    grid.selected.emit({ cell: { column: { header: 'Name', field: 'fullName' }, value: 'Test 0' } } as unknown as IGridCellEventArgs);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(dialog.details()).toEqual({ column: 'Name', value: 'Test 0' });
    button.click();
    expect(open).toHaveBeenCalledOnce();
  });

  it('opens the details dialog when a grid cell is clicked', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const dialog = fixture.debugElement.query(By.directive(CellDetailsDialogComponent)).componentInstance as CellDetailsDialogComponent;
    const open = vi.spyOn(dialog, 'open');

    grid.cellClick.emit({ cell: { column: { header: 'E-mail', field: 'email' }, value: 'test@example.com' } } as unknown as IGridCellEventArgs);
    fixture.detectChanges();

    expect(dialog.details()).toEqual({ column: 'E-mail', value: 'test@example.com' });
    expect(open).toHaveBeenCalledOnce();
  });

  it('opens the details of the double-clicked row', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const dialogElement = fixture.debugElement.query(By.css('igx-dialog[title="Selected row details"]'));
    const open = vi.spyOn(dialogElement.componentInstance as IgxDialogComponent, 'open');

    grid.doubleClick.emit({ cell: { row: { key: '1' } } } as unknown as IGridCellEventArgs);
    fixture.detectChanges();

    expect(component.selectedRow()?.id).toBe('1');
    expect(open).toHaveBeenCalledOnce();
    expect(dialogElement.nativeElement.textContent).toContain('Test 1');
  });

  it('filters displayed rows as the search query is typed', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');

    input.value = 'tEsT 12';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(grid.data).toHaveLength(1);
    expect(grid.data).toEqual(expect.arrayContaining([expect.objectContaining({ fullName: 'Test 12' })]));

    input.value = 'no matching account';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(grid.data).toHaveLength(0);

    input.value = '';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(grid.data).toHaveLength(30);
  });

  it('searches displayed fields without searching private account data', () => {
    component.accounts.set([
      { id: '1', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', dob: '1815-12-10', role: 'Admin', password: 'secret' } as Account,
      { id: '2', firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.com', dob: '1906-12-09', role: 'User' } as Account,
    ]);

    for (const term of ['ADA', 'example.com', '1815', 'admin']) {
      component.searchQuery.setValue(term);
      expect(component.filteredAccounts().some(account => account.id === '1')).toBe(true);
    }
    component.searchQuery.setValue('secret');
    expect(component.filteredAccounts()).toEqual([]);
  });

  it('returns to the first page and clears selected cell when searching', () => {
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent)).componentInstance as IgxPaginatorComponent;
    paginator.nextPage();
    component.onCellSelected({ cell: { column: { header: 'Name', field: 'fullName' }, value: 'Test 0' } } as unknown as IGridCellEventArgs);

    component.searchQuery.setValue('Test 1');
    fixture.detectChanges();

    expect(paginator.page).toBe(0);
    expect(component.selectedCell()).toBeNull();
  });

  it('resets the filter controls and grid filters', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const clearFilter = vi.spyOn(grid, 'clearFilter');
    component.searchQuery.setValue('test');
    component.category.setValue('2');
    component.status.setValue('2');

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.filter-actions .refresh');
    button.click();

    expect(component.searchQuery.value).toBe('');
    expect(component.category.value).toBeNull();
    expect(component.status.value).toBeNull();
    expect(clearFilter).toHaveBeenCalledOnce();
  });

  it('changes grid column visibility from the dialog', () => {
    const grid = fixture.debugElement.query(By.directive(IgxGridComponent)).componentInstance as IgxGridComponent;
    const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('igx-dialog input[type="checkbox"]');
    expect(grid.columns[0].hidden).toBe(false);

    checkbox.click();
    fixture.detectChanges();

    expect(grid.columns[0].hidden).toBe(true);
  });

  it('paginates the grid and clears a previous cell selection', () => {
    const paginator = fixture.debugElement.query(By.directive(IgxPaginatorComponent)).componentInstance as IgxPaginatorComponent;
    component.onCellSelected({ cell: { column: { header: 'Name', field: 'fullName' }, value: 'Test 0' } } as unknown as IGridCellEventArgs);
    expect(paginator.perPage).toBe(25);
    expect(paginator.totalRecords).toBe(30);

    paginator.nextPage();
    fixture.detectChanges();
    expect(paginator.page).toBe(1);
    expect(component.selectedCell()).toBeNull();
  });
});
