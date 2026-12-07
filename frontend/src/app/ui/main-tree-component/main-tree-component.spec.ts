import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { IgxLabelDirective, IgxSelectComponent, IgxTreeNodeComponent } from 'igniteui-angular';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { Account, Role } from '../../entities';
import { AccountService } from '../../services';
import { IgniteAccountEditComponent } from '../../core/ignite-controls/ignite-account-edit.component';
import { MainTreeComponent } from './main-tree-component';
import { TreeSelectionService } from './tree-selection.service';

describe('MainTreeComponent', () => {
  const accounts = [
    { id: '1', firstName: 'Ada', lastName: 'Smith', email: 'ada@example.com', title: 'Ms', role: Role.User, dob: '12-02-1990', phoneNumber: '123' },
    { id: '2', firstName: 'Sam', lastName: 'Jones', email: 'sam@example.com', title: 'Mr', role: Role.Admin, dob: '01-01-1980', phoneNumber: '' },
  ] as Account[];
  let service: { getAll: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; account: BehaviorSubject<Account | null> };

  beforeEach(async () => {
    service = { getAll: vi.fn(() => of(accounts)), update: vi.fn(() => of(accounts[0])), account: new BehaviorSubject<Account | null>(accounts[1]) };
    await TestBed.configureTestingModule({
      imports: [MainTreeComponent],
      providers: [provideAnimations(), provideRouter([]), { provide: AccountService, useValue: service }],
    }).compileComponents();
  });

  it.each(['tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots'])(
    'restores the selected account after returning from %s', async (path) => {
      const fixture = TestBed.createComponent(MainTreeComponent);
      fixture.detectChanges();
      fixture.componentInstance.selectAccount(accounts[0]);
      fixture.detectChanges();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fixture.componentInstance.openWorkflow(path);
      expect(navigate).toHaveBeenCalledWith(['/accounts/tree', path]);
      fixture.destroy();

      const updated = { ...accounts[0], firstName: 'Updated' };
      service.getAll.mockReturnValue(of([updated, accounts[1]]));
      const returned = TestBed.createComponent(MainTreeComponent);
      returned.detectChanges();
      await returned.whenStable();
      returned.detectChanges();
      expect(returned.componentInstance.selectedAccount()).toBe(updated);
      expect(returned.componentInstance.editor()!.form.controls.firstName.value).toBe('Updated');
      const selected = returned.nativeElement.querySelector('.account-choice.selected') as HTMLButtonElement;
      expect(selected.textContent).toContain('Updated');
      expect(selected.getAttribute('aria-current')).toBe('true');
      const node = returned.debugElement.queryAll(By.directive(IgxTreeNodeComponent))
        .map((item) => item.componentInstance as IgxTreeNodeComponent<Account | undefined>)
        .find((item) => item.data?.id === updated.id);
      expect(node?.active).toBe(true);
    },
  );

  it('clears a remembered selection if the account was removed', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('import-accounts');
    fixture.destroy();
    service.getAll.mockReturnValue(of([accounts[1]]));
    const returned = TestBed.createComponent(MainTreeComponent);
    expect(returned.componentInstance.selectedAccount()).toBeNull();
  });

  it('retains the selection after a failed reload until accounts can be loaded', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('tasks');
    fixture.destroy();
    service.getAll.mockReturnValueOnce(throwError(() => new Error('failed')));
    const failed = TestBed.createComponent(MainTreeComponent);
    expect(failed.componentInstance.selectedAccount()).toBeNull();
    failed.destroy();
    const returned = TestBed.createComponent(MainTreeComponent);
    expect(returned.componentInstance.selectedAccount()?.id).toBe('1');
  });

  it('does not remember a selection when navigation is blocked', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.componentInstance.openWorkflow('tasks');
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(TreeSelectionService).take()).toBeNull();
  });

  it('clears remembered selection on logout or a change of signed-in account', () => {
    const selection = TestBed.inject(TreeSelectionService);
    selection.remember('1');
    service.account.next(null);
    service.account.next(accounts[1]);
    expect(selection.take()).toBeNull();
    selection.remember('1');
    service.account.next({ ...accounts[1] });
    expect(selection.take()).toBe('1');
    selection.remember('1');
    service.account.next(accounts[0]);
    expect(selection.take()).toBeNull();
  });

  it('navigates to administration workflows and protects unsaved account changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const actions = Array.from(fixture.nativeElement.querySelectorAll('.admin-actions button')) as HTMLButtonElement[];
    const paths = ['tasks', 'time-slots', 'create-account', 'import-accounts', 'import-time-slots'];
    expect(actions).toHaveLength(paths.length);
    actions.forEach((action, index) => {
      expect(action.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      action.click();
      expect(navigate).toHaveBeenLastCalledWith(['/accounts/tree', paths[index]]);
    });
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    fixture.componentInstance.editor()!.form.markAsDirty();
    navigate.mockClear();
    actions[0].click();
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toContain('Save or discard');
  });

  it('groups accounts by role and renders the selected account', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.groups().map((group) => group.role)).toEqual(['Admin', 'User']);
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    expect(buttons.map((button) => button.textContent?.trim())).toContain('ada@example.com (Ada Smith)');
    buttons.find((button) => button.textContent?.includes('Ada'))?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.editor() instanceof IgniteAccountEditComponent).toBe(true);
    expect(fixture.nativeElement.querySelector('app-ignite-account-edit') !== null).toBe(true);
    expect(fixture.nativeElement.querySelector('app-ignite-first-last input').value).toBe('Ada');
    expect(fixture.nativeElement.querySelector('app-ignite-email-and-dob input[type="date"]').value).toBe('1990-02-12');
  });

  it('switches accounts after a complete pointer click without marking the editor dirty', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    for (const name of ['Sam', 'Ada', 'Sam']) {
      const button = buttons.find((item) => item.textContent?.includes(name))!;
      button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      button.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
      button.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(fixture.componentInstance.editor()!.form.dirty).toBe(false);
      expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe(name);
      expect(fixture.componentInstance.error()).toBe('');
    }
  });

  it('discards edits before switching accounts and blocks switching during save', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    editor.discardChanges();
    expect(editor.form.controls.firstName.value).toBe('Ada');
    component.selectAccount(accounts[1]);
    fixture.detectChanges();
    expect(editor.form.controls.firstName.value).toBe('Sam');
    editor.form.controls.firstName.setValue('Samuel');
    editor.form.markAsDirty();
    const response = new Subject<Account>();
    service.update.mockReturnValue(response);
    editor.save();
    expect(editor.saving()).toBe(true);
    expect(editor.form.disabled).toBe(true);
    component.selectAccount(accounts[0]);
    expect(component.selectedAccount()?.id).toBe('2');
    response.next({ ...accounts[1], firstName: 'Samuel' });
    expect(editor.saving()).toBe(false);
    expect(component.accounts().find((account) => account.id === '2')?.firstName).toBe('Samuel');
  });

  it('uses available account information when a name or email is missing', () => {
    const component = TestBed.createComponent(MainTreeComponent).componentInstance;
    expect(component.accountLabel({ ...accounts[0], firstName: '', lastName: '' })).toBe('ada@example.com');
    expect(component.accountLabel({ ...accounts[0], email: '' })).toBe('Ada Smith');
    expect(component.accountLabel({ ...accounts[0], email: '', firstName: '', lastName: '' })).toBe('Unnamed account');
  });

  it('updates the editor when an account tree node becomes active', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    const ada = buttons.find((button) => button.textContent?.includes('Ada'))!;
    const sam = buttons.find((button) => button.textContent?.includes('Sam'))!;
    ada.click();
    fixture.detectChanges();
    const samHeader = sam.closest('igx-tree-node')!.querySelector('.igx-tree-node__content') as HTMLElement;
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Sam');
  });

  it('keeps the active account and editor synchronized while scrolling', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    const ada = buttons.find((button) => button.textContent?.includes('Ada'))!;
    ada.click();
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.tree-panel') as HTMLElement;
    panel.scrollTop = 100;
    panel.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Ada');
    expect(ada.classList.contains('selected')).toBe(true);
  });

  it('updates the editor when keyboard navigation activates another account', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    const sam = buttons.find((button) => button.textContent?.includes('Sam'))!;
    const samHeader = sam.closest('igx-tree-node')!.querySelector('.igx-tree-node__content') as HTMLElement;
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    samHeader.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(fixture.componentInstance.editor()!.form.controls.firstName.value).toBe('Ada');
  });

  it('restores the active account if an unsaved edit or save blocks tree activation', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.account-choice')) as HTMLButtonElement[];
    const ada = buttons.find((button) => button.textContent?.includes('Ada'))!;
    const sam = buttons.find((button) => button.textContent?.includes('Sam'))!;
    ada.click();
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    const samHeader = sam.closest('igx-tree-node')!.querySelector('.igx-tree-node__content') as HTMLElement;
    const adaNode = fixture.debugElement.queryAll(By.directive(IgxTreeNodeComponent)).find((item) => item.componentInstance.data?.id === '1')!.componentInstance as IgxTreeNodeComponent<Account>;
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(editor.form.controls.firstName.value).toBe('Changed');
    expect(adaNode.active).toBe(true);
    expect(fixture.componentInstance.error()).toContain('Save or discard');
    const response = new Subject<Account>();
    service.update.mockReturnValue(response);
    editor.save();
    samHeader.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('1');
    expect(adaNode.active).toBe(true);
    response.next({ ...accounts[0], firstName: 'Changed' });
  });

  it('keeps labels inside populated and empty fields when focused', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount({ ...accounts[0], dob: '' });
    fixture.detectChanges();
    for (const selector of ['app-ignite-first-last input', 'app-ignite-title-phone input[type="tel"]', 'app-ignite-password input']) {
      const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
      const group = input.closest('igx-input-group')!;
      const label = input.labels?.[0];
      expect(label).toBeTruthy();
      expect(group.contains(label ?? null)).toBe(true);
      input.dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
      expect(group.classList.contains('igx-input-group--focused')).toBe(true);
      input.dispatchEvent(new FocusEvent('blur'));
    }
    const date = fixture.nativeElement.querySelector('app-ignite-email-and-dob input[type="date"]') as HTMLInputElement;
    expect(date.labels?.[0]?.textContent?.trim()).toBe('DOB');
  });

  it('associates Ignite UI labels with phone, role and date controls', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const labels = fixture.debugElement.queryAll(By.directive(IgxLabelDirective));
    const phone = fixture.nativeElement.querySelector('app-ignite-title-phone input[type="tel"]') as HTMLInputElement;
    expect(phone.labels?.[0]?.textContent?.trim()).toBe('Phone number');
    expect(labels.some((item) => item.nativeElement === phone.labels?.[0])).toBe(true);
    expect(fixture.nativeElement.querySelector('igx-select label')?.textContent?.trim()).toBe('Role');
  });

  it('displays the account role and updates it when a different role is selected', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const select = fixture.debugElement.query(By.directive(IgxSelectComponent)).componentInstance as IgxSelectComponent;
    const input = fixture.nativeElement.querySelector('igx-select input[role="combobox"]') as HTMLInputElement;
    expect(input.value).toBe(Role.User);
    const admin = select.items.find((item) => item.value === Role.Admin);
    expect(admin).toBeTruthy();
    select.selectItem(admin!);
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    expect(fixture.componentInstance.editor()!.form.controls.role.value).toBe(Role.Admin);
    expect(fixture.componentInstance.editor()!.form.dirty).toBe(true);
  });

  it('keeps the role label associated with the selector when focused', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const label = fixture.nativeElement.querySelector('.role-select label[igxLabel]') as HTMLLabelElement;
    const input = fixture.nativeElement.querySelector('.role-select input[role="combobox"]') as HTMLInputElement;
    expect(label.closest('igx-input-group')).toBe(input.closest('igx-input-group'));
    expect(input.getAttribute('aria-labelledby')).toBe(label.id);
    input.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(input.getAttribute('aria-labelledby')).toBe(label.id);
  });

  it('updates the displayed role when switching accounts and discarding a role change', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const tree = fixture.componentInstance;
    tree.selectAccount(accounts[0]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('igx-select input[role="combobox"]') as HTMLInputElement;
    expect(input.value).toBe(Role.User);
    tree.selectAccount(accounts[1]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    const select = fixture.debugElement.query(By.directive(IgxSelectComponent)).componentInstance as IgxSelectComponent;
    select.selectItem(select.items.find((item) => item.value === Role.User)!);
    fixture.detectChanges();
    expect(input.value).toBe(Role.User);
    tree.editor()!.discardChanges();
    fixture.detectChanges();
    expect(input.value).toBe(Role.Admin);
    expect(tree.editor()!.form.dirty).toBe(false);
  });

  it('protects unsaved changes and saves using the existing date format', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    editor.form.controls.firstName.setValue('Changed');
    editor.form.markAsDirty();
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('1');
    expect(component.error()).toContain('Save or discard');
    service.update.mockReturnValue(of({ ...accounts[0], firstName: 'Changed' }));
    editor.save();
    expect(service.update).toHaveBeenCalledWith('1', expect.objectContaining({ firstName: 'Changed', dob: '12-02-1990' }));
    expect(service.update.mock.calls[0][1]).not.toHaveProperty('password');
    expect(component.accounts().find((account) => account.id === '1')?.firstName).toBe('Changed');
    expect(editor.form.dirty).toBe(false);
    component.selectAccount(accounts[1]);
    expect(component.selectedAccount()?.id).toBe('2');
  });

  it('rejects invalid input and preserves edits when saving fails', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    const component = fixture.componentInstance;
    component.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = component.editor()!;
    editor.form.controls.email.setValue('invalid');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.email.setValue('valid@example.com');
    editor.form.markAsDirty();
    service.update.mockReturnValue(throwError(() => new Error('failed')));
    editor.save();
    expect(editor.error()).toContain('Unable to save');
    expect(editor.form.controls.email.value).toBe('valid@example.com');
    expect(editor.form.dirty).toBe(true);
  });

  it('validates and saves optional password changes', () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[0]);
    fixture.detectChanges();
    const editor = fixture.componentInstance.editor()!;
    editor.form.controls.password.setValue('short');
    editor.form.controls.confirmPassword.setValue('short');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.password.setValue('longenough');
    editor.save();
    expect(service.update).not.toHaveBeenCalled();
    editor.form.controls.confirmPassword.setValue('longenough');
    editor.save();
    expect(service.update).toHaveBeenCalledWith('1', expect.objectContaining({ password: 'longenough', confirmPassword: 'longenough' }));
    expect(editor.form.controls.password.value).toBe('');
  });

  it('identifies password fields as new passwords and protects intentional edits', async () => {
    const fixture = TestBed.createComponent(MainTreeComponent);
    fixture.componentInstance.selectAccount(accounts[1]);
    fixture.detectChanges();
    await fixture.whenStable();
    const inputs = Array.from(fixture.nativeElement.querySelectorAll('app-ignite-password input[type="password"]')) as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(inputs.every((input) => input.autocomplete === 'new-password')).toBe(true);
    expect(fixture.componentInstance.editor()!.form.pristine).toBe(true);
    inputs[0].value = 'new-password';
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.editor()!.form.dirty).toBe(true);
    fixture.componentInstance.selectAccount(accounts[0]);
    expect(fixture.componentInstance.selectedAccount()?.id).toBe('2');
    expect(fixture.componentInstance.error()).toContain('Save or discard');
  });
});
