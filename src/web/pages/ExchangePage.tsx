import { type FormEvent, useCallback, useEffect, useState } from "react";
import type {
  ExchangeOffer,
  ExchangeSettings,
  ResourceKey,
} from "../../core/community";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  getCachedSettings,
  type IslandNameItem,
  isMaintenanceResponse,
} from "../lib/api";
import {
  buildExchangeNotes,
  type ExchangeNote,
  formatExchangeAmount,
} from "../lib/exchange";
import { buildIslandSelectOptions } from "../lib/islandList";

const RESOURCE_KEYS: ResourceKey[] = ["money", "food", "ore", "oil", "weapon"];

/** 取り消せなかった理由の文。取引がもう無いときは何も知らせない (Perl exchange.cgi:760-774, 960-966) */
export function describeDeleteError(
  reason: string | undefined,
  isJa: boolean,
): string | null {
  if (reason === "OFFER_NOT_FOUND") return null;
  if (reason === "NOT_OWNER") {
    return isJa
      ? "これは他島の依頼した取引です。"
      : "This offer was made by another island.";
  }
  return isJa
    ? "取り消しに失敗しました（パスワードを確認してください）。"
    : "Cancel failed (check your password).";
}

export function ExchangePage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [offers, setOffers] = useState<ExchangeOffer[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [turn, setTurn] = useState(1);
  const [exchangeSettings, setExchangeSettings] = useState<Pick<
    ExchangeSettings,
    "delTurns" | "autoMode" | "penaltySwitch" | "rates"
  > | null>(null);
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
  const [bidInputs, setBidInputs] = useState<Record<number, string>>({});
  const [pendingBid, setPendingBid] = useState<{
    offer: ExchangeOffer;
    amount: number;
  } | null>(null);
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

  const [maintenance, setMaintenance] = useState(false);
  const amountLabel = (key: ResourceKey, amount: number): string =>
    formatExchangeAmount(locale.format, key, amount);

  // 選択肢に数量の最小単位を添える (Perl exchange.cgi:284 「食料 (1000トン)」)
  const optionLabel = (key: ResourceKey): string => {
    const rate = exchangeSettings?.rates[RESOURCE_KEYS.indexOf(key)];
    return rate === undefined
      ? resLabel(key)
      : `${resLabel(key)} (${amountLabel(key, rate)})`;
  };

  const notes: ExchangeNote[] = exchangeSettings
    ? buildExchangeNotes(exchangeSettings, isJa)
    : [];

  const load = useCallback(async () => {
    const [res, namesRes] = await Promise.all([
      apiClient.api.exchange.$get(),
      apiClient.api.islands.names.$get(),
    ]);
    if (isMaintenanceResponse(res)) {
      setMaintenance(true);
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as {
        offers: ExchangeOffer[];
        turn: number;
      } & Pick<
        ExchangeSettings,
        "delTurns" | "autoMode" | "penaltySwitch" | "rates"
      >;
      setExchangeSettings(json);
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

  if (maintenance) {
    return <p className="err big">{locale.errors.MAINTENANCE}</p>;
  }

  const islandNameOf = (id: number): string => {
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  // 応募数量は0から選び直す (Perl exchange.cgi:289-306)
  function getBidInputValue(offer: ExchangeOffer): string {
    return bidInputs[offer.id] ?? "0";
  }

  // 取引がもう無いときは何も知らせず、一覧を出し直すだけ (Perl exchange.cgi:727-774)
  async function isOfferGone(res: Response): Promise<boolean> {
    const body = (await res.json().catch(() => null)) as {
      reason?: string;
    } | null;
    return body?.reason === "OFFER_NOT_FOUND";
  }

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

  function requestBidConfirm(offer: ExchangeOffer) {
    const parsed = Number.parseInt(getBidInputValue(offer), 10);
    if (Number.isNaN(parsed) || parsed < 1) {
      setMessage(
        isJa
          ? "入札数量は1以上の整数を指定してください。"
          : "Bid amount must be a positive integer.",
      );
      return;
    }
    setMessage(null);
    setPendingBid({ offer, amount: parsed });
  }

  async function confirmBid() {
    if (!pendingBid) return;
    const { offer, amount } = pendingBid;
    const res = await apiClient.api.exchange.bid.$post({
      json: {
        offerId: offer.id,
        islandId: Number(islandId),
        password,
        bidAmount: amount,
      },
    });
    setPendingBid(null);
    if (res.ok) {
      setBidInputs({});
    } else if (await isOfferGone(res)) {
      setMessage(null);
      await load();
      return;
    }
    setMessage(
      res.ok
        ? isJa
          ? `出品 #${offer.id} に ${resLabel(offer.wantResource)} ${amountLabel(offer.wantResource, amount)} で入札しました。`
          : `Bid placed on #${offer.id} (${resLabel(offer.wantResource)} ${amountLabel(offer.wantResource, amount)}).`
        : isJa
          ? "入札に失敗しました（入札額やパスワードを確認してください）。"
          : "Bid failed (check amount and password).",
    );
    await load();
  }

  async function handleDelete(offerId: number) {
    const res = await apiClient.api.exchange.delete.$post({
      json: { offerId, islandId: Number(islandId), password },
    });
    if (res.ok) {
      setMessage(isJa ? "出品を取り消しました。" : "Offer cancelled.");
    } else {
      const body = (await res.json().catch(() => null)) as {
        reason?: string;
      } | null;
      setMessage(describeDeleteError(body?.reason, isJa));
    }
    await load();
  }

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.exchange} (Turn {turn})
      </h1>
      <ul className="my-1 text-sm">
        {notes.map((note) => (
          <li key={note.text} className={note.warning ? "text-red-700" : ""}>
            ・{note.text}
          </li>
        ))}
      </ul>
      {message && <p className="font-bold my-1">{message}</p>}

      {pendingBid && (
        <div className="my-2 p-2 border-2 border-[#b45309] bg-[#fffbeb] text-sm space-y-2">
          <div className="font-bold">
            {isJa ? "入札内容の確認" : "Confirm Bid"}
          </div>
          <div>
            {isJa
              ? `出品 #${pendingBid.offer.id}（${pendingBid.offer.npc ?? islandNameOf(pendingBid.offer.sellerId)}）: ${resLabel(pendingBid.offer.sellResource)} ${amountLabel(pendingBid.offer.sellResource, pendingBid.offer.sellAmount)} に対し、${islandNameOf(Number(islandId))} から ${resLabel(pendingBid.offer.wantResource)} ${amountLabel(pendingBid.offer.wantResource, pendingBid.amount)} で入札しますか？`
              : `Place a bid from ${islandNameOf(Number(islandId))} of ${resLabel(pendingBid.offer.wantResource)} ${amountLabel(pendingBid.offer.wantResource, pendingBid.amount)} for Offer #${pendingBid.offer.id} (${resLabel(pendingBid.offer.sellResource)} ${amountLabel(pendingBid.offer.sellResource, pendingBid.offer.sellAmount)})?`}
          </div>
          <div className="space-x-2">
            <button
              type="button"
              className="classic-btn font-bold"
              onClick={confirmBid}
            >
              {isJa ? "この内容で入札確定" : "Confirm Bid"}
            </button>
            <button
              type="button"
              className="classic-btn"
              onClick={() => setPendingBid(null)}
            >
              {isJa ? "キャンセル" : "Cancel"}
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleOffer}
        className="flex flex-wrap items-center gap-2 my-2 p-2 border border-[var(--border-color)] bg-[var(--panel-bg)]"
      >
        {islands.length > 0 ? (
          <select
            value={islandId}
            onChange={(e) => setIslandId(e.target.value)}
          >
            {buildIslandSelectOptions(islands, {
              settings: getCachedSettings(),
              formatName: locale.format.islandName,
            }).map((opt) => (
              <option key={opt.id} value={String(opt.id)}>
                {opt.label}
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
              {optionLabel(k)}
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
        <span>({amountLabel(sellResource, sellAmount)})</span>
        <span>→</span>
        <select
          value={wantResource}
          onChange={(e) => setWantResource(e.target.value as ResourceKey)}
        >
          {RESOURCE_KEYS.map((k) => (
            <option key={`want-${k}`} value={k}>
              {optionLabel(k)}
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
        <span>({amountLabel(wantResource, wantAmount)})</span>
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
              <th>{isJa ? "登録ターン" : "Reg. Turn"}</th>
              <th>{isJa ? "出品者" : "Seller"}</th>
              <th>{isJa ? "出品資源" : "Sell"}</th>
              <th>{isJa ? "希望数量" : "Want"}</th>
              <th>{isJa ? "現在応募数量" : "Current Bid"}</th>
              <th>{isJa ? "応募島" : "Bidder"}</th>
              <th>{isJa ? "応募数" : "Bids"}</th>
              <th>{isJa ? "期限" : "Expire"}</th>
              <th>{isJa ? "操作" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {offers.map((o) => (
              <tr key={o.id}>
                <td>{o.id}</td>
                <td>{o.turn !== undefined ? `T${o.turn}` : "-"}</td>
                <td>{o.npc ?? islandNameOf(o.sellerId)}</td>
                <td>
                  {resLabel(o.sellResource)}{" "}
                  {amountLabel(o.sellResource, o.sellAmount)}
                </td>
                <td>
                  {resLabel(o.wantResource)}{" "}
                  {amountLabel(o.wantResource, o.wantAmount)}
                </td>
                <td>
                  {o.bidStage > 0
                    ? `${resLabel(o.wantResource)} ${amountLabel(o.wantResource, o.bidAmount)}`
                    : "-"}
                </td>
                <td>
                  {o.bidderId !== undefined && o.bidderId > 0
                    ? islandNameOf(o.bidderId)
                    : "-"}
                </td>
                <td>{o.bidStage}</td>
                <td>T{o.expireTurn}</td>
                <td className="whitespace-nowrap space-x-1">
                  <input
                    type="number"
                    min={0}
                    value={getBidInputValue(o)}
                    onChange={(e) =>
                      setBidInputs((prev) => ({
                        ...prev,
                        [o.id]: e.target.value,
                      }))
                    }
                    className="w-20 text-xs"
                    aria-label={isJa ? "入札額" : "Bid amount"}
                  />
                  <span>
                    (
                    {amountLabel(
                      o.wantResource,
                      Number.parseInt(getBidInputValue(o), 10) || 0,
                    )}
                    )
                  </span>
                  <button
                    type="button"
                    className="classic-btn"
                    onClick={() => requestBidConfirm(o)}
                  >
                    {isJa ? "入札" : "Bid"}
                  </button>
                  <button
                    type="button"
                    className="classic-btn"
                    onClick={() => handleDelete(o.id)}
                  >
                    {isJa ? "取消" : "Cancel"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
