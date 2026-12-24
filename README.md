# OMS Performer PWA

Frontend PWA for performer self-service. The application is built with TypeScript strict, React, Vite and the shared API transport in `src/api`.

## Requirements

- Node.js 24 LTS or later supported LTS
- npm 11 or later

## Setup

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Vite serves the application at `http://localhost:8090`. Set `API_BASE_URL` in `.env.local` to choose the API origin. The default is `https://api.oms.test`.

## Commands

```powershell
npm run lint
npm run test
npm run build
```

## Generated API types

Generated API types use only the performer path allowlist. From the workspace root, regenerate them after the public OpenAPI bundle has been updated:

```powershell
npm --prefix pwa run api:types -- --input ../platform/contracts/openapi_oms_public.json
```

The generator keeps only the allowlisted paths and the component schemas transitively referenced by those paths. Do not hand-edit `src/api/generated/openapi.ts`.
