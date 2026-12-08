import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, getCachedSettings, type IslandNameItem } from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";

export interface ProfileDto {
  islandId: number;
  islandName: string;
  ownerName?: string;
  bio: string;
  myhomeImage: string;
  customBg: string;
  customCss: string;
  cssUrl?: string;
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
  useBgImage?: boolean;
  hideProfile?: boolean;
  lastModify?: number | string;
}

interface StoredProfileDraft {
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
  myhomeImage: string;
  customBg: string;
  useBgImage: boolean;
  customCss: string;
  cssUrl: string;
  hideProfile: boolean;
}

const DRAFT_KEY_PREFIX = "hakojs_profile_draft_";
export const DEFAULT_USE_BG_IMAGE = true;

function loadDraft(islandId: string): StoredProfileDraft | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${islandId}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredProfileDraft;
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

export interface ProfileMediaDisplay {
  myhomeImageUrl: string | null;
  customBgUrl: string | null;
  useBgImage: boolean;
  useBgImageLabel: string;
}

export function buildProfileMediaDisplay(
  profile: Pick<ProfileDto, "myhomeImage" | "customBg" | "useBgImage">,
  isJa = true,
): ProfileMediaDisplay {
  const myhomeTrimmed = profile.myhomeImage?.trim() ?? "";
  const customBgTrimmed = profile.customBg?.trim() ?? "";
  const myhomeImageUrl = /^https?:\/\/.+/i.test(myhomeTrimmed)
    ? myhomeTrimmed
    : null;
  const customBgUrl = /^https?:\/\/.+/i.test(customBgTrimmed)
    ? customBgTrimmed
    : null;
  const useBgImage = profile.useBgImage ?? DEFAULT_USE_BG_IMAGE;
  const useBgImageLabel = useBgImage
    ? isJa
      ? "表示する"
      : "Show"
    : isJa
      ? "表示しない"
      : "Hide";
  return {
    myhomeImageUrl,
    customBgUrl,
    useBgImage,
    useBgImageLabel,
  };
}

