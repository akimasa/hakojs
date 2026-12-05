import { type FormEvent, useState } from "react";
import { apiClient, type SummarySettings } from "../lib/api";

interface LocalBbsProps {
  islandId: number;
  islandName: string;
  bbs: string[];
  settings: SummarySettings;
  mode: "tourist" | "owner";
  ownerPassword?: string;
  onUpdateBbs: (nextBbs: string[]) => void;
}

interface ParsedBbsEntry {
  mode: number;
  name: string;
  message: string;
}

function parseBbsLine(line: string): ParsedBbsEntry | null {
  const match = line.match(/^([0-9]+)>([^>]*)>(.*)$/);
  if (!match) return null;
  if (!match[2] && !match[3]) return null;
  return {
    mode: Number.parseInt(match[1], 10),
    name: match[2],
    message: match[3],
  };
}

export function LocalBbs({
  islandId,
  islandName,
  bbs,
  settings,
  mode,
  ownerPassword,
  onUpdateBbs,
}: LocalBbsProps) {
  const [name, setName] = useState(
    () => localStorage.getItem("lbbs_name") ?? "",
  );
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState(ownerPassword ?? "");
  const [deleteIdx, setDeleteIdx] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (settings.useLbbs <= 0) {
    return null;
  }

  const effectivePassword = mode === "owner" ? (ownerPassword ?? password) : "";

  async function handlePost(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await apiClient.api.island[":id"].bbs.$post({
        param: { id: String(islandId) },
        json: {
          mode,
          name,
          message,
          password: mode === "owner" ? effectivePassword : undefined,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        bbs?: string[];
        err?: string;
      };
      if (res.ok && body.bbs) {
        localStorage.setItem("lbbs_name", name);
        setMessage("");
        onUpdateBbs(body.bbs);
        setStatusMsg("記帳を行いました");
      } else {
        setStatusMsg(body.err ?? "記帳に失敗しました。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await apiClient.api.island[":id"].bbs.delete.$post({
        param: { id: String(islandId) },
        json: {
          index: deleteIdx,
          password: effectivePassword,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        bbs?: string[];
        err?: string;
      };
      if (res.ok && body.bbs) {
        onUpdateBbs(body.bbs);
        setStatusMsg("記帳内容を削除しました");
      } else {
        setStatusMsg(body.err ?? "削除に失敗しました。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-4">
      <hr />
      <div className="big center">
        <span className="name">{islandName}島</span>観光者通信
      </div>
      {statusMsg && <p className="center">{statusMsg}</p>}
      <form onSubmit={handlePost} className="my-2 flex justify-center">
        <table>
          <thead>
            <tr>
              <th>名前</th>
              <th>内容</th>
              <th>動作</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <input
                  type="text"
                  size={24}
                  maxLength={32}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </td>
              <td>
                <input
                  type="text"
                  size={50}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </td>
              <td>
                <input type="submit" value="記帳する" disabled={submitting} />
              </td>
            </tr>
            {mode === "owner" && (
              <tr>
                <td>
                  パスワード：
                  <input
                    type="password"
                    size={16}
                    value={effectivePassword}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </td>
                <td colSpan={2}>
                  番号：
                  <select
                    value={deleteIdx}
                    onChange={(e) => setDeleteIdx(Number(e.target.value))}
                  >
                    {Array.from({ length: settings.lbbsMax }, (_, idx) => (
                      <option key={idx} value={idx}>
                        {idx + 1}
                      </option>
                    ))}
                  </select>{" "}
                  <button
                    type="button"
                    className="classic-btn"
                    disabled={submitting}
                    onClick={handleDelete}
                  >
                    削除する
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </form>

      <div className="flex justify-center">
        <table>
          <thead>
            <tr>
              <th>番号</th>
              <th>記帳内容</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: settings.lbbsMax }, (_, idx) => {
              const raw = bbs[idx] ?? "0>>";
              const parsed = parseBbsLine(raw);
              return (
                <tr key={idx}>
                  <td className="center number">{idx + 1}</td>
                  <td>
                    {parsed ? (
                      <span
                        className={
                          parsed.mode === 0 ? "lbbs-tourist" : "lbbs-owner"
                        }
                      >
                        {parsed.name} &gt; {parsed.message}
                      </span>
                    ) : (
                      <span className="text-[#888888]">(空)</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
