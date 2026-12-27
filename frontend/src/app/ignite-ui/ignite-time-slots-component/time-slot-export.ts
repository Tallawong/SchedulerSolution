import { InjectionToken } from '@angular/core';
import { createExcelWorkbook } from '../../core/helpers/excel-workbook';
import { TimeSlotsTasksDTO } from '../../entities/timeslotstasksDTO';

export async function createTimeSlotWorkbook(slots: TimeSlotsTasksDTO[]): Promise<ArrayBuffer> {
  const workbook = await createExcelWorkbook();
  const sheet = workbook.addWorksheet('Time Slots');
  sheet.columns = [
    { header: 'Date', key: 'date', width: 22 },
    { header: 'Tasks', key: 'tasks', width: 60 },
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const slot of slots) sheet.addRow({ date: slot.date, tasks: slot.tasks });
  return workbook.xlsx.writeBuffer();
}

export const TIME_SLOT_WORKBOOK_EXPORTER = new InjectionToken<typeof createTimeSlotWorkbook>(
  'TIME_SLOT_WORKBOOK_EXPORTER',
  { providedIn: 'root', factory: () => createTimeSlotWorkbook },
);
