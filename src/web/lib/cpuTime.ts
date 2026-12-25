export interface CpuTime {
  user: number;
  system: number;
}

let current: CpuTime | null = null;
const listeners = new Set<() => void>();

function update(next: CpuTime | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/** 表示中の画面のために使われた CPU 時間の合計。サーバーが返さない環境では null */
export function getCpuTime(): CpuTime | null {
  return current;
}

export function subscribeCpuTime(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 画面を移ったときに合計を戻す */
export function resetCpuTime(): void {
  if (current) update(null);
}

/** 応答の X-Cpu-Time「user;system」(秒) を合計に加える */
export function recordCpuTime(header: string | null | undefined): void {
  const [user, system] = (header ?? "").split(";").map(Number.parseFloat);
  if (!Number.isFinite(user) || !Number.isFinite(system)) return;
  update({
    user: (current?.user ?? 0) + user,
    system: (current?.system ?? 0) + system,
  });
}

export async function trackedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(input, init);
  recordCpuTime(res.headers?.get("X-Cpu-Time"));
  return res;
}
