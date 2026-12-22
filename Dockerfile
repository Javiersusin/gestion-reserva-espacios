# syntax=docker/dockerfile:1
# ── Front estático servido por nginx ───────────────────────────────────────
# Los valores VITE_* se inyectan en tiempo de BUILD (son variables de
# compilación): si cambias .env, vuelve a construir con `docker compose up -d --build`.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public

ARG VITE_NOMBRE_PUEBLO=Ansó
ARG VITE_CODIGO_POSTAL=22728
ARG VITE_EMAIL_AYUNTAMIENTO=ayuntamiento@anso.es
ARG VITE_SITE_URL=http://localhost:8080
ARG VITE_SUPABASE_URL=
ARG VITE_SUPABASE_ANON_KEY=
ENV VITE_NOMBRE_PUEBLO=$VITE_NOMBRE_PUEBLO \
    VITE_CODIGO_POSTAL=$VITE_CODIGO_POSTAL \
    VITE_EMAIL_AYUNTAMIENTO=$VITE_EMAIL_AYUNTAMIENTO \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY

RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
