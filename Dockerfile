FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm ci --no-audit --no-fund
FROM base AS services
RUN npm run prisma:generate && npm run build -w @qubrid-evalops/shared && npm run build -w @qubrid-evalops/llm-cache && npm run build -w @qubrid-evalops/qubrid-client && npm run build -w @qubrid-evalops/eval-engine && npm run build -w @qubrid-evalops/api && npm run build -w @qubrid-evalops/worker
ENV NODE_ENV=production
USER node
ENTRYPOINT ["node","scripts/container.cjs"]

FROM base AS web
ARG NEXT_PUBLIC_API_URL=http://localhost:5100
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm run build -w @qubrid-evalops/web -- --webpack && chown -R node:node apps/web/.next
ENV NODE_ENV=production
USER node
CMD ["node","node_modules/next/dist/bin/next","start","apps/web","--port","3000"]
