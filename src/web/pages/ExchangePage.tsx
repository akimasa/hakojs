import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { ExchangeOffer, ResourceKey } from "../../core/community";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type IslandNameItem } from "../lib/api";

const RESOURCE_KEYS: ResourceKey[] = ["money", "food", "ore", "oil", "weapon"];

export function ExchangePage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [offers, setOffers] = useState<ExchangeOffer[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [turn, setTurn] = useState(1);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [sellResource, setSellResource] = useState<ResourceKey>("ore");
  const [sellAmount, setSellAmount] = useState(50);
  const [wantResource, setWantResource] = useState<ResourceKey>("money");
  const [wantAmount, setWantAmount] = useState(100);
  const [message, setMessage] = useState<string | null>(null);

  const resLabel = (key: ResourceKey): string => {
    const map: Record<ResourceKey, string> = isJa
      ? {
          money: "資金",
          food: "食料",
          ore: "鉱石",
          oil: "原油",
          weapon: "兵器",
        }
      : {
          money: "Money",
          food: "Food",
          ore: "Ore",
          oil: "Oil",
          weapon: "Weapon",
        };
    return map[key];
  };

  const load = useCallback(async () => {
    const [res, namesRes] = await Promise.all([
      apiClient.api.exchange.$get(),
      apiClient.api.islands.names.$get(),
    ]);
    if (res.ok) {
      const json = (await res.json()) as {
        offers: ExchangeOffer[];
        turn: number;
      };
      setOffers(json.offers);
      setTurn(json.turn);
    }
    if (namesRes.ok) {
      setIslands((await namesRes.json()) as IslandNameItem[]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const islandNameOf = (id: number): string => {
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  async function handleOffer(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.exchange.offer.$post({
      json: {
        islandId: Number(islandId),
        password,
        sellResource,
        sellAmount,
        wantResource,
        wantAmount,
      },
    });
    setMessage(
      res.ok
        ? isJa
          ? "出品を登録しました。"
          : "Offer created."
        : isJa
          ? "出品に失敗しました。"
          : "Offer failed.",
    );
    await load();
  }

  async function handleBid(offer: ExchangeOffer) {
    const nextBid =
      offer.bidStage === 0 ? offer.wantAmount : offer.bidAmount + 10;
    const res = await apiClient.api.exchange.bid.$post({
      json: {
        offerId: offer.id,
        islandId: Number(islandId),
        password,
        bidAmount: nextBid,
      },
    });
    setMessage(
      res.ok
        ? isJa
          ? `入札しました (${nextBid})。`
          : `Bid placed (${nextBid}).`
        : isJa
          ? "入札に失敗しました。"
          : "Bid failed.",
    );
    await load();
  }

  async function handleSettle(offerId: number) {
    const res = await apiClient.api.exchange.settle.$post({
      json: { offerId, islandId: Number(islandId), password },
    });
    setMessage(
      res.ok
        ? isJa
          ? "取引を精算しました。"
          : "Offer settled."
        : isJa
          ? "精算に失敗しました。"
          : "Settle failed.",
    );
    await load();
  }

  async function handleDelete(offerId: number) {
    const res = await apiClient.api.exchange.delete.$post({
      json: { offerId, islandId: Number(islandId), password },
    });
    setMessage(
      res.ok
        ? isJa
          ? "出品を取り消しました。"
          : "Offer cancelled."
        : isJa
          ? "取り消しに失敗しました。"
          : "Cancel failed.",
    );
    await load();
  }

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.exchange} (Turn {turn})
      </h1>
      {message && <p className="font-bold my-1">{message}</p>}
      <form
        onSubmit={handleOffer}
        className="flex flex-wrap items-center gap-2 my-2 p-2 border border-[var(--border-color)] bg-[var(--panel-bg)]"
      >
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
            placeholder="Island ID"
            className="w-20"
          />
        )}
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={locale.ui.loginPage.passwordField}
        />
        <select
          value={sellResource}
          onChange={(e) => setSellResource(e.target.value as ResourceKey)}
        >
          {RESOURCE_KEYS.map((k) => (
            <option key={`sell-${k}`} value={k}>
              {resLabel(k)}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          value={sellAmount}
          onChange={(e) => setSellAmount(Number(e.target.value))}
          className="w-20"
        />
        <span>→</span>
        <select
          value={wantResource}
          onChange={(e) => setWantResource(e.target.value as ResourceKey)}
        >
          {RESOURCE_KEYS.map((k) => (
            <option key={`want-${k}`} value={k}>
              {resLabel(k)}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          value={wantAmount}
          onChange={(e) => setWantAmount(Number(e.target.value))}
          className="w-20"
        />
        <button type="submit" className="classic-btn">
          {isJa ? "出品する" : "Create Offer"}
        </button>
      </form>

      {offers.length === 0 ? (
        <p>{locale.ui.noRecords}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>{isJa ? "出品者" : "Seller"}</th>
              <th>{isJa ? "出品資源" : "Sell"}</th>
              <th>{isJa ? "希望 / 現在入札" : "Want / Bid"}</th>
              <th>{isJa ? "段階" : "Stage"}</th>
              <th>{isJa ? "期限" : "Expire"}</th>
              <th>{isJa ? "操作" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {offers.map((o) => (
              <tr key={o.id}>
                <td>{o.id}</td>
                <td>{o.npc ?? islandNameOf(o.sellerId)}</td>
                <td>
                  {resLabel(o.sellResource)} {o.sellAmount}
                </td>
                <td>
                  {resLabel(o.wantResource)} {o.bidAmount}
                </td>
                <td>{o.bidStage}/2</td>
                <td>T{o.expireTurn}</td>
                <td className="space-x-1">
                  <button
                    type="button"
                    className="classic-btn"
                    onClick={() => handleBid(o)}
                  >
                    {isJa ? "入札" : "Bid"}
                  </button>
                  <button
                    type="button"
                    className="classic-btn"
                    onClick={() => handleSettle(o.id)}
                  >
                    {isJa ? "精算" : "Settle"}
                  </button>
                  {!o.npc && String(o.sellerId) === islandId && (
                    <button
                      type="button"
                      className="classic-btn"
                      onClick={() => handleDelete(o.id)}
                    >
                      {isJa ? "取消" : "Cancel"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
