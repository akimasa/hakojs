import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";

interface LayoutProps {
  children: ReactNode;
}

const SKIN_KEYS = [
  "standard",
  "khako",
  "khako2",
  "ra",
  "space",
  "ocean",
] as const;
type SkinKey = (typeof SKIN_KEYS)[number];
const STORAGE_SKIN = "hakojs_skin";

export function Layout({ children }: LayoutProps) {
  const { locale, localeCode, setLocaleCode, availableLocales } = useI18n();
  const [skin, setSkin] = useState<SkinKey>(() => {
    const saved = localStorage.getItem(STORAGE_SKIN);
    return SKIN_KEYS.includes(saved as SkinKey)
      ? (saved as SkinKey)
      : "standard";
  });

  useEffect(() => {
    document.documentElement.dataset.skin = skin;
    localStorage.setItem(STORAGE_SKIN, skin);
  }, [skin]);

  return (
    <div>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="space-x-3 flex flex-wrap">
          <Link to="/">{locale.ui.layout.backToTop}</Link>
          <Link to="/ocean">{locale.ui.layout.oceanMap}</Link>
          <Link to="/space">{locale.ui.layout.spaceMap}</Link>
          <Link to="/monsters">{locale.ui.layout.monsterList}</Link>
          <Link to="/exchange">{locale.ui.layout.exchange}</Link>
          <Link to="/camp">{locale.ui.layout.camp}</Link>
          <Link to="/ranking">{locale.ui.layout.ranking}</Link>
          <Link to="/history">{locale.ui.layout.history}</Link>
          <Link to="/profiles">{locale.ui.layout.profiles}</Link>
          <Link to="/lbbs">{locale.ui.layout.lbbs}</Link>
          <Link to="/analyzer">{locale.ui.layout.analyzer}</Link>
          <Link to="/help">{locale.ui.layout.help}</Link>
          <Link to="/rules">{locale.ui.layout.rules}</Link>
          <Link to="/maintenance">{locale.ui.layout.maintenance}</Link>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <label>
            <span className="mr-1">{locale.ui.layout.skinLabel}:</span>
            <select
              aria-label="Skin"
              value={skin}
              onChange={(e) => setSkin(e.target.value as SkinKey)}
            >
              {SKIN_KEYS.map((key) => (
                <option key={key} value={key}>
                  {locale.ui.layout.skins[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mr-1">{locale.ui.layout.languageLabel}:</span>
            <select
              aria-label="Language"
              value={localeCode}
              onChange={(e) => setLocaleCode(e.target.value)}
            >
              {availableLocales.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {children}
    </div>
  );
}
