.DEFAULT_GOAL := help

PACKAGE := @sincpro/mobile-odoo
VERSION := $(shell node -p "require('./package.json').version")

prepare-environment:
	@pipx install pre-commit
	@pipx ensurepath
	@pre-commit install

init: prepare-environment
	@echo "Installing Node.js dependencies..."
	@yarn install

typecheck:
	@npx tsc --noEmit

format:
	@echo "🔤 Ordenando imports + auto-fix (eslint)..."
	@npx eslint . --fix
	@echo "🎨 Formateando (prettier)..."
	@npx prettier --experimental-cli --write "**/*.{ts,tsx,js,jsx,json,yml,yaml,md}" --ignore-path .prettierignore --ignore-unknown
	@echo "Validar types después de formatear..."
	@make typecheck

build:
	@echo "🏗️  Compilando $(PACKAGE) -> dist (tsc + React Compiler + tsc-alias)..."
	@rm -rf dist
	@npx tsc -p tsconfig.build.json
	@node scripts/build-react.mjs
	@npx tsc-alias -p tsconfig.build.json --resolve-full-paths
	@printf '%s\n' '{"type":"module"}' > dist/package.json
	@npx tsc -p tests/package/tsconfig.json
	@node --test tests/package/*.test.mjs
	@echo "✓ Build listo en ./dist (JS + .d.ts, alias @ resuelto a relativo)"

test: $(if $(filter 1 true,$(CI)),build)
	@node --test tests/*.test.cjs

doctor:
	@bash scripts/doctor.sh

verify-format: format typecheck doctor
	@if ! git diff --quiet; then \
	  echo >&2 "✘ El formateo ha modificado archivos. Por favor agrégalos al commit."; \
	  git --no-pager diff --name-only HEAD -- >&2; \
	  exit 1; \
	fi
	@echo "✓ Format verification passed"

update-version:
ifndef VERSION
	$(error VERSION is required. Usage: make update-version VERSION=1.2.3)
endif
	@CURRENT_VERSION=$$(node -p "require('./package.json').version"); \
	if [ "$$CURRENT_VERSION" = "$(VERSION)" ]; then \
		echo "✓ Version is already $(VERSION), skipping update"; \
	else \
		npm version $(VERSION) --no-git-tag-version && echo "✓ Version updated to $(VERSION)"; \
	fi

publish: build
	@echo "📦 Publishing $(PACKAGE) to NPM..."
	@if [ -n "$$NPM_TOKEN" ]; then \
		echo "//registry.npmjs.org/:_authToken=$$NPM_TOKEN" > .npmrc.tmp; \
		chmod 600 .npmrc.tmp; \
		npm publish --access public --userconfig .npmrc.tmp; \
		rm -f .npmrc.tmp; \
	elif [ -n "$$NODE_AUTH_TOKEN" ]; then \
		npm publish --access public; \
	else \
		npm publish --access public; \
	fi
	@echo "✓ Published successfully"

deploy:
	@echo "Deploy not applicable for library modules"

clean:
	@rm -rf dist node_modules
	@echo "✓ Cleaned"

.PHONY: help prepare-environment init format format-check lint typecheck check verify build test verify-format update-version publish deploy clean
