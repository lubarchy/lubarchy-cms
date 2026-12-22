FROM node:26-alpine AS builder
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
COPY apps/cms apps/cms

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

RUN pnpm --filter @lubarchy/plugin-sdk build \
  && pnpm --filter @lubarchy/core build \
  && pnpm --filter @lubarchy/cms build

FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=builder /app/apps/cms/.next/standalone ./
COPY --from=builder /app/apps/cms/.next/static ./apps/cms/.next/static

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "apps/cms/server.js"]
