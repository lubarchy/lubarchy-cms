FROM node:22-alpine AS builder
WORKDIR /app

RUN npm install -g pnpm@12.24.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/plugin-sdk/package.json packages/plugin-sdk/
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/cms/package.json apps/cms/

RUN pnpm install --frozen-lockfile

COPY packages/plugin-sdk packages/plugin-sdk
COPY packages/core packages/core
COPY apps/api apps/api

RUN pnpm --filter @lubarchy/plugin-sdk build \
  && pnpm --filter @lubarchy/core build \
  && pnpm --filter @lubarchy/api build \
  && pnpm prune --prod

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV API_PORT=4000

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/plugin-sdk/package.json ./packages/plugin-sdk/
COPY --from=builder /app/packages/plugin-sdk/dist ./packages/plugin-sdk/dist
COPY --from=builder /app/packages/plugin-sdk/node_modules ./packages/plugin-sdk/node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/core/drizzle ./packages/core/drizzle
COPY --from=builder /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules

USER node
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1

CMD ["sh", "-c", "node packages/core/dist/db/migrate.js && exec node apps/api/dist/main.js"]
