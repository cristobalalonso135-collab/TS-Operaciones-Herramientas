'use client';

import { useEffect, useMemo, useState } from 'react';
import FileUpload from '@/components/FileUpload';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Search,
  XCircle,
} from 'lucide-react';

interface WorkbookUpload {
  fileName: string;
  sheets: Record<string, any[][]>;
}

interface PlanMonthLine {
  key: string;
  line: string;
  verticalId: string;
  medio: string;
  zona: string;
  country: string;
  monthStart: string;
  facturacion: number;
  margen: number;
  cogs: number;
  cogsRate: number | null;
}

interface DailyMonthLine {
  key: string;
  line: string;
  facturacion: number;
  cogs: number;
  daysWithFact: number;
  daysWithCogs: number;
  daysFactWithoutCogs: number;
  daysCogsWithoutFact: number;
}

interface FactMismatch {
  key: string;
  line: string;
  monthStart: string;
  monthLabel: string;
  budget: number;
  diario: number;
  diff: number;
  instruction: string;
  status: 'ok' | 'mismatch' | 'solo-budget' | 'solo-diario';
  fixable: boolean;
}

interface FactCorrectionSummary {
  rows: any[][];
  sheetName: string;
  appliedCount: number;
  skipped: string[];
}

interface CogsMonthMismatch {
  key: string;
  line: string;
  monthStart: string;
  monthLabel: string;
  budget: number;
  diario: number;
  diff: number;
  instruction: string;
  status: 'ok' | 'mismatch' | 'solo-budget' | 'solo-diario';
  fixable: boolean;
}

interface CogsDayIssue {
  key: string;
  line: string;
  date: string;
  type: 'Facturación sin COGS' | 'COGS sin facturación' | 'COGS ≠ % budget' | 'Facturación 0 con COGS' | 'COGS negativo en negativos';
  negativosLine?: boolean;
  facturacion: number | null;
  cogs: number | null;
  expected?: number | null;
  diff?: number | null;
  cogsRate?: number | null;
  cellFact?: string;
  cellCogs?: string;
  fixable: boolean;
  instruction: string;
}

interface CogsCorrectionSummary {
  rows: any[][];
  sheetName: string;
  changeCount: number;
  skippedLines: string[];
}

interface BudgetFileValidatorToolProps {
  onBack: () => void;
  hideBack?: boolean;
}

type ValidatorStep = 0 | 1 | 2 | 3;
type SortDirection = 'asc' | 'desc';
type FactSortKey = 'line' | 'month' | 'budget' | 'diario' | 'diff';

const CENTIMO = 0.01;

const MONTHS_ES = [
  ['abril', 4],
  ['mayo', 5],
  ['junio', 6],
  ['julio', 7],
  ['agosto', 8],
  ['septiembre', 9],
  ['setiembre', 9],
  ['octubre', 10],
  ['noviembre', 11],
  ['diciembre', 12],
  ['enero', 1],
  ['febrero', 2],
  ['marzo', 3],
] as const;

const VERTICAL_ID_BY_NAME: Record<string, string> = {
  'futbol emotion': '1',
  'football emotion': '1',
  'basketball emotion': '2',
  'the pitch': '6',
  'running emotion': '7',
  'ekinsports.com': '7',
  'rcd mallorca': '101',
  'sd huesca': '102',
  'nastic de tarragona': '103',
  'real zaragoza': '104',
  'real federacion andaluza de futbol': '105',
  'real club deportivo a coruna': '106',
  'kings league espana': '1001',
  'kings league italia': '1002',
  'kings league francia': '1003',
  'kings league alemania': '1004',
};

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeHeader(value: unknown): string {
  return normalizeText(value).replace(/\s+/g, ' ');
}

