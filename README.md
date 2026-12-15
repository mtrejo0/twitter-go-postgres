# twitter-go-postgres

A simple, mobile-first Twitter-style timeline with Go + Postgres.

## Live demo

http://159.65.245.184

## Features

- Register / log in / log out
- Home feed of text posts
- Profile page (posts, retweets, followers / following)
- Follow / unfollow (home feed shows you + people you follow)
- Search posts by text, `#hashtags`, and `@users` that exist (infinite scroll)
- Home and profile feeds load more as you scroll
- Clickable `@mentions` (existing users) and `#hashtags` in posts
- Likes
- Comments
- Retweets
- Quote posts
- Session cookie auth (30 days)

## Run locally

```bash
docker compose up -d
cp .env.example .env
go run ./cmd/server
```

Open [http://localhost:8080](http://localhost:8080).

## Environment

Copy `.env.example`. Do not commit production secrets.

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | local docker on `:5433` | Postgres URL |
| `ADDR` | `:8080` | HTTP listen address |
| `STATIC_DIR` | `web` | Frontend directory |
| `MIGRATION_PATH` | `migrations` | SQL migrations |


<img width="794" height="975" alt="image" src="https://github.com/user-attachments/assets/71b25e44-2f11-425f-a996-019d95fc3127" />

