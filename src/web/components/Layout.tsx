import type { ReactNode } from "react";
import { Link } from "react-router";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div>
      <div className="space-x-4">
        <Link to="/">トップへ戻る</Link>
        <Link to="/maintenance">メンテナンス</Link>
      </div>
      {children}
    </div>
  );
}
