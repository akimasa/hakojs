import { useI18n } from "../i18n/I18nContext";
import type { LoadError } from "../lib/api";

/** データが届くまでの表示。取得に失敗したら「読み込み中」の代わりに理由を出す */
export function LoadStatus({ error }: { error: LoadError | null }) {
  const { locale, resolveApiError } = useI18n();
  if (!error) return <div>{locale.ui.loading}</div>;
  const message =
    error.status === 503
      ? locale.code === "ja"
        ? "只今メンテナンス中です。暫くお待ち下さい。"
        : "The server is currently under maintenance. Please wait a moment and try again."
      : resolveApiError(error, locale.ui.home.fetchError);
  return <div role="alert">{message}</div>;
}
