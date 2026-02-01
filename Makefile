# Service tasks. Each runs inside service/ with uv.
.PHONY: dev test lint fmt openapi

dev:
	cd service && uv run uvicorn --factory neuralfeed.main:build_app --reload --port 8000

test:
	cd service && uv run pytest

lint:
	cd service && uv run ruff check . && uv run ruff format --check . && uv run mypy

fmt:
	cd service && uv run ruff format . && uv run ruff check --fix .

openapi:
	cd service && uv run python -m neuralfeed.openapi
