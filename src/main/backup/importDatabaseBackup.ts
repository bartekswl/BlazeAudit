import { dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DATABASE_BACKUP_EXTENSION,
  type DatabaseBackupApplyResult,
  type DatabaseBackupInspectResult,
} from '../../shared/databaseBackup';
import { requireSessionKeyX, unlockDatabaseWithKey } from '../auth/session';
import { clearAuthStatusCache } from '../auth/statusCache';
import { readManifest } from '../auth/store';
import { closeDatabase } from '../db/connection';
import { accountDir } from '../db/paths';
import { seedDefaultTemplates } from '../db/seedTemplates';
import { buildDatabaseSnapshot } from './exportDatabaseBackup';
import { compareBackupRecency, openBackupForAccount, readBackupHeader } from './format';
import { resolvePackedPath, type PackedEntry } from './pack';
import { rekeyDatabaseFile } from './rekeyDatabase';
import { saveRestoreRecord } from './restoreRecord';
import {
  installSettingsFromBackupEntries,
  SETTINGS_PAYLOAD_RELATIVE_PATH,
} from './settingsPayload';
import { computeLocalDataStamp, normalizeAccountEmail } from './stamp';

const SETTINGS_ENTRY_PATHS = new Set([
  'settings.bin',
  'settings.json',
  SETTINGS_PAYLOAD_RELATIVE_PATH,
]);

function assertSameAccount(backupEmail: string): void {
  const manifest = readManifest();
  if (!manifest?.email) throw new Error('No active account.');
  if (normalizeAccountEmail(manifest.email) !== normalizeAccountEmail(backupEmail)) {
    throw new Error(
      'This backup belongs to a different account. Import only works for the same email.',
    );
  }
}

export async function inspectDatabaseBackup(): Promise<DatabaseBackupInspectResult> {
  requireSessionKeyX();
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Import database backup',
    properties: ['openFile'],
    filters: [
      { name: 'BlazeAudit backup', extensions: [DATABASE_BACKUP_EXTENSION] },
      { name: 'All files', extensions: ['*'] },
    ],
  });

  if (canceled || filePaths.length === 0) return { canceled: true };

  const filePath = filePaths[0];
  const raw = fs.readFileSync(filePath);
  const header = readBackupHeader(raw);
  assertSameAccount(header.accountEmail);

  // Must open under this email (local key X or email-bound recovery).
  openBackupForAccount(raw, requireSessionKeyX());

  const localDataStamp = computeLocalDataStamp();
  const recency = compareBackupRecency(header.dataStamp, localDataStamp);

  return {
    canceled: false,
    filePath,
    header,
    localDataStamp,
    recency,
    sameAccount: true,
  };
}

