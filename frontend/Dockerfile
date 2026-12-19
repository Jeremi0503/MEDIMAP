FROM node:24-bookworm-slim AS build

WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
ARG VITE_TILE_URL
ARG VITE_ROUTING_URL
ARG VITE_WALKING_URL
ARG VITE_CYCLING_URL
ARG VITE_TILE_ATTRIBUTION
ARG VITE_SUPPORT_EMAIL
ARG VITE_PILOT=true
RUN npm run build

FROM build AS preview
EXPOSE 5173
CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "5173"]

FROM nginxinc/nginx-unprivileged:stable-alpine AS production
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8443
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
