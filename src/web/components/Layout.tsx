import type { ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { locale, localeCode, setLocaleCode, availableLocales } = useI18n();

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="space-x-4">
          <Link to="/">{locale.ui.layout.backToTop}</Link>
          <Link to="/ocean">{locale.ui.layout.oceanMap}</Link>
          <Link to="/space">{locale.ui.layout.spaceMap}</Link>
          <Link to="/monsters">{locale.ui.layout.monsterList}</Link>
          <Link to="/maintenance">{locale.ui.layout.maintenance}</Link>
        </div>
        <label className="text-sm">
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
      {children}
    </div>
  );
}
