FROM node:24-alpine AS build
WORKDIR /repo
COPY . .
RUN npm ci
RUN npm run build -w @civitas/web

FROM node:24-alpine
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
