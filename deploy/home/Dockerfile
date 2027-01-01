FROM node:22-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && chown -R node:node .next
ENV NODE_ENV=production
USER node
CMD ["node", "node_modules/next/dist/bin/next", "start"]
