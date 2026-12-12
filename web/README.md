# Frontend
```
npm install
npm run dev
```
`.env`: `VITE_USE_MOCK=true` (no backend needed) or `false` (FastAPI on :8000 via the /api proxy).
All API calls live in `src/api/` (`types.ts` = the contract, `real.ts`, `mock.ts`). Components never call fetch directly.
