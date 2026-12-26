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

## Container and Kubernetes deployment

The production image uses a pinned `nginx-unprivileged` runtime (multi-stage build). GitHub Actions runs lint, unit tests, the Vite production build, a source-map check, and a Docker build for pull requests. Pushes to `main` publish the image to `ghcr.io/xs1za/oms-pwa` with a short commit SHA tag and the moving `main` tag. Publishing runs in the `production` GitHub environment; configure its required reviewers in repository settings so the publish job waits for approval.

Build and run the image locally:

```powershell
docker build --build-arg API_BASE_URL=https://api.oms.test -t ghcr.io/xs1za/oms-pwa:local .
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m -p 8080:8080 -e API_BASE_URL=https://api.oms.test ghcr.io/xs1za/oms-pwa:local
```

The container listens on port `8080` as UID `101` and works with a read-only root filesystem; nginx writes only to `/tmp`. It serves the SPA fallback, `/healthz`, runtime API configuration, and static files. Access logs contain request method, host, status, duration, and client IP; they omit request paths, query strings, and Referer. The image contains no source maps.

### Environment configuration

`API_BASE_URL` selects the API origin. `https://api.oms.test` is the default for both the Vite build argument and the container runtime. At container start `40-runtime-config.sh` validates `API_BASE_URL` and writes `/tmp/pwa-runtime-config.js`; nginx serves it as no-store `/runtime-config.js`, which overrides the build-time value without rebuilding the image. Only HTTPS origins, or HTTP on `localhost`/`127.0.0.1`, are accepted. No API credentials or other secrets belong in the image, ConfigMap, or workflow logs.

Apply the Kubernetes resources to the existing `oms` namespace:

```powershell
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/pwa -n oms
kubectl port-forward -n oms service/pwa 8091:80
```

The kind ConfigMap `pwa-config` sets `API_BASE_URL=https://api.oms.test`; the Deployment reads it through `configMapKeyRef`, so changing the API origin does not require rebuilding the image. The Deployment uses the moving `main` tag for the kind environment. For a reproducible rollout, select the published short-SHA image:

```powershell
kubectl set image deployment/pwa pwa=ghcr.io/xs1za/oms-pwa:<short-sha> -n oms
```

The Service is `pwa:80`. Its Gateway HTTPRoute, TLS, CORS, CSP, HSTS, and `X-Content-Type-Options` are managed in `oms-platform` by INFRA-OPS-0013.
