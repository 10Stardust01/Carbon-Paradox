import { replayApi, subscribeReplay } from "./replay";
import type { Api, SseEvent } from "./types";
export const USE_MOCK = false;
export const api: Api = replayApi;
export const subscribe = (cb:(ev?:SseEvent)=>void,_afterCursor?:number)=>subscribeReplay(()=>cb());
