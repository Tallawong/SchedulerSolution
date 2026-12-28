import { InjectionToken } from '@angular/core';
import { createExcelWorkbook } from '../../core/helpers/excel-workbook';
import { Account, Role } from '../../entities';
import { Task } from '../../entities/task';
import { UnavailabilityPeriod } from '../../entities/unavailability-period';

export interface AccountExportRow {
  accountId: string;
  title: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  dob: Date;
  password: '';
  tasks: string;
  group: string;
  parentRow: number | '';
  spouseRow: number | '';
  unavailabilityPeriods: UnavailabilityPeriod[];
}

function parseDateOfBirth(value: string, accountId: string): Date {
  const match = /^(?:(\d{2})-(\d{2})-(\d{4})|(\d{4})-(\d{2})-(\d{2}))$/.exec(value);
  if (!match) throw new Error(`Account ${accountId} has an invalid date of birth.`);
  const day = Number(match[1] ?? match[6]);
  const month = Number(match[2] ?? match[5]);
  const year = Number(match[3] ?? match[4]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
    throw new Error(`Account ${accountId} has an invalid date of birth.`);
  return date;
}

function taskValues(tasks: Task[], accountId: string): { tasks: string; group: string } {
  const groups = [...new Set(tasks.filter(task => task.isGroup).map(task => task.group).filter(Boolean))];
  if (groups.length > 1)
    throw new Error(`Account ${accountId} has tasks from multiple team groups and cannot fit in one import row.`);
  return {
    tasks: tasks.map(task => {
      const storedTime = task.preferredTime?.trim();
      const preferredTime = storedTime && storedTime !== '00:00' ? storedTime.replace(/^0(?=\d:)/, '') : '';
      return `${task.userFunction}${preferredTime ? ` ${preferredTime}` : ''}`;
    }).join(' '),
    group: groups[0] || '',
  };
}

export function accountExportRows(
  accounts: Account[],
  term: string,
  accountLabel: (account: Account) => string,
): AccountExportRow[] {
  const byId = new Map(accounts.map(account => [account.id, account]));
  const included = new Set<string>();
  const pending = accounts.filter(account => account.role !== Role.Admin && accountLabel(account).toLocaleLowerCase().includes(term));
  while (pending.length) {
    const account = pending.pop()!;
    if (included.has(account.id)) continue;
    included.add(account.id);
    const parent = account.parentAccountId ? byId.get(account.parentAccountId) : undefined;
    const spouse = account.spouseAccountId ? byId.get(account.spouseAccountId) : undefined;
    if (parent && parent.role !== Role.Admin) pending.push(parent);
    if (spouse && spouse.role !== Role.Admin) pending.push(spouse);
  }

  const ordered: Account[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (account: Account): void => {
    if (visited.has(account.id)) return;
    if (visiting.has(account.id)) throw new Error('Cannot export accounts with a circular parent relationship.');
    visiting.add(account.id);
    if (account.parentAccountId) {
      const parent = byId.get(account.parentAccountId);
      if (!parent) throw new Error(`Account ${account.id} references a missing parent.`);
      if (parent.role !== Role.Admin) visit(parent);
    }
    visiting.delete(account.id);
    visited.add(account.id);
    ordered.push(account);
  };
  accounts.filter(account => included.has(account.id)).forEach(visit);

  const firstRowById = new Map(ordered.map((account, index) => [account.id, index + 2]));
  const rows: AccountExportRow[] = [];
  for (const account of ordered) {
    const parentRow = account.parentAccountId ? firstRowById.get(account.parentAccountId) : undefined;
    const spouseRow = account.spouseAccountId ? firstRowById.get(account.spouseAccountId) : undefined;
    if (account.parentAccountId && parentRow === undefined && byId.get(account.parentAccountId)?.role !== Role.Admin)
      throw new Error(`Account ${account.id} references a parent that is not included in the export.`);
    if (account.spouseAccountId && spouseRow === undefined && byId.get(account.spouseAccountId)?.role !== Role.Admin)
      throw new Error(`Account ${account.id} references a spouse that is not included in the export.`);
    const dateOfBirth = parseDateOfBirth(account.dob, account.id);
    const task = taskValues(account.userFunctions ?? [], account.id);
    if (!Array.isArray(account.unavailabilityPeriods))
      throw new Error(`Account ${account.id} is missing unavailability data.`);
    const accountRow = firstRowById.get(account.id);
    if (accountRow === undefined) throw new Error(`Account ${account.id} has no export row.`);
    rows.push({
      accountId: account.id,
      title: account.title || '',
      firstName: account.firstName || '',
      lastName: account.lastName || '',
      email: account.email || '',
      phoneNumber: account.phoneNumber || '',
      dob: dateOfBirth,
      password: '',
      ...task,
      parentRow: parentRow ?? '',
      spouseRow: spouseRow !== undefined && spouseRow < accountRow ? spouseRow : '',
      unavailabilityPeriods: [...account.unavailabilityPeriods]
        .sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id),
    });
  }
  return rows;
}

export async function createAccountWorkbook(rows: AccountExportRow[]): Promise<ArrayBuffer> {
  const workbook = await createExcelWorkbook();
  const sheet = workbook.addWorksheet('Users');
  sheet.columns = [
    { header: 'Title', key: 'title', width: 12 },
    { header: 'First Name', key: 'firstName', width: 20 },
    { header: 'Last Name', key: 'lastName', width: 24 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Phone Number', key: 'phoneNumber', width: 16, style: { numFmt: '@' } },
    { header: 'Date of Birth', key: 'dob', width: 16, style: { numFmt: 'mm-dd-yy' } },
    { header: 'Password', key: 'password', width: 16, style: { numFmt: '@' } },
    { header: 'Tasks', key: 'tasks', width: 40 },
    { header: 'Team Group', key: 'group', width: 16, style: { numFmt: '@' } },
    { header: 'Parent Row', key: 'parentRow', width: 14 },
    { header: 'Spouse Row', key: 'spouseRow', width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const row of rows) sheet.addRow([
    row.title, row.firstName, row.lastName, row.email, row.phoneNumber,
    row.dob, row.password, row.tasks, row.group, row.parentRow, row.spouseRow,
  ]);

  const unavailability = workbook.addWorksheet('Unavailability');
  unavailability.columns = [
    { header: 'User Row', key: 'userRow', width: 14 },
    { header: 'Start', key: 'start', width: 22 },
    { header: 'End', key: 'end', width: 22 },
  ];
  unavailability.getRow(1).font = { bold: true };
  unavailability.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((row, index) => {
    for (const period of row.unavailabilityPeriods) {
      unavailability.addRow({
        userRow: index + 2,
        start: period.start,
        end: period.end,
      });
    }
  });
  return workbook.xlsx.writeBuffer();
}

export const ACCOUNT_WORKBOOK_EXPORTER = new InjectionToken<typeof createAccountWorkbook>(
  'ACCOUNT_WORKBOOK_EXPORTER',
  { providedIn: 'root', factory: () => createAccountWorkbook },
);
