import type { MonthData, NegativosConfig, WeeklyWeightConfig } from './budget-processor';

/**
 * Guarda la sesión del generador de budget diario en IndexedDB (en este navegador).
 * localStorage se queda corto: los cuatro pasos con todos los días del FY ocupan varios MB.
 */

export const BUDGET_SESSION_VERSION = 2;

export interface BudgetSession {
  version: number;
  savedAt: string;
  fileName: string | null;
  totalLines: number;
  currentStep: number;
  selectedMonth: string;
  step0Data: MonthData[] | null;
  step1Data: MonthData[] | null;
  step2Data: MonthData[] | null;
  step3Data: MonthData[] | null;
  closedMonths: string[];
  negativosConfig: Record<string, NegativosConfig>;
  weeklyConfig: Record<string, WeeklyWeightConfig>;
  weeklyAppliedMonths: string[];
}

const DB_NAME = 'ts-budget';
const STORE = 'sessions';
const KEY = 'diario';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadBudgetSession(): Promise<BudgetSession | null> {
  try {
    const session = await run<BudgetSession | undefined>('readonly', (store) => store.get(KEY));
    if (!session || session.version !== BUDGET_SESSION_VERSION || !session.step0Data) return null;
    return session;
  } catch {
    return null;
  }
}

export async function saveBudgetSession(session: BudgetSession): Promise<boolean> {
  try {
    await run('readwrite', (store) => store.put(session, KEY));
    return true;
  } catch {
    return false;
  }
}

export async function clearBudgetSession(): Promise<void> {
  try {
    await run('readwrite', (store) => store.delete(KEY));
  } catch {
    // Sin almacenamiento disponible no hay nada que borrar.
  }
}
