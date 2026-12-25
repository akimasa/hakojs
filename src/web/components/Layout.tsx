import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import {
  readSkin,
  SKIN_CHANGE_EVENT,
  SKIN_KEYS,
  type SkinKey,
  writeSkin,
} from "../lib/skinPrefs";
import { SiteFooter } from "./SiteFooter";

interface LayoutProps {
  children: ReactNode;
}

export function resolveEffectiveSkin(
  pathname: string,
  userSkin: SkinKey,
): SkinKey {
  if (pathname === "/space") return "space";
  if (pathname === "/ocean") return "ocean";
  return userSkin;
}

export function Layout({ children }: LayoutProps) {
  const { pathname } = useLocation();
  const { locale, localeCode, setLocaleCode, availableLocales } = useI18n();
  const [skin, setSkin] = useState<SkinKey>(() => readSkin());
  const effectiveSkin = resolveEffectiveSkin(pathname, skin);

  useEffect(() => {
    document.documentElement.dataset.skin = effectiveSkin;
  }, [effectiveSkin]);

  useEffect(() => {
    const handleSkinChange = (e: Event) => {
      const next = (e as CustomEvent<SkinKey>).detail;
      if (next && SKIN_KEYS.includes(next)) {
        setSkin(next);
      }
    };
    window.addEventListener(SKIN_CHANGE_EVENT, handleSkinChange);
    return () =>
      window.removeEventListener(SKIN_CHANGE_EVENT, handleSkinChange);
  }, []);

  const navItems = [
    { to: "/", label: locale.ui.layout.backToTop },
    { to: "/history", label: locale.ui.layout.history },
    { to: "/ranking", label: locale.ui.layout.ranking },
    { to: "/profiles", label: locale.ui.layout.profiles },
    { to: "/help", label: locale.ui.layout.help },
    { to: "/lbbs", label: locale.ui.layout.lbbs },
    { to: "/camp", label: locale.ui.layout.camp },
    { to: "/analyzer", label: locale.ui.layout.analyzer },
    { to: "/maintenance", label: locale.ui.layout.maintenance },
  ];

  return (
    <div id="BodySpecial">
      <div
        id="LinkHead"
        className="flex items-center justify-between gap-4 flex-wrap text-sm"
      >
        <nav className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {navItems.map((item, idx) => (
            <Fragment key={item.to}>
              {idx > 0 && <span aria-hidden="true">/</span>}
              <Link to={item.to}>{item.label}</Link>
            </Fragment>
          ))}
        </nav>
        <div className="flex items-center gap-3 text-sm">
          <label>
            <span className="mr-1">{locale.ui.layout.skinLabel}:</span>
            <select
              aria-label="Skin"
              value={skin}
              onChange={(e) => {
                const next = e.target.value as SkinKey;
                setSkin(next);
                writeSkin(next);
              }}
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
      <hr />
      {children}
      <SiteFooter />
    </div>
  );
}
