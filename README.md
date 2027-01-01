# Skyclerk.com

## Development Requirements

### Frontend
- Node.js 22.12 or newer (production builds with Node 24)

## Web app (`frontend/`)

The web app is React 19 + TypeScript, built with Vite, styled with Tailwind CSS 4, and tested with Vitest.
It shares its look with the iOS app.

```bash
cd frontend
npm install
npm run dev              # dev server at http://localhost:4200, calls the Go server at http://127.0.0.1:9090
npm test                 # unit tests
npm run lint             # oxlint
npm run build            # type-check and build to frontend/dist
npm run build:localtest  # production-style build with tracking off, for a local Go server
```

Layout of `frontend/src`:

| Folder | What is in it |
|---|---|
| `design/` | The design system: screens, pills, rows, fields, pen marks, charts, dialogs |
| `lib/` | Server client, sign-in storage, money, dates, CSV, tracking |
| `api/` | Typed calls and data hooks, one file per resource |
| `app/` | The frame: sidebar, bottom bar, routes, sign-in guard, the 10 second ping |
| `features/` | The screens, one folder per area |
| `test/` | Test helpers: a pretend server and a screen renderer |

Settings live in `frontend/src/lib/config.ts`. Production values are the defaults, so a production build
needs no `.env` file. `.env.development`, `.env.localtest` and `.env.test` replace them for other modes.
None of these values is a secret.

To serve a build from a Go server on your own computer, point the server at it:

```bash
cd frontend && npm run build:localtest
cd ../backend && FRONTEND_DIR=../frontend/dist go run main.go
```

In production the Go server serves `/app/frontend`. Files under `/assets/` have a hash in their name and are
cached for a year. `index.html` is checked on every visit, so a deploy reaches people at once.

## Backend Commands

### Purge Old Accounts

The `purge-old-accounts` command removes inactive accounts to keep the database clean. This is useful for cleaning up free trial accounts that were never used.

```bash
go run main.go --purge-old-accounts
```

#### Deletion Criteria

The command will delete accounts that meet ANY of these criteria:
- Accounts with zero ledger entries that were created over 6 months ago
- Accounts that haven't had any ledger activity in over one year

#### Protection Rules

Accounts are protected from deletion if:
- Any user associated with the account has the email address `spicer@cloudmanic.com`

#### What Gets Deleted

When an account is deleted, the following data is removed:
- All ledger entries and associated file/label relationships
- All activities, invites, labels, files, contacts, categories
- SnapClerk entries and connected accounts
- The account record itself
- Associated billing records (if not shared with other accounts)
- User records (if not associated with other accounts)
- Stripe customer data (if applicable)

#### Output

The command provides a detailed summary showing:
- Total accounts checked
- Accounts with zero ledgers
- Accounts with old ledgers
- Total accounts deleted
- Accounts skipped due to email protection rule

## Pull request previews

Every pull request gets its own copy of Skyclerk on a sprite (a small cloud sandbox from sprites.dev), named `skyclerk-pr-<number>`. A comment on the pull request holds its address.

- `seeded@skyclerk.com` has sample books and `empty@skyclerk.com` has nothing. The password for both is `foobar123`.
- The links in the comment open the sign-in screen with the account filled in. Only a preview build does that (`VITE_PREVIEW_LOGIN` in `frontend/.env.preview`).
- Every email the sandbox sends lands in its own inbox at `<address>/mailhog/`. Receipts live in a file store on the sprite. There is no Stripe key, so card payments do not work.
- Each push updates the sandbox and keeps its data. The sandbox is deleted when the pull request closes.
- Put `[skip preview]` on a line by itself in the pull request's description to go without one.

The files are `.github/workflows/preview.yml`, `.github/workflows/preview-teardown.yml` and `tools/preview/`. The workflows need the `SPRITES_TOKEN` secret. The server has two settings that only a sandbox uses: `OBJECT_INSECURE=true` reaches a file store over plain HTTP, and `TURNSTILE_TEST_TOKEN` makes the sign-up check accept that one token and nothing else.

To run it by hand:

```bash
tools/preview/build.sh pr-123-test /tmp/skyclerk-preview.tgz
PREVIEW_VERSION=pr-123-test SPRITES_TOKEN=... tools/preview/deploy.sh skyclerk-pr-123 /tmp/skyclerk-preview.tgz
```

`build.sh` needs a C compiler that makes Linux programs. On a Mac, put `CC="zig cc -target x86_64-linux-musl" CGO_CFLAGS="-D_LARGEFILE64_SOURCE -fno-sanitize=undefined -O2"` in front of it.

## Production deployment and registration security

GitHub Actions (`.github/workflows/fly-deploy.yml`) runs the Go tests and the web app checks
(lint, unit tests, build) on every pull request, and deploys `master` to Fly.io app `app-skyclerk-com`
when both pass. The Digital Ocean instructions below are historical.

