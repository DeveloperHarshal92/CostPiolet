# CostPiolet — Self-Hosted LLM Gateway

CostPiolet is a self-hosted LLM gateway that routes requests across multiple LLM providers, caches semantically similar prompts, enforces per-key quotas, and tracks spend.

> **Documentation:** Full documentation is located in the [docs/](docs/) directory:
> - [PRD](docs/PRD.md)
> - [Architecture](docs/ARCHITECTURE.md)
> - [Design](docs/DESIGN.md)
> - [Database](docs/DATABASE.md)
> - [API Specification](docs/API.md)
> - [Agents Guidelines](docs/AGENTS.md)
> - [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)

## Quick Start

```bash
cp .env.example .env
docker compose up
```

- Web: http://localhost:5173
- API: http://localhost:3000
- Health: http://localhost:3000/health

