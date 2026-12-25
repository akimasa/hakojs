import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  getCachedSettings,
  type IslandNameItem,
  maintenanceFetch,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";

export interface ProfileDto {
  islandId: number;
  islandName: string;
  ownerName?: string;
  bio: string;
  icq?: string;
  address?: string;
  age?: string;
  sex?: "male" | "female" | "other" | "";
  job?: string;
  email?: string;
  webTitle?: string;
  webAddress?: string;
  photo?: string;
  bestWebsites?: string[];
  hideProfile?: boolean;
  lastModify?: number | string;
}

export interface StoredProfileDraft {
  bio: string;
  address: string;
  age: string;
  sex: "male" | "female" | "other" | "";
  job: string;
  email: string;
  icq: string;
  webTitle: string;
  webAddress: string;
  photo: string;
  bestWeb1: string;
  bestWeb2: string;
  bestWeb3: string;
  hideProfile: boolean;
}

type ProfileField = keyof StoredProfileDraft;

const EMPTY_FORM: StoredProfileDraft = {
  bio: "",
  address: "",
  age: "",
  sex: "",
  job: "",
  email: "",
  icq: "",
  webTitle: "",
  webAddress: "",
  photo: "",
  bestWeb1: "",
  bestWeb2: "",
  bestWeb3: "",
  hideProfile: false,
};

/** 入力欄の上限 (Perl profile.cgi:788-835, 897-911 の maxlength) */
const FIELD_MAX_LENGTH = {
  address: 40,
  age: 3,
  job: 40,
  email: 40,
  icq: 10,
  webTitle: 40,
  webAddress: 80,
  photo: 80,
  bestWeb1: 80,
  bestWeb2: 80,
  bestWeb3: 80,
} as const;

/**
 * 欄の maxLength。上限より長い内容が既に保存されている欄は、その長さまで編集できるようにする。
 */
export function profileFieldMaxLength(
  key: keyof typeof FIELD_MAX_LENGTH,
  loaded: StoredProfileDraft,
): number {
  return Math.max(FIELD_MAX_LENGTH[key], loaded[key].length);
}

const FIELD_LABELS: Record<string, [ja: string, en: string]> = {
  address: ["住所", "Location"],
  age: ["年齢", "Age"],
  sex: ["性別", "Sex"],
  job: ["職業", "Job"],
  email: ["メール", "Email"],
  icq: ["ICQ", "ICQ"],
  webTitle: ["サイト名", "Site Title"],
  webAddress: ["ホームページ", "Website"],
  photo: ["プロフィール写真", "Photo"],
  bestWebsites: ["おすすめサイト", "Recommended Sites"],
  bio: ["自己紹介", "Bio"],
};

/** 保存に失敗した原因の案内。パスワード違いと、受け付けられない欄を分ける。 */
export function describeProfileSaveError(
  body: { errCode?: string; fields?: string[] } | null,
  isJa: boolean,
): string {
  if (body?.errCode === "FORBIDDEN") {
    return isJa
      ? "保存に失敗しました（パスワードを確認してください）。"
      : "Save failed (check your password).";
  }
  if (body?.fields && body.fields.length > 0) {
    const names = body.fields.map((f) => FIELD_LABELS[f]?.[isJa ? 0 : 1] ?? f);
    return isJa
      ? `保存に失敗しました。次の欄が長すぎるか、使えない文字を含んでいます: ${names.join("、")}`
      : `Save failed. These fields are too long or contain invalid characters: ${names.join(", ")}`;
  }
  return isJa ? "保存に失敗しました。" : "Save failed.";
}

function profileToForm(p: ProfileDto): StoredProfileDraft {
  return {
    bio: p.bio ?? "",
    address: p.address ?? "",
    age: p.age ?? "",
    sex: p.sex ?? "",
    job: p.job ?? "",
    email: p.email ?? "",
    icq: p.icq ?? "",
    webTitle: p.webTitle ?? "",
    webAddress: p.webAddress ?? "",
    photo: p.photo ?? "",
    bestWeb1: p.bestWebsites?.[0] ?? "",
    bestWeb2: p.bestWebsites?.[1] ?? "",
    bestWeb3: p.bestWebsites?.[2] ?? "",
    hideProfile: Boolean(p.hideProfile),
  };
}