Set GitHub repository secrets `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` from
1Password item **Cloudflare Turnstile - Skyclerk.com**. The existing `FLY_API_TOKEN`
authorizes deployment. The workflow requires both Turnstile keys and stages them
as Fly.io runtime secrets before deploying. No credentials are committed or
embedded in the frontend build. `/registration-config` exposes only the public key.

Set the repository secret `ANTHROPIC_API_KEY` from 1Password item **Skyclerk Claude API Key**.
The workflow stages it the same way. Locally it goes in `backend/.env`.

Set the repository secret `CRON_SECRET` to a random text of at least 32 characters. It must be a
repository secret and not one of the `production` environment, because two workflows read it. The deploy
stops without it.

## Scheduled jobs

The server runs its scheduled jobs itself, but it sleeps without traffic. So
`.github/workflows/cron-tick.yml` calls `POST /cron/tick` every 15 minutes, which wakes the server and
runs what is due. To do it by hand, start the workflow **Cron Tick**. The jobs are in
`backend/cron/jobs.go`, and the table `job_runs` has a row for every run of the last 30 days.

## Snap!Clerk receipts

Claude (`claude-opus-5-6`) reads each receipt as soon as it is uploaded and files it in the
ledger. It can search the account's contacts and see how earlier entries were filed. It picks
an existing contact and category where one fits and makes a new one where none does. On the
receipt, handwritten text after `#` becomes a label, text after `@` names the category, and
any other handwritten words become the note. The code is in `backend/library/snapclerk/`.

A receipt whose reading fails stays pending. A sweep every 5 minutes tries it again, up to
3 times in all, and only for receipts from the last 48 hours. Without `ANTHROPIC_API_KEY`
nothing is read and receipts stay pending, which is what a pull request preview does.

Turnstile protects both new accounts and invited registrations. Cloudflare must
return a successful verification with action `register` and hostname matching
`SITE_DOMAIN` (`app.skyclerk.com` in production). Ensure the widget allows
`app.skyclerk.com` in Cloudflare before deployment. Missing configuration or a
verification outage blocks signup. Failed submissions request a fresh challenge.

For end-to-end local development, use a separate development widget that allows
`localhost`, put its keys in `backend/.env`, and set `SITE_DOMAIN=localhost`.
Cloudflare's [dummy keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
can test the widget UI, but their fixed `test` action does not pass this backend's
strict `register` action check. There is no `APP_ENV` bypass. Automated tests mock
verification and never use real Turnstile keys.

The public website's support form uses the same widget and runtime secret.
`POST /support/contact-us` requires `turnstile_token`, verifies action
`support_contact`, and only accepts hostnames `skyclerk.com` and
`www.skyclerk.com`. The widget must allow the marketing domain in addition to
`app.skyclerk.com`. Requests with missing, rejected, or expired challenges cannot
send email or Slack notifications. Verification failures return HTTP 400 with
`code: "turnstile_failed"`; email delivery failures return HTTP 503 so the form
can preserve the message and request a fresh challenge for retry.

Deploy the companion marketing-site changes from `../skyclerk.com` before this
backend update so the public form sends tokens when verification becomes mandatory.
No additional secrets are needed beyond the existing Turnstile configuration.
Support tests live in `support_test.go`, with shared HTTP mocks in
`turnstile_test.go`; the existing registration tests also exercise the shared verifier.

# Deploying Servers

* When deploying a server with Digital Ocean copy the following into the `User-Data` filed. It will run Cloud Init when the VPS boots up.

```
#cloud-config
users:
  - name: spicer
    groups: sudo
    shell: /bin/bash
    sudo: ['ALL=(ALL) NOPASSWD:ALL']
    ssh-authorized-keys:
      - ssh-rsa AAAAB3NzaC1yc2EAAAABIwAAAQEAsw21gLc2CaJN8hJB7zWDYWLF5gqWl6t8ozgso8aOrq8rz7P8ji3MwvHEelEe6UMNg4CxWTGYIWvFptlfCRvy9d94RBy9AAdb4pEBmSOyxPf8sJ+xD+V3TFJfmMOAm4049cBLN9b7+PRkUjl4jC3zTch5tQ+5lG7v04tWwzCaSCSD2HNuw2qKK3FpaLA6EIw+ieueBkgNgRnwMvgVO8nmyOkR5b3WUoL4vow3heNHV00V4M0yhBHLHDIFkXMgMztpLm3Dki1ZplUF0EyPH5llj5a4n2RMR5c7B1wAiXuUPO0oQTw9ItS5SZl9zKu9ZuIvqeXWsz/0NqRdEMIKqvxIZQ== spicer@cloudmanic.com
packages:
  - python2
```

* Once a fresh server is up and running configure it with `ansible-playbook server-config.yml`
