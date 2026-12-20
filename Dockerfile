FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared ./shared
COPY server ./server
COPY scripts ./scripts
COPY tsconfig.json ./
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
