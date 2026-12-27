import type { Workbook } from 'exceljs';

type ExcelModule = { Workbook: typeof Workbook } | { default: { Workbook: typeof Workbook } };

export function workbookConstructor(module: ExcelModule): typeof Workbook {
  return 'default' in module ? module.default.Workbook : module.Workbook;
}

export async function createExcelWorkbook(): Promise<Workbook> {
  const excel = await import('exceljs');
  const WorkbookConstructor = workbookConstructor(excel);
  return new WorkbookConstructor();
}
