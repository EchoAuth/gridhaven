.PHONY: loadtest agent-test agent-build agent-e2e install lint test build dev-backend dev-frontend migrate seed docker-build docker-up release shellcheck test-scripts screenshots screenshots-pages

install:
	cd backend && pip install -e '.[dev]'
	cd frontend && npm ci

lint:
	cd backend && ruff check . && ruff format --check .
	cd frontend && npm run lint && npm run typecheck

test:
	cd backend && pytest
	cd frontend && npm test

build:
	cd frontend && npm run build

dev-backend:
	cd backend && GRIDHAVEN_SECRET_KEY=$${GRIDHAVEN_SECRET_KEY:-dev} uvicorn gridhaven.main:create_app --factory --reload --port 8080

dev-frontend:
	cd frontend && npm run dev

migrate:
	cd backend && gridhaven migrate

seed:
	cd backend && gridhaven seed-demo

docker-build:
	docker build -t gridhaven:dev .

docker-up:
	docker compose up -d --build

release:
	bash scripts/build-release.sh

shellcheck:
	shellcheck scripts/*.sh scripts/tests/*.sh

test-scripts:
	shellcheck scripts/*.sh scripts/tests/*.sh
	bash scripts/tests/test_install.sh
	bash scripts/tests/test_proxmox_lxc.sh
	bash scripts/tests/test_check_links.sh

screenshots:
	cd frontend && npm run build && npm run screenshots

screenshots-pages:
	cd frontend && npm run build && npm run screenshots:pages

agent-test:
	cd agent && npm run lint && npm run typecheck && npm test

agent-build:
	cd agent && npm run build

agent-e2e: agent-build
	bash scripts/tests/test_agent_e2e.sh

URL ?= http://127.0.0.1:8080

loadtest:
	python scripts/loadtest-agents.py --url $(URL)
