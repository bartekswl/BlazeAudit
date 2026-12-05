import Database from 'better-sqlite3-multiple-ciphers';
import { LATEST_SCHEMA_VERSION } from '../db/migrations';
import type { Db } from '../db/types';

/**
 * Check a staged SQLCipher backup and re-encrypt it for the current account if needed.
 */
export function rekeyDatabaseFile(fromKeyX: string, toKeyX: string, filePath: string): void {
  if (!/^[0-9a-f]{64}$/i.test(fromKeyX) || !/^[0-9a-f]{64}$/i.test(toKeyX)) {
    throw new Error('Database key is malformed.');
  }

  const db = new Database(filePath) as Db;
  try {
    db.pragma("cipher='sqlcipher'");
    db.pragma(`key="x'${fromKeyX}'"`);
    const version = db.pragma('user_version', { simple: true }) as number;
    if (version < 1 || version > LATEST_SCHEMA_VERSION) {
      throw new Error('This backup uses a database version this app cannot restore.');
    }
    if (db.pragma('quick_check', { simple: true }) !== 'ok') {
      throw new Error('The backup database failed its integrity check.');
    }
    if (fromKeyX.toLowerCase() !== toKeyX.toLowerCase()) {
      db.exec(`PRAGMA rekey="x'${toKeyX}'"`);
      db.pragma(`key="x'${toKeyX}'"`);
      db.exec('SELECT count(*) FROM sqlite_master');
    }
  } finally {
    db.close();
  }
}
