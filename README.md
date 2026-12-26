# OMS Performer PWA

Frontend PWA для самообслуживания исполнителя. Приложение собрано на TypeScript strict, React, Vite и общем API-транспорте в `src/api`.

## Требования

- Node.js 24 LTS или другая поддерживаемая LTS-версия
- npm 11 или новее

## Настройка

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Vite запускает приложение по адресу `http://localhost:8090`. Укажите `API_BASE_URL` в `.env.local`, чтобы выбрать origin API. Значение по умолчанию — `https://api.oms.test`.

## Команды

```powershell
npm run lint
npm run test
npm run build
```

## Генерируемые типы API

Генерируемые типы API используют только allowlist путей исполнителя. После обновления публичного OpenAPI-бандла перегенерируйте их из корня workspace:

```powershell
npm --prefix pwa run api:types -- --input ../platform/contracts/openapi_oms_public.json
```

Генератор оставляет только разрешённые пути и схемы компонентов, на которые эти пути ссылаются транзитивно. Не редактируйте `src/api/generated/openapi.ts` вручную.

## Контейнер и развёртывание в Kubernetes

Production-образ использует закреплённый runtime `nginx-unprivileged` (multi-stage сборка). GitHub Actions на pull request запускает lint, unit-тесты, production-сборку Vite, проверку отсутствия source maps и Docker build. Push в `main` публикует образ в `ghcr.io/xs1za/oms-pwa` с тегом short commit SHA и перемещаемым тегом `main`. Публикация выполняется в GitHub environment `production`: настройте required reviewers в настройках репозитория, чтобы job публикации ждал подтверждения.

Сборка и локальный запуск образа:

```powershell
docker build --build-arg API_BASE_URL=https://api.oms.test -t ghcr.io/xs1za/oms-pwa:local .
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m -p 8080:8080 -e API_BASE_URL=https://api.oms.test ghcr.io/xs1za/oms-pwa:local
```

Контейнер слушает порт `8080` под UID `101` и работает с read-only root filesystem; nginx пишет только в `/tmp`. Он отдаёт SPA fallback, `/healthz`, runtime-конфигурацию API и статические файлы. Access logs содержат метод запроса, host, статус, длительность и IP клиента; пути запросов, query strings и Referer в них отсутствуют. Source maps в образ не входят.

### Настройка окружения

`API_BASE_URL` задаёт origin API. `https://api.oms.test` — значение по умолчанию для build-аргумента Vite и runtime контейнера. При старте контейнера `40-runtime-config.sh` проверяет `API_BASE_URL` и записывает `/tmp/pwa-runtime-config.js`; nginx отдаёт его как `/runtime-config.js` с `no-store`, переопределяя значение build-времени без пересборки образа. Допускаются только HTTPS-origin, либо HTTP на `localhost`/`127.0.0.1`. API-учётные данные и другие секреты не должны попадать в образ, ConfigMap или логи workflow.

Примените Kubernetes-ресурсы в существующий namespace `oms`:

```powershell
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/pwa -n oms
kubectl port-forward -n oms service/pwa 8091:80
```

ConfigMap `pwa-config` для kind задаёт `API_BASE_URL=https://api.oms.test`; Deployment читает его через `configMapKeyRef`, поэтому смена origin API не требует пересборки образа. Для kind окружения Deployment использует перемещаемый тег `main`. Для воспроизводимого rollout выберите опубликованный образ с short-SHA тегом:

```powershell
kubectl set image deployment/pwa pwa=ghcr.io/xs1za/oms-pwa:<short-sha> -n oms
```

Service — `pwa:80`. Его Gateway HTTPRoute, TLS, CORS, CSP, HSTS и `X-Content-Type-Options` управляются в `oms-platform` задачей INFRA-OPS-0013.
