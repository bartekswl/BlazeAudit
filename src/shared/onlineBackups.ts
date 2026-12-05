export const BACKUP_DESCRIPTION_LIMIT = 500;

export type OnlineBackup = {
  id: string;
  key_id: string;
  format_version: 2;
  status: 'ready';
  snapshot_at: string;
  ready_at: string;
  size_bytes: number;
  sha256: string;
  description: string | null;
  source_device_name: string;
};

export type OnlineBackupPage = { items: OnlineBackup[]; next_cursor: string | null };

export type OnlineBackupAccount = {
  id: string;
  email: string;
  active_device_count: number;
  max_active_devices: number;
};

export type BackupRestoreRecord = {
  source: 'Local' | 'Online';
  snapshotAt: string;
  restoredAt: string;
  recoveryPath?: string;
};
