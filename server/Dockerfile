# API server: Express + node:sqlite. Build context is the repo root (npm workspaces).
FROM node:24-bookworm-slim

WORKDIR /app

# Install dependencies first so Docker can cache this layer.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY server ./server
RUN npm run build -w server \
 && mkdir -p /app/data \
 && chown -R node:node /app/data

ENV NODE_ENV=production \
    PORT=4000 \
    DATABASE_PATH=/app/data/gomerge.db

EXPOSE 4000
VOLUME ["/app/data"]
USER node
WORKDIR /app/server
CMD ["node", "dist/index.js"]
