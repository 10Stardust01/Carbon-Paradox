import { mockApi, subscribeMockEvents } from "./mock";
import { connectEvents, realApi } from "./real";
import type { Api, SseEvent } from "./types";

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";
export const api: Api = USE_MOCK ? mockApi : realApi;

/** Live updates use SSE (/v1/events) in real mode and in-memory event callbacks in mock mode. */
export const subscribe = (cb: (ev?: SseEvent) => void, afterCursor?: number) =>
  USE_MOCK ? subscribeMockEvents(cb) : connectEvents(cb, afterCursor);
