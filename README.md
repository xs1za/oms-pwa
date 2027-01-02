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

Генератор оставляет только разрешённые пути и схемы компонентов, на которые эти пути ссылаются транзитивно. Не редактируйте `src/api/generated/openapi.ts` вручную. Unit-тест фильтра использует закоммиченный снимок публичного бандла `tests/fixtures/openapi-public.snapshot.json`, чтобы проходить в отдельном checkout без соседнего репозитория `platform`; при обновлении бандла обновите снимок.

## Регистрация, вход и восстановление пароля

Публичные экраны доступны по маршрутам `/register`, `/login` и `/password-reset`. Закрытые разделы `/profile`, `/shifts`, `/history` и `/channels` требуют активную сессию: без access token приложение перенаправляет на `/login?next=<исходный путь>` и после входа возвращает пользователя по сохранённому адресу. Публичная страница оффера `/shift-offers` остаётся доступной без входа.

Сценарий регистрации состоит из трёх шагов: телефон, код из SMS и данные профиля с паролем и согласиями. Номер проверяется на допустимый формат перед отправкой, а итоговое преобразование в E.164 выполняет OMS1. После подтверждения кода `registration_ticket`, срок действия и телефон хранятся в `sessionStorage`; при `409 registration_incomplete` и сетевом сбое повтор завершения регистрации отправляется с тем же ticket и тем же `Idempotency-Key`. Ticket удаляется после успешной регистрации, истечения срока или перехода на `/login`.

После входа `POST /v1/auth/token` приложение вызывает `GET /v1/auth/me` и требует роль `performer`, затем загружает `GET /v1/me/performer-profile`. При `409 performer_profile_sync_pending` профиль запрашивается повторно с интервалом 5 секунд, не более трёх раз. Если `booking_eligibility.can_book` равно `true`, открывается `/shifts`; при `false` открывается `/profile` со списком причин из `booking_eligibility.reasons`.

Восстановление пароля показывает `request_id`, `expires_at` и `delivery_channel` после запроса кода. После `204` на подтверждение локальная сессия, IndexedDB, Cache Storage и состояние запросов очищаются, а пользователь должен войти заново. Кнопка «Выйти» отправляет refresh token в `POST /v1/auth/logout`, затем выполняет ту же очистку; при сетевой ошибке локальное состояние очищается, а пользователь видит сообщение о завершении сеанса на устройстве.

Access token хранится только в памяти, refresh token хранится только в IndexedDB. `localStorage` не используется. Пароль, OTP-код, `registration_ticket` и токены не записываются в логи и телеметрию.

### Стенд с mock-провайдером SMS

Для проверки на стенде OMS1 запускается с `SMS_PROVIDER=mock`. В этом режиме OMS1 не отправляет реальные SMS, а принимает код подтверждения `000000` для регистрации и восстановления пароля. Используйте тестовый телефон `+79991234567` и пароль не короче требований OMS1. Production-настройки SMS-провайдера в PWA не задаются.

Таймеры повторной отправки SMS и входа основаны на `retry_after_seconds` из успешного ответа и на заголовке `Retry-After` для `429`. Время окончания таймера хранится в `sessionStorage`, поэтому после перезагрузки страницы отсчёт продолжается с того же момента. POST-запросы регистрации, входа и сброса пароля не повторяются автоматически: повтор выполняется только вручную после окончания таймера или устранения причины ошибки.

## Контейнер и развёртывание в Kubernetes

Production-образ использует закреплённый runtime `nginx-unprivileged` (multi-stage сборка). GitHub Actions на pull request запускает lint, unit-тесты, production-сборку Vite, проверку отсутствия source maps и Docker build. Push в `main` публикует образ в `ghcr.io/xs1za/oms-pwa` только с неизменяемым тегом short commit SHA. Публикация выполняется в GitHub environment `production`: настройте required reviewers в настройках репозитория, чтобы job публикации ждал подтверждения.

Сборка и локальный запуск образа:

```powershell
docker build --build-arg API_BASE_URL=https://api.oms.test -t ghcr.io/xs1za/oms-pwa:local .
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m -p 8080:8080 -e API_BASE_URL=https://api.oms.test ghcr.io/xs1za/oms-pwa:local
```

Контейнер слушает порт `8080` под UID `101` и работает с read-only root filesystem; nginx пишет только в `/tmp`. Он отдаёт SPA fallback, `/healthz`, runtime-конфигурацию API и статические файлы. Access logs содержат метод запроса, host, статус, длительность и IP клиента; пути запросов, query strings и Referer в них отсутствуют. Source maps в образ не входят.

### Настройка окружения

`API_BASE_URL` задаёт origin API без пути, query, fragment и credentials. `https://api.oms.test` — значение по умолчанию для build-аргумента Vite и runtime контейнера. При старте контейнера `40-runtime-config.sh` строго проверяет `API_BASE_URL` (обязательный hostname, запрет credentials, пути, query и fragment, HTTP только для `localhost`/`127.0.0.1`) и записывает `/tmp/pwa-runtime-config.js`; nginx отдаёт его как `/runtime-config.js` с `no-store`, переопределяя значение build-времени без пересборки образа. API-учётные данные и другие секреты не должны попадать в образ, ConfigMap или логи workflow.

Примените Kubernetes-ресурсы в существующий namespace `oms`:

```powershell
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/pwa -n oms
kubectl port-forward -n oms service/pwa 8091:80
```

ConfigMap `pwa-config` для kind задаёт `API_BASE_URL=https://api.oms.test`; Deployment читает его через `configMapKeyRef`, поэтому смена origin API не требует пересборки образа. Deployment закрепляет неизменяемый short-SHA тег опубликованного образа (`ghcr.io/xs1za/oms-pwa:487b384` в текущем manifest) и использует `imagePullPolicy: IfNotPresent`. После публикации нового образа из `main` обновите тег в `k8s/deployment.yaml` на новый short SHA из job `publish` и примените manifest:

```powershell
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/pwa -n oms
kubectl set image deployment/pwa pwa=ghcr.io/xs1za/oms-pwa:<short-sha> -n oms
```

Service — `pwa:80`. Его Gateway HTTPRoute, TLS, CORS, CSP, HSTS и `X-Content-Type-Options` управляются в `oms-platform` задачей INFRA-OPS-0013. Полный порядок начального развёртывания kind, включая применение `pwa/k8s/deployment.yaml` до Gateway, описан в `platform/docs/K8S_FULL_SETUP.md`, раздел 3.12.
