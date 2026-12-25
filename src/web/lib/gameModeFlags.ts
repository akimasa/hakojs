export interface GameModeSettings {
  gameMode?: string;
  warFlg?: number;
  tournamentMode?: number;
}

/**
 * 戦争モードか。戦争・サバイバル・トーナメントは同時に有効にできるため、
 * サーバーが返す独立フラグを優先し、フラグが無い古い設定だけ gameMode で判定する。
 */
export function isWarSettings(settings: GameModeSettings): boolean {
  return settings.warFlg !== undefined
    ? settings.warFlg > 0
    : settings.gameMode === "war";
}

/** 簡易トーナメントの種類 (0:無効, 1:有効, 2:怪獣付き) */
export function getTournamentSetting(settings: GameModeSettings): number {
  if (settings.tournamentMode !== undefined) return settings.tournamentMode;
  if (settings.gameMode === "tournament_monster") return 2;
  return settings.gameMode === "tournament" ? 1 : 0;
}
