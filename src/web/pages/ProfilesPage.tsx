import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface ProfileDto {
  islandId: number;
  islandName: string;
  bio: string;
  myhomeImage: string;
  customBg: string;
  customCss: string;
}

export function ProfilesPage() {
  const { locale } = useI18n();
  const [profiles, setProfiles] = useState<ProfileDto[]>([]);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [bio, setBio] = useState("");
  const [myhomeImage, setMyhomeImage] = useState("");
  const [customBg, setCustomBg] = useState("");
  const [customCss, setCustomCss] = useState("");
  const [hideProfile, setHideProfile] = useState(false);

  const load = useCallback(async () => {
    const res = await apiClient.api.profiles.$get();
    if (res.ok) {
      const j = (await res.json()) as { profiles: ProfileDto[] };
      setProfiles(j.profiles);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    await apiClient.api.profiles[":id"].$post({
      param: { id: islandId },
      json: { password, bio, myhomeImage, customBg, customCss, hideProfile },
    });
    await load();
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.profiles}</h1>
      <form onSubmit={handleSave} className="space-y-1 my-2">
        <div className="space-x-2">
          <input
            type="number"
            value={islandId}
            onChange={(e) => setIslandId(e.target.value)}
            className="w-20"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
          />
        </div>
        <div>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Bio"
          />
          <input
            type="text"
            value={myhomeImage}
            onChange={(e) => setMyhomeImage(e.target.value)}
            placeholder="Myhome Image URL"
          />
          <input
            type="text"
            value={customBg}
            onChange={(e) => setCustomBg(e.target.value)}
            placeholder="Custom BG"
          />
          <input
            type="text"
            value={customCss}
            onChange={(e) => setCustomCss(e.target.value)}
            placeholder="Custom CSS"
          />
          <label className="ml-2">
            <input
              type="checkbox"
              checked={hideProfile}
              onChange={(e) => setHideProfile(e.target.checked)}
            />{" "}
            Hide
          </label>
          <button type="submit" className="ml-2">
            Save
          </button>
        </div>
      </form>
      <hr className="my-2" />
      {profiles.map((p) => (
        <div key={p.islandId} className="border-b py-1">
          <strong>{p.islandName}</strong>: {p.bio || "-"}
        </div>
      ))}
    </div>
  );
}
