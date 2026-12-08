FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ARG NODE_OPTIONS=--max-old-space-size=384
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 NODE_OPTIONS=${NODE_OPTIONS}
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev --ignore-scripts --offline --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer fonts-liberation fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/server.ts /app/package.json ./
ENV NODE_ENV=production PORT=3000 APP_LOCAL_MODE=false
USER node
EXPOSE 3000
CMD ["node", "--import", "tsx", "server.ts"]
