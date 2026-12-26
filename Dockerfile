FROM node:24.12.0-alpine3.22@sha256:4f4a059445c5a6ef2b9d169d9afde176301263178141fc05ba657dab1c84f9a7 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN sed -i 's/\r$//' nginx/nginx.conf nginx/default.conf nginx/40-runtime-config.sh
ARG API_BASE_URL=https://api.oms.test
ENV API_BASE_URL=${API_BASE_URL}
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29.5-alpine@sha256:42a7d7f2ee23e9f5a1dcdf3647ba5c585bbd18f79e79cd817e70e8cd61c55779

COPY --from=build /app/nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build --chmod=0555 /app/nginx/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
COPY --from=build /app/dist/ /usr/share/nginx/html/

USER 101
EXPOSE 8080
