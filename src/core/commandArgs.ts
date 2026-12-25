const COM_WARP = 36;
const WARP_DIR_MAX = 6;

/**
 * 保存前に命令の数量を直す。
 * Perl hako-js.cgi:432-452, 338-341, 707-720: 転移装置建設の数量 7 以上は一覧を描くときに 6(左上)へ直し、
 * その値を送信用の計画に書き出す。一覧の「左上」と保存される方向は必ず一致する。
 */
export function normalizeCommandArg(kind: number, arg: number): number {
  return kind === COM_WARP && arg > WARP_DIR_MAX ? WARP_DIR_MAX : arg;
}

export function normalizeCommandArgs<T extends { kind: number; arg: number }>(
  commands: readonly T[],
): T[] {
  return commands.map((cmd) => {
    const arg = normalizeCommandArg(cmd.kind, cmd.arg);
    return arg === cmd.arg ? cmd : { ...cmd, arg };
  });
}
