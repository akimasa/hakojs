import { type FormEvent, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type MaintenanceStatusResponse } from "../lib/api";

export function MaintenancePage() {
  const { locale, resolveApiError } = useI18n();
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<MaintenanceStatusResponse | null>(null);
  const [epochSecInput, setEpochSecInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [targetId, setTargetId] = useState("1");
  const [punishKind, setPunishKind] = useState("0");
  const [bfName, setBfName] = useState("BF1");
  const [lockOn, setLockOn] = useState(false);

  async function refreshStatus(pw: string) {
    const res = await apiClient.api.maintenance.status.$post({
      json: { password: pw },
    });
    if (!res.ok) {
      const err = (await res.json()) as { errCode?: string; err?: string };
      setErrorMsg(resolveApiError(err, locale.ui.maintenancePage.authFailed));
      setStatus(null);
      return;
    }
    const body = await res.json();
    setStatus(body);
    setEpochSecInput(String(Math.floor(body.islandLastTime / 1000)));
    setErrorMsg(null);
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.reset.$post({
        json: { password },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.resetFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.resetSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTime(e: FormEvent) {
    e.preventDefault();
    const sec = Number.parseInt(epochSecInput, 10);
    if (Number.isNaN(sec) || sec < 0) {
      setErrorMsg(locale.ui.maintenancePage.invalidUnixSeconds);
      return;
    }
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.time.$post({
        json: { password, islandLastTime: sec * 1000 },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.timeUpdateFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.timeUpdateSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBackup() {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.create.$post({
        json: { password },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupCreateFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupCreateSuccess);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackup(slot: number) {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.restore.$post({
        json: { password, slot },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupRestoreFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupRestoreSuccess(slot));
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBackup(slot: number) {
    setBusy(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiClient.api.maintenance.backup.delete.$post({
        json: { password, slot },
      });
      if (!res.ok) {
        const err = (await res.json()) as { errCode?: string; err?: string };
        setErrorMsg(
          resolveApiError(err, locale.ui.maintenancePage.backupDeleteFailed),
        );
        return;
      }
      setMessage(locale.ui.maintenancePage.backupDeleteSuccess(slot));
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1>{locale.ui.maintenancePage.title}</h1>
      {errorMsg && <p className="err">{errorMsg}</p>}
      {message && <p>{message}</p>}

      <form onSubmit={handleLogin} className="mb-4">
        <label>
          {locale.ui.maintenancePage.masterPasswordLabel}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>{" "}
        <input
          type="submit"
          value={
            busy
              ? locale.ui.maintenancePage.fetchingStatus
              : locale.ui.maintenancePage.fetchStatus
          }
          disabled={busy}
        />
      </form>

      {status && (
        <div>
          <hr />
          <h2>{locale.ui.maintenancePage.activeDataHeading}</h2>
          <p>
            {locale.ui.maintenancePage.statusSummary(
              status.islandTurn,
              status.islandCount,
            )}
          </p>
          <p>
            {locale.ui.maintenancePage.lastUpdatedLabel}
            {new Date(status.islandLastTime).toLocaleString(locale.dateLocale)}
          </p>

          <form onSubmit={handleUpdateTime} className="my-2">
            {locale.ui.maintenancePage.epochPrefix}
            <input
              type="text"
              size={16}
              value={epochSecInput}
              onChange={(e) => setEpochSecInput(e.target.value)}
            />
            {locale.ui.maintenancePage.epochUnitAndSubmit}
            <input
              type="submit"
              value={locale.ui.maintenancePage.updateTimeButton}
              disabled={busy}
            />
          </form>

          <div className="space-x-2 my-3">
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleCreateBackup}
            >
              {locale.ui.maintenancePage.createBackupButton}
            </button>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleReset}
            >
              {locale.ui.maintenancePage.resetButton}
            </button>
          </div>

          <hr />
          <h2>{locale.ui.maintenancePage.backupsHeading}</h2>
          {status.backups.length === 0 ? (
            <p>{locale.ui.maintenancePage.noBackups}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.maintenancePage.colSlot}</th>
                  <th>{locale.ui.maintenancePage.colTurn}</th>
                  <th>{locale.ui.maintenancePage.colLastUpdated}</th>
                  <th>{locale.ui.maintenancePage.colCreatedAt}</th>
                  <th>{locale.ui.maintenancePage.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {status.backups.map((b) => (
                  <tr key={b.slot}>
                    <td>{locale.ui.maintenancePage.backupSlotLabel(b.slot)}</td>
                    <td>{b.turn}</td>
                    <td>
                      {new Date(b.islandLastTime).toLocaleString(
                        locale.dateLocale,
                      )}
                    </td>
                    <td>
                      {new Date(b.createdAt).toLocaleString(locale.dateLocale)}
                    </td>
                    <td className="space-x-2">
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleRestoreBackup(b.slot)}
                      >
                        {locale.ui.maintenancePage.restoreButton}
                      </button>
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleDeleteBackup(b.slot)}
                      >
                        {locale.ui.maintenancePage.deleteButton}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <hr className="my-3" />
          <h2>Admin Controls (Phase 5)</h2>
          <div className="space-y-2 my-2">
            <div className="space-x-2">
              <label>
                Target Island ID:{" "}
                <input
                  type="number"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-20"
                />
              </label>
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance.freeze.$post({
                    json: { password, islandId: Number(targetId) },
                  });
                  setMessage(res.ok ? "Freeze toggled" : "Freeze failed");
                }}
              >
                Freeze / Unfreeze
              </button>
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance.present.$post({
                    json: { password, islandId: Number(targetId), slot: 0 },
                  });
                  setMessage(res.ok ? "Present sent" : "Present failed");
                }}
              >
                Send Present
              </button>
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance[
                    "force-delete"
                  ].$post({
                    json: { password, islandId: Number(targetId) },
                  });
                  setMessage(res.ok ? "Force deleted" : "Delete failed");
                  await refreshStatus(password);
                }}
              >
                Force Delete
              </button>
            </div>
            <div className="space-x-2">
              <input
                type="number"
                value={punishKind}
                onChange={(e) => setPunishKind(e.target.value)}
                min={0}
                max={10}
                className="w-16"
              />
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance.punish.$post({
                    json: {
                      password,
                      islandId: Number(targetId),
                      kind: Number(punishKind),
                    },
                  });
                  setMessage(res.ok ? "Punished" : "Punish failed");
                }}
              >
                Punish (0..10)
              </button>
              <input
                type="text"
                value={bfName}
                onChange={(e) => setBfName(e.target.value)}
                className="w-24"
              />
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await apiClient.api.maintenance.bf.$post({
                    json: { password, name: bfName },
                  });
                  setMessage(res.ok ? "BF created" : "BF failed");
                  await refreshStatus(password);
                }}
              >
                Create BF
              </button>
              <button
                type="button"
                className="classic-btn"
                disabled={busy}
                onClick={async () => {
                  const nextLock = !lockOn;
                  const res = await apiClient.api.maintenance.lock.$post({
                    json: { password, maintenanceLock: nextLock },
                  });
                  if (res.ok) {
                    setLockOn(nextLock);
                    setMessage(
                      nextLock ? "Maintenance Locked" : "Maintenance Unlocked",
                    );
                  }
                }}
              >
                {lockOn ? "Unlock Maintenance" : "Lock Maintenance"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
