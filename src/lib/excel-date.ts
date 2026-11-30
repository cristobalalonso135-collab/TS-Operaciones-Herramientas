/**
 * Celda de fecha real de Excel (número de serie con formato dd/mm/yyyy) para una fecha 'YYYY-MM-DD'.
 * Se usa en las cabeceras de los diarios exportados: como texto ("01/12/2026") Power BI puede
 * leerlo con formato americano y confundir día y mes.
 */
export interface ExcelDateCell {
  t: 'n';
  v: number;
  z: string;
}

const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

export function excelDateCell(isoDate: string): ExcelDateCell {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  return {
    t: 'n',
    v: Math.round((Date.UTC(year, month - 1, day) - EXCEL_EPOCH_UTC) / 86400000),
    z: 'dd/mm/yyyy',
  };
}

export function isExcelDateCell(value: unknown): value is ExcelDateCell {
  return Boolean(value)
    && typeof value === 'object'
    && !(value instanceof Date)
    && typeof (value as ExcelDateCell).v === 'number';
}
