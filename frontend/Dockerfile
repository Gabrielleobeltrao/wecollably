# ===== Build stage =====
FROM node:20-alpine AS build
WORKDIR /app

# Vite embute env vars no bundle em BUILD time — precisa vir como build arg.
# No Coolify: marque VITE_API_URL como "Build Variable".
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

# --include=dev: garante vite/tsc mesmo se NODE_ENV=production vazar pro build
COPY package*.json ./
RUN npm ci --include=dev

COPY . .
RUN npm run build

# ===== Runtime stage (nginx) =====
FROM nginx:alpine
RUN apk add --no-cache ca-certificates
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
