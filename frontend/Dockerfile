FROM node:22-alpine

RUN apk add --no-cache fontconfig ttf-dejavu

WORKDIR /app

COPY package*.json ./

RUN npm ci

COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "--hostname", "0.0.0.0"]
