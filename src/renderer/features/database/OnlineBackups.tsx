import { useCallback, useEffect, useState } from 'react';
import { Cloud } from 'lucide-react';
import {
  BACKUP_DESCRIPTION_LIMIT,
  type BackupRestoreRecord,
  type OnlineBackupAccount,
  type OnlineBackupPage,
} from '../../../shared/onlineBackups';

const button =
  'rounded-lg border border-white/10 px-3 py-2 text-sm text-neutral-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40';
const input =
  'rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-neutral-200 placeholder:text-neutral-500';

type BackupAction = 'show' | 'upload';

function date(value: string): string {
  return new Date(value).toLocaleString();
}

export function OnlineBackups() {
  const api = window.blazeaudit.database;
  const [account, setAccount] = useState<OnlineBackupAccount | null>(null);
  const [page, setPage] = useState<OnlineBackupPage | null>(null);
  const [lastRestore, setLastRestore] = useState<BackupRestoreRecord | null>(null);
  const [password, setPassword] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<BackupAction | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
          : 'Online backup action failed.',
      );
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void api
      .lastRestore()
      .then(setLastRestore)
      .catch(() => undefined);
  }, [api]);

  const disabled = busy !== null;

  const perform = async (action: BackupAction) => {
    if (action === 'show') {
      setPage(await api.onlineBackups());
      return;
    }
    const backup = await api.createOnlineBackup(description);
    setPage(
      (value) =>
        value && {
          ...value,
          items: [backup, ...value.items.filter((item) => item.id !== backup.id)],
        },
    );
    setDescription('');
    setMessage('Backup uploaded.');
  };

  const start = (action: BackupAction) => {
    const label = action === 'show' ? 'Loading backups…' : 'Uploading encrypted backup…';
    void run(label, async () => {
      const linked = await api.onlineAccount();
      setAccount(linked);
      if (!linked) {
        setPage(null);
        setPendingAction(action);
        return;
      }
      await perform(action);
    });
  };

  return (
    <section
      className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-5"
      aria-busy={disabled}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-3 text-sm font-medium text-neutral-200">
          <Cloud className="size-5 text-neutral-400" aria-hidden="true" />
          Online backups
        </h3>
        <button
          type="button"
          className={button}
          disabled={disabled || pendingAction !== null}
          onClick={() => start('show')}
        >
          Show backups
        </button>
      </div>
      {lastRestore && (
        <p className="text-xs text-neutral-400">
          Last restored from {lastRestore.source} on {date(lastRestore.restoredAt)}. Snapshot
          created {date(lastRestore.snapshotAt)}.
          {lastRestore.recoveryPath && (
            <span className="block" title={lastRestore.recoveryPath}>
              Previous data is in the restore-recovery folder inside your data folder.
            </span>
          )}
        </p>
      )}
      {busy && (
        <p role="status" className="text-xs text-neutral-400">
          {busy}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-emerald-400">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {account && (
        <p className="text-xs text-neutral-400">
          {account.email} • {account.active_device_count} of {account.max_active_devices} devices
        </p>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          start('upload');
        }}
      >
        <label className="flex flex-1 flex-col gap-1 text-xs text-neutral-400">
          Backup note (optional)
          <input
            className={input}
            value={description}
            maxLength={BACKUP_DESCRIPTION_LIMIT}
            disabled={disabled || pendingAction !== null}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <button className={button} disabled={disabled || pendingAction !== null}>
          Back up online
        </button>
      </form>
      {pendingAction && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run('Connecting this device…', async () => {
              try {
                setAccount(await api.connectOnline(password));
                setPendingAction(null);
                setBusy(
                  pendingAction === 'show' ? 'Loading backups…' : 'Uploading encrypted backup…',
                );
                await perform(pendingAction);
              } finally {
                setPassword('');
              }
            });
          }}
        >
          <label className="flex flex-1 flex-col gap-1 text-xs text-neutral-400">
            BlazeAudit account password
            <input
              className={input}
              type="password"
              value={password}
              autoComplete="current-password"
              maxLength={1024}
              required
              disabled={disabled}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button className={button} disabled={disabled || !password}>
            {pendingAction === 'show' ? 'Connect and show backups' : 'Connect and upload'}
          </button>
          <button
            type="button"
            className={button}
            disabled={disabled}
            onClick={() => {
              setPendingAction(null);
              setPassword('');
            }}
          >
            Cancel
          </button>
        </form>
      )}
      {page && (
        <>
          {page.items.length === 0 ? (
            <p className="text-sm text-neutral-400">No online backups yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-neutral-300">
                <thead className="border-b border-white/10 text-neutral-400">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Snapshot
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Uploaded
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Machine
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Note
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {page.items.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-3 pr-3 whitespace-nowrap">{date(entry.snapshot_at)}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{date(entry.ready_at)}</td>
                      <td className="max-w-28 py-3 pr-3 break-words">
                        {entry.source_device_name || 'Unknown'}
                      </td>
                      <td className="min-w-36 py-3 pr-3 break-words whitespace-pre-wrap">
                        {editing?.id === entry.id ? (
                          <form
                            className="space-y-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void run('Saving note…', async () => {
                                const updated = await api.updateOnlineNote(entry.id, editing.value);
                                setPage(
                                  (value) =>
                                    value && {
                                      ...value,
                                      items: value.items.map((item) =>
                                        item.id === updated.id ? updated : item,
                                      ),
                                    },
                                );
                                setEditing(null);
                              });
                            }}
                          >
                            <input
                              className={`${input} w-full`}
                              aria-label="Backup note"
                              value={editing.value}
                              maxLength={BACKUP_DESCRIPTION_LIMIT}
                              disabled={disabled}
                              onChange={(event) =>
                                setEditing({ id: entry.id, value: event.target.value })
                              }
                            />
                            <div className="flex gap-2">
                              <button className={button} disabled={disabled}>
                                Save
                              </button>
                              <button
                                className={button}
                                type="button"
                                disabled={disabled}
                                onClick={() => setEditing(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          entry.description || '—'
                        )}
                      </td>
                      <td className="py-3">
                        <div className="flex gap-2 whitespace-nowrap">
                          <button
                            type="button"
                            className={button}
                            disabled={disabled}
                            onClick={() =>
                              void run('Downloading backup…', async () => {
                                if (await api.restoreOnlineBackup(entry.id))
                                  window.location.reload();
                              })
                            }
                          >
                            Restore
                          </button>
                          <button
                            type="button"
                            className={button}
                            disabled={disabled}
                            onClick={() =>
                              setEditing({ id: entry.id, value: entry.description ?? '' })
                            }
                          >
                            Edit note
                          </button>
                          <button
                            type="button"
                            className={button}
                            disabled={disabled}
                            onClick={() =>
                              void run('Removing backup…', async () => {
                                if (!(await api.removeOnlineBackup(entry.id))) return;
                                setPage(
                                  (value) =>
                                    value && {
                                      ...value,
                                      items: value.items.filter((item) => item.id !== entry.id),
                                    },
                                );
                                setMessage('Online backup removed.');
                              })
                            }
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {page.next_cursor && (
            <button
              type="button"
              className={button}
              disabled={disabled}
              onClick={() =>
                void run('Loading more backups…', async () => {
                  const next = await api.onlineBackups(page.next_cursor ?? undefined);
                  setPage(
                    (value) =>
                      value && {
                        items: [...value.items, ...next.items],
                        next_cursor: next.next_cursor,
                      },
                  );
                })
              }
            >
              Load more
            </button>
          )}
        </>
      )}
    </section>
  );
}