function formatCurrency(value: number): string {
  return `${value.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function formatDateKey(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const day = String(value.getDate()).padStart(2, '0');
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const year = value.getFullYear();
    return `${year}-${month}-${day}`;
  }

  if (typeof value === 'number' && value > 20000) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
    const day = String(date.getUTCDate()).padStart(2, '0');
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const year = date.getUTCFullYear();
    return `${year}-${month}-${day}`;
  }

  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;

  const spanish = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (spanish) return `${spanish[3]}-${spanish[2].padStart(2, '0')}-${spanish[1].padStart(2, '0')}`;

  return null;
}

function displayDate(dateKey?: string): string {
  if (!dateKey) return '';
  const [year, month, day] = dateKey.split('-');
  return `${day}/${month}/${year}`;
}

function displayMonth(dateKey?: string): string {
  if (!dateKey) return '';
  const [year, month] = dateKey.split('-');
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function numericValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/€/g, '').replace(/\s/g, '').trim();
  if (!cleaned) return null;
  const normalized = cleaned.includes(',') && cleaned.includes('.')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned.replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function excelColumnName(index: number): string {
  let current = index + 1;
  let name = '';
  while (current > 0) {
    const remainder = (current - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    current = Math.floor((current - 1) / 26);
  }
  return name;
}

function parseExcelCell(ref: string): { col: number; row: number } | null {
  const match = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!match) return null;
  let col = 0;
  for (const char of match[1].toUpperCase()) {
    col = col * 26 + (char.charCodeAt(0) - 64);
  }
  return { col: col - 1, row: Number(match[2]) - 1 };
}

function dayIssueFixMeta(issue: Omit<CogsDayIssue, 'fixable' | 'instruction'>): Pick<CogsDayIssue, 'fixable' | 'instruction'> {
  if (issue.type === 'COGS negativo en negativos') {
    return {
      fixable: false,
      instruction: 'El negativo ha restado COGS en vez de margen (lógica antigua): regenera el diario con la app y vuelve a exportar',
    };
  }
  if (issue.type === 'Facturación sin COGS' && issue.negativosLine) {
    return {
      fixable: false,
      instruction: 'Línea con negativos: su COGS no sigue el % del budget, rellénalo desde el diario generado por la app',
    };
  }
  if (issue.type === 'Facturación sin COGS') {
    const fixable = !!issue.cellCogs && issue.expected !== null && issue.expected !== undefined;
    return {
      fixable,
      instruction: fixable
        ? 'Si lo marcas, relleno COGS = facturación × % del budget'
        : 'Sin celda COGS alineada o sin % en el budget: no autoajusto',
    };
  }
  if (issue.type === 'COGS sin facturación') {
    const fixable = !!issue.cellCogs;
    return {
      fixable,
      instruction: fixable
        ? 'Si lo marcas, vacío la celda COGS (no hay facturación ese día)'
        : 'No localizo la celda COGS',
    };
  }
  if (issue.type === 'Facturación 0 con COGS') {
    const fixable = !!issue.cellCogs;
    return {
      fixable,
      instruction: fixable ? 'Si lo marcas, pongo COGS = 0' : 'No localizo la celda COGS',
    };
  }
  const fixable = !!issue.cellCogs && issue.expected !== null && issue.expected !== undefined;
  return {
    fixable,
    instruction: fixable
      ? 'Si lo marcas, pongo COGS = esperado (facturación × %)'
      : 'Sin esperado o sin celda COGS: no autoajusto',
  };
}

function pushDayIssue(dayIssues: CogsDayIssue[], issue: Omit<CogsDayIssue, 'fixable' | 'instruction'>) {
  dayIssues.push({ ...issue, ...dayIssueFixMeta(issue) });
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function moneyDiffers(a: number, b: number): boolean {
  return roundMoney(a) !== roundMoney(b);
}

function normalizeCountryCode(value: unknown): string {
  const text = normalizeText(value).replace(/\./g, '');
  if (!text) return '';
  if (['es', 'esp', 'espana', 'spain'].includes(text)) return 'ES';
  if (['fr', 'fra', 'francia', 'france'].includes(text)) return 'FR';
  if (['it', 'ita', 'italia', 'italy'].includes(text)) return 'IT';
  if (['pt', 'prt', 'portugal'].includes(text)) return 'PT';
  if (['de', 'deu', 'ale', 'alemania', 'germany'].includes(text)) return 'DE';
  return String(value ?? '').trim().toUpperCase();
}

function normalizeZoneForCompare(value: unknown): string {
  return normalizeText(value)
    .replace(/^zona\s+/, '')
    .replace(/\s+/g, ' ');
}

function normalizeVerticalId(value: unknown): string {
  const raw = String(value ?? '').trim();
  const normalized = normalizeText(raw);
  return VERTICAL_ID_BY_NAME[normalized] || raw;
}

function lineKey(parts: Array<unknown>): string {
  return parts.map((part) => normalizeText(part)).join('|');
}

/**
 * Fútbol Emotion · Equipaciones: son las líneas donde la app aplica negativos. En ellas el
 * negativo resta margen (no COGS), así que el COGS diario no es facturación × % del budget:
 * se congela el de antes de los negativos. Solo el total del mes debe cuadrar con el budget.
 */
function isNegativosKey(key: string): boolean {
  const [verticalId, medio] = key.split('|');
  return verticalId === '1' && medio === 'equipaciones';
}

function monthStartFromLabel(value: unknown, fyStartYear: number): string | null {
  const text = normalizeText(value);
  const found = MONTHS_ES.find(([name]) => text.includes(name));
  if (!found) return null;
  const month = found[1];
  const year = month >= 4 ? fyStartYear : fyStartYear + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

function detectFiscalStartYear(workbook: WorkbookUpload, fallback = 2026): number {
  for (const rows of Object.values(workbook.sheets)) {
    for (const row of rows.slice(0, 12)) {
      for (const cell of row) {
        const text = String(cell ?? '');
        const match = text.match(/(20\d{2})\s*\/\s*(?:20)?\d{2}/);
        if (match) return Number(match[1]);
      }
    }
  }
  return fallback;
}

function findWideHeaderIndex(rows: any[][]): number {
  return rows.findIndex((row) => {
    const normalized = row.map((cell) => normalizeHeader(cell));
    return (
      normalized.includes('id_vertical') &&
      normalized.includes('nombre') &&
      normalized.includes('zona_equipaciones') &&
      normalized.includes('cod_mercado')
    );
  });
}

function findFacturacionSheet(workbook: WorkbookUpload): { name: string; rows: any[][] } | null {
  for (const [name, rows] of Object.entries(workbook.sheets)) {
    if (normalizeText(name).includes('cogs')) continue;
    if (findWideHeaderIndex(rows) >= 0) return { name, rows };
  }
  return null;
}

function findCogsSheet(workbook: WorkbookUpload): { name: string; rows: any[][] } | null {
  for (const [name, rows] of Object.entries(workbook.sheets)) {
    if (normalizeText(name).includes('cogs') && findWideHeaderIndex(rows) >= 0) {
      return { name, rows };
    }
  }
  return null;
}

function findMonthlyPlanSheet(workbook: WorkbookUpload): { name: string; rows: any[][]; headerIndex: number } | null {
  for (const [name, rows] of Object.entries(workbook.sheets)) {
    for (let index = 0; index < Math.min(rows.length, 20); index += 1) {
      const headers = (rows[index] || []).map((cell) => normalizeHeader(cell));
      if (
        headers.some((header) => header.includes('mes')) &&
        headers.some((header) => header.includes('vertical')) &&
        headers.some((header) => header.includes('importe') || header.includes('budget')) &&
        headers.some((header) => header.includes('margen bruto'))
      ) {
        return { name, rows, headerIndex: index };
      }
    }
  }
  return null;
}

function plannedColumn(headers: string[], aliases: string[]): number {
  return headers.findIndex((header) => aliases.some((alias) => header.includes(alias)));
}

function buildPlanLines(workbook: WorkbookUpload): { fyStartYear: number; lines: Map<string, PlanMonthLine> } | null {
  const sheet = findMonthlyPlanSheet(workbook);
  if (!sheet) return null;

  const fyStartYear = detectFiscalStartYear(workbook);
  const headers = sheet.rows[sheet.headerIndex].map(normalizeHeader);
  const colMap = {
    month: plannedColumn(headers, ['# mes', 'mes']),
    vertical: plannedColumn(headers, ['vertical']),
    medio: plannedColumn(headers, ['medio de venta', 'medio']),
    country: plannedColumn(headers, ['pais', 'país']),
    zone: plannedColumn(headers, ['zona']),
    amount: plannedColumn(headers, ['importe', 'budget']),
    margin: plannedColumn(headers, ['margen bruto']),
  };

  if (Object.values(colMap).some((index) => index < 0)) return null;

  const lines = new Map<string, PlanMonthLine>();

  sheet.rows.slice(sheet.headerIndex + 1).forEach((row) => {
    const monthStart = monthStartFromLabel(row[colMap.month], fyStartYear);
    if (!monthStart) return;

    const amount = numericValue(row[colMap.amount]);
    if (amount === null) return;

    const margen = numericValue(row[colMap.margin]) || 0;
    const verticalId = normalizeVerticalId(row[colMap.vertical]);
    const medio = String(row[colMap.medio] ?? '').trim();
    const zona = normalizeZoneForCompare(row[colMap.zone]);
    const country = normalizeCountryCode(row[colMap.country]);
    const key = lineKey([verticalId, medio, zona, country, monthStart]);
    const line = [row[colMap.vertical], medio, row[colMap.zone], country, displayMonth(monthStart)]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
      .join(' · ');

    const existing = lines.get(key);
    const facturacion = (existing?.facturacion || 0) + amount;
    const margenTotal = (existing?.margen || 0) + margen;
    const cogs = roundMoney(facturacion - margenTotal);

    lines.set(key, {
      key,
      line: existing?.line || line,
      verticalId,
      medio,
      zona,
      country,
      monthStart,
      facturacion: roundMoney(facturacion),
      margen: roundMoney(margenTotal),
      cogs,
      cogsRate: facturacion !== 0 ? 1 - margenTotal / facturacion : null,
    });
  });

  return { fyStartYear, lines };
}

function buildDailyMonthTotals(
  workbook: WorkbookUpload,
  fyStartYear: number,
  plan?: Map<string, PlanMonthLine>
): {
  factSheetName: string | null;
  cogsSheetName: string | null;
  months: Map<string, DailyMonthLine>;
  dayIssues: CogsDayIssue[];
} {
  const factSheet = findFacturacionSheet(workbook);
  const cogsSheet = findCogsSheet(workbook);
  const fyStart = `${fyStartYear}-04-01`;
  const fyEnd = `${fyStartYear + 1}-03-31`;
  const months = new Map<string, DailyMonthLine>();
  const dayIssues: CogsDayIssue[] = [];

  const ensureMonth = (key: string, line: string, monthStart: string) => {
    const existing = months.get(key);
    if (existing) return existing;
    const created: DailyMonthLine = {
      key,
      line: `${line} · ${displayMonth(monthStart)}`,
      facturacion: 0,
      cogs: 0,
      daysWithFact: 0,
      daysWithCogs: 0,
      daysFactWithoutCogs: 0,
      daysCogsWithoutFact: 0,
    };
    months.set(key, created);
    return created;
  };

  const factByLineDate = new Map<string, { value: number | null; cell?: string; label: string }>();
  const cogsByLineDate = new Map<string, { value: number | null; cell?: string; label: string }>();

  if (factSheet) {
    const headerIndex = findWideHeaderIndex(factSheet.rows);
    if (headerIndex >= 0) {
      const header = factSheet.rows[headerIndex];
      const dateColumns = header
        .map((cell, index) => ({ index, date: formatDateKey(cell) }))
        .filter((item): item is { index: number; date: string } => (
          !!item.date && item.date >= fyStart && item.date <= fyEnd
        ));

      factSheet.rows.slice(headerIndex + 1).forEach((row, rowOffset) => {
        const idVertical = String(row[0] ?? '').trim();
        const nombre = String(row[1] ?? '').trim();
        const zona = String(row[2] ?? '').trim();
        const codMercado = String(row[3] ?? '').trim();
        const baseKey = lineKey([idVertical, nombre, normalizeZoneForCompare(zona), normalizeCountryCode(codMercado)]);
        if (!baseKey.replace(/\|/g, '')) return;
        const label = [idVertical, nombre, zona, codMercado].filter(Boolean).join(' · ');

        dateColumns.forEach(({ index, date }) => {
          const value = numericValue(row[index]);
          factByLineDate.set(`${baseKey}|${date}`, {
            value,
            cell: `${excelColumnName(index)}${headerIndex + 2 + rowOffset}`,
            label,
          });
          if (value === null) return;

          const monthStart = `${date.slice(0, 7)}-01`;
          const key = `${baseKey}|${monthStart}`;
          const month = ensureMonth(key, label, monthStart);
          month.facturacion += value;
          month.daysWithFact += 1;
        });
      });
    }
  }

  if (cogsSheet) {
    const headerIndex = findWideHeaderIndex(cogsSheet.rows);
    if (headerIndex >= 0) {
      const header = cogsSheet.rows[headerIndex];
      const dateColumns = header
        .map((cell, index) => ({ index, date: formatDateKey(cell) }))
        .filter((item): item is { index: number; date: string } => (
          !!item.date && item.date >= fyStart && item.date <= fyEnd
        ));

      cogsSheet.rows.slice(headerIndex + 1).forEach((row, rowOffset) => {
        const idVertical = String(row[0] ?? '').trim();
        const nombre = String(row[1] ?? '').trim();
        const zona = String(row[2] ?? '').trim();
        const codMercado = String(row[3] ?? '').trim();
        const baseKey = lineKey([idVertical, nombre, normalizeZoneForCompare(zona), normalizeCountryCode(codMercado)]);
        if (!baseKey.replace(/\|/g, '')) return;
        const label = [idVertical, nombre, zona, codMercado].filter(Boolean).join(' · ');

        dateColumns.forEach(({ index, date }) => {
          const value = numericValue(row[index]);
          cogsByLineDate.set(`${baseKey}|${date}`, {
            value,
            cell: `${excelColumnName(index)}${headerIndex + 2 + rowOffset}`,
            label,
          });
          if (value === null) return;

          const monthStart = `${date.slice(0, 7)}-01`;
          const key = `${baseKey}|${monthStart}`;
          const month = ensureMonth(key, label, monthStart);
          month.cogs += value;
          month.daysWithCogs += 1;
        });
      });
    }
  }

  type RateCandidate = {
    dayKey: string;
    date: string;
    label: string;
    factValue: number;
    cogsValue: number;
    cellFact?: string;
    cellCogs?: string;
    cogsRate: number;
  };
  const rateByMonth = new Map<string, RateCandidate[]>();

  const allDayKeys = new Set([...Array.from(factByLineDate.keys()), ...Array.from(cogsByLineDate.keys())]);
  allDayKeys.forEach((dayKey) => {
    const fact = factByLineDate.get(dayKey);
    const cogs = cogsByLineDate.get(dayKey);
    const factValue = fact?.value ?? null;
    const cogsValue = cogs?.value ?? null;
    const hasFact = factValue !== null;
    const hasCogs = cogsValue !== null;
    const baseKey = dayKey.slice(0, dayKey.lastIndexOf('|'));
    const date = dayKey.slice(dayKey.lastIndexOf('|') + 1);
    const monthStart = `${date.slice(0, 7)}-01`;
    const monthKey = `${baseKey}|${monthStart}`;
    const month = months.get(monthKey);
    const planLine = plan?.get(monthKey);
    const cogsRate = planLine?.cogsRate ?? null;
    const label = fact?.label || cogs?.label || baseKey;
    const negativosLine = isNegativosKey(baseKey);

    if (hasFact && !hasCogs) {
      if (month) month.daysFactWithoutCogs += 1;
      pushDayIssue(dayIssues, {
        key: `${dayKey}|blank-cogs`,
        line: label,
        date,
        type: 'Facturación sin COGS',
        negativosLine,
        facturacion: factValue,
        cogs: null,
        expected: factValue !== null && cogsRate !== null ? roundMoney(factValue * cogsRate) : null,
        cogsRate,
        cellFact: fact?.cell,
        cellCogs: cogs?.cell,
      });
      return;
    }

    if (!hasFact && hasCogs) {
      if (month) month.daysCogsWithoutFact += 1;
      pushDayIssue(dayIssues, {
        key: `${dayKey}|blank-fact`,
        line: label,
        date,
        type: 'COGS sin facturación',
        facturacion: null,
        cogs: cogsValue,
        expected: null,
        cogsRate,
        cellFact: fact?.cell,
        cellCogs: cogs?.cell,
      });
      return;
    }

    if (!hasFact && !hasCogs) return;

    if (factValue === 0 && !negativosLine && Math.abs(cogsValue || 0) > CENTIMO) {
      pushDayIssue(dayIssues, {
        key: `${dayKey}|zero-fact`,
        line: label,
        date,
        type: 'Facturación 0 con COGS',
        facturacion: factValue,
        cogs: cogsValue,
        expected: 0,
        diff: cogsValue,
        cogsRate,
        cellFact: fact?.cell,
        cellCogs: cogs?.cell,
      });
      return;
    }

    if (negativosLine) {
      // No se exige COGS = facturación × %: solo que el negativo no haya rebajado el coste.
      if (cogsValue !== null && cogsValue < -CENTIMO) {
        pushDayIssue(dayIssues, {
          key: `${dayKey}|neg-cogs`,
          line: label,
          date,
          type: 'COGS negativo en negativos',
          negativosLine,
          facturacion: factValue,
          cogs: cogsValue,
          expected: null,
          cogsRate,
          cellFact: fact?.cell,
          cellCogs: cogs?.cell,
        });
      }
      return;
    }

    if (factValue !== null && factValue !== 0 && cogsValue !== null && cogsRate !== null) {
      const bucket = rateByMonth.get(monthKey) || [];
      bucket.push({
        dayKey,
        date,
        label,
        factValue,
        cogsValue,
        cellFact: fact?.cell,
        cellCogs: cogs?.cell,
        cogsRate,
      });
      rateByMonth.set(monthKey, bucket);
    }
  });

  // Esperado = fact × % budget; el último día del mes absorbe céntimos para cuadrar el total mensual (igual que Aplicar).
  rateByMonth.forEach((bucket, monthKey) => {
    const planLine = plan?.get(monthKey);
    const sorted = [...bucket].sort((a, b) => a.date.localeCompare(b.date));
    const withExpected = sorted.map((item) => ({
      ...item,
      expected: roundMoney(item.factValue * item.cogsRate),
    }));
    if (planLine && withExpected.length > 0) {
      const sum = withExpected.reduce((acc, item) => acc + item.expected, 0);
      const adjustment = roundMoney(planLine.cogs - sum);
      if (Math.abs(adjustment) > 0) {
        const last = withExpected[withExpected.length - 1];
        last.expected = roundMoney(last.expected + adjustment);
      }
    }
    withExpected.forEach((item) => {
      const diff = roundMoney(item.cogsValue - item.expected);
      if (Math.abs(diff) <= CENTIMO) return;
      pushDayIssue(dayIssues, {
        key: `${item.dayKey}|rate`,
        line: item.label,
        date: item.date,
        type: 'COGS ≠ % budget',
        facturacion: item.factValue,
        cogs: item.cogsValue,
        expected: item.expected,
        diff,
        cogsRate: item.cogsRate,
        cellFact: item.cellFact,
        cellCogs: item.cellCogs,
      });
    });
  });

  months.forEach((month) => {
    month.facturacion = roundMoney(month.facturacion);
    month.cogs = roundMoney(month.cogs);
  });

  return {
    factSheetName: factSheet?.name || null,
    cogsSheetName: cogsSheet?.name || null,
    months,
    dayIssues: dayIssues.sort((a, b) => a.date.localeCompare(b.date) || a.line.localeCompare(b.line, 'es')),
  };
}

function desfaseInstruction(diff: number): string {
  const abs = Math.abs(diff);
  if (abs <= CENTIMO) return 'Cuadra al céntimo';
  if (diff > 0) return `En el diario faltan ${formatCurrency(abs)} respecto al budget`;
  return `En el diario sobran ${formatCurrency(abs)} respecto al budget`;
}

function buildFactMismatches(
  plan: Map<string, PlanMonthLine>,
  daily: Map<string, DailyMonthLine>
): FactMismatch[] {
  const keys = Array.from(new Set([...Array.from(plan.keys()), ...Array.from(daily.keys())]));

  return keys.map((key) => {
    const planLine = plan.get(key);
    const dailyLine = daily.get(key);
    const budget = planLine?.facturacion || 0;
    const diario = dailyLine?.facturacion || 0;
    const diff = roundMoney(budget - diario);
    const monthStart = planLine?.monthStart || key.split('|').slice(-1)[0];
    let status: FactMismatch['status'] = 'ok';
    if (Math.abs(diff) > CENTIMO) {
      if (!planLine && dailyLine) status = 'solo-diario';
      else if (planLine && !dailyLine) status = 'solo-budget';
      else status = 'mismatch';
    }

    const fixable = status === 'mismatch'
      ? Math.abs(diario) > CENTIMO
      : status === 'solo-diario';

    let instruction = desfaseInstruction(diff);
    if (status === 'solo-budget') {
      instruction = 'Sin datos en el diario para este mes: no se puede autoajustar (falta la línea o no hay días rellenos)';
    } else if (status === 'solo-diario') {
      instruction = 'Está en el diario y no en el budget general: si lo marcas, se vacía ese mes en el diario';
    } else if (status === 'mismatch' && Math.abs(diario) <= CENTIMO) {
      instruction = `Budget ${formatCurrency(budget)} y diario 0: no se puede escalar; hay que repartir a mano`;
    } else if (status === 'mismatch') {
      instruction = `${desfaseInstruction(diff)}. Si lo marcas, se escala el mes en el diario al céntimo`;
    }

    return {
      key,
      line: planLine?.line || dailyLine?.line || key,
      monthStart,
      monthLabel: displayMonth(monthStart),
      budget,
      diario,
      diff,
      instruction,
      status,
      fixable,
    };
  }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.line.localeCompare(b.line, 'es'));
}

function buildSelectedFacturacionCorrection(
  dailyWorkbook: WorkbookUpload,
  plan: Map<string, PlanMonthLine>,
  selectedKeys: Set<string>,
  fyStartYear: number
): FactCorrectionSummary | null {
  const factSheet = findFacturacionSheet(dailyWorkbook);
  if (!factSheet || selectedKeys.size === 0) return null;

  const headerIndex = findWideHeaderIndex(factSheet.rows);
  if (headerIndex < 0) return null;

  const fyStart = `${fyStartYear}-04-01`;
  const fyEnd = `${fyStartYear + 1}-03-31`;
  const header = factSheet.rows[headerIndex];
  const dateColumns = header
    .map((cell, index) => ({ index, date: formatDateKey(cell) }))
    .filter((item): item is { index: number; date: string } => (
      !!item.date && item.date >= fyStart && item.date <= fyEnd
    ));

  const columnsByMonth = new Map<string, Array<{ index: number; date: string }>>();
  dateColumns.forEach((column) => {
    const monthStart = `${column.date.slice(0, 7)}-01`;
    const existing = columnsByMonth.get(monthStart) || [];
    existing.push(column);
    columnsByMonth.set(monthStart, existing);
  });

  const correctedRows = factSheet.rows.map((row) => [...row]);
  const skipped: string[] = [];
  let appliedCount = 0;

  factSheet.rows.slice(headerIndex + 1).forEach((row, rowOffset) => {
    const rowIndex = headerIndex + 1 + rowOffset;
    const idVertical = String(row[0] ?? '').trim();
    const nombre = String(row[1] ?? '').trim();
    const zona = String(row[2] ?? '').trim();
    const codMercado = String(row[3] ?? '').trim();
    const baseKey = lineKey([idVertical, nombre, normalizeZoneForCompare(zona), normalizeCountryCode(codMercado)]);
    if (!baseKey.replace(/\|/g, '')) return;

    columnsByMonth.forEach((columns, monthStart) => {
      const key = `${baseKey}|${monthStart}`;
      if (!selectedKeys.has(key)) return;

      const target = plan.get(key)?.facturacion ?? 0;
      const numericColumns = columns
        .map((column) => ({ ...column, value: numericValue(row[column.index]) }))
        .filter((column): column is { index: number; date: string; value: number } => column.value !== null);
      const current = roundMoney(numericColumns.reduce((sum, column) => sum + column.value, 0));
      const label = [idVertical, nombre, zona, codMercado, displayMonth(monthStart)].filter(Boolean).join(' · ');

      if (Math.abs(target) <= CENTIMO) {
        numericColumns.forEach((column) => {
          correctedRows[rowIndex][column.index] = null;
        });
        appliedCount += 1;
        return;
      }

      if (numericColumns.length === 0 || Math.abs(current) <= CENTIMO) {
        skipped.push(`${label}: sin reparto diario para escalar`);
        return;
      }

      const factor = target / current;
      let roundedTotal = 0;
      numericColumns.forEach((column) => {
        const nextValue = roundMoney(column.value * factor);
        correctedRows[rowIndex][column.index] = nextValue;
        roundedTotal += nextValue;
      });

      const adjustment = roundMoney(target - roundedTotal);
      if (Math.abs(adjustment) > 0) {
        const lastColumn = numericColumns[numericColumns.length - 1];
        correctedRows[rowIndex][lastColumn.index] = roundMoney(
          (numericValue(correctedRows[rowIndex][lastColumn.index]) || 0) + adjustment
        );
      }

      appliedCount += 1;
    });
  });

  selectedKeys.forEach((key) => {
    const planLine = plan.get(key);
    if (!planLine) return;
    const baseKey = key.slice(0, key.lastIndexOf('|'));
    const existsInDaily = factSheet.rows.slice(headerIndex + 1).some((row) => (
      lineKey([row[0], row[1], normalizeZoneForCompare(row[2]), normalizeCountryCode(row[3])]) === baseKey
    ));
    if (!existsInDaily && Math.abs(planLine.facturacion) > CENTIMO) {
      skipped.push(`${planLine.line}: no existe en el diario`);
    }
  });

  return {
    rows: correctedRows,
    sheetName: factSheet.name,
    appliedCount,
    skipped: Array.from(new Set(skipped)).slice(0, 80),
  };
}

function buildCogsMonthMismatches(
  plan: Map<string, PlanMonthLine>,
  daily: Map<string, DailyMonthLine>
): CogsMonthMismatch[] {
  const keys = Array.from(new Set([...Array.from(plan.keys()), ...Array.from(daily.keys())]));

  return keys.map((key) => {
    const planLine = plan.get(key);
    const dailyLine = daily.get(key);
    const budget = planLine?.cogs || 0;
    const diario = dailyLine?.cogs || 0;
    const diff = roundMoney(budget - diario);
    const monthStart = planLine?.monthStart || key.split('|').slice(-1)[0];
    let status: CogsMonthMismatch['status'] = 'ok';
    if (Math.abs(diff) > CENTIMO) {
      if (!planLine && dailyLine) status = 'solo-diario';
      else if (planLine && !dailyLine) status = 'solo-budget';
      else status = 'mismatch';
    }

    const hasFactDays = (dailyLine?.daysWithFact || 0) > 0 || Math.abs(dailyLine?.facturacion || 0) > CENTIMO;
    const fixable = status !== 'ok'
      && !!planLine
      && planLine.cogsRate !== null
      && hasFactDays;

    let instruction = desfaseInstruction(diff);
    if (status === 'solo-budget') {
      instruction = 'Sin datos diarios de facturación/COGS para este mes: no se puede autoajustar';
    } else if (status === 'solo-diario') {
      instruction = 'Está en el diario y no en el budget general: no autoajusto sin % del budget';
    } else if (status !== 'ok' && !fixable) {
      instruction = 'Sin días de facturación en el diario para recalcular COGS';
    } else if (status !== 'ok' && isNegativosKey(key)) {
      instruction = `${desfaseInstruction(diff)}. Línea con negativos: si lo marcas, escalo el COGS del mes al budget manteniendo su reparto diario`;
    } else if (status !== 'ok') {
      instruction = `${desfaseInstruction(diff)}. Si lo marcas, recalculo COGS del mes con el % del budget (mismo día que facturación)`;
    }

    return {
      key,
      line: planLine?.line || dailyLine?.line || key,
      monthStart,
      monthLabel: displayMonth(monthStart),
      budget,
      diario,
      diff,
      instruction,
      status,
      fixable,
    };
  }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.line.localeCompare(b.line, 'es'));
}

function buildSelectedCogsCorrection(
  dailyWorkbook: WorkbookUpload,
  plan: Map<string, PlanMonthLine>,
  selectedKeys: Set<string>,
  fyStartYear: number
): CogsCorrectionSummary | null {
  const factSheet = findFacturacionSheet(dailyWorkbook);
  const cogsSheet = findCogsSheet(dailyWorkbook);
  if (!factSheet || !cogsSheet || selectedKeys.size === 0) return null;

  const factHeaderIndex = findWideHeaderIndex(factSheet.rows);
  const cogsHeaderIndex = findWideHeaderIndex(cogsSheet.rows);
  if (factHeaderIndex < 0 || cogsHeaderIndex < 0) return null;

  const fyStart = `${fyStartYear}-04-01`;
  const fyEnd = `${fyStartYear + 1}-03-31`;

  const factHeader = factSheet.rows[factHeaderIndex];
  const cogsHeader = cogsSheet.rows[cogsHeaderIndex];
  const factDateColumns = new Map<string, number>();
  factHeader.forEach((cell, index) => {
    const date = formatDateKey(cell);
    if (date && date >= fyStart && date <= fyEnd) factDateColumns.set(date, index);
  });

  const cogsDateColumns = cogsHeader
    .map((cell, index) => ({ index, date: formatDateKey(cell) }))
    .filter((item): item is { index: number; date: string } => (
      !!item.date && item.date >= fyStart && item.date <= fyEnd
    ));

  const factRows = new Map<string, any[]>();
  factSheet.rows.slice(factHeaderIndex + 1).forEach((row) => {
    const key = lineKey([row[0], row[1], normalizeZoneForCompare(row[2]), normalizeCountryCode(row[3])]);
    if (key.replace(/\|/g, '')) factRows.set(key, row);
  });

  const planByLineMonth = new Map<string, PlanMonthLine>();
  plan.forEach((line) => {
    const baseKey = lineKey([line.verticalId, line.medio, line.zona, line.country]);
    planByLineMonth.set(`${baseKey}|${line.monthStart}`, line);
  });

  const correctedRows = cogsSheet.rows.map((row) => [...row]);
  const skippedLines: string[] = [];
  let changeCount = 0;
  const selectedMonthsByLine = new Map<string, Set<string>>();
  selectedKeys.forEach((key) => {
    const monthStart = key.slice(key.lastIndexOf('|') + 1);
    const baseKey = key.slice(0, key.lastIndexOf('|'));
    const months = selectedMonthsByLine.get(baseKey) || new Set<string>();
    months.add(monthStart);
    selectedMonthsByLine.set(baseKey, months);
  });

  const writeCogsCell = (rowIndex: number, colIndex: number, next: number | null) => {
    const row = correctedRows[rowIndex];
    while (row.length <= colIndex) row.push('');
    const current = numericValue(row[colIndex]);
    const changed = next === null
      ? current !== null || String(row[colIndex] ?? '').trim() !== ''
      : current === null || roundMoney(current) !== next || current !== next;
    // Siempre materializa el valor objetivo (evita dejar basura de >2 decimales de Excel).
    row[colIndex] = next === null ? '' : next;
    if (changed) changeCount += 1;
    return changed;
  };

  cogsSheet.rows.slice(cogsHeaderIndex + 1).forEach((cogsRow, rowOffset) => {
    const rowIndex = cogsHeaderIndex + 1 + rowOffset;
    const baseKey = lineKey([cogsRow[0], cogsRow[1], normalizeZoneForCompare(cogsRow[2]), normalizeCountryCode(cogsRow[3])]);
    if (!baseKey.replace(/\|/g, '')) return;

    const selectedMonths = selectedMonthsByLine.get(baseKey);
    if (!selectedMonths || selectedMonths.size === 0) return;

    const factRow = factRows.get(baseKey);
    const label = [cogsRow[0], cogsRow[1], cogsRow[2], cogsRow[3]].map((value) => String(value ?? '').trim()).filter(Boolean).join(' · ');

    if (!factRow) {
      skippedLines.push(`${label}: sin línea de facturación`);
      return;
    }

    const negativosLine = isNegativosKey(baseKey);
    const monthBuckets = new Map<string, Array<{ index: number; date: string; expected: number | null; fact: number | null; current: number | null }>>();

    cogsDateColumns.forEach(({ index, date }) => {
      const monthStart = `${date.slice(0, 7)}-01`;
      if (!selectedMonths.has(monthStart)) return;

      const planLine = planByLineMonth.get(`${baseKey}|${monthStart}`);
      if (!planLine || planLine.cogsRate === null) return;

      const factIndex = factDateColumns.get(date);
      const fact = factIndex === undefined ? null : numericValue(factRow[factIndex]);
      const expected = fact === null ? null : roundMoney(fact * planLine.cogsRate);
      const bucket = monthBuckets.get(monthStart) || [];
      bucket.push({ index, date, expected, fact, current: numericValue(cogsRow[index]) });
      monthBuckets.set(monthStart, bucket);
    });

    selectedMonths.forEach((monthStart) => {
      if (!monthBuckets.has(monthStart)) {
        const planLine = planByLineMonth.get(`${baseKey}|${monthStart}`);
        skippedLines.push(`${label} · ${displayMonth(monthStart)}: ${planLine ? 'sin días del mes en COGS' : 'sin % en budget'}`);
      }
    });

    monthBuckets.forEach((bucket, monthStart) => {
      const planLine = planByLineMonth.get(`${baseKey}|${monthStart}`);
      if (!planLine || planLine.cogsRate === null) return;

      const sorted = [...bucket].sort((a, b) => a.date.localeCompare(b.date));
      const filledIndexes: number[] = [];

      if (negativosLine) {
        // COGS congelado por los negativos: no se recalcula con el %, se escala el reparto existente.
        const scalable = sorted.filter((item) => item.fact !== null && item.current !== null);
        const currentTotal = roundMoney(scalable.reduce((sum, item) => sum + (item.current || 0), 0));
        if (scalable.length === 0 || Math.abs(currentTotal) <= CENTIMO) {
          skippedLines.push(`${label} · ${displayMonth(monthStart)}: línea con negativos sin COGS diario que escalar`);
          return;
        }
        const factor = planLine.cogs / currentTotal;
        sorted.forEach((item) => {
          if (item.fact === null) {
            writeCogsCell(rowIndex, item.index, null);
            return;
          }
          if (item.current === null) return;
          writeCogsCell(rowIndex, item.index, roundMoney(item.current * factor));
          filledIndexes.push(item.index);
        });
      } else sorted.forEach((item) => {
        if (item.expected === null) {
          writeCogsCell(rowIndex, item.index, null);
          return;
        }
        writeCogsCell(rowIndex, item.index, item.expected);
        filledIndexes.push(item.index);
      });

      if (filledIndexes.length === 0) {
        skippedLines.push(`${label} · ${displayMonth(monthStart)}: sin días de facturación`);
        return;
      }

      // Cuadra el mes al céntimo: el último día absorbe el residual vs budget.
      let sumOthers = 0;
      filledIndexes.slice(0, -1).forEach((colIndex) => {
        sumOthers += numericValue(correctedRows[rowIndex][colIndex]) || 0;
      });
      const lastCol = filledIndexes[filledIndexes.length - 1];
      const lastValue = roundMoney(planLine.cogs - sumOthers);
      writeCogsCell(rowIndex, lastCol, lastValue);
    });
  });

  return {
    rows: correctedRows,
    sheetName: cogsSheet.name,
    changeCount,
    skippedLines: Array.from(new Set(skippedLines)).slice(0, 80),
  };
}

function buildSelectedDayCogsCorrection(
  workbook: WorkbookUpload,
  issues: CogsDayIssue[],
  selectedKeys: Set<string>
): CogsCorrectionSummary | null {
  const cogsSheet = findCogsSheet(workbook);
  if (!cogsSheet) return null;

  const correctedRows = cogsSheet.rows.map((row) => [...row]);
  const skippedLines: string[] = [];
  let changeCount = 0;

  issues.forEach((issue) => {
    if (!selectedKeys.has(issue.key)) return;
    if (!issue.fixable) {
      skippedLines.push(`${issue.line} · ${issue.date}: no autoajustable`);
      return;
    }
    if (!issue.cellCogs) {
      skippedLines.push(`${issue.line} · ${issue.date}: sin celda COGS`);
      return;
    }

    const parsed = parseExcelCell(issue.cellCogs);
    if (!parsed) {
      skippedLines.push(`${issue.line} · ${issue.date}: celda COGS inválida (${issue.cellCogs})`);
      return;
    }

    while (correctedRows.length <= parsed.row) correctedRows.push([]);
    const row = correctedRows[parsed.row];
    while (row.length <= parsed.col) row.push('');

    let next: number | string;
    if (issue.type === 'COGS sin facturación') next = '';
    else if (issue.type === 'Facturación 0 con COGS') next = 0;
    else if (issue.expected === null || issue.expected === undefined) {
      skippedLines.push(`${issue.line} · ${issue.date}: sin valor esperado`);
      return;
    } else next = issue.expected;

    const current = numericValue(row[parsed.col]);
    const changed = typeof next === 'string'
      ? current !== null || String(row[parsed.col] ?? '').trim() !== ''
      : current === null || roundMoney(current) !== next || current !== next;
    row[parsed.col] = next;
    if (!changed) return;
    changeCount += 1;
  });

  return {
    rows: correctedRows,
    sheetName: cogsSheet.name,
    changeCount,
    skippedLines: Array.from(new Set(skippedLines)).slice(0, 80),
  };
}

function sumMapField<T>(map: Map<string, T>, pick: (item: T) => number): number {
  let total = 0;
  map.forEach((item) => {
    total += pick(item);
  });
  return roundMoney(total);
}

interface FyMonthRow {
  monthStart: string;
  monthLabel: string;
  factBudget: number;
  factLoaded: number;
  factDiff: number;
  cogsBudget: number;
  cogsLoaded: number;
  cogsDiff: number;
}

function buildFyMonthRows(
  plan: Map<string, PlanMonthLine>,
  daily: Map<string, DailyMonthLine>
): FyMonthRow[] {
  const byMonth = new Map<string, {
    monthStart: string;
    factBudget: number;
    factLoaded: number;
    cogsBudget: number;
    cogsLoaded: number;
  }>();

  const ensure = (monthStart: string) => {
    const existing = byMonth.get(monthStart);
    if (existing) return existing;
    const created = { monthStart, factBudget: 0, factLoaded: 0, cogsBudget: 0, cogsLoaded: 0 };
    byMonth.set(monthStart, created);
    return created;
  };

  plan.forEach((line) => {
    const row = ensure(line.monthStart);
    row.factBudget += line.facturacion;
    row.cogsBudget += line.cogs;
  });

  daily.forEach((line) => {
    const monthStart = line.key.split('|').slice(-1)[0];
    if (!monthStart) return;
    const row = ensure(monthStart);
    row.factLoaded += line.facturacion;
    row.cogsLoaded += line.cogs;
  });

  return Array.from(byMonth.values())
    .map((row) => ({
      monthStart: row.monthStart,
      monthLabel: displayMonth(row.monthStart),
      factBudget: roundMoney(row.factBudget),
      factLoaded: roundMoney(row.factLoaded),
      factDiff: roundMoney(row.factLoaded - row.factBudget),
      cogsBudget: roundMoney(row.cogsBudget),
      cogsLoaded: roundMoney(row.cogsLoaded),
      cogsDiff: roundMoney(row.cogsLoaded - row.cogsBudget),
    }))
    .sort((a, b) => a.monthStart.localeCompare(b.monthStart));
}

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
      ok ? 'bg-[var(--success-soft)] text-[var(--success)]' : 'bg-[var(--danger-soft)] text-[var(--danger)]'
    }`}>
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

