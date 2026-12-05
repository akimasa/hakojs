import type { ReactNode } from "react";
import { Link } from "react-router";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div>
      <div>
        <Link to="/">トップへ戻る</Link>
      </div>
      {children}
    </div>
  );
}
