# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Overview

Skyclerk is a SaaS bookkeeping application with:
- **Backend**: Go (Gin framework) serving RESTful API at `/api/v3`
- **Frontend**: React 19 + TypeScript app in `frontend/` (Vite, Tailwind CSS 4, react-router, TanStack Query)
- **Database**: SQLite with GORM ORM
- **Cache**: SQLite-based key-value cache
- **File Storage**: AWS S3/CloudFront
- **Payments**: Stripe integration

## Development Commands

### Backend
```bash
# Start local services (Mailhog)
cd backend/docker
docker-compose up -d

# Run backend server
cd backend
go run main.go

# Run all tests
go test ./...

# Run specific test
go test ./controllers -run TestAccountIndex

# Run tests with timeout (recommended)
go test ./... -timeout 10m

# Run specific test packages for reliability
go test ./library/... -timeout 5m     # Library tests (all pass)
go test ./controllers -timeout 5m     # Main controller tests  
go test ./controllers/admin -timeout 5m # Admin controller tests

# Run with sequential execution to avoid test isolation issues
go test ./... -timeout 10m -p 1
```

### Frontend
```bash
cd frontend
npm install
npm run dev        # Dev server at http://localhost:4200
npm run build      # Type-check and production build to frontend/dist
npm test           # Unit tests (Vitest)
npm run lint       # oxlint
```

## Key Patterns

### Backend Structure
- Controllers in `backend/controllers/` handle HTTP requests
- Models in `backend/models/` define data structures and DB operations
- One test file per source file (`file.go` → `file_test.go`)
- Environment config via `.env` file (copy from `.env.sample`)

### Snap!Clerk
- `backend/library/snapclerk/` has Claude read each uploaded receipt and file it in the ledger; the prompt and the tools the model gets are in `reader.go`
- It runs only when `ANTHROPIC_API_KEY` is set, and never in tests; tests use a stand-in API server (`newFakeAPI` in `reader_test.go`)

### Scheduled jobs
- A job is one entry in `Jobs()` and one function; the rules a job must follow are above `Job` in `backend/cron/jobs.go`
- Never start timed work another way: production sleeps without traffic, and only the runner is woken (`.github/workflows/cron-tick.yml` calls `POST /cron/tick`)

### API Conventions
- Multi-tenant: URLs include account ID: `/api/v3/{accountId}/...`
- Authentication: Bearer token in Authorization header
- Replies are written with the Go package `backend/library/response`; the JSON is the bare object or array, without a wrapper
- Time and invoicing endpoints follow `docs/api/time-invoicing.md`; read it before you add or change one, and update it in the same pull request

### Testing
- Backend: Standard Go testing with `nbio/st` for assertions
- Test database created/destroyed per test run
- Mock external services with `gock`
- Every Stripe call goes through `stripe.Client()` in `backend/library/stripe/client.go`; tests point it at the fake Stripe server in `backend/library/fakestripe` with `stripe.UseServer`
- Tests should never rely on a .env file Nor should it read a .env file

### Frontend Structure
- `frontend/src/design/` is the design system (same look as the iOS app); screens are built only from it
- `frontend/src/api/` holds typed calls and data hooks; `frontend/src/lib/api.ts` is the server client
- `frontend/src/features/<area>/` holds the screens; `frontend/src/app/router.tsx` lists every route
- One test file per source file, beside it (`Thing.tsx` → `Thing.test.tsx`); tests use `src/test/server.ts` and never the network
- Main routes: `/`, `/ledger`, `/time`, `/projects`, `/invoices`, `/snapclerk`, `/more`, `/reports`, `/settings/*`; signed-out: `/login`, `/register`, `/forgot-password`, `/reset-password`
- `frontend/src/app/places.tsx` says which place of the sidebar and of the phone bar an address belongs to
- Pages for people without an account, such as `/i/:token`, go inside `PublicArea` in the router, and their calls use `scope: 'public'`

## Commit Message Guidelines
- Create commit messages that are detailed and explain the purpose of the change
- Follow a clear and consistent structure that provides context
- Include references to related issues or tickets when applicable

## Development Best Practices
- After any major work always run all tests and make sure there are no issues

### Pull Request Previews
- Every pull request gets a sprite (sprites.dev sandbox) named `skyclerk-pr-<number>`; `.github/workflows/preview.yml` builds and deploys it with `tools/preview/`, and `preview-teardown.yml` deletes it when the pull request closes
- Sign-ins: `seeded@skyclerk.com` (sample books) and `empty@skyclerk.com` (nothing), password `foobar123`; the seed is `tools/preview/seed.py`
- A change to the API that the seed uses must also change `tools/preview/seed.py`

## Testing Memories
- When you test builds, make sure you clean up the build after