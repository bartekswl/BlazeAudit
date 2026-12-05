import { app, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DATABASE_BACKUP_EXTENSION,
  type DatabaseBackupExportResult,
} from '../../shared/databaseBackup';
import { requireSessionKeyX } from '../auth/session';
import { readManifest } from '../auth/store';
import { getDatabase } from '../db/connection';
import { LATEST_SCHEMA_VERSION } from '../db/migrations';
import { accountDir } from '../db/paths';
import { buildBackupFile } from './format';
import { readFileEntry } from './pack';
import { buildSettingsPayloadEntry } from './settingsPayload';
import { computeLocalDataStamp, listBackupSourceFiles, normalizeAccountEmail } from './stamp';

const SKIP_RAW_SETTINGS = new Set(['settings.bin', 'settings.json']);

function checkpointDatabase(): void {
  try {
    getDatabase().pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    /* best effort — copy still proceeds */
  }
}

function snapshotDatabaseToTemp(): string {
  const tempDb = path.join(accountDir(), `.backup-snapshot-${randomUUID()}.db`);
  const escaped = tempDb.replace(/'/g, "''");
  try {
    getDatabase().exec(`VACUUM INTO '${escaped}'`);
  } catch (error) {
    fs.rmSync(tempDb, { force: true });
    throw error;
  }
  return tempDb;
}

export function buildDatabaseSnapshot(includeEmailRecovery: boolean): {
  file: Buffer;
  createdAt: string;
  dataStamp: string;
} {
  const manifest = readManifest();
  if (!manifest?.email) throw new Error('No active account.');
  const keyX = requireSessionKeyX();
  checkpointDatabase();
  const createdAt = new Date().toISOString();
  const dataStamp = computeLocalDataStamp();
  let tempDb: string | null = null;
  try {
    tempDb = snapshotDatabaseToTemp();
    const entries = [];
    entries.push(readFileEntry(tempDb, 'blazeaudit.db'));

    for (const file of listBackupSourceFiles(accountDir())) {
      if (file.relativePath === 'blazeaudit.db') continue;
      // Prefer logical settings payload — raw settings.bin is machine-sealed.
      if (SKIP_RAW_SETTINGS.has(file.relativePath)) continue;
      entries.push(readFileEntry(file.absolutePath, file.relativePath));
    }
    entries.push(buildSettingsPayloadEntry());

    const file = buildBackupFile({
      header: {
        accountEmail: normalizeAccountEmail(manifest.email),
        schemaVersion: LATEST_SCHEMA_VERSION,
        createdAt,
        dataStamp,
        appVersion: app.getVersion(),
      },
      entries,
      keyX,
      includeEmailRecovery,
    });

    return { file, createdAt, dataStamp };
  } finally {
    if (tempDb && fs.existsSync(tempDb)) {
      try {
        fs.unlinkSync(tempDb);
      } catch {
        /* ignore */
      }
    }
  }
}

export async function exportDatabaseBackup(): Promise<DatabaseBackupExportResult> {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Export database backup',
    defaultPath: `BlazeAudit-backup-${new Date().toISOString().slice(0, 10)}.${DATABASE_BACKUP_EXTENSION}`,
    filters: [
      { name: 'BlazeAudit backup', extensions: [DATABASE_BACKUP_EXTENSION] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (canceled || !filePath) return { saved: false };
  const { file, createdAt, dataStamp } = buildDatabaseSnapshot(true);
  fs.writeFileSync(filePath, file);
  return { saved: true, filePath, createdAt, dataStamp };
}
