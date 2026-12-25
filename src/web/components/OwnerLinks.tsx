import { Link } from "react-router";

/**
 * 開発画面の上に出すリンク (Perl hako-map.cgi:2074-2083 tempOwnerHeader)。
 * 陣営画面は、開くとそのまま自分の陣営の作戦本部を出す。
 */
export function OwnerLinks({
  islandId,
  settings,
  isJa,
}: {
  islandId: number;
  settings: { ruleset: string; allyFlg?: number; allyDisp?: number };
  isJa: boolean;
}) {
  if (settings.ruleset !== "qhako") return null;
  const links = [
    { to: "/ocean", label: isJa ? "海域へ" : "Ocean" },
    { to: "/space", label: isJa ? "宇宙へ" : "Space" },
  ];
  if ((settings.allyFlg ?? 0) > 0 && (settings.allyDisp ?? 0) > 0) {
    links.push({
      to: `/camp?hq=${islandId}`,
      label: isJa ? "陣営画面へ" : "Camp HQ",
    });
  }
  return (
    <div className="mb-2 text-center space-x-3">
      {links.map((l) => (
        <span key={l.to}>
          [
          <Link to={l.to} target="_blank">
            {l.label}
          </Link>
          ]
        </span>
      ))}
    </div>
  );
}
