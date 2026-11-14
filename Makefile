COMPOSE = docker compose

.PHONY: docker docker-bg docker-logs docker-down db install dev build start lint format test test-e2e migrate migrate-revert migration

# Бэкенд целиком в Docker (postgres + redis + api), логи в терминале, hot-reload
docker:
	$(COMPOSE) up --build -V

# То же в фоне
docker-bg:
	$(COMPOSE) up -d --build -V

docker-logs:
	$(COMPOSE) logs -f server

docker-down:
	$(COMPOSE) down

# Только базы (API запускается локально через make dev)
db:
	$(COMPOSE) up -d postgres redis

install:
	yarn install

# watch-режим на :4000 (нужны postgres и redis: make db в корне)
dev:
	yarn start:dev

build:
	yarn build

start:
	yarn start:prod

lint:
	yarn lint

format:
	yarn format

test:
	yarn test

test-e2e:
	yarn test:e2e

migrate:
	yarn migration:run

migrate-revert:
	yarn migration:revert

# make migration name=AddSomething
migration:
	@test -n "$(name)" || (echo "Укажите имя: make migration name=<Name>" && exit 1)
	yarn migration:generate src/migrations/$(name)
