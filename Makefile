# V-SI monorepo entrypoints. See build.md · repo_structure.md.
API_PORT ?= 8080
E2E_PORT ?= 8092
SHOTS ?= docs/ux/screenshots

.PHONY: setup api web dev build test e2e contracts docker verify legacy

setup:
	cd services/api && uv sync --extra dev
	cd apps/web && npm install

api:
	cd services/api && uv run uvicorn app.main:app --host 0.0.0.0 --port $(API_PORT) --reload

web:
	cd apps/web && VSI_API_PORT=$(API_PORT) npm run dev

dev:
	$(MAKE) -j2 api web

build:
	cd apps/web && npm run build

test:
	cd services/api && uv run pytest -q
	cd apps/web && npm run typecheck

contracts:
	cd services/api && PYTHONPATH=. uv run python scripts/export_contracts.py

# Builds the web app, serves it from the API on $(E2E_PORT), runs the click-through, saves screenshots.
e2e: build
	@cd services/api && (uv run uvicorn app.main:app --host 127.0.0.1 --port $(E2E_PORT) > /tmp/vsi-e2e-api.log 2>&1 & echo $$! > /tmp/vsi-e2e-api.pid)
	@sleep 3
	@cd apps/web && VSI_BASE=http://127.0.0.1:$(E2E_PORT) node tests/e2e/clickthrough.cjs ../../$(SHOTS); status=$$?; \
		kill $$(cat /tmp/vsi-e2e-api.pid) 2>/dev/null; exit $$status

verify: test build e2e

docker:
	docker build -f Dockerfile.vsi -t vsi:local .

legacy:
	PORT=8765 python3 app/server.py
