FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared ./shared
COPY server ./server
COPY scripts ./scripts
COPY client ./client
COPY index.html vite.config.ts tsconfig.json ./
# The server also hosts the website (used by test.runerush.online)
RUN npx vite build
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 8787
CMD ["node", "--import", "tsx", "server/index.ts"]
