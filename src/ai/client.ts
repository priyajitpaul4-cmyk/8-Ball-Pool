import { planShot, type AiRequest, type AiShot } from './ai';

let worker: Worker | null = null;
let broken = false;
let nextId = 0;
const pending = new Map<number, { req: AiRequest; resolve: (s: AiShot) => void }>();

function fallback() {
  broken = true;
  worker = null;
  for (const { req, resolve } of pending.values()) resolve(planShot({ ...req, budgetMs: 700 }));
  pending.clear();
}

/** Plan a shot off the main thread so the table keeps animating while the opponent thinks. */
export function requestShot(req: AiRequest): Promise<AiShot> {
  if (!worker && !broken) {
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; shot: AiShot }>) => {
        pending.get(e.data.id)?.resolve(e.data.shot);
        pending.delete(e.data.id);
      };
      worker.onerror = fallback;
    } catch {
      broken = true;
    }
  }
  if (!worker) return Promise.resolve(planShot({ ...req, budgetMs: 700 }));
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, { req, resolve });
    worker!.postMessage({ id, req });
  });
}
