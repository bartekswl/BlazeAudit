import { safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BackupRestoreRecord } from '../../shared/onlineBackups';
import { accountDir } from '../db/paths';

function recordPath(): string {
  return path.join(accountDir(), 'last-restore.bin');
}

export function readRestoreRecord(): BackupRestoreRecord | null {
  try {
    const file = recordPath();
    if (!existsSync(file)) return null;
    return JSON.parse(safeStorage.decryptString(readFileSync(file))) as BackupRestoreRecord;
  } catch {
    return null;
  }
}

export function saveRestoreRecord(source: BackupRestoreRecord['source'], snapshotAt: string, recoveryPath: string): void {
  const record: BackupRestoreRecord = { source, snapshotAt, recoveryPath, restoredAt: new Date().toISOString() };
  try {
    writeFileSync(recordPath(), safeStorage.encryptString(JSON.stringify(record)));
  } catch {
    console.warn('[backup] Could not save restore history.');
  }
}
