# twitter-go-postgres

A tiny Twitter-style timeline built with Go and Postgres. Register, log in, log out, and post short updates.

## Live demo

http://159.89.43.134:8080

## Run locally

```bash
docker compose up -d
cp .env.example .env
go run ./cmd/server
```

Open [http://localhost:8080](http://localhost:8080).

## Environment

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | local docker on `:5433` | Postgres URL |
| `ADDR` | `:8080` | HTTP listen address |
| `STATIC_DIR` | `web` | Frontend directory |
| `MIGRATION_PATH` | `migrations` | SQL migrations |

Do not commit real production secrets. Use `.env.example` as a template.
