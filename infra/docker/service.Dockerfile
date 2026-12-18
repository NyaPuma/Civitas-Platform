# Shared build for the Node services (identity, operations, realtime, worker).
FROM node:24-alpine AS build
ARG APP
WORKDIR /repo
COPY . .
RUN npm ci
RUN npm run build -w @civitas/${APP}

FROM node:24-alpine
ARG APP
ENV APP=${APP}
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/apps/${APP}/dist ./apps/${APP}/dist
COPY --from=build /repo/apps/${APP}/package.json ./apps/${APP}/package.json
# The full dependency tree keeps the image simple and reproducible for local
# Compose; pruning dev dependencies per service was measured to be extremely
# slow. Optimise image size when production images are finalised.
COPY --from=build /repo/node_modules ./node_modules
CMD ["sh", "-c", "node apps/${APP}/dist/index.js"]
