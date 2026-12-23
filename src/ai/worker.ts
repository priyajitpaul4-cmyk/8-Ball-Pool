import { planShot, type AiRequest } from './ai';

self.onmessage = (e: MessageEvent<{ id: number; req: AiRequest }>) => {
  (self as unknown as Worker).postMessage({ id: e.data.id, shot: planShot(e.data.req) });
};
