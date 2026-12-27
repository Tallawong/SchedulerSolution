import { Workbook } from 'exceljs';
import { workbookConstructor } from './excel-workbook';

describe('ExcelJS module interop', () => {
  it('supports named and default-wrapped workbook exports', () => {
    expect(workbookConstructor({ Workbook })).toBe(Workbook);
    expect(workbookConstructor({ default: { Workbook } })).toBe(Workbook);
  });
});