export function isExternalCssUrl(val: string): boolean {
  const trimmed = val.trim();
  return /^https?:\/\/.+\.css(\?.*)?$/i.test(trimmed);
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
  const [bio, setBio] = useState("");
  const [address, setAddress] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState<"male" | "female" | "other" | "">("");
  const [job, setJob] = useState("");
  const [email, setEmail] = useState("");
  const [icq, setIcq] = useState("");
  const [webTitle, setWebTitle] = useState("");
  const [webAddress, setWebAddress] = useState("");
  const [photo, setPhoto] = useState("");
  const [bestWeb1, setBestWeb1] = useState("");
  const [bestWeb2, setBestWeb2] = useState("");
  const [bestWeb3, setBestWeb3] = useState("");
  const [myhomeImage, setMyhomeImage] = useState("");
  const [customBg, setCustomBg] = useState("");
  const [useBgImage, setUseBgImage] = useState(DEFAULT_USE_BG_IMAGE);
  const [customCss, setCustomCss] = useState("");
  const [cssUrl, setCssUrl] = useState("");
  const [hideProfile, setHideProfile] = useState(false);
  const [restoredHiddenNote, setRestoredHiddenNote] = useState<string | null>(
    null,
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const populateFormFromDto = useCallback((p: ProfileDto) => {
    setBio(p.bio ?? "");
    setAddress(p.address ?? "");
    setAge(p.age ?? "");
    setSex(p.sex ?? "");
    setJob(p.job ?? "");
    setEmail(p.email ?? "");
    setIcq(p.icq ?? "");
    setWebTitle(p.webTitle ?? "");
    setWebAddress(p.webAddress ?? "");
    setPhoto(p.photo ?? "");
    setBestWeb1(p.bestWebsites?.[0] ?? "");
    setBestWeb2(p.bestWebsites?.[1] ?? "");
    setBestWeb3(p.bestWebsites?.[2] ?? "");
    setMyhomeImage(p.myhomeImage ?? "");
    setCustomBg(p.customBg ?? "");
    setUseBgImage(p.useBgImage ?? DEFAULT_USE_BG_IMAGE);
    setCustomCss(p.customCss ?? "");
    setCssUrl(p.cssUrl ?? "");
    setHideProfile(Boolean(p.hideProfile));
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
    async (targetId: string, list: ProfileDto[], pw: string) => {
      const idNum = Number.parseInt(targetId, 10);
      const found = list.find((p) => p.islandId === idNum);
      if (found) {
        setRestoredHiddenNote(null);
        populateFormFromDto(found);
        return;
      }
      // 非公開設定(hideProfile)等で公開一覧に含まれない場合、まずサーバーから取得する
      if (pw) {
        const serverProfile = await fetchServerProfile(targetId, pw);
        if (serverProfile) {
          populateFormFromDto(serverProfile);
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
        setBio(draft.bio);
        setAddress(draft.address);
        setAge(draft.age);
        setSex(draft.sex);
        setJob(draft.job);
        setEmail(draft.email);
        setIcq(draft.icq ?? "");
        setWebTitle(draft.webTitle);
        setWebAddress(draft.webAddress);
        setPhoto(draft.photo);
        setBestWeb1(draft.bestWeb1);
        setBestWeb2(draft.bestWeb2);
        setBestWeb3(draft.bestWeb3);
        setMyhomeImage(draft.myhomeImage);
        setCustomBg(draft.customBg);
        setUseBgImage(draft.useBgImage ?? DEFAULT_USE_BG_IMAGE);
        setCustomCss(draft.customCss);
        setCssUrl(draft.cssUrl ?? "");
        setHideProfile(draft.hideProfile);
      } else {
        setRestoredHiddenNote(null);
        setBio("");
        setAddress("");
        setAge("");
        setSex("");
        setJob("");
        setEmail("");
        setIcq("");
        setWebTitle("");
        setWebAddress("");
        setPhoto("");
        setBestWeb1("");
        setBestWeb2("");
        setBestWeb3("");
        setMyhomeImage("");
        setCustomBg("");
        setUseBgImage(DEFAULT_USE_BG_IMAGE);
        setCustomCss("");
        setCssUrl("");
        setHideProfile(false);
      }
    },
    [fetchServerProfile, isJa, populateFormFromDto],
  );

  const load = useCallback(async () => {
    const [pRes, nRes] = await Promise.all([
      apiClient.api.profiles.$get(),
      apiClient.api.islands.names.$get(),
    ]);
    let loadedProfiles: ProfileDto[] = [];
    if (pRes.ok) {
      const j = (await pRes.json()) as { profiles: ProfileDto[] };
      loadedProfiles = j.profiles;
      setProfiles(loadedProfiles);
    }
    if (nRes.ok) {
      const list = (await nRes.json()) as IslandNameItem[];
      setIslands(list);
      if (list.length > 0 && !list.some((i) => String(i.id) === islandId)) {
        const nextId = String(list[0].id);
        setIslandId(nextId);
        await applyProfileToForm(nextId, loadedProfiles, password);
        return;
      }
    }
    await applyProfileToForm(islandId, loadedProfiles, password);
  }, [applyProfileToForm, islandId, password]);

  useEffect(() => {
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
    setIslandId(targetId);
    void applyProfileToForm(targetId, profiles, password);
  }

  async function handleLoadFromServer() {
    setStatusMsg(null);
    if (!password) {
      setStatusMsg(
        isJa ? "パスワードを入力してください。" : "Please enter password.",
      );
      return;
    }
    const serverProfile = await fetchServerProfile(islandId, password);
    if (serverProfile) {
      populateFormFromDto(serverProfile);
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
    const bestWebsites = [bestWeb1, bestWeb2, bestWeb3]
      .map((u) => u.trim())
      .filter(Boolean);
    const trimmedCssUrl = cssUrl.trim();
    if (trimmedCssUrl && !isExternalCssUrl(trimmedCssUrl)) {
      setStatusMsg(
        isJa
          ? "外部CSS URLは http:// または https:// で始まり .css で終わるURLを指定してください。"
          : "External CSS URL must start with http(s):// and end with .css.",
      );
      return;
    }
    const res = await fetch(`/api/profiles/${encodeURIComponent(islandId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password,
        bio,
        myhomeImage,
        customBg,
        customCss,
        cssUrl: trimmedCssUrl,
        hideProfile,
        address,
        age,
        sex,
        job,
        email,
        icq,
        webTitle,
        webAddress,
        photo,
        bestWebsites,
        useBgImage,
      }),
    });
    if (res.ok) {
      saveDraft(islandId, {
        bio,
        address,
        age,
        sex,
        job,
        email,
        icq,
        webTitle,
        webAddress,
        photo,
        bestWeb1,
        bestWeb2,
        bestWeb3,
        myhomeImage,
        customBg,
        useBgImage,
        customCss,
        cssUrl: trimmedCssUrl,
        hideProfile,
      });
      setStatusMsg(isJa ? "プロフィールを保存しました。" : "Profile saved.");
      await load();
    } else {
      setStatusMsg(
        isJa
          ? "保存に失敗しました（パスワードを確認してください）。"
          : "Save failed (check your password).",
      );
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
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={isJa ? "地域・住所" : "Location"}
                  size={18}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={age}
                  onChange={(e) =>
                    setAge(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  placeholder={isJa ? "年齢" : "Age"}
                  size={5}
                />
                <select
                  value={sex}
                  onChange={(e) =>
                    setSex(e.target.value as "male" | "female" | "other" | "")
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
                  value={job}
                  onChange={(e) => setJob(e.target.value)}
                  placeholder={isJa ? "職業" : "Job"}
                  size={18}
                />
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  size={22}
                />
                <input
                  type="text"
                  value={icq}
                  onChange={(e) => setIcq(e.target.value)}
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
                  value={webTitle}
                  onChange={(e) => setWebTitle(e.target.value)}
                  placeholder={isJa ? "サイト名" : "Site Title"}
                  size={18}
                />
                <input
                  type="text"
                  value={webAddress}
                  onChange={(e) => setWebAddress(e.target.value)}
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
                    value={bestWeb1}
                    onChange={(e) => setBestWeb1(e.target.value)}
                    placeholder="1. https://..."
                    size={44}
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={bestWeb2}
                    onChange={(e) => setBestWeb2(e.target.value)}
                    placeholder="2. https://..."
                    size={44}
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={bestWeb3}
                    onChange={(e) => setBestWeb3(e.target.value)}
                    placeholder="3. https://..."
                    size={44}
                  />
                </div>
              </td>
            </tr>
            <tr>
              <th>{isJa ? "画像設定" : "Images"}</th>
              <td className="space-y-1">
                <div>
                  <input
                    type="text"
                    value={myhomeImage}
                    onChange={(e) => setMyhomeImage(e.target.value)}
                    placeholder={
                      isJa
                        ? "マイホーム画像 URL (/img/... または https://...)"
                        : "Myhome Image URL (/img/... or https://...)"
                    }
                    size={44}
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={photo}
                    onChange={(e) => setPhoto(e.target.value)}
                    placeholder={isJa ? "プロフィール写真 URL" : "Photo URL"}
                    size={44}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customBg}
                    onChange={(e) => setCustomBg(e.target.value)}
                    placeholder={isJa ? "背景画像 URL" : "Background Image URL"}
                    size={36}
                  />
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={useBgImage}
                      onChange={(e) => setUseBgImage(e.target.checked)}
                    />
                    <span>{isJa ? "背景ON" : "Use BG"}</span>
                  </label>
                </div>
              </td>
            </tr>
            <tr>
              <th>
                {isJa ? "外部 CSS URL (.css)" : "External CSS URL (.css)"}
              </th>
              <td>
                <input
                  type="text"
                  value={cssUrl}
                  onChange={(e) => setCssUrl(e.target.value)}
                  placeholder="https://example.com/custom.css"
                  size={48}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "島独自 CSS (観光画面に適用)" : "Custom CSS"}</th>
              <td>
                <textarea
                  rows={3}
                  cols={48}
                  value={customCss}
                  onChange={(e) => setCustomCss(e.target.value)}
                  placeholder=".island-custom-scope { background-color: #f4fff4; }"
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "自己紹介" : "Bio"}</th>
              <td>
                <textarea
                  rows={3}
                  cols={48}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </td>
            </tr>
            <tr>
              <th>{isJa ? "操作" : "Action"}</th>
              <td className="space-x-3">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={hideProfile}
                    onChange={(e) => setHideProfile(e.target.checked)}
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
          const media = buildProfileMediaDisplay(p, isJa);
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
                {p.myhomeImage && (
                  <img
                    src={p.myhomeImage}
                    alt="myhome"
                    className="w-8 h-8 border border-[#88aaaa]"
                  />
                )}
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
                {p.cssUrl && (
                  <div>
                    CSS:{" "}
                    <a
                      href={p.cssUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {p.cssUrl}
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
                <div className="col-span-2">
                  {isJa ? "マイホーム画像 URL" : "Myhome Image URL"}:{" "}
                  {media.myhomeImageUrl ? (
                    <a
                      href={media.myhomeImageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline break-all"
                    >
                      {media.myhomeImageUrl}
                    </a>
                  ) : (
                    <span>{isJa ? "未設定" : "Not set"}</span>
                  )}
                </div>
                <div className="col-span-2">
                  {isJa ? "背景画像 URL" : "Custom BG URL"}:{" "}
                  {media.customBgUrl ? (
                    <a
                      href={media.customBgUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline break-all"
                    >
                      {media.customBgUrl}
                    </a>
                  ) : (
                    <span>{isJa ? "未設定" : "Not set"}</span>
                  )}
                </div>
                <div className="col-span-2">
                  {isJa ? "背景画像表示" : "Background Display"}:{" "}
                  {media.useBgImageLabel}
                </div>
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
