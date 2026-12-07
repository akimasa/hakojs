import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type CommandItem, type IslandNameItem } from "../lib/api";

interface CampSummary {
  ally: number;
  count: number;
  totalPop: number;
  totalArea: number;
  islands: Array<{ id: number; name: string; pop: number; area: number }>;
}

interface ShareRecord {
  turn: number;
  shares: Record<number, number>;
}

export function CampPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [camps, setCamps] = useState<CampSummary[]>([]);
  const [shareHistory, setShareHistory] = useState<ShareRecord[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [hqData, setHqData] = useState<{
    ally: number;
    allies: Array<{
      id: number;
      name: string;
      money: number;
      food: number;
      ore: number;
      oil: number;
      weapon: number;
      commands?: CommandItem[];
    }>;
    bbs: Array<{ turn: number; author: string; message: string }>;
  } | null>(null);
  const [bbsAuthor, setBbsAuthor] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");
  const [joinAlly, setJoinAlly] = useState("1");
  const [joinMsg, setJoinMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [res, namesRes] = await Promise.all([
      apiClient.api.camp.$get(),
      apiClient.api.islands.names.$get(),
    ]);
    if (res.ok) {
      const json = (await res.json()) as {
        camps: CampSummary[];
        shareHistory?: ShareRecord[];
      };
      setCamps(json.camps);
      setShareHistory(json.shareHistory ?? []);
    }
    if (namesRes.ok) {
      setIslands((await namesRes.json()) as IslandNameItem[]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleHqAuth(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.camp.hq.$post({
      json: { islandId: Number(islandId), password },
    });
    if (res.ok) {
      setHqData(await res.json());
    }
  }

  async function handleBbsPost(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.camp.bbs.$post({
      json: {
        islandId: Number(islandId),
        password,
        author: bbsAuthor,
        message: bbsMessage,
      },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        bbs: Array<{ turn: number; author: string; message: string }>;
      };
      setBbsMessage("");
      setHqData((prev) => (prev ? { ...prev, bbs: json.bbs } : prev));
    }
  }

  const grandTotalPop = camps.reduce((acc, c) => acc + c.totalPop, 0);

  return (
    <div className="p-2 space-y-4">
      <h1>{locale.ui.layout.camp}</h1>
      <table>
        <thead>
          <tr>
            <th>{isJa ? "陣営" : "Camp"}</th>
            <th>{isJa ? "島数" : "Count"}</th>
            <th>{isJa ? "総人口" : "Total Pop"}</th>
            <th>{isJa ? "占有率" : "Share"}</th>
            <th>{isJa ? "総面積" : "Total Area"}</th>
            <th>{isJa ? "所属島" : "Islands"}</th>
          </tr>
        </thead>
        <tbody>
          {camps.map((c) => {
            const share =
              grandTotalPop > 0
                ? ((c.totalPop / grandTotalPop) * 100).toFixed(1)
                : "0.0";
            return (
              <tr key={c.ally}>
                <td>#{c.ally}</td>
                <td>{c.count}</td>
                <td>{locale.format.popWithUnit(c.totalPop)}</td>
                <td>{share}%</td>
                <td>{locale.format.area(c.totalArea)}</td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    {c.islands.map((isl) => (
                      <Link key={isl.id} to={`/island/${isl.id}`}>
                        {locale.format.islandName(isl.name)}
                      </Link>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {shareHistory.length > 0 && (
        <div>
          <h2>{isJa ? "陣営占有率推移" : "Camp Share History"}</h2>
          <table>
            <thead>
              <tr>
                <th>Turn</th>
                {camps.map((c) => (
                  <th key={`sh-h-${c.ally}`}>#{c.ally}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shareHistory.slice(-10).map((rec) => (
                <tr key={`sh-${rec.turn}`}>
                  <td>T{rec.turn}</td>
                  {camps.map((c) => (
                    <td key={`sh-${rec.turn}-${c.ally}`}>
                      {(rec.shares[c.ally] ?? 0).toFixed(1)}%
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <hr />
      <div>
        <h2>{isJa ? "陣営作戦本部" : "Camp Headquarters"}</h2>
        <form onSubmit={handleHqAuth} className="flex flex-wrap gap-2 my-2">
          {islands.length > 0 ? (
            <select
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
            >
              {islands.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {locale.format.islandName(item.name)}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="number"
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
              className="w-20"
            />
          )}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={locale.ui.loginPage.passwordField}
          />
          <button type="submit" className="classic-btn">
            {isJa ? "作戦本部を開く" : "Open HQ"}
          </button>
          <select
            value={joinAlly}
            onChange={(e) => setJoinAlly(e.target.value)}
            aria-label={isJa ? "所属陣営" : "Camp"}
          >
            <option value="0">{isJa ? "無所属 (脱退)" : "None (Leave)"}</option>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={`ally-${n}`} value={String(n)}>
                {isJa ? `陣営 #${n}` : `Camp #${n}`}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="classic-btn"
            onClick={async () => {
              setJoinMsg(null);
              const res = await apiClient.api.camp.join.$post({
                json: {
                  islandId: Number(islandId),
                  password,
                  ally: Number(joinAlly),
                },
              });
              if (res.ok) {
                setJoinMsg(
                  isJa
                    ? `所属陣営を #${joinAlly} に変更しました。`
                    : `Updated camp membership to #${joinAlly}.`,
                );
                await load();
              } else {
                setJoinMsg(
                  isJa ? "陣営変更に失敗しました。" : "Failed to update camp.",
                );
              }
            }}
          >
            {isJa ? "陣営参加/脱退" : "Join/Leave Camp"}
          </button>
        </form>
        {joinMsg && <div className="text-xs my-1">{joinMsg}</div>}

        {hqData && (
          <div className="mt-3 space-y-3">
            <h3>
              {isJa
                ? `作戦本部 (陣営 #${hqData.ally})`
                : `HQ (Camp #${hqData.ally})`}
            </h3>
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{locale.ui.header.money}</th>
                  <th>{locale.ui.header.food}</th>
                  <th>{locale.ui.header.ore}</th>
                  <th>{locale.ui.header.oil}</th>
                  <th>{locale.ui.header.weapon}</th>
                  <th>{isJa ? "先頭コマンド (最大15件)" : "Top 15 Plans"}</th>
                </tr>
              </thead>
              <tbody>
                {hqData.allies.map((a) => (
                  <tr key={a.id}>
                    <td>{locale.format.islandName(a.name)}</td>
                    <td>{a.money}</td>
                    <td>{a.food}</td>
                    <td>{a.ore}</td>
                    <td>{a.oil}</td>
                    <td>{a.weapon}</td>
                    <td className="text-xs">
                      {(a.commands ?? [])
                        .slice(0, 15)
                        .map(
                          (cmd, idx) =>
                            `${idx + 1}:${locale.commands[cmd.kind] ?? `#${cmd.kind}`}(${cmd.x},${cmd.y})`,
                        )
                        .join(" / ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <form
              onSubmit={handleBbsPost}
              className="flex flex-wrap gap-2 my-2"
            >
              <input
                type="text"
                placeholder={locale.ui.bbs.nameCol}
                value={bbsAuthor}
                onChange={(e) => setBbsAuthor(e.target.value)}
              />
              <input
                type="text"
                placeholder={isJa ? "陣営極秘メッセージ" : "Secret message"}
                size={40}
                value={bbsMessage}
                onChange={(e) => setBbsMessage(e.target.value)}
              />
              <button type="submit" className="classic-btn">
                {locale.ui.bbs.postButton}
              </button>
            </form>
            <div>
              {hqData.bbs.map((b, idx) => (
                <div key={`camp-bbs-${idx}`}>
                  <b>T{b.turn}</b> {b.author} &gt; {b.message}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
