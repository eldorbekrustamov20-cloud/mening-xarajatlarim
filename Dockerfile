FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/xarajat.db
ENV TZ=Asia/Tashkent
ENV ALLOW_LOCAL_DEMO=false

EXPOSE 3000

CMD ["node", "src/index.js"]
