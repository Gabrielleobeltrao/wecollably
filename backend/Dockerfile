# ===== Build stage =====
FROM node:20-alpine AS build
WORKDIR /app

# --include=dev: o Coolify injeta NODE_ENV=production como build arg, o que
# faria o npm pular as devDependencies (e o tsc não existiria pro build)
COPY package*.json ./
RUN npm ci --include=dev

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

# ===== Runtime stage =====
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist

# Roda como usuário não-root (o node:alpine já traz o user "node")
USER node

EXPOSE 8080
CMD ["node", "dist/server.js"]
