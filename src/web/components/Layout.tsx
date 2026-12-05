import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const location = useLocation();
  const isHome = location.pathname === "/";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-900/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 group">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-bold text-sm group-hover:bg-emerald-500/25 transition">
              島
            </span>
            <div>
              <span className="font-bold tracking-tight text-slate-100">
                箱庭諸島
              </span>
              <span className="ml-2 text-xs text-slate-400 font-mono">
                hakojs
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-2 text-sm">
            <Link
              to="/"
              className={`px-3 py-1.5 rounded-lg transition ${
                isHome
                  ? "bg-slate-800 text-white font-medium"
                  : "text-slate-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              トップ
            </Link>
            <Link
              to="/login"
              className={`px-3 py-1.5 rounded-lg transition ${
                location.pathname === "/login"
                  ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 font-medium"
                  : "text-slate-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              開発計画
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
        {children}
      </main>

      <footer className="border-t border-slate-900 py-4 text-center text-xs text-slate-500">
        hakojs — Modernized with Hono, React 19, Tailwind CSS v4 &amp; SQLite
      </footer>
    </div>
  );
}
