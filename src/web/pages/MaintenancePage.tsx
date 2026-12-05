import { type FormEvent, useState } from "react";
import { apiClient, type MaintenanceStatusResponse } from "../lib/api";

export function MaintenancePage() {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<MaintenanceStatusResponse | null>(null);
  const [epochSecInput, setEpochSecInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshStatus(pw: string) {
    const res = await apiClient.api.maintenance.status.$post({
      json: { password: pw },
    });
    if (!res.ok) {
      const err = (await res.json()) as { err?: string };
      setErrorMsg(err.err ?? "認証に失敗しました。");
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
        const err = (await res.json()) as { err?: string };
        setErrorMsg(err.err ?? "初期化に失敗しました。");
        return;
      }
      setMessage("ゲームデータを初期化しました。");
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTime(e: FormEvent) {
    e.preventDefault();
    const sec = Number.parseInt(epochSecInput, 10);
    if (Number.isNaN(sec) || sec < 0) {
      setErrorMsg("有効なUNIX秒を入力してください。");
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
        const err = (await res.json()) as { err?: string };
        setErrorMsg(err.err ?? "更新時間の変更に失敗しました。");
        return;
      }
      setMessage("最終更新時間を更新しました。");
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
        const err = (await res.json()) as { err?: string };
        setErrorMsg(err.err ?? "バックアップ作成に失敗しました。");
        return;
      }
      setMessage("バックアップを作成しました。");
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
        const err = (await res.json()) as { err?: string };
        setErrorMsg(err.err ?? "復元に失敗しました。");
        return;
      }
      setMessage(`バックアップ${slot}を復元しました。`);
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
        const err = (await res.json()) as { err?: string };
        setErrorMsg(err.err ?? "削除に失敗しました。");
        return;
      }
      setMessage(`バックアップ${slot}を削除しました。`);
      await refreshStatus(password);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1>箱庭諸島 メンテナンスツール</h1>
      {errorMsg && <p className="err">{errorMsg}</p>}
      {message && <p>{message}</p>}

      <form onSubmit={handleLogin} className="mb-4">
        <label>
          マスターパスワード：
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>{" "}
        <input
          type="submit"
          value={busy ? "読み込み中..." : "状態を取得"}
          disabled={busy}
        />
      </form>

      {status && (
        <div>
          <hr />
          <h2>現役データ</h2>
          <p>
            ターン：{status.islandTurn} / 登録島数：{status.islandCount}
          </p>
          <p>
            最終更新時間：{new Date(status.islandLastTime).toLocaleString()}
          </p>

          <form onSubmit={handleUpdateTime} className="my-2">
            1970年1月1日から{" "}
            <input
              type="text"
              size={16}
              value={epochSecInput}
              onChange={(e) => setEpochSecInput(e.target.value)}
            />{" "}
            秒 <input type="submit" value="秒指定で変更" disabled={busy} />
          </form>

          <div className="space-x-2 my-3">
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleCreateBackup}
            >
              バックアップを作成
            </button>
            <button
              type="button"
              className="classic-btn"
              disabled={busy}
              onClick={handleReset}
            >
              新しいデータを作る（初期化）
            </button>
          </div>

          <hr />
          <h2>バックアップ一覧</h2>
          {status.backups.length === 0 ? (
            <p>バックアップはありません。</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>スロット</th>
                  <th>ターン</th>
                  <th>最終更新時間</th>
                  <th>作成日時</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {status.backups.map((b) => (
                  <tr key={b.slot}>
                    <td>バックアップ{b.slot}</td>
                    <td>{b.turn}</td>
                    <td>{new Date(b.islandLastTime).toLocaleString()}</td>
                    <td>{new Date(b.createdAt).toLocaleString()}</td>
                    <td className="space-x-2">
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleRestoreBackup(b.slot)}
                      >
                        このデータを現役に
                      </button>
                      <button
                        type="button"
                        className="classic-btn"
                        disabled={busy}
                        onClick={() => handleDeleteBackup(b.slot)}
                      >
                        削除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
