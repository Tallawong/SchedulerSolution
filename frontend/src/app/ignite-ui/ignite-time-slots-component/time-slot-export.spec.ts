import { Workbook } from 'exceljs';
import { createTimeSlotWorkbook } from './time-slot-export';

describe('time slot workbook', () => {
  it('exports every saved row, including repeated tasks, as text in a readable report', async () => {
    const slots = Array.from({ length: 1500 }, (_, index) => ({
      date: `17-09-2026 ${String(index % 24).padStart(2, '0')}:35`,
      tasks: index === 0 ? '=Example Reader Reader' : `Reader Reader Task${index}`,
      highlighted: false,
      isDeleting: false,
    }));
    const workbook = new Workbook();
    await workbook.xlsx.load(await createTimeSlotWorkbook(slots));
    const sheet = workbook.getWorksheet('Time Slots')!;
    expect(sheet.rowCount).toBe(1501);
    expect(sheet.columnCount).toBe(2);
    expect(sheet.getRow(1).values).toEqual([undefined, 'Date', 'Tasks']);
    expect(sheet.getCell('A2').value).toBe(slots[0].date);
    expect(sheet.getCell('B2').value).toBe('=Example Reader Reader');
    expect(sheet.getCell('B1501').value).toBe(slots[1499].tasks);
  });
});