function restoreEntries(entries: PackedEntry[]): PackedEntry[] {
  const seenPaths = new Set<string>();
  return entries.map((entry) => {
    const relativePath = entry.relativePath.replaceAll('\\', '/');
    const segments = relativePath.split('/');
    const assetPath = relativePath.startsWith('assets/') && segments.every((segment) => (
      segment && !/[<>:"|?*\x00-\x1f]/.test(segment) && !/[. ]$/.test(segment)
    ));
    if (relativePath !== 'blazeaudit.db' && !SETTINGS_ENTRY_PATHS.has(relativePath) && !assetPath) {
      throw new Error('Backup contains a file outside the database, settings, and assets.');
    }
    const comparablePath = relativePath.toLowerCase();
    if (seenPaths.has(comparablePath)) throw new Error('Backup contains duplicate file paths.');
    seenPaths.add(comparablePath);
    return { ...entry, relativePath };
  });
}

function saveRecoveryBackup(root: string): string {
  const { file } = buildDatabaseSnapshot(false);
  const recoveryDir = path.join(root, 'restore-recovery');
  fs.mkdirSync(recoveryDir, { recursive: true });
  const date = new Date().toISOString().replaceAll(':', '-');
  const recoveryPath = path.join(recoveryDir, `Before-restore-${date}-${randomUUID()}.${DATABASE_BACKUP_EXTENSION}`);
  const temporary = `${recoveryPath}.tmp`;
  try {
    fs.writeFileSync(temporary, file, { flag: 'wx', flush: true });
    fs.renameSync(temporary, recoveryPath);
    return recoveryPath;
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function removeDbSidecars(root: string): void {
  for (const name of ['blazeaudit.db', 'blazeaudit.db-wal', 'blazeaudit.db-shm']) {
    const full = path.join(root, name);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }
}

export async function applyDatabaseBackup(filePath: string): Promise<DatabaseBackupApplyResult> {
  if (!filePath || typeof filePath !== 'string') {
    return { applied: false, reason: 'canceled' };
  }

  const raw = fs.readFileSync(filePath);
  return applyRestore(raw, filePath, 'Local');
}

export function applyRestore(
  raw: Buffer,
  filePath: string,
  source: 'Local' | 'Online',
): DatabaseBackupApplyResult {
  const localKeyX = requireSessionKeyX();
  const header = readBackupHeader(raw);
  assertSameAccount(header.accountEmail);

  const localDataStamp = computeLocalDataStamp();
  const recency = compareBackupRecency(header.dataStamp, localDataStamp);
  const { entries: archiveEntries, sourceKeyX } = openBackupForAccount(raw, localKeyX);
  const entries = restoreEntries(archiveEntries);

  const incomingDb = entries.find((e) => e.relativePath === 'blazeaudit.db');
  if (!incomingDb) throw new Error('Backup is missing the database file.');

  const root = accountDir();
  const safetyRoot = path.join(root, '.backup-import-safety');
  if (fs.existsSync(safetyRoot)) {
    throw new Error('A previous restore left a recovery copy. Recover that copy before restoring again.');
  }
  fs.mkdirSync(safetyRoot);

  const preserveRelative = new Set([
    'blazeaudit.db',
    'blazeaudit.db-wal',
    'blazeaudit.db-shm',
    'settings.bin',
    'settings.json',
  ]);

  let databaseClosed = false;
  let snapshotComplete = false;
  let keepRecoveryCopy = false;
  try {
    const stagingRoot = path.join(safetyRoot, 'incoming');
    fs.mkdirSync(stagingRoot);
    const stagedDatabase = path.join(stagingRoot, 'blazeaudit.db');
    fs.writeFileSync(stagedDatabase, incomingDb.data, { flag: 'wx' });
    rekeyDatabaseFile(sourceKeyX, localKeyX, stagedDatabase);
    for (const entry of entries) {
      if (!entry.relativePath.startsWith('assets/')) continue;
      const target = resolvePackedPath(stagingRoot, entry.relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.data, { flag: 'wx' });
    }
    const recoveryPath = saveRecoveryBackup(root);
    closeDatabase();
    databaseClosed = true;

    // Snapshot current data for rollback.
    for (const name of preserveRelative) {
      const src = path.join(root, name);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(safetyRoot, name));
      }
    }
    const assetsSrc = path.join(root, 'assets');
    if (fs.existsSync(assetsSrc)) {
      fs.cpSync(assetsSrc, path.join(safetyRoot, 'assets'), { recursive: true });
    }
    snapshotComplete = true;

    removeDbSidecars(root);
    for (const name of ['settings.bin', 'settings.json'] as const) {
      const full = path.join(root, name);
      if (fs.existsSync(full)) fs.unlinkSync(full);
    }
    fs.rmSync(path.join(root, 'assets'), { recursive: true, force: true });
    fs.renameSync(stagedDatabase, path.join(root, 'blazeaudit.db'));
    const stagedAssets = path.join(stagingRoot, 'assets');
    if (fs.existsSync(stagedAssets)) {
      fs.renameSync(stagedAssets, path.join(root, 'assets'));
    }
    installSettingsFromBackupEntries(root, entries);

    unlockDatabaseWithKey(localKeyX);
    // Finish template seed on this tick before the renderer reloads — otherwise
    // deferred seed blocks the main process and boot stays on "Loading…".
    seedDefaultTemplates();
    clearAuthStatusCache();
    saveRestoreRecord(source, header.createdAt, recoveryPath);

    return { applied: true, filePath, recency, recoveryPath };
  } catch (error) {
    if (!snapshotComplete) {
      if (databaseClosed) unlockDatabaseWithKey(localKeyX);
      throw error;
    }
    // Best-effort rollback to pre-import snapshot.
    try {
      closeDatabase();
      removeDbSidecars(root);
      for (const name of ['settings.bin', 'settings.json'] as const) {
        const full = path.join(root, name);
        if (fs.existsSync(full)) fs.unlinkSync(full);
      }
      fs.rmSync(path.join(root, 'assets'), { recursive: true, force: true });

      for (const name of preserveRelative) {
        const src = path.join(safetyRoot, name);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(root, name));
      }
      const assetsSafety = path.join(safetyRoot, 'assets');
      if (fs.existsSync(assetsSafety)) {
        fs.cpSync(assetsSafety, path.join(root, 'assets'), { recursive: true });
      }
      unlockDatabaseWithKey(localKeyX);
    } catch (rollbackError) {
      keepRecoveryCopy = true;
      console.error('[backup] rollback failed:', rollbackError);
    }
    throw error;
  } finally {
    if (!keepRecoveryCopy && fs.existsSync(safetyRoot)) {
      try {
        fs.rmSync(safetyRoot, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  }
}
