import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { ExchangeOffer, ResourceKey } from "../../core/community";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

export function ExchangePage() {
  const { locale } = useI18n();
  const [offers, setOffers] = useState<ExchangeOffer[]>([]);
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

  const load = useCallback(async () => {
    const res = await apiClient.api.exchange.$get();
    if (res.ok) {
      const json = (await res.json()) as {
        offers: ExchangeOffer[];
        turn: number;
      };
      setOffers(json.offers);
      setTurn(json.turn);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
    setMessage(res.ok ? "Offer created" : "Offer failed");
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
    setMessage(res.ok ? "Bid placed" : "Bid failed");
    await load();
  }

  async function handleSettle(offerId: number) {
    const res = await apiClient.api.exchange.settle.$post({
      json: { offerId, islandId: Number(islandId), password },
    });
    setMessage(res.ok ? "Settled" : "Settle failed");
    await load();
  }

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.exchange} (Turn {turn})
      </h1>
      {message && <p>{message}</p>}
      <form onSubmit={handleOffer} className="space-x-2 my-2">
        <input
          type="number"
          value={islandId}
          onChange={(e) => setIslandId(e.target.value)}
          placeholder="Island ID"
          className="w-20"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
        />
        <select
          value={sellResource}
          onChange={(e) => setSellResource(e.target.value as ResourceKey)}
        >
          <option value="money">money</option>
          <option value="food">food</option>
          <option value="ore">ore</option>
          <option value="oil">oil</option>
          <option value="weapon">weapon</option>
        </select>
        <input
          type="number"
          value={sellAmount}
          onChange={(e) => setSellAmount(Number(e.target.value))}
          className="w-20"
        />
        <span>→</span>
        <select
          value={wantResource}
          onChange={(e) => setWantResource(e.target.value as ResourceKey)}
        >
          <option value="money">money</option>
          <option value="food">food</option>
          <option value="ore">ore</option>
          <option value="oil">oil</option>
          <option value="weapon">weapon</option>
        </select>
        <input
          type="number"
          value={wantAmount}
          onChange={(e) => setWantAmount(Number(e.target.value))}
          className="w-20"
        />
        <button type="submit">Offer</button>
      </form>

      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Seller</th>
            <th>Sell</th>
            <th>Want / Bid</th>
            <th>Stage</th>
            <th>Expire</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => (
            <tr key={o.id}>
              <td>{o.id}</td>
              <td>{o.npc ?? `#${o.sellerId}`}</td>
              <td>
                {o.sellResource} {o.sellAmount}
              </td>
              <td>
                {o.wantResource} {o.bidAmount}
              </td>
              <td>{o.bidStage}/2</td>
              <td>T{o.expireTurn}</td>
              <td className="space-x-1">
                <button type="button" onClick={() => handleBid(o)}>
                  Bid
                </button>
                <button type="button" onClick={() => handleSettle(o.id)}>
                  Settle
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
