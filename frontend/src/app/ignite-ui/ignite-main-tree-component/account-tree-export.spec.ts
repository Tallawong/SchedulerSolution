import { Workbook } from 'exceljs';
import { Account, Role } from '../../entities';
import { accountExportRows, createAccountWorkbook } from './account-tree-export';

const account = (id: string, firstName: string, parentAccountId?: string): Account =>
  Object.assign(new Account(), {
    id,
    title: 'Mx',
    firstName,
    lastName: 'Example',
    email: `${id}@example.com`,
    phoneNumber: '0123456789',
    dob: '01-01-2000',
    role: Role.User,
    parentAccountId,
  });
const label = (item: Account) => `${item.email} (${item.firstName})`;

describe('account tree export', () => {
  it('preserves API order while placing required parents before filtered account references', () => {
    const accounts = [
      account('z-root', 'Z Root'),
      account('child', 'Child', 'root'),
      account('root', 'Root'),
      account('grand', 'Grand', 'child'),
      account('a-root', 'A Root'),
    ];
    const rows = accountExportRows(accounts, 'grand', label);
    expect(rows.map(row => row.firstName)).toEqual(['Root', 'Child', 'Grand']);
    expect(rows.map(row => row.parentRow)).toEqual(['', 2, 3]);
    const allRows = accountExportRows(accounts, '', label);
    expect(allRows.slice(0, 3).map(row => row.firstName)).toEqual(['Z Root', 'Root', 'Child']);
    expect(allRows.at(-1)?.firstName).toBe('A Root');
    expect(rows[0]).toMatchObject({
      title: 'Mx',
      lastName: 'Example',
      email: 'root@example.com',
      password: '',
      tasks: '',
      group: '',
      spouseRow: '',
    });
    expect(accountExportRows(accounts, 'no match', label)).toEqual([]);
  });

  it('writes only an earlier spouse row and includes the spouse when filtering', () => {
    const accounts = [
      { ...account('ada', 'Ada'), spouseAccountId: 'sam' },
      { ...account('sam', 'Sam'), spouseAccountId: 'ada' },
      account('single', 'Single'),
    ];
    const rows = accountExportRows(accounts, 'ada', label);
    expect(rows).toHaveLength(2);
    expect(rows[0].firstName).toBe('Ada');
    expect(rows[0].spouseRow).toBe('');
    expect(rows[1].firstName).toBe('Sam');
    expect(rows[1].spouseRow).toBe(2);
    expect(rows.find(row => row.firstName === 'Single')).toBeUndefined();
  });

  it('excludes administrators and their periods, including linked parents and spouses', async () => {
    const adminParent = account('admin-parent', 'Admin Parent');
    adminParent.role = Role.Admin;
    adminParent.unavailabilityPeriods = [
      { id: 1, accountId: adminParent.id, start: '2026-10-01T08:00', end: '2026-10-01T09:00' },
    ];
    const adminSpouse = account('admin-spouse', 'Admin Spouse');
    adminSpouse.role = Role.Admin;
    const child = account('child', 'Child', adminParent.id);
    child.unavailabilityPeriods = [
      { id: 2, accountId: child.id, start: '2026-10-02T08:00', end: '2026-10-02T09:00' },
    ];
    const partner = account('partner', 'Partner');
    partner.spouseAccountId = adminSpouse.id;
    adminSpouse.spouseAccountId = partner.id;
    const grandchild = account('grandchild', 'Grandchild', child.id);
    const accounts = [adminParent, adminSpouse, child, partner, grandchild];
    const rows = accountExportRows(accounts, '', label);
    expect(rows.map(row => row.accountId)).toEqual(['child', 'partner', 'grandchild']);
    expect(rows.map(row => row.parentRow)).toEqual(['', '', 2]);
    expect(rows.map(row => row.spouseRow)).toEqual(['', '', '']);
    expect(accountExportRows(accounts, 'admin-parent', label)).toEqual([]);
    expect(accountExportRows(accounts, 'child', label).map(row => row.accountId)).toEqual([
      'child',
      'grandchild',
    ]);
    expect(accountExportRows(accounts, 'partner', label).map(row => row.accountId)).toEqual([
      'partner',
    ]);
    const workbook = new Workbook();
    await workbook.xlsx.load(await createAccountWorkbook(rows));
    expect(workbook.getWorksheet('Users')!.rowCount).toBe(4);
    const periods = workbook.getWorksheet('Unavailability')!;
    expect(periods.rowCount).toBe(2);
    expect(periods.getRow(2).values).toEqual([undefined, 2, '2026-10-02T08:00', '2026-10-02T09:00']);
  });

  it('writes all tasks into one import-style row and resolves parent references from row 2', () => {
    const parent = account('parent', 'Parent');
    parent.userFunctions = [
      {
        userFunction: 'Reader',
        preferredTime: '08:30',
        group: '',
        isGroup: false,
      } as Account['userFunctions'][number],
      {
        userFunction: 'Cleaner',
        preferredTime: '00:00',
        group: 'A',
        isGroup: true,
      } as Account['userFunctions'][number],
    ];
    const child = account('child', 'Child', 'parent');
    const rows = accountExportRows([parent, child], '', label);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      firstName: 'Parent',
      tasks: 'Reader 8:30 Cleaner',
      group: 'A',
      parentRow: '',
    });
    expect(rows[1]).toMatchObject({ firstName: 'Child', tasks: '', group: '', parentRow: 2 });
  });

  it('references the corresponding Users worksheet row for each unavailability period', async () => {
    const first = account('first', 'First');
    const ada = account('ada', 'Ada');
    ada.unavailabilityPeriods = [
      { id: 2, accountId: 'ada', start: '2026-10-03T09:00', end: '2026-10-03T11:00' },
      { id: 1, accountId: 'ada', start: '2026-10-01T08:00', end: '2026-10-01T10:00' },
    ];
    const rows = accountExportRows([first, ada], '', label);
    const workbook = new Workbook();
    await workbook.xlsx.load(await createAccountWorkbook(rows));
    const sheet = workbook.getWorksheet('Unavailability')!;
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(1).values).toEqual([undefined, 'User Row', 'Start', 'End']);
    expect(sheet.getRow(2).values).toEqual([undefined, 3, '2026-10-01T08:00', '2026-10-01T10:00']);
    expect(sheet.getRow(3).values).toEqual([undefined, 3, '2026-10-03T09:00', '2026-10-03T11:00']);
    expect(workbook.getWorksheet('Users')!.getCell('B3').value).toBe('Ada');
  });

  it('fails rather than silently exporting empty unavailability when API data is missing', () => {
    const missingPeriods = account('missing-periods', 'Missing');
    delete (missingPeriods as Partial<Account>).unavailabilityPeriods;
    expect(() => accountExportRows([missingPeriods], '', label)).toThrow(
      'missing unavailability data',
    );
  });

  it('rejects invalid dates and circular parent relationships instead of exporting broken references', () => {
    const invalidDob = account('bad-dob', 'Invalid');
    invalidDob.dob = '31-02-2000';
    expect(() => accountExportRows([invalidDob], '', label)).toThrow('invalid date of birth');
    expect(() =>
      accountExportRows([account('a', 'A', 'b'), account('b', 'B', 'a')], '', label),
    ).toThrow('circular parent relationship');
  });

  it('creates the Users worksheet with bold frozen headers using columns A–K', async () => {
    const accounts = Array.from({ length: 1500 }, (_, i) =>
      account(`${i}`, i === 0 ? '=1+1' : `Person ${i}`),
    );
    accounts[0].spouseAccountId = '1';
    accounts[1].spouseAccountId = '0';
    const rows = accountExportRows(accounts, '', label);
    const workbook = new Workbook();
    await workbook.xlsx.load(await createAccountWorkbook(rows));
    const sheet = workbook.getWorksheet('Users')!;
    expect(sheet.rowCount).toBe(1501);
    expect(sheet.columnCount).toBe(11);
    expect(sheet.getRow(1).values).toEqual([undefined, 'Title', 'First Name', 'Last Name', 'Email', 'Phone Number', 'Date of Birth', 'Password', 'Tasks', 'Team Group', 'Parent Row', 'Spouse Row']);
    expect(sheet.getRow(1).font.bold).toBe(true);
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.getCell('A2').value).toBe('Mx');
    expect(sheet.getCell('B2').value).toBe('=1+1');
    expect(sheet.getCell('D2').value).toBe('0@example.com');
    expect(sheet.getCell('E2').value).toBe('0123456789');
    expect(sheet.getCell('F2').value).toEqual(new Date(2000, 0, 1));
    expect(sheet.getCell('G2').value).toBe('');
    expect(sheet.getCell('J2').value).toBe('');
    expect(sheet.getCell('K2').value).toBe('');
    expect(sheet.getCell('K3').value).toBe(2);
    expect(sheet.getCell('B1501').value).toBe(rows[1499].firstName);
    expect(workbook.worksheets.map(worksheet => worksheet.name)).toEqual([
      'Users',
      'Unavailability',
    ]);
  });
});
