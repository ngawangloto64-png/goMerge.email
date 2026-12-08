# Web app: Next.js. Build context is the repo root (npm workspaces).
FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY web ./web

# Next.js bakes rewrites into the build, so the API address must be known at build time.
# Inside Docker it is the API service name on the compose network.
ARG API_ORIGIN=http://api:4000
ENV API_ORIGIN=${API_ORIGIN} \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w web

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

EXPOSE 3000
USER node
WORKDIR /app/web
CMD ["npx", "next", "start", "-p", "3000", "-H", "0.0.0.0"]
