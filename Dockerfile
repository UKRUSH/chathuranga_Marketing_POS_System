# Chathuranga ERP — production container (Railway, or any Docker host).
#
# Runtime settings come from the host's environment (Railway → Variables), never from this image:
#   DATABASE_URL            required — PostgreSQL (Neon) connection string
#   INITIAL_ADMIN_USERNAME  first start only (default "admin")
#   INITIAL_ADMIN_PASSWORD  first start only — the first admin's temporary password
#   PORT                    set by Railway; the server listens on it
# Pending database migrations are applied automatically when the app first connects
# (set AUTO_MIGRATE=false to turn that off). See docs/DEPLOYMENT.md.

ARG NODE_VERSION=22

# ---------- 1. All dependencies (the build needs the dev tools: TypeScript, Tailwind) ----------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------- 2. Build ----------
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Optional receipt / PDF business details, baked in at build time (Railway passes variables with
# these names to the build). Empty = the defaults in lib/business.ts.
ARG NEXT_PUBLIC_BUSINESS_ADDRESS=""
ARG NEXT_PUBLIC_BUSINESS_PHONE=""
ARG NEXT_PUBLIC_BUSINESS_EMAIL=""
ENV NEXT_PUBLIC_BUSINESS_ADDRESS=$NEXT_PUBLIC_BUSINESS_ADDRESS \
    NEXT_PUBLIC_BUSINESS_PHONE=$NEXT_PUBLIC_BUSINESS_PHONE \
    NEXT_PUBLIC_BUSINESS_EMAIL=$NEXT_PUBLIC_BUSINESS_EMAIL
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The build must never reach the real database: with DATABASE_URL empty it uses a throwaway
# embedded database inside this build stage, which is not copied into the final image.
RUN DATABASE_URL= PGLITE_DATA_DIR=/tmp/pglite-build npm run build

# ---------- 3. Production dependencies only ----------
FROM node:${NODE_VERSION}-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---------- 4. Runtime ----------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
# Read at runtime: migrations (drizzle/), letterheads and logos for PDFs (public/), the config.
COPY --chown=node:node package.json next.config.ts ./
COPY --chown=node:node public ./public
COPY --chown=node:node drizzle ./drizzle

USER node
EXPOSE 3000
# Railway sets PORT; listen on every interface so its proxy can reach the app.
CMD ["sh", "-c", "exec node_modules/.bin/next start -H 0.0.0.0 -p ${PORT:-3000}"]
