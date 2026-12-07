import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type IslandNameItem } from "../lib/api";

interface ProfileDto {
  islandId: number;
  islandName: string;
  ownerName?: string;
  bio: string;
  myhomeImage: string;
  customBg: string;
  customCss: string;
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
  hideProfile: boolean;
}

const DRAFT_KEY_PREFIX = "hakojs_profile_draft_";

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

export function ProfilesPage() {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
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
  const [webTitle, setWebTitle] = useState("");
  const [webAddress, setWebAddress] = useState("");
  const [photo, setPhoto] = useState("");
  const [bestWeb1, setBestWeb1] = useState("");
  const [bestWeb2, setBestWeb2] = useState("");
  const [bestWeb3, setBestWeb3] = useState("");
  const [myhomeImage, setMyhomeImage] = useState("");
  const [customBg, setCustomBg] = useState("");
  const [useBgImage, setUseBgImage] = useState(true);
  const [customCss, setCustomCss] = useState("");
  const [hideProfile, setHideProfile] = useState(false);
  const [restoredHiddenNote, setRestoredHiddenNote] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const applyProfileToForm = useCallback(
    (targetId: string, list: ProfileDto[]) => {
      const idNum = Number.parseInt(targetId, 10);
      const found = list.find((p) => p.islandId === idNum);
      if (found) {
        setRestoredHiddenNote(false);
        setBio(found.bio ?? "");
        setAddress(found.address ?? "");
        setAge(found.age ?? "");
        setSex(found.sex ?? "");
        setJob(found.job ?? "");
        setEmail(found.email ?? "");
        setWebTitle(found.webTitle ?? "");
        setWebAddress(found.webAddress ?? "");
        setPhoto(found.photo ?? "");
        setBestWeb1(found.bestWebsites?.[0] ?? "");
        setBestWeb2(found.bestWebsites?.[1] ?? "");
        setBestWeb3(found.bestWebsites?.[2] ?? "");
        setMyhomeImage(found.myhomeImage ?? "");
        setCustomBg(found.customBg ?? "");
        setUseBgImage(found.useBgImage ?? true);
        setCustomCss(found.customCss ?? "");
        setHideProfile(Boolean(found.hideProfile));
        return;
      }
      // 非公開設定(hideProfile)等で公開一覧に含まれない場合、ローカル保存済み編集内容を復元する
      const draft = loadDraft(targetId);
      if (draft) {
        setRestoredHiddenNote(draft.hideProfile);
        setBio(draft.bio);
        setAddress(draft.address);
        setAge(draft.age);
        setSex(draft.sex);
        setJob(draft.job);
        setEmail(draft.email);
        setWebTitle(draft.webTitle);
        setWebAddress(draft.webAddress);
        setPhoto(draft.photo);
        setBestWeb1(draft.bestWeb1);
        setBestWeb2(draft.bestWeb2);
        setBestWeb3(draft.bestWeb3);
        setMyhomeImage(draft.myhomeImage);
        setCustomBg(draft.customBg);
        setUseBgImage(draft.useBgImage);
        setCustomCss(draft.customCss);
        setHideProfile(draft.hideProfile);
      } else {
        setRestoredHiddenNote(false);
        setBio("");
        setAddress("");
        setAge("");
        setSex("");
        setJob("");
        setEmail("");
        setWebTitle("");
        setWebAddress("");
        setPhoto("");
        setBestWeb1("");
        setBestWeb2("");
        setBestWeb3("");
        setMyhomeImage("");
        setCustomBg("");
        setUseBgImage(true);
        setCustomCss("");
        setHideProfile(false);
      }
    },
    [],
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
        applyProfileToForm(nextId, loadedProfiles);
        return;
      }
    }
    applyProfileToForm(islandId, loadedProfiles);
  }, [applyProfileToForm, islandId]);

  useEffect(() => {
    void load();
  }, [load]);

  function fillFromProfile(targetId: string) {
    setIslandId(targetId);
    applyProfileToForm(targetId, profiles);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const bestWebsites = [bestWeb1, bestWeb2, bestWeb3]
      .map((u) => u.trim())
      .filter(Boolean);
    const res = await apiClient.api.profiles[":id"].$post({
      param: { id: islandId },
      json: {
        password,
        bio,
        myhomeImage,
        customBg,
        customCss,
        hideProfile,
        address,
        age,
        sex,
        job,
        email,
        webTitle,
        webAddress,
        photo,
        bestWebsites,
        useBgImage,
      },
    });
    if (res.ok) {
      saveDraft(islandId, {
        bio,
        address,
        age,
        sex,
        job,
        email,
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
        <p className="text-xs text-[#666666] my-1">
          {isJa
            ? "※ この島は非公開設定のため、前回保存した編集内容をローカルから復元しました。"
            : "Note: This profile is currently hidden; restored your last saved draft locally."}
        </p>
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
                  {islands.map((isl) => (
                    <option key={isl.id} value={isl.id}>
                      {isl.name} (#{isl.id})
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
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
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
              <th>{isJa ? "職業 / メール" : "Job / Email"}</th>
              <td className="space-x-2">
                <input
                  type="text"
                  value={job}
                  onChange={(e) => setJob(e.target.value)}
                  placeholder={isJa ? "職業" : "Job"}
                  size={20}
                />
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  size={24}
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
          return (
            <div
              key={p.islandId}
              className="border border-[#88aaaa] bg-[#f8fff8] p-2 text-xs space-y-1"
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
