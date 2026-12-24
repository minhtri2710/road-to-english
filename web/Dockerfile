# The web app built with Node, then served by nginx with long caching for hashed assets. Built by the root
# compose.yaml.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# The API's address as the browser sees it, baked into the build.
ARG VITE_API_URL=http://localhost:8080
ENV VITE_API_URL=$VITE_API_URL
RUN pnpm build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
# The Content-Security-Policy lets the page call this API origin only.
ARG VITE_API_URL=http://localhost:8080
RUN API_ORIGIN="$(printf '%s' "$VITE_API_URL" | grep -oE '^https?://[^/]+')" \
  && sed -i "s|__API_ORIGIN__|$API_ORIGIN|" /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
