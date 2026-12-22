# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS app
WORKDIR /app
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]

FROM mcr.microsoft.com/playwright:v1.64.1-noble AS tests
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci
COPY tests ./tests
COPY src ./src
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
CMD ["npm", "run", "test:unit:coverage"]