function GlanceCard({
  title,
  budgetLabel,
  loadedLabel,
  budget,
  loaded,
}: {
  title: string;
  budgetLabel: string;
  loadedLabel: string;
  budget: number;
  loaded: number;
}) {
  const diff = roundMoney(loaded - budget);
  const ok = Math.abs(diff) <= CENTIMO;
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold">{title}</p>
        <StatusBadge ok={ok} label={ok ? 'Cuadra' : 'Desviación'} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{budgetLabel}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(budget)}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{loadedLabel}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(loaded)}</p>
        </div>
      </div>
      <p className={`mt-4 text-sm font-medium ${ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
        {ok ? 'Sin desfase al céntimo.' : `Desfase ${formatCurrency(diff)}`}
      </p>
    </div>
  );
}

export default function BudgetFileValidatorTool({ onBack, hideBack }: BudgetFileValidatorToolProps) {
  const [dailyWorkbook, setDailyWorkbook] = useState<WorkbookUpload | null>(null);
  const [planWorkbook, setPlanWorkbook] = useState<WorkbookUpload | null>(null);
  const [activeStep, setActiveStep] = useState<ValidatorStep>(0);
  const [query, setQuery] = useState('');
  const [onlyMismatches, setOnlyMismatches] = useState(true);
  const [onlyFixable, setOnlyFixable] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [selectedCogsKeys, setSelectedCogsKeys] = useState<Set<string>>(new Set());
  const [selectedDayKeys, setSelectedDayKeys] = useState<Set<string>>(new Set());
  const [ignoredRest, setIgnoredRest] = useState(false);
  const [ignoredCogsRest, setIgnoredCogsRest] = useState(false);
  const [sort, setSort] = useState<{ key: FactSortKey; direction: SortDirection }>({ key: 'diff', direction: 'desc' });

  const plan = useMemo(() => (planWorkbook ? buildPlanLines(planWorkbook) : null), [planWorkbook]);
  const daily = useMemo(() => {
    if (!dailyWorkbook || !plan) return null;
    return buildDailyMonthTotals(dailyWorkbook, plan.fyStartYear, plan.lines);
  }, [dailyWorkbook, plan]);

  const factRows = useMemo(() => {
    if (!plan || !daily) return [];
    return buildFactMismatches(plan.lines, daily.months);
  }, [plan, daily]);

  const cogsMonthRows = useMemo(() => {
    if (!plan || !daily) return [];
    return buildCogsMonthMismatches(plan.lines, daily.months);
  }, [plan, daily]);

  useEffect(() => {
    setSelectedKeys(new Set());
    setSelectedCogsKeys(new Set());
    setSelectedDayKeys(new Set());
    setIgnoredRest(false);
    setIgnoredCogsRest(false);
    setActiveStep(0);
  }, [dailyWorkbook?.fileName, planWorkbook?.fileName]);

  const mismatchRows = useMemo(() => factRows.filter((row) => row.status !== 'ok'), [factRows]);
  const factBadCount = mismatchRows.length;
  const factFixableCount = factRows.filter((row) => row.fixable).length;
  const factUnfixableCount = mismatchRows.filter((row) => !row.fixable).length;
  const factTotalDiff = roundMoney(mismatchRows.reduce((sum, row) => sum + row.diff, 0));
  const selectedDiff = roundMoney(
    mismatchRows.filter((row) => selectedKeys.has(row.key)).reduce((sum, row) => sum + row.diff, 0)
  );
  const remainingDiff = roundMoney(factTotalDiff - selectedDiff);
  const factSquared = factRows.length > 0 && factBadCount === 0;
  const fyTotals = useMemo(() => {
    if (!plan || !daily) return null;
    const factBudget = sumMapField(plan.lines, (line) => line.facturacion);
    const factLoaded = sumMapField(daily.months, (line) => line.facturacion);
    const cogsBudget = sumMapField(plan.lines, (line) => line.cogs);
    const cogsLoaded = sumMapField(daily.months, (line) => line.cogs);
    return {
      factBudget,
      factLoaded,
      cogsBudget,
      cogsLoaded,
    };
  }, [plan, daily]);
  const fyMonthRows = useMemo(() => {
    if (!plan || !daily) return [];
    return buildFyMonthRows(plan.lines, daily.months);
  }, [plan, daily]);
  const factOffMonths = fyMonthRows.filter((row) => Math.abs(row.factDiff) > CENTIMO);
  const cogsOffMonths = fyMonthRows.filter((row) => Math.abs(row.cogsDiff) > CENTIMO);
  const selectedCount = selectedKeys.size;
  const canGoToCogs = !plan || !daily || factSquared || ignoredRest;

  const cogsMismatchRows = useMemo(() => cogsMonthRows.filter((row) => row.status !== 'ok'), [cogsMonthRows]);
  const cogsFixableCount = cogsMismatchRows.filter((row) => row.fixable).length;
  const selectedCogsCount = selectedCogsKeys.size;
  const dayIssues = daily?.dayIssues || [];
  const cogsMonthOk = cogsMismatchRows.length === 0;
  const cellsOk = dayIssues.length === 0;
  const canGoToCells = !plan || !daily || cogsMonthOk || ignoredCogsRest;
  const selectedDayCount = selectedDayKeys.size;
  const dayFixableCount = dayIssues.filter((issue) => issue.fixable).length;

  const filteredFactRows = useMemo(() => {
    const needle = normalizeText(query);
    let rows = factRows;
    if (onlyMismatches) rows = rows.filter((row) => row.status !== 'ok');
    if (onlyFixable) rows = rows.filter((row) => row.fixable);
    if (needle) rows = rows.filter((row) => normalizeText(row.line).includes(needle) || normalizeText(row.monthLabel).includes(needle));

    const direction = sort.direction === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (sort.key === 'line') return a.line.localeCompare(b.line, 'es') * direction;
      if (sort.key === 'month') return a.monthStart.localeCompare(b.monthStart) * direction;
      if (sort.key === 'budget') return (a.budget - b.budget) * direction;
      if (sort.key === 'diario') return (a.diario - b.diario) * direction;
      return (Math.abs(a.diff) - Math.abs(b.diff)) * direction;
    });
  }, [factRows, onlyMismatches, onlyFixable, query, sort]);

  const visibleFixableKeys = useMemo(
    () => filteredFactRows.filter((row) => row.fixable).map((row) => row.key),
    [filteredFactRows]
  );

  const allVisibleSelected = visibleFixableKeys.length > 0 && visibleFixableKeys.every((key) => selectedKeys.has(key));

  const filteredCogsMonthRows = useMemo(() => {
    const needle = normalizeText(query);
    let rows = cogsMonthRows;
    if (onlyMismatches) rows = rows.filter((row) => row.status !== 'ok');
    if (onlyFixable) rows = rows.filter((row) => row.fixable);
    if (needle) rows = rows.filter((row) => normalizeText(row.line).includes(needle) || normalizeText(row.monthLabel).includes(needle));
    return rows;
  }, [cogsMonthRows, onlyMismatches, onlyFixable, query]);

  const visibleCogsFixableKeys = useMemo(
    () => filteredCogsMonthRows.filter((row) => row.fixable).map((row) => row.key),
    [filteredCogsMonthRows]
  );

  const allVisibleCogsSelected = visibleCogsFixableKeys.length > 0
    && visibleCogsFixableKeys.every((key) => selectedCogsKeys.has(key));

  const toggleSelected = (key: string, fixable: boolean) => {
    if (!fixable) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleFixableKeys.forEach((key) => next.delete(key));
      } else {
        visibleFixableKeys.forEach((key) => next.add(key));
      }
      return next;
    });
  };

  const toggleCogsSelected = (key: string, fixable: boolean) => {
    if (!fixable) return;
    setSelectedCogsKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectVisibleCogs = () => {
    setSelectedCogsKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleCogsSelected) {
        visibleCogsFixableKeys.forEach((key) => next.delete(key));
      } else {
        visibleCogsFixableKeys.forEach((key) => next.add(key));
      }
      return next;
    });
  };

  const filteredDayIssues = useMemo(() => {
    const needle = normalizeText(query);
    let rows = dayIssues;
    if (onlyMismatches) rows = rows;
    if (onlyFixable) rows = rows.filter((issue) => issue.fixable);
    if (needle) {
      rows = rows.filter((issue) => (
        normalizeText(issue.line).includes(needle)
        || issue.date.includes(needle)
        || normalizeText(issue.type).includes(needle)
      ));
    }
    return rows;
  }, [dayIssues, onlyMismatches, onlyFixable, query]);

  const visibleDayFixableKeys = useMemo(
    () => filteredDayIssues.filter((issue) => issue.fixable).map((issue) => issue.key),
    [filteredDayIssues]
  );

  const allVisibleDaysSelected = visibleDayFixableKeys.length > 0
    && visibleDayFixableKeys.every((key) => selectedDayKeys.has(key));

  const toggleDaySelected = (key: string, fixable: boolean) => {
    if (!fixable) return;
    setSelectedDayKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectVisibleDays = () => {
    setSelectedDayKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleDaysSelected) {
        visibleDayFixableKeys.forEach((key) => next.delete(key));
      } else {
        visibleDayFixableKeys.forEach((key) => next.add(key));
      }
      return next;
    });
  };

  const toggleSort = (key: FactSortKey) => {
    setSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  const downloadFactListado = async () => {
    if (filteredFactRows.length === 0) return;
    const XLSX = await import('xlsx');
    const rows = [
      ['Seleccionado', 'Autoajustable', 'Línea', 'Mes', 'Mes (YYYY-MM)', 'Budget €', 'Diario €', 'Desfase €', 'Estado', 'Qué hacer'],
      ...filteredFactRows.map((row) => [
        selectedKeys.has(row.key) ? 'Sí' : 'No',
        row.fixable ? 'Sí' : 'No',
        row.line.replace(` · ${row.monthLabel}`, ''),
        row.monthLabel,
        row.monthStart.slice(0, 7),
        roundMoney(row.budget),
        roundMoney(row.diario),
        roundMoney(row.diff),
        row.status,
        row.instruction,
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Facturacion');
    const baseName = (dailyWorkbook?.fileName || planWorkbook?.fileName || 'validador')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w.-]+/g, '_');
    XLSX.writeFile(workbook, `${baseName}_desfases_facturacion_FY_${plan?.fyStartYear || ''}.xlsx`);
  };

  const dayGapCount = dayIssues.filter((issue) => (
    issue.type === 'Facturación sin COGS' || issue.type === 'COGS sin facturación' || issue.type === 'Facturación 0 con COGS'
  )).length;
  const dayRateCount = dayIssues.filter((issue) => issue.type === 'COGS ≠ % budget').length;
  const dayNegCogsCount = dayIssues.filter((issue) => issue.type === 'COGS negativo en negativos').length;

  const downloadCogsListado = async () => {
    if (filteredCogsMonthRows.length === 0) return;
    const XLSX = await import('xlsx');
    const rows = [
      ['Seleccionado', 'Autoajustable', 'Línea', 'Mes', 'Mes (YYYY-MM)', 'Budget €', 'Diario €', 'Desfase €', 'Estado', 'Qué hacer'],
      ...filteredCogsMonthRows.map((row) => [
        selectedCogsKeys.has(row.key) ? 'Sí' : 'No',
        row.fixable ? 'Sí' : 'No',
        row.line.replace(` · ${row.monthLabel}`, ''),
        row.monthLabel,
        row.monthStart.slice(0, 7),
        roundMoney(row.budget),
        roundMoney(row.diario),
        roundMoney(row.diff),
        row.status,
        row.instruction,
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'COGS');
    const baseName = (dailyWorkbook?.fileName || planWorkbook?.fileName || 'validador')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w.-]+/g, '_');
    XLSX.writeFile(workbook, `${baseName}_desfases_cogs_FY_${plan?.fyStartYear || ''}.xlsx`);
  };

  const downloadDayIssuesListado = async () => {
    if (filteredDayIssues.length === 0) return;
    const XLSX = await import('xlsx');
    const rows = [
      ['Seleccionado', 'Autoajustable', 'Tipo', 'Línea', 'Fecha', 'Celda facturación', 'Celda COGS', 'Facturación €', 'COGS €', 'Esperado €', 'Dif. €', 'COGS %', 'Qué hacer'],
      ...filteredDayIssues.map((issue) => [
        selectedDayKeys.has(issue.key) ? 'Sí' : 'No',
        issue.fixable ? 'Sí' : 'No',
        issue.type,
        issue.line,
        issue.date,
        issue.cellFact || '',
        issue.cellCogs || '',
        issue.facturacion,
        issue.cogs,
        issue.expected ?? '',
        issue.diff ?? '',
        issue.cogsRate === null || issue.cogsRate === undefined ? '' : roundMoney(issue.cogsRate * 100),
        issue.instruction,
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Celdas');
    const baseName = (dailyWorkbook?.fileName || planWorkbook?.fileName || 'validador')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w.-]+/g, '_');
    XLSX.writeFile(workbook, `${baseName}_celdas_cogs_FY_${plan?.fyStartYear || ''}.xlsx`);
  };

  const applyFactSelection = () => {
    if (!dailyWorkbook || !plan || selectedKeys.size === 0) return;
    const correction = buildSelectedFacturacionCorrection(
      dailyWorkbook,
      plan.lines,
      selectedKeys,
      plan.fyStartYear
    );
    if (!correction) return;

    const factSheetName = correction.sheetName || findFacturacionSheet(dailyWorkbook)?.name || 'Hoja1';
    setDailyWorkbook({
      ...dailyWorkbook,
      sheets: {
        ...dailyWorkbook.sheets,
        [factSheetName]: correction.rows,
      },
    });
    setSelectedKeys(new Set());

    if (correction.skipped.length > 0) {
      window.alert(
        `Aplicadas ${correction.appliedCount} corrección(es) en pantalla.\nNo pude autoajustar ${correction.skipped.length}:\n- ${correction.skipped.slice(0, 8).join('\n- ')}`
      );
    }
  };

  const applyCogsSelection = () => {
    if (!dailyWorkbook || !plan || selectedCogsKeys.size === 0) return;
    const correction = buildSelectedCogsCorrection(
      dailyWorkbook,
      plan.lines,
      selectedCogsKeys,
      plan.fyStartYear
    );
    if (!correction) return;

    const cogsSheetName = correction.sheetName || findCogsSheet(dailyWorkbook)?.name || 'COGS';
    setDailyWorkbook({
      ...dailyWorkbook,
      sheets: {
        ...dailyWorkbook.sheets,
        [cogsSheetName]: correction.rows,
      },
    });
    setSelectedCogsKeys(new Set());

    if (correction.skippedLines.length > 0) {
      window.alert(
        `Aplicadas ${correction.changeCount} celda(s) COGS en pantalla.\nNo pude autoajustar ${correction.skippedLines.length}:\n- ${correction.skippedLines.slice(0, 8).join('\n- ')}`
      );
    } else if (correction.changeCount === 0) {
      window.alert('No se modificó ninguna celda COGS. Prueba de nuevo o revisa si esas líneas ya están al céntimo.');
    } else {
      window.alert(`Aplicadas ${correction.changeCount} celda(s) COGS en pantalla.`);
    }
  };

  const applyDaySelection = () => {
    if (!dailyWorkbook || selectedDayKeys.size === 0) return;
    const correction = buildSelectedDayCogsCorrection(dailyWorkbook, dayIssues, selectedDayKeys);
    if (!correction) return;

    const cogsSheetName = correction.sheetName || findCogsSheet(dailyWorkbook)?.name || 'COGS';
    setDailyWorkbook({
      ...dailyWorkbook,
      sheets: {
        ...dailyWorkbook.sheets,
        [cogsSheetName]: correction.rows,
      },
    });
    setSelectedDayKeys(new Set());

    if (correction.skippedLines.length > 0) {
      window.alert(
        `Aplicadas ${correction.changeCount} celda(s) en pantalla.\nNo pude autoajustar ${correction.skippedLines.length}:\n- ${correction.skippedLines.slice(0, 8).join('\n- ')}`
      );
    } else if (correction.changeCount > 0) {
      window.alert(`Aplicadas ${correction.changeCount} celda(s) COGS en pantalla.`);
    }
  };

  const downloadCurrentWorkbook = async () => {
    if (!dailyWorkbook) return;
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    Object.entries(dailyWorkbook.sheets).forEach(([name, rows]) => {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
    });
    const baseName = dailyWorkbook.fileName.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
    XLSX.writeFile(workbook, `${baseName}_ajustado.xlsx`);
  };

  const fyLabel = plan
    ? `FY ${plan.fyStartYear}/${String(plan.fyStartYear + 1).slice(-2)} (abr ${plan.fyStartYear} – mar ${plan.fyStartYear + 1})`
    : null;

  return (
    <div className="space-y-6">
      {!hideBack && (
      <button
        onClick={onBack}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[var(--text-secondary)] transition hover:bg-[var(--bg-soft)] hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Herramientas
      </button>
      )}

      <section className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--text-muted)]">Control</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">Validador budget</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              Compara lo cargado en PBI contra el budget. El resumen FY te dice de un vistazo si cuadra;
              si hay desfase, baja a facturación y COGS por mes y, al final, a cada celda.
            </p>
          </div>
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg-soft)] p-1">
            {([
              [0, 'Resumen'],
              [1, 'Facturación'],
              [2, 'COGS'],
              [3, 'Celdas'],
            ] as const).map(([step, label]) => (
              <button
                key={step}
                type="button"
                onClick={() => {
                  if (step === 2 && !canGoToCogs && plan && daily) return;
                  if (step === 3 && !canGoToCells && plan && daily) return;
                  setActiveStep(step);
                }}
                className={`rounded px-3 py-1.5 text-xs font-medium transition ${
                  activeStep === step
                    ? 'bg-[var(--text-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-white'
                } ${
                  (step === 2 && plan && daily && !canGoToCogs)
                  || (step === 3 && plan && daily && !canGoToCells)
                    ? 'opacity-45'
                    : ''
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold">Budget general</p>
              <p className="text-xs text-[var(--text-secondary)]">Departamento · mensual · Importe + Margen</p>
            </div>
          </div>
          <FileUpload
            inputId="validator-plan-file"
            label="Sube Budget TS FY…"
            onFileLoaded={() => {}}
            onWorkbookLoaded={(sheets, fileName) => setPlanWorkbook({ sheets, fileName })}
            loaded={Boolean(planWorkbook)}
            loadedName={planWorkbook?.fileName}
            onClear={() => setPlanWorkbook(null)}
          />
          {planWorkbook && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {planWorkbook.fileName}{fyLabel ? ` · ${fyLabel}` : ''}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--bg-soft)] text-[var(--text-secondary)]">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold">Budget diario</p>
              <p className="text-xs text-[var(--text-secondary)]">Hoja1 (facturación) + COGS · se ignora fuera del FY</p>
            </div>
          </div>
          <FileUpload
            inputId="validator-daily-file"
            label="Sube budget diario…"
            onFileLoaded={() => {}}
            onWorkbookLoaded={(sheets, fileName) => setDailyWorkbook({ sheets, fileName })}
            loaded={Boolean(dailyWorkbook)}
            loadedName={dailyWorkbook?.fileName}
            onClear={() => setDailyWorkbook(null)}
          />
          {dailyWorkbook && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">{dailyWorkbook.fileName}</p>
          )}
        </div>
      </section>

      {!plan || !daily ? (
        <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-soft)] px-4 py-8 text-center text-sm text-[var(--text-secondary)]">
          Sube los dos archivos para comparar lo cargado en PBI contra el budget.
        </div>
      ) : (
        <>
          {activeStep === 0 && fyTotals && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold">Resumen FY</h3>
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    Totales del año frente a PBI. Si el FY descuadra, la tabla de abajo dice en qué mes.
                    Facturación por línea puede salir OK y aun así acumular céntimos en el total.
                  </p>
                </div>
                {fyLabel && (
                  <p className="text-xs font-medium text-[var(--text-muted)]">{fyLabel}</p>
                )}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <GlanceCard
                  title="Facturación"
                  budgetLabel="Facturación budget"
                  loadedLabel="Facturación FY (PBI)"
                  budget={fyTotals.factBudget}
                  loaded={fyTotals.factLoaded}
                />
                <GlanceCard
                  title="COGS"
                  budgetLabel="COGS budget"
                  loadedLabel="COGS cargado (PBI)"
                  budget={fyTotals.cogsBudget}
                  loaded={fyTotals.cogsLoaded}
                />
              </div>
              {fyTotals && (
                  <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-card)]">
                    <div className="border-b border-[var(--border)] px-4 py-3">
                      <h4 className="text-sm font-semibold">Dónde descuadra · por mes</h4>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {factOffMonths.length === 0 && cogsOffMonths.length === 0
                          ? (Math.abs(fyTotals.factLoaded - fyTotals.factBudget) > CENTIMO
                            || Math.abs(fyTotals.cogsLoaded - fyTotals.cogsBudget) > CENTIMO
                            ? 'Ningún mes se va más de un céntimo. El desfase FY es residuo acumulado entre líneas; no hace falta tocar.'
                            : 'Todos los meses cuadran al céntimo.')
                          : `${factOffMonths.length} mes${factOffMonths.length === 1 ? '' : 'es'} de facturación y ${cogsOffMonths.length} de COGS con desfase.`}
                      </p>
                    </div>
                    <div className="overflow-auto">
                      <table className="w-full min-w-[880px] border-collapse text-sm">
                        <thead className="bg-[var(--bg-soft)] text-left text-xs text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-4 py-2 font-medium">Mes</th>
                            <th className="px-3 py-2 text-right font-medium">Fact. budget</th>
                            <th className="px-3 py-2 text-right font-medium">Fact. PBI</th>
                            <th className="px-3 py-2 text-right font-medium">Δ Fact.</th>
                            <th className="px-3 py-2 text-right font-medium">COGS budget</th>
                            <th className="px-3 py-2 text-right font-medium">COGS PBI</th>
                            <th className="px-3 py-2 text-right font-medium">Δ COGS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {fyMonthRows.map((row) => {
                            const factOff = Math.abs(row.factDiff) > CENTIMO;
                            const cogsOff = Math.abs(row.cogsDiff) > CENTIMO;
                            return (
                              <tr
                                key={row.monthStart}
                                className={`border-t border-[var(--border)] ${factOff || cogsOff ? 'bg-[var(--danger-soft)]' : ''}`}
                              >
                                <td className="px-4 py-2 capitalize">{row.monthLabel}</td>
                                <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{formatCurrency(row.factBudget)}</td>
                                <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{formatCurrency(row.factLoaded)}</td>
                                <td className={`px-3 py-2 text-right font-mono text-xs tabular-nums ${factOff ? 'font-semibold text-[var(--danger)]' : 'text-[var(--success)]'}`}>
                                  {formatCurrency(row.factDiff)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{formatCurrency(row.cogsBudget)}</td>
                                <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{formatCurrency(row.cogsLoaded)}</td>
                                <td className={`px-3 py-2 text-right font-mono text-xs tabular-nums ${cogsOff ? 'font-semibold text-[var(--danger)]' : 'text-[var(--success)]'}`}>
                                  {formatCurrency(row.cogsDiff)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
              )}
            </section>
          )}

          {activeStep !== 0 && (
          <section className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filtrar por línea, mes o fecha…"
                className="h-9 w-full rounded-md border border-[var(--border)] bg-white pl-9 pr-3 text-sm outline-none focus:border-[var(--text-primary)]"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={onlyMismatches}
                onChange={(event) => setOnlyMismatches(event.target.checked)}
                className="h-4 w-4 rounded border-[var(--border)]"
              />
              Solo lo que no cuadra
            </label>
            {(activeStep === 1 || activeStep === 2 || activeStep === 3) && (
              <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={onlyFixable}
                  onChange={(event) => setOnlyFixable(event.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border)]"
                />
                Solo autoajustables
              </label>
            )}
          </section>
          )}

          {activeStep === 1 && (
            <section className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-2xl">
                    <h3 className="text-lg font-semibold">Facturación por mes</h3>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      Compara cada línea/mes de facturación del diario PBI contra el budget.
                      Marca, aplica y descarga si hay que reajustar. Lo no marcado no se toca.
                    </p>
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Desfases: {factBadCount} · Autoajustables: {factFixableCount} · Sin diario: {factUnfixableCount} · Marcadas: {selectedCount}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      ok={factSquared}
                      label={factSquared ? 'Cuadra al céntimo' : `${factBadCount} sin match`}
                    />
                    <button
                      type="button"
                      onClick={downloadFactListado}
                      disabled={filteredFactRows.length === 0}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Exportar listado
                    </button>
                    <button
                      type="button"
                      onClick={applyFactSelection}
                      disabled={selectedCount === 0}
                      className="inline-flex items-center gap-2 rounded-md bg-[var(--text-primary)] px-3 py-2 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Aplicar
                    </button>
                    <button
                      type="button"
                      onClick={downloadCurrentWorkbook}
                      disabled={!dailyWorkbook}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Descargar archivo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIgnoredRest(true);
                        setActiveStep(2);
                      }}
                      disabled={factSquared}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Ignorar el resto → COGS
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-card)]">
                <div className="border-b border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-sm font-semibold">
                  Filas sin match
                </div>
                <div className="max-h-[560px] overflow-auto">
                  <table className="w-full min-w-[1080px] border-collapse text-sm">
                    <thead className="sticky top-0 bg-white text-left text-xs text-[var(--text-secondary)]">
                      <tr>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            onChange={toggleSelectVisible}
                            disabled={visibleFixableKeys.length === 0}
                            className="h-4 w-4 rounded border-[var(--border)]"
                            title="Seleccionar visibles autoajustables"
                          />
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">
                          <button type="button" onClick={() => toggleSort('line')}>Línea</button>
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">
                          <button type="button" onClick={() => toggleSort('month')}>Mes</button>
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">
                          <button type="button" onClick={() => toggleSort('budget')}>Budget</button>
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">
                          <button type="button" onClick={() => toggleSort('diario')}>Diario</button>
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">
                          <button type="button" onClick={() => toggleSort('diff')}>Desfase</button>
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Qué hacer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFactRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-8 text-center text-[var(--text-secondary)]">
                            {factSquared ? 'Todo cuadra al céntimo.' : 'No hay filas con ese filtro.'}
                          </td>
                        </tr>
                      ) : filteredFactRows.map((row) => (
                        <tr
                          key={row.key}
                          className={`border-b border-[var(--border)] align-top ${row.fixable ? '' : 'bg-[var(--bg-soft)]'}`}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedKeys.has(row.key)}
                              disabled={!row.fixable}
                              onChange={() => toggleSelected(row.key, row.fixable)}
                              className="h-4 w-4 rounded border-[var(--border)] disabled:opacity-40"
                            />
                          </td>
                          <td className="px-3 py-2 font-medium">{row.line.replace(` · ${row.monthLabel}`, '')}</td>
                          <td className="px-3 py-2 capitalize">{row.monthLabel}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(row.budget)}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(row.diario)}</td>
                          <td className={`px-3 py-2 text-right font-mono text-xs ${Math.abs(row.diff) > CENTIMO ? 'text-[var(--danger)]' : 'text-[var(--success)]'}`}>
                            {formatCurrency(row.diff)}
                          </td>
                          <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{row.instruction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {factUnfixableCount > 0 && (
                <div className="rounded-lg border border-[var(--warning-soft)] bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning)]">
                  {factUnfixableCount} filas no tienen diario usable (gris, sin checkbox). Esas las dejas para ti o las revisas aparte.
                </div>
              )}

              {factSquared && (
                <div className="rounded-lg border border-[var(--success-soft)] bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)]">
                  Facturación cuadrada. Pasa a COGS por mes.
                </div>
              )}
            </section>
          )}

          {activeStep === 2 && (
            <section className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-2xl">
                    <h3 className="text-lg font-semibold">COGS por mes</h3>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      Compara cada línea/mes de COGS del diario PBI contra el budget.
                      Marca, aplica (mismo día + % del budget) y descarga. Lo no marcado no se toca.
                      En Fútbol Emotion · Equipaciones se escala el COGS que ya hay, para no deshacer los negativos.
                    </p>
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Desfases mes: {cogsMismatchRows.length} · Autoajustables: {cogsFixableCount} · Marcadas: {selectedCogsCount}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge ok={cogsMonthOk} label={cogsMonthOk ? 'OK' : 'Hay desfases'} />
                    <button
                      type="button"
                      onClick={downloadCogsListado}
                      disabled={filteredCogsMonthRows.length === 0}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Exportar listado
                    </button>
                    <button
                      type="button"
                      onClick={applyCogsSelection}
                      disabled={selectedCogsCount === 0}
                      className="inline-flex items-center gap-2 rounded-md bg-[var(--text-primary)] px-3 py-2 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Aplicar
                    </button>
                    <button
                      type="button"
                      onClick={downloadCurrentWorkbook}
                      disabled={!dailyWorkbook}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Descargar archivo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIgnoredCogsRest(true);
                        setActiveStep(3);
                      }}
                      disabled={cogsMonthOk}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Ignorar el resto → Celdas
                    </button>
                  </div>
                </div>
                {!factSquared && (
                  <p className="mt-3 rounded-md border border-[var(--warning-soft)] bg-[var(--warning-soft)] px-3 py-2 text-sm text-[var(--warning)]">
                    {ignoredRest
                      ? `Has ignorado el resto de facturación (${formatCurrency(remainingDiff)} pendientes). COGS usará el diario tal cual esté ahora.`
                      : 'La facturación aún no cuadra al céntimo. Conviene cerrar o ignorar el resto en Facturación.'}
                  </p>
                )}
                {cogsMonthOk && (
                  <div className="mt-3 rounded-md border border-[var(--success-soft)] bg-[var(--success-soft)] px-3 py-2 text-sm text-[var(--success)]">
                    Totales mensuales de COGS cuadrados. Pasa a celdas (huecos y %).
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="ml-2 font-medium underline"
                    >
                      Ir a celdas →
                    </button>
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-card)]">
                <div className="border-b border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-sm font-semibold">
                  Totales mensuales COGS
                </div>
                <div className="max-h-[560px] overflow-auto">
                  <table className="w-full min-w-[1080px] border-collapse text-sm">
                    <thead className="sticky top-0 bg-white text-left text-xs text-[var(--text-secondary)]">
                      <tr>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">
                          <input
                            type="checkbox"
                            checked={allVisibleCogsSelected}
                            onChange={toggleSelectVisibleCogs}
                            disabled={visibleCogsFixableKeys.length === 0}
                            className="h-4 w-4 rounded border-[var(--border)]"
                            title="Seleccionar visibles autoajustables"
                          />
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Línea</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Mes</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Budget</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Diario</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Desfase</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Qué hacer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCogsMonthRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-8 text-center text-[var(--text-secondary)]">
                            Totales mensuales de COGS cuadrados.
                          </td>
                        </tr>
                      ) : filteredCogsMonthRows.map((row) => (
                        <tr
                          key={row.key}
                          className={`border-b border-[var(--border)] align-top ${row.fixable ? '' : 'bg-[var(--bg-soft)]'}`}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedCogsKeys.has(row.key)}
                              disabled={!row.fixable}
                              onChange={() => toggleCogsSelected(row.key, row.fixable)}
                              className="h-4 w-4 rounded border-[var(--border)] disabled:opacity-40"
                            />
                          </td>
                          <td className="px-3 py-2 font-medium">{row.line.replace(` · ${row.monthLabel}`, '')}</td>
                          <td className="px-3 py-2 capitalize">{row.monthLabel}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(row.budget)}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(row.diario)}</td>
                          <td className={`px-3 py-2 text-right font-mono text-xs ${Math.abs(row.diff) > CENTIMO ? 'text-[var(--danger)]' : 'text-[var(--success)]'}`}>
                            {formatCurrency(row.diff)}
                          </td>
                          <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{row.instruction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {activeStep === 3 && (
            <section className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-2xl">
                    <h3 className="text-lg font-semibold">COGS vs facturación · por celda</h3>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      Cada celda del diario PBI: mismo día, sin huecos, COGS = facturación × % del budget.
                      Excepción: Fútbol Emotion · Equipaciones, donde los negativos restan margen y el COGS no sigue el %; ahí solo se revisa que el COGS no sea negativo.
                      Marca incidencias, aplica y descarga. Lo no marcado no se toca.
                    </p>
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Incidencias: {dayIssues.length} · Huecos: {dayGapCount} · % distinto: {dayRateCount}
                      {dayNegCogsCount > 0 ? ` · COGS negativo en negativos: ${dayNegCogsCount}` : ''}
                      {' · '}Autoajustables: {dayFixableCount} · Marcadas: {selectedDayCount}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge ok={cellsOk} label={cellsOk ? 'OK' : 'Hay incidencias'} />
                    <button
                      type="button"
                      onClick={downloadDayIssuesListado}
                      disabled={filteredDayIssues.length === 0}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Exportar listado
                    </button>
                    <button
                      type="button"
                      onClick={applyDaySelection}
                      disabled={selectedDayCount === 0}
                      className="inline-flex items-center gap-2 rounded-md bg-[var(--text-primary)] px-3 py-2 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Aplicar
                    </button>
                    <button
                      type="button"
                      onClick={downloadCurrentWorkbook}
                      disabled={!dailyWorkbook}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium transition hover:bg-[var(--bg-soft)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Download className="h-4 w-4" />
                      Descargar archivo
                    </button>
                  </div>
                </div>
                {!cogsMonthOk && (
                  <p className="mt-3 rounded-md border border-[var(--warning-soft)] bg-[var(--warning-soft)] px-3 py-2 text-sm text-[var(--warning)]">
                    {ignoredCogsRest
                      ? 'Has ignorado el resto de COGS mensuales. Las celdas se revisan sobre el diario actual.'
                      : 'Los totales mensuales de COGS aún no cuadran. Conviene cerrarlos o ignorarlos en COGS por mes.'}
                  </p>
                )}
                {cellsOk && (
                  <div className="mt-3 rounded-md border border-[var(--success-soft)] bg-[var(--success-soft)] px-3 py-2 text-sm text-[var(--success)]">
                    Celdas alineadas: mismo día, sin huecos, COGS al % del budget.
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-card)]">
                <div className="border-b border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-sm font-semibold">
                  Incidencias por celda
                  {filteredDayIssues.length > 200 ? ` · mostrando 200 de ${filteredDayIssues.length}` : ''}
                </div>
                <div className="max-h-[560px] overflow-auto">
                  <table className="w-full min-w-[1280px] border-collapse text-sm">
                    <thead className="sticky top-0 bg-white text-left text-xs text-[var(--text-secondary)]">
                      <tr>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">
                          <input
                            type="checkbox"
                            checked={allVisibleDaysSelected}
                            onChange={toggleSelectVisibleDays}
                            disabled={visibleDayFixableKeys.length === 0}
                            className="h-4 w-4 rounded border-[var(--border)]"
                            title="Seleccionar visibles autoajustables"
                          />
                        </th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Tipo</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Línea</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Fecha</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Celdas</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Facturación</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">COGS</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Esperado</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">Dif.</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 text-right font-medium">%</th>
                        <th className="border-b border-[var(--border)] px-3 py-2 font-medium">Qué hacer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDayIssues.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="px-3 py-8 text-center text-[var(--text-secondary)]">
                            Cada celda con facturación tiene COGS al % del budget (mismo día). Sin huecos.
                          </td>
                        </tr>
                      ) : filteredDayIssues.slice(0, 200).map((issue) => (
                        <tr
                          key={issue.key}
                          className={`border-b border-[var(--border)] ${issue.fixable ? '' : 'bg-[var(--bg-soft)]'}`}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedDayKeys.has(issue.key)}
                              disabled={!issue.fixable}
                              onChange={() => toggleDaySelected(issue.key, issue.fixable)}
                              className="h-4 w-4 rounded border-[var(--border)] disabled:opacity-40"
                            />
                          </td>
                          <td className="px-3 py-2 text-xs font-medium text-[var(--danger)]">{issue.type}</td>
                          <td className="px-3 py-2 text-xs font-medium">{issue.line}</td>
                          <td className="px-3 py-2 text-xs">{displayDate(issue.date)}</td>
                          <td className="px-3 py-2 font-mono text-xs">
                            {[issue.cellFact, issue.cellCogs].filter(Boolean).join(' / ') || '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            {issue.facturacion === null ? 'Vacío' : formatCurrency(issue.facturacion)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            {issue.cogs === null ? 'Vacío' : formatCurrency(issue.cogs)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            {issue.expected === null || issue.expected === undefined ? '—' : formatCurrency(issue.expected)}
                          </td>
                          <td className={`px-3 py-2 text-right font-mono text-xs ${
                            issue.diff !== null && issue.diff !== undefined && Math.abs(issue.diff) > CENTIMO
                              ? 'text-[var(--danger)]'
                              : ''
                          }`}>
                            {issue.diff === null || issue.diff === undefined ? '—' : formatCurrency(issue.diff)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            {issue.cogsRate === null || issue.cogsRate === undefined
                              ? '—'
                              : `${roundMoney(issue.cogsRate * 100)}%`}
                          </td>
                          <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{issue.instruction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