/** 読み込んだ内容を欄に入れる。編集中の欄 (edited) は、書いた内容を残す。 */
export function mergeProfileForm(
  current: StoredProfileDraft,
  loaded: StoredProfileDraft,
  edited: { has(key: string): boolean },
): StoredProfileDraft {
  const kept = Object.entries(current).filter(([key]) => edited.has(key));
  return { ...loaded, ...Object.fromEntries(kept) };
}

const DRAFT_KEY_PREFIX = "hakojs_profile_draft_";

function loadDraft(islandId: string): StoredProfileDraft | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${islandId}`);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<StoredProfileDraft>;
    // 欄に無い項目 (古い版の下書きの CSS など) は、保存で送らないように落とす
    return Object.fromEntries(
      Object.entries(EMPTY_FORM).map(([key, empty]) => [
        key,
        draft[key as ProfileField] ?? empty,
      ]),
    ) as unknown as StoredProfileDraft;
  } catch {
    return null;
  }
}

function saveDraft(islandId: string, draft: StoredProfileDraft): void {
  try {
    localStorage.setItem(
      `${DRAFT_KEY_PREFIX}${islandId}`,
      JSON.stringify(draft),
    );
  } catch {
    // ignore storage quota errors
  }
}

function toModifyTimestamp(val?: number | string): number {
  if (typeof val === "number") return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) return parsed;
    const asNum = Number(val);
    if (!Number.isNaN(asNum)) return asNum;
  }
  return 0;
}

export function parseProfileTargetIslandId(
  searchParams: URLSearchParams,
): number | null {
  const raw = searchParams.get("island") ?? searchParams.get("profile");
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function ProfilesPage() {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
  const [searchParams] = useSearchParams();
  const targetIslandId = useMemo(
    () => parseProfileTargetIslandId(searchParams),
    [searchParams],
  );
  const [profiles, setProfiles] = useState<ProfileDto[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [form, setForm] = useState<StoredProfileDraft>(EMPTY_FORM);
  const [loadedForm, setLoadedForm] = useState<StoredProfileDraft>(EMPTY_FORM);
  // 読み込んでから書き換えた欄と、その編集の通し番号。
  // パスワードの入力や言語の切り替えで取り直しても、ここにある欄は上書きしない
  const editedRef = useRef(new Map<string, number>());
  const editSeqRef = useRef(0);
  const loadSeqRef = useRef(0);
  const [restoredHiddenNote, setRestoredHiddenNote] = useState<string | null>(
    null,
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  function editField<K extends ProfileField>(
    key: K,
    value: StoredProfileDraft[K],
  ) {
    editedRef.current.set(key, ++editSeqRef.current);
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const fillForm = useCallback((loaded: StoredProfileDraft) => {
    const edited = new Map(editedRef.current);
    setLoadedForm(loaded);
    setForm((prev) => mergeProfileForm(prev, loaded, edited));
  }, []);

  const fetchServerProfile = useCallback(
    async (targetId: string, pw: string): Promise<ProfileDto | null> => {
      if (!pw) return null;
      try {
        const res = await apiClient.api.profiles[":id"].get.$post({
          param: { id: targetId },
          json: { password: pw },
        });
        if (!res.ok) return null;
        const j = (await res.json()) as { ok?: boolean; profile?: ProfileDto };
        return j.profile ?? null;
      } catch {
        return null;
      }
    },
    [],
  );

  const applyProfileToForm = useCallback(
    async (targetId: string, list: ProfileDto[], pw: string, seq: number) => {
      const idNum = Number.parseInt(targetId, 10);
      const found = list.find((p) => p.islandId === idNum);
      if (found) {
        setRestoredHiddenNote(null);
        fillForm(profileToForm(found));
        return;
      }
      // 非公開設定(hideProfile)等で公開一覧に含まれない場合、まずサーバーから取得する
      if (pw) {
        const serverProfile = await fetchServerProfile(targetId, pw);
        if (seq !== loadSeqRef.current) return;
        if (serverProfile) {
          fillForm(profileToForm(serverProfile));
          setRestoredHiddenNote(
            serverProfile.hideProfile
              ? isJa
                ? "※ この島は非公開設定です。サーバーから最新のプロフィールを読み込みました。"
                : "Note: This profile is hidden; loaded latest values from server."
              : null,
          );
          return;
        }
      }
      // サーバー取得できない場合はローカル下書きにフォールバック
      const draft = loadDraft(targetId);
      if (draft) {
        setRestoredHiddenNote(
          draft.hideProfile
            ? isJa
              ? "※ この島は非公開設定のため、ローカル保存済み下書きを復元しました（パスワード入力後に「サーバーから読込」で最新化できます）。"
              : "Note: Hidden profile restored from local draft (enter password and load from server for latest)."
            : null,
        );
        fillForm(draft);
      } else {
        setRestoredHiddenNote(null);
        fillForm(EMPTY_FORM);
      }
    },
    [fetchServerProfile, fillForm, isJa],
  );

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const [pRes, nRes] = await Promise.all([
      apiClient.api.profiles.$get(),
      apiClient.api.islands.names.$get(),
    ]);
    // 待つ間に別の島やパスワードで読み込みが始まっていたら、古い結果は使わない
    if (seq !== loadSeqRef.current) return;
    let loadedProfiles: ProfileDto[] = [];
    if (pRes.ok) {
      const j = (await pRes.json()) as { profiles: ProfileDto[] };
      loadedProfiles = j.profiles;
      setProfiles(loadedProfiles);
    }
    if (nRes.ok) {
      const list = (await nRes.json()) as IslandNameItem[];
      if (seq !== loadSeqRef.current) return;
      setIslands(list);
      if (list.length > 0 && !list.some((i) => String(i.id) === islandId)) {
        const nextId = String(list[0].id);
        setIslandId(nextId);
        await applyProfileToForm(nextId, loadedProfiles, password, seq);
        return;
      }
    }
    await applyProfileToForm(islandId, loadedProfiles, password, seq);
  }, [applyProfileToForm, islandId, password]);

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
    void load();
  }, [load]);

  useEffect(() => {
    if (targetIslandId === null || profiles.length === 0) return;
    const el = document.getElementById(`profile-${targetIslandId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [targetIslandId, profiles]);

  function fillFromProfile(targetId: string) {
    editedRef.current.clear();
    setIslandId(targetId);
    void applyProfileToForm(targetId, profiles, password, ++loadSeqRef.current);
  }

  async function handleLoadFromServer() {
    setStatusMsg(null);
    if (!password) {
      setStatusMsg(
        isJa ? "パスワードを入力してください。" : "Please enter password.",
      );
      return;
    }
    const seq = ++loadSeqRef.current;
    const serverProfile = await fetchServerProfile(islandId, password);
    if (seq !== loadSeqRef.current) return;
    if (serverProfile) {
      editedRef.current.clear();
      fillForm(profileToForm(serverProfile));
      setRestoredHiddenNote(
        serverProfile.hideProfile
          ? isJa
            ? "※ サーバーから非公開プロフィールを読み込みました。"
            : "Note: Loaded hidden profile from server."
          : null,
      );
      setStatusMsg(
        isJa
          ? "サーバーからプロフィールを読み込みました。"
          : "Profile loaded from server.",
      );
    } else {
      setStatusMsg(
        isJa
          ? "プロフィールの読み込みに失敗しました（パスワードを確認してください）。"
          : "Failed to load profile (check your password).",
      );
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const submitted = new Map(editedRef.current);
    const { bestWeb1, bestWeb2, bestWeb3, ...fields } = form;
    const bestWebsites = [bestWeb1, bestWeb2, bestWeb3]
      .map((u) => u.trim())
      .filter(Boolean);
    const res = await maintenanceFetch(
      `/api/profiles/${encodeURIComponent(islandId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password,
          ...fields,
          bestWebsites,
        }),
      },
    ).catch(() => null);
    if (res?.ok) {
      saveDraft(islandId, form);
      setStatusMsg(isJa ? "プロフィールを保存しました。" : "Profile saved.");
      // 保存を待つ間に書いた分は、保存後の読み直しでも残す
      for (const [key, editSeq] of submitted) {
        if (editedRef.current.get(key) === editSeq) {
          editedRef.current.delete(key);
        }
      }
      await loadRef.current();
    } else {
      const body = (await res?.json().catch(() => null)) ?? null;
      setStatusMsg(describeProfileSaveError(body, isJa));
    }
  }

  function formatSex(val?: string) {
    if (val === "male") return isJa ? "男性" : "Male";
    if (val === "female") return isJa ? "女性" : "Female";
    if (val === "other") return isJa ? "無回答" : "Prefer not to say";
    return "-";
  }

  const sortedProfiles = useMemo(() => {
    return [...profiles].sort(
      (a, b) =>
        toModifyTimestamp(b.lastModify) - toModifyTimestamp(a.lastModify),
    );
  }, [profiles]);

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.profiles}</h1>
      {statusMsg && <p className="text-sm font-semibold my-1">{statusMsg}</p>}
      {restoredHiddenNote && (
        <p className="text-xs text-[#666666] my-1">{restoredHiddenNote}</p>
      )}
      <form onSubmit={handleSave} className="my-2">
        <table className="text-xs">
          <tbody>
            <tr>
              <th>{isJa ? "対象の島 / パスワード" : "Island / Password"}</th>
              <td className="space-x-2">
                <select
                  value={islandId}
                  onChange={(e) => fillFromProfile(e.target.value)}
                >
                  {buildIslandSelectOptions(islands, {
                    settings: getCachedSettings(),
                    formatName: locale.format.islandName,
                    suffix: (isl) => ` (#${isl.id})`,
                  }).map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isJa ? "パスワード" : "Password"}
                  size={18}
                />
                <button
                  type="button"
                  className="classic-btn"
                  onClick={() => void handleLoadFromServer()}
                >
                  {isJa ? "サーバーから読込" : "Load from Server"}
                </button>
              </td>
            </tr>
            <tr>
              <th>{isJa ? "住所 / 年齢 / 性別" : "Location / Age / Sex"}</th>
              <td className="space-x-2">
                <input
                  type="text"
                  value={form.address}
                  maxLength={profileFieldMaxLength("address", loadedForm)}
                  onChange={(e) => editField("address", e.target.value)}
                  placeholder={isJa ? "地域・住所" : "Location"}
                  size={18}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={form.age}
                  maxLength={profileFieldMaxLength("age", loadedForm)}
                  onChange={(e) =>
                    editField("age", e.target.value.replace(/[^0-9]/g, ""))
                  }
                  placeholder={isJa ? "年齢" : "Age"}
                  size={5}
                />
                <select
                  value={form.sex}
                  onChange={(e) =>
                    editField(
                      "sex",
                      e.target.value as StoredProfileDraft["sex"],
                    )
                  }
                >
                  <option value="">{isJa ? "性別(未選択)" : "Sex"}</option>
                  <option value="male">{isJa ? "男性" : "Male"}</option>
                  <option value="female">{isJa ? "女性" : "Female"}</option>
                  <option value="other">
                    {isJa ? "無回答" : "Prefer not to say"}
                  </option>
                </select>
              </td>
            </tr>
            <tr>
              <th>{isJa ? "職業 / メール / ICQ" : "Job / Email / ICQ"}</th>
              <td className="space-x-2">
                <input
                  type="text"
                  value={form.job}
                  maxLength={profileFieldMaxLength("job", loadedForm)}
                  onChange={(e) => editField("job", e.target.value)}
                  placeholder={isJa ? "職業" : "Job"}
                  size={18}
                />
                <input
                  type="text"
                  value={form.email}
                  maxLength={profileFieldMaxLength("email", loadedForm)}
                  onChange={(e) => editField("email", e.target.value)}
                  placeholder="Email"
                  size={22}
                />
                <input
                  type="text"
                  value={form.icq}
                  maxLength={profileFieldMaxLength("icq", loadedForm)}
                  onChange={(e) => editField("icq", e.target.value)}
                  placeholder="ICQ"
                  size={14}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "ホームページ" : "Website"}</th>
              <td className="space-x-2">
                <input
                  type="text"
                  value={form.webTitle}
                  maxLength={profileFieldMaxLength("webTitle", loadedForm)}
                  onChange={(e) => editField("webTitle", e.target.value)}
                  placeholder={isJa ? "サイト名" : "Site Title"}
                  size={18}
                />
                <input
                  type="text"
                  value={form.webAddress}
                  maxLength={profileFieldMaxLength("webAddress", loadedForm)}
                  onChange={(e) => editField("webAddress", e.target.value)}
                  placeholder="https://..."
                  size={30}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "おすすめサイト (最大3件)" : "Recommended Sites"}</th>
              <td className="space-y-1">
                <div>
                  <input
                    type="text"
                    value={form.bestWeb1}
                    maxLength={profileFieldMaxLength("bestWeb1", loadedForm)}
                    onChange={(e) => editField("bestWeb1", e.target.value)}
                    placeholder="1. https://..."
                    size={44}
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={form.bestWeb2}
                    maxLength={profileFieldMaxLength("bestWeb2", loadedForm)}
                    onChange={(e) => editField("bestWeb2", e.target.value)}
                    placeholder="2. https://..."
                    size={44}
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={form.bestWeb3}
                    maxLength={profileFieldMaxLength("bestWeb3", loadedForm)}
                    onChange={(e) => editField("bestWeb3", e.target.value)}
                    placeholder="3. https://..."
                    size={44}
                  />
                </div>
              </td>
            </tr>
            <tr>
              <th>{isJa ? "プロフィール写真" : "Photo"}</th>
              <td>
                <input
                  type="text"
                  value={form.photo}
                  maxLength={profileFieldMaxLength("photo", loadedForm)}
                  onChange={(e) => editField("photo", e.target.value)}
                  placeholder={isJa ? "プロフィール写真 URL" : "Photo URL"}
                  size={44}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "自己紹介" : "Bio"}</th>
              <td>
                <textarea
                  rows={3}
                  cols={48}
                  value={form.bio}
                  onChange={(e) => editField("bio", e.target.value)}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "操作" : "Action"}</th>
              <td className="space-x-3">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={form.hideProfile}
                    onChange={(e) => editField("hideProfile", e.target.checked)}
                  />
                  <span>
                    {isJa ? "プロフィールを非公開にする" : "Hide Profile"}
                  </span>
                </label>
                <button type="submit" className="classic-btn">
                  {isJa ? "保存" : "Save"}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </form>

      <hr className="my-3" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {sortedProfiles.map((p) => {
          const modTs = toModifyTimestamp(p.lastModify);
          const isHighlighted = targetIslandId === p.islandId;
          return (
            <div
              key={p.islandId}
              id={`profile-${p.islandId}`}
              className={
                isHighlighted
                  ? "border-2 border-[#cc6600] bg-[#fffdf0] p-2 text-xs space-y-1"
                  : "border border-[#88aaaa] bg-[#f8fff8] p-2 text-xs space-y-1"
              }
            >
              <div className="flex items-center justify-between border-b border-[#cce0cc] pb-1">
                <div>
                  <Link
                    to={`/island/${p.islandId}`}
                    className="font-bold text-sm underline"
                  >
                    {p.islandName}
                  </Link>
                  {p.ownerName && (
                    <span className="ml-2 text-[#555555]">({p.ownerName})</span>
                  )}
                  {modTs > 0 && (
                    <span className="ml-2 text-[10px] text-[#666666]">
                      {isJa ? "更新:" : "Updated:"}{" "}
                      {new Date(modTs).toLocaleString(locale.dateLocale)}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2 items-start">
                {p.photo && (
                  <a
                    href={p.photo}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0"
                    title={isJa ? "写真を拡大表示" : "Open photo"}
                  >
                    <img
                      src={p.photo}
                      alt={p.islandName}
                      className="w-16 h-16 object-cover border border-[#88aaaa]"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  </a>
                )}
                <p className="whitespace-pre-wrap flex-1">{p.bio || "-"}</p>
              </div>
              <div className="grid grid-cols-2 gap-x-2 text-[#444444]">
                {p.address && (
                  <div>
                    {isJa ? "地域" : "Loc"}: {p.address}
                  </div>
                )}
                {p.age && (
                  <div>
                    {isJa ? "年齢" : "Age"}: {p.age}
                  </div>
                )}
                {p.sex && (
                  <div>
                    {isJa ? "性別" : "Sex"}: {formatSex(p.sex)}
                  </div>
                )}
                {p.job && (
                  <div>
                    {isJa ? "職業" : "Job"}: {p.job}
                  </div>
                )}
                {p.email && (
                  <div>
                    Email:{" "}
                    <a href={`mailto:${p.email}`} className="underline">
                      {p.email}
                    </a>
                  </div>
                )}
                {p.icq && <div>ICQ: {p.icq}</div>}
                {p.webAddress && (
                  <div>
                    HP:{" "}
                    <a
                      href={p.webAddress}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {p.webTitle || p.webAddress}
                    </a>
                  </div>
                )}
                {p.photo && (
                  <div>
                    {isJa ? "写真" : "Photo"}:{" "}
                    <a
                      href={p.photo}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {isJa ? "画像を開く" : "View"}
                    </a>
                  </div>
                )}
              </div>
              {p.bestWebsites && p.bestWebsites.length > 0 && (
                <div>
                  <span className="font-semibold">
                    {isJa ? "おすすめ:" : "Links:"}
                  </span>{" "}
                  {p.bestWebsites.map((url, i) => (
                    <a
                      key={`${p.islandId}-web-${i}`}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline mr-2"
                    >
                      [{i + 1}]
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
