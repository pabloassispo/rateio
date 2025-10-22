FROM node:18-alpine AS base
WORKDIR /app

COPY package*.json tsconfig.json prisma ./
RUN npm install --production=false

COPY . .
RUN npm run build

FROM node:18-alpine
WORKDIR /app

ENV NODE_ENV=production

COPY --from=base /app/package.json ./
COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/dist ./dist
COPY prisma ./prisma

CMD ["node", "dist/server.js"]
