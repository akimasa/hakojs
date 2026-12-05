import { type FormEvent, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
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
  const { locale, resolveApiError } = useI18n();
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
        errCode?: string;
        err?: string;
      };
      if (res.ok && body.bbs) {
        localStorage.setItem("lbbs_name", name);
        setMessage("");
        onUpdateBbs(body.bbs);
        setStatusMsg(locale.ui.bbs.postedOk);
      } else {
        setStatusMsg(resolveApiError(body, locale.ui.bbs.postFailed));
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
        errCode?: string;
        err?: string;
      };
      if (res.ok && body.bbs) {
        onUpdateBbs(body.bbs);
        setStatusMsg(locale.ui.bbs.deletedOk);
      } else {
        setStatusMsg(resolveApiError(body, locale.ui.bbs.deleteFailed));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-4">
      <hr />
      <div className="big center">
        <span className="name">{locale.format.islandName(islandName)}</span>
        {locale.ui.bbs.titleSuffix}
      </div>
      {statusMsg && <p className="center">{statusMsg}</p>}
      <form onSubmit={handlePost} className="my-2 flex justify-center">
        <table>
          <thead>
            <tr>
              <th>{locale.ui.bbs.nameCol}</th>
              <th>{locale.ui.bbs.messageCol}</th>
              <th>{locale.ui.bbs.actionCol}</th>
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
                <input
                  type="submit"
                  value={locale.ui.bbs.postButton}
                  disabled={submitting}
                />
              </td>
            </tr>
            {mode === "owner" && (
              <tr>
                <td>
                  {locale.ui.bbs.passwordLabel}
                  <input
                    type="password"
                    size={16}
                    value={effectivePassword}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </td>
                <td colSpan={2}>
                  {locale.ui.bbs.indexLabel}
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
                    {locale.ui.bbs.deleteButton}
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
              <th>{locale.ui.bbs.indexCol}</th>
              <th>{locale.ui.bbs.entriesCol}</th>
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
                      // mode === 0: 観光者 / mode !== 0: 島主
                      <span
                        className={
                          parsed.mode === 0 ? "lbbs-tourist" : "lbbs-owner"
                        }
                      >
                        {parsed.name} &gt; {parsed.message}
                      </span>
                    ) : (
                      <span className="text-[#888888]">
                        {locale.ui.bbs.emptyEntry}
                      </span>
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
