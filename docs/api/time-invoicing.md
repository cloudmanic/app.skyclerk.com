<!--
Date: 2027-01-01
Author: Spicer Matthews (spicer@skyclerk.com)
Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
-->

# Time and invoicing API

This file describes the endpoints for clients, projects, time and invoices. The older endpoints (ledger,
categories, labels, reports) are not described here, and some of them behave differently. The contact endpoints are
older too, and are under [Clients](#clients).

An issue or pull request that adds or changes an endpoint changes this file too.

## Addresses and sign-in

| Kind | Address | Sign-in |
|---|---|---|
| Business endpoints | `/api/v3/{account}/...` | `Authorization: Bearer <token>` |
| Customer endpoints | `/public/...` | None. An unguessable token in the address is the key |
| Calls from other services | `/webhooks/...`, `/cron/...` | Each has its own secret or signature |

`{account}` is the id of the business. Get a token with `POST /oauth/token`. Customer endpoints and calls from
other services sit at the root of the site, not under `/api/v3/`.

A missing or wrong token, or a business the person does not belong to, answers 401:

```json
{ "errors": { "system": "Authorization Failed (#003)" } }
```

This reply has no `code`. Neither has the 400 for an `:id` in the address that is not a number; it has the same
shape as the 401.

## Methods

`GET` reads, `POST` creates or acts, `PUT` changes, `DELETE` removes. There is no `PATCH`.

- `PUT` replaces every editable field. Send them all; a field you leave out is not kept. An endpoint that differs
  says so.
- An action on a row is a `POST` with a verb: `/invoices/7/send`, `/timer/stop`.

## JSON

- Names are snake_case. A reply is the bare object or the bare array, without a wrapper.
- **Money** is a whole number of cents in a field that ends in `_cents`. `12550` is 125.50. A cent is always
  one hundredth, also for a currency that has no coins that small.
- **Time** is a whole number of seconds in `seconds`. `hours` is the same value as a decimal with two places,
  for display only. Never calculate with it and never send it.
- **Days** are `"YYYY-MM-DD"`. The client decides which day it is and sends it. "No day" is `""`.
- **Moments** are RFC 3339 in UTC: `"2027-03-02T17:04:05Z"`. "No moment" is `null`.
- Rows carry small copies of what they refer to, so a list can be drawn without more calls:
  `client: {id, name}`, `project: {id, name, code}`, `task: {id, name}`, `user: {id, name}`.

## Text that a person typed

Fields hold whole cents and whole seconds. Text is read only where an endpoint says so, such as in an import or
in a parameter of the address. Spaces at the ends are ignored.

A time:

| Typed | Read as |
|---|---|
| `1:30`, `0:05`, `:45` | Hours and minutes. Minutes have two digits, 00 to 59 |
| `1.5`, `1,5`, `.5`, `2` | Hours. A comma is a decimal sign |
| `1h`, `1.5h` | Hours |
| `90m`, `90 m`, `90min` | Whole minutes |
| `1h 30m`, `1h30m`, `1h30` | Hours and minutes. Minutes go up to 59 |

Capital letters work too. Refused are a negative time, seconds (`1:30:00`, `45s`) and `1:5`, which can be 1:05 or
1:50. The longest time is 1,000 hours. `backend/library/duration/testdata/parse.json` has many examples, and a
client can use it for its own tests.

An amount is `1234.5`, `1,234.50`, `$1,234.50` or `-12.00`: at most two decimals, a point as decimal sign, commas
only between groups of three digits, and at most 10 billion.

## Status codes

| Status | Meaning |
|---|---|
| 200 | Done. Also the reply to a repeated create |
| 201 | Created |
| 204 | Deleted; no body |
| 304 | Your copy is still good; no body. Only for a request with `If-None-Match` |
| 400 | The request is wrong: bad JSON, a bad parameter, or a field that fails its check |
| 401 | Not signed in, or not a member of this business. For a call from another service: a wrong secret |
| 403 | Signed in, but this role may not do it |
| 404 | No such row in this business |
| 409 | The row is in a state that does not allow it: in use, locked, or a duplicate |
| 422 | The request is well formed, but a business rule refuses it |
| 429 | Too many calls in a short time |
| 500 | A fault on our side. Trying a create again is safe with a `client_uuid` |

## Errors

One message:

```json
{ "error": "Project not found.", "code": "not_found" }
```

Messages for fields:

```json
{ "errors": { "name": "The name field is required." }, "code": "validation_failed" }
```

A field inside a list is named by its path, counted from 0: `lines.2.description`.

`error` is a sentence for a person. `code` is for the program and does not change. Some errors add `details`:

```json
{
  "error": "This project has tracked time or invoices, so it can only be archived.",
  "code": "in_use",
  "details": { "time_entries": 42, "invoices": 3 }
}
```

Codes that many endpoints use:

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | One or more fields are wrong |
| 400 | `invalid_json` | The body is not JSON, or a value has the wrong type |
| 400 | `invalid_parameter` | A parameter in the address is wrong |
| 400 | `invalid_date` | A day is not written as `YYYY-MM-DD`, or does not exist |
| 400 | `invalid_amount` | Typed text is not an amount |
| 400 | `invalid_duration` | Typed text is not a time |
| 400 | `duration_too_long` | A typed time is more than 1,000 hours |
| 401 | `unauthorized` | A call from another service has no secret, or a wrong one |
| 403 | `forbidden` | This role may not do it |
| 404 | `not_found` | No such row in this business |
| 409 | `in_use` | Something still refers to the row |
| 409 | `locked` | The row is locked. For time, `details.lock_code` says [why](#when-time-is-locked) |
| 409 | `changed_elsewhere` | Somebody else changed the row first. `details` has it as it is now |
| 409 | `wrong_state` | The state of the row does not allow the action. `details.state` is that state |
| 409 | `duplicate` | The value is already taken |
| 409 | `client_uuid_in_use` | The `client_uuid` belongs to a row you may not see |
| 409 | `owner_required` | The change would leave the business without its owner |
| 409 | `timer_running` | A timer is running on the row. Stop it first |
| 409 | `project_archived` | The project is archived. Restore it first |
| 409 | `task_archived` | The task is archived. Restore it first |
| 409 | `client_archived` | The client is archived. Restore it first |
| 409 | `has_invoices` | The project has invoices, and the change would make them wrong |
| 422 | `task_not_on_project` | The task is not on the project, or was removed from it |
| 429 | `too_many_requests` | Too many calls in a short time. Wait and try again |
| 500 | `server_error` | A fault on our side |

The codes for typed text and for a day are for a parameter in the address. In a body, a wrong value is an error
of its field, or `invalid_json`.

## Safe retries

Every create takes an optional `client_uuid`: a UUID that the client makes before it sends the request. If
the reply is lost, send the same request again.

- The first call answers 201 with the new row.
- A repeat answers 200 with the same row. The body of the repeat is ignored.
- If the row has been deleted since, the repeat returns it with `deleted_at` set.

Use a new UUID for every new thing. It is unique per business and per kind of row.

## Lists

| Parameter | Default | Meaning |
|---|---|---|
| `page` | 1 | Page number |
| `limit` | 100 | Rows per page, at most 500 |
| `order` | per endpoint | A JSON field name |
| `sort` | per endpoint | `asc` or `desc` |
| `search` | none | Text to look for |
| `updated_since` | none | Only rows changed at or after this moment |

Reply headers: `X-Limit`, `X-Offset`, `X-No-Limit-Count` (the number of rows on all pages) and `X-Last-Page`
(`true` or `false`).

To stay in step, keep the newest `updated_at` you have seen and send it as `updated_since` with
`order=updated_at&sort=asc`. The newest row comes again, so match rows by `id`. Deleted rows are not in the
lists, except in `GET /time-entries` with `include_deleted=true`.

Filters with the value zero or false work: `billable=false` means "only what is not billable".

## Roles

| Role | May do |
|---|---|
| `owner` | Everything, also billing and deleting the business. Each business has one |
| `admin` | Everything except that |
| `member` | Track and change their own time. Sees no money and nobody else's time |

Each endpoint below says who may call it. Everyone else gets 403 `forbidden`. A client finds its own role in
`GET /members`, in the row with `is_me: true`.

## Rules for people who add endpoints

1. Look up every row by account id **and** id. Copy `UpdateContact`.
2. Check that every id in a body belongs to the business. If one does not, answer 400 `validation_failed` on that
   field: `{"errors": {"project_id": "Project not found."}}`. 404 is only for the id in the address.
3. Use `response.Fail` for errors, `request.GetListParams` for lists, and `bindAndValidate` for bodies.
4. Gin 1.4 stops at start-up when a fixed word and a `:param` share a place in the path for one method.
   `GET /invoices/:id` and `GET /invoices/summary` cannot both exist; use `/invoice-summary`. For the same
   reason no fixed word can sit directly under `/api/v3/`: `:account` has that place. Customer endpoints,
   webhooks and scheduled calls are therefore at the root.
5. Never name a public parameter `:id`. The middleware requires `:id` to be a number. Use `:token`.
6. A new response header must also be added to `ExposeHeaders` in `backend/controllers/base.go`.
7. A table that a client can create rows in has a `client_uuid` column: nullable, a pointer in Go, and unique
   together with `account_id`. `backend/models/client_uuid.go` shows the struct tags and has the helpers.
8. Use `default:` in a struct tag only when the default is the same as the zero value, or when zero and blank
   are not valid. GORM leaves a field with its zero value out of the INSERT, so with `default:1` a `false` is
   stored as true. Set every other default in Go before the insert.
9. Put writes that belong together in one `db.Transaction`, and also a read that decides what to write, such as the
   next invoice number. Inside it use only `tx`, check the error of every write, and do not send an email, call
   another service or answer the client.
10. Columns: money and durations are `int64`, a day is `day.Day` with `type:TEXT`, never `DATE`. Calculate with
    `library/money` and `library/duration`. Round each entry first, and then add.
11. Check the role. A new handler starts with `if !t.requireRole(c, models.RoleAdmin) { return }`, or its route is
    registered on the group `admin` in `backend/controllers/routes.go`. A route on `apiV1` without a check is open to
    every role, and then it hides amounts and other people's time from a member. Add each route to the table in
    `backend/controllers/roles_test.go`; the test fails when one is missing.

## Endpoints

Each section gets a request, a reply and the errors when its endpoints are built. Paths without `(root)` are
under `/api/v3/{account}`. "Not built yet" means that only the address is decided. Until it is built, a call to
it gets a page of the web app, with status 200.

### Business profile

The facts about the business that print at the top of an invoice, its time zone, and the day its week starts. The time
zone decides which day is today, and so when an invoice is late.

- `GET /business-profile`
- `PUT /business-profile`
- `POST /business-profile/time-zone`
- `POST /business-profile/logo`
- `DELETE /business-profile/logo`

Every role may read. The other four are for the owner and admins. All five answer 200 with the whole profile:

```json
{
  "name": "Hilltop Studio",
  "address_line1": "120 Oak Street",
  "address_line2": "Suite 4",
  "city": "Portland",
  "state": "OR",
  "zip": "97201",
  "country": "United States",
  "phone": "503-555-0100",
  "email": "hello@hilltopstudio.example",
  "website": "hilltopstudio.example",
  "tax_id": "EIN 12-3456789",
  "time_zone": "America/Los_Angeles",
  "week_start": "monday",
  "logo": {
    "file_id": 88,
    "name": "hilltop-logo.png",
    "type": "image/png",
    "size": 48213,
    "url": "https://..."
  },
  "time_zone_is_set": true,
  "currency": "USD",
  "updated_at": "2027-01-04T18:20:11Z"
}
```

- A fact that nobody filled in is `""`. `logo` is `null` without a logo.
- `logo.url` is the picture as it was uploaded, not cut to a square. The link works for five minutes. Load the profile
  again for a new one.
- `time_zone` is never blank. Until somebody sets it, it is `America/Los_Angeles` and `time_zone_is_set` is `false`.
- `email` is where clients write to. It is not the email of anybody's login.

#### `PUT /business-profile`

Send every field below. A field that is left out is saved as blank. `logo`, `time_zone_is_set`, `currency` and
`updated_at` are ignored. Spaces at both ends of a text are removed.

| Field | Rule | Message |
|---|---|---|
| `name` | Required, 1 to 50 characters | "The name field is required." |
| `address_line1`, `address_line2` | Up to 100 | "That is too long. Use up to 100 characters." |
| `city`, `state`, `country`, `tax_id` | Up to 60 | The same, with 60 |
| `zip` | Up to 20 | The same, with 20 |
| `phone` | Up to 40 | The same, with 40 |
| `email` | Up to 254, blank or an email address | "That email address does not look right." |
| `website` | Up to 200, blank or a web address, with or without `https://` | "Type a web address, such as example.com." |
| `time_zone` | Required, a name such as `America/Denver` | "Choose a time zone from the list." |
| `week_start` | `monday` or `sunday` | "Choose Monday or Sunday." |

#### `POST /business-profile/time-zone`

Send the time zone of the browser or phone: `{"time_zone": "America/Denver"}`. It is saved only when the business has
none yet. Otherwise nothing changes, and the reply is still 200, with the time zone that is set.

#### `POST /business-profile/logo`

Send the picture as `multipart/form-data` in a field named `file`. It replaces the logo right away. The old file is
kept, because invoices that were sent still print it. What the file is comes from its bytes, not from its name.

| The file | Message, in `errors.file` |
|---|---|
| is missing | "A file is required." |
| is not a PNG or JPEG, or is damaged | "Choose a PNG or JPEG." |
| is over 5 MB (5 × 1024 × 1024 bytes) | "A logo can be up to 5 MB." |
| is over 6000 pixels wide or high | "That picture is too large. Use one up to 6000 pixels wide." |
| has more pixels than a PDF can take: 20 million, or 10 million with 16 bits per color or in CMYK | "That picture is too large. Use a smaller one." |

#### `DELETE /business-profile/logo`

Takes the logo off the profile. Without a logo it changes nothing and answers 200.

#### Errors

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | A field or the file breaks a rule above |
| 403 | `forbidden` | The caller is a `member` and the call is not `GET` |

### Members

A member is a person in the business, with a role and two rates for an hour: `default_rate_cents` is what a client
pays, `cost_rate_cents` is what the business pays. A person who leaves is archived and not deleted, so their past
work keeps a name. People join through sign-up or `POST /users/invite`, which takes an optional `role` (`admin` or
`member`; without it, `admin`).

- `GET /members`
- `PUT /members/:id`
- `POST /members/:id/reprice`, see [What an hour is worth](#what-an-hour-is-worth)

#### `GET /members`

Who: every role. The parameters of [Lists](#lists), and:

| Parameter | Default | Values |
|---|---|---|
| `status` | `active` | `active`, `archived`, `all` |
| `order` | `name` | `id`, `name`, `role`, `created_at`, `updated_at` |
| `sort` | `asc` | `asc`, `desc` |
| `search` | none | Name or email |

`role` sorts owner, admin, member. With `updated_since`, also send `status=all`, or you will not see who was archived.

```json
[
  {
    "id": 12,
    "user_id": 109,
    "name": "Jane Baker",
    "first_name": "Jane",
    "last_name": "Baker",
    "email": "jane@hilltopstudio.example",
    "role": "owner",
    "default_rate_cents": 12500,
    "cost_rate_cents": 0,
    "archived_at": null,
    "is_me": true,
    "created_at": "2027-01-04T18:20:11Z",
    "updated_at": "2027-01-04T18:20:11Z"
  }
]
```

- `name` is the first and last name, or the email when both are blank.
- A rate of 0 is not set. A rate of `null` is one you may not see: a `member` gets `null` for both rates on every
  row, also their own.
- `archived_at` is set for a person who has left. Write "(archived)" after the name yourself.
- `updated_at` is about the role, the rates and the archive date. It does not move when a person changes their own
  name or email.

#### `PUT /members/:id`

Who: owner and admin. `:id` is the `id` of the row, not the `user_id`. All four fields are required:

```json
{
  "role": "member",
  "default_rate_cents": 9500,
  "cost_rate_cents": 4500,
  "archived": false
}
```

The reply is 200 with the member, as in the list. `archived: true` ends the person's access at once, also your own.
`archived: false` lets them back in with the role and the rates you send. A new rate changes no time entry; to also change
unbilled time, call [`reprice`](#post-membersidreprice) after this.

The owner keeps the role `owner`, and cannot be archived. To hand the business over, send the new `owner_id` to
`PUT /account`. The old owner becomes an `admin`.

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | A field is missing, `role` is not `admin` or `member`, or a rate is not between 0 and 100000000 |
| 403 | `forbidden` | The caller is a `member` |
| 404 | `not_found` | No such member in this business, or their login no longer exists |
| 409 | `owner_required` | The owner would get another role or be archived |

### Clients

A client is a contact with `is_client` on. There is no second list: a payment from a customer in the ledger and an
invoice to that customer belong to the same contact. Somebody marks a contact as a client, or the server does it when
the contact gets its first person. A contact that the ledger, Snap!Clerk or an import makes is not a client.

A company can have people who receive its invoices. The contact's own email is always the first recipient, so most
clients need no people.

- `GET POST /contacts`
- `GET PUT DELETE /contacts/:id`
- `POST /contacts/:id/archive`
- `POST /contacts/:id/restore`
- `GET POST /contacts/:id/people`
- `PUT DELETE /client-people/:id`

Who: owner and admin, for all of them.

The endpoints that read and save a contact are older than the rules in this file: a contact that does not exist
answers 400 `{"error": "Contact not found."}`, and a wrong field or wrong JSON answers 400 without a `code`.

#### The client object

```json
{
  "id": 14,
  "account_id": 33,
  "name": "Acme Studio",
  "first_name": "",
  "last_name": "",
  "display_name": "Acme Studio",
  "email": "hello@acmestudio.example",
  "phone": "(503) 555-0188",
  "fax": "",
  "website": "acmestudio.example",
  "address": "22 Mill Road",
  "address2": "Floor 2",
  "city": "Portland",
  "state": "OR",
  "zip": "97209",
  "country": "United States",
  "account_number": "",
  "twitter": "",
  "facebook": "",
  "linkedin": "",
  "avatar_url": "https://cdn.skyclerk.com/accounts/33/avatars/14.png?Expires=...",
  "is_client": true,
  "archived_at": null,
  "active_project_count": 0,
  "unbilled_cents": 0,
  "outstanding_cents": 0,
  "late_cents": 0,
  "created_at": "2027-01-04T18:20:11Z",
  "updated_at": "2027-01-04T18:20:11Z"
}
```

- `display_name` is the company name, or else the first and last name. Every `client: {id, name}` uses it.
- `archived_at` is set for an archived client. A contact that is not a client never has it.
- `active_project_count` is the number of projects that are not archived. `unbilled_cents` is work that is on no
  invoice yet, `outstanding_cents` is what is due on open invoices in the currency of the business, and `late_cents` is the
  part of it that is past its due date. `unbilled_cents` is 0 until it can be calculated.

#### `GET /contacts`

| Parameter | Default | Values |
|---|---|---|
| `kind` | none: every contact, archived clients too | `clients`: clients that are not archived. `archived`: archived clients. `all`: every contact that is not archived, client or not |
| `order` | `ContactsName` | `ContactsName`, `ContactsId`, `ContactsUpdatedAt`, `display_name`, `clients_first` |
| `sort` | `ASC` | `ASC`, `DESC` |
| `search` | none | Text in the company, first or last name. With `kind`, also in the email, and in the names and emails of the people |
| `updated_since` | none | Only contacts changed at or after this moment |
| `limit` | 500 | Rows per page. 0 is all of them |
| `page` | 1 | Page number |

- With `kind`, a row is a client object. Without it, a row is the same object without `display_name` and the four
  figures.
- `display_name` and `clients_first` do not look at letter case. In `clients_first`, `sort` turns only the names
  around; clients always come first.
- To stay in step, use `order=ContactsUpdatedAt&sort=ASC` with `updated_since` and without `kind`. With a `kind` you do
  not see that a client was archived.
- An unknown `kind`, or an `updated_since` that is not a moment, answers 400 `invalid_parameter`. Any other `order` or
  `sort` than those above answers 404 without a `code`.

Example for a picker: `GET /contacts?kind=all&order=clients_first&search=ac&limit=20`.

#### `GET /contacts/:id`

The reply is the client object, also for a contact that is not a client.

#### `POST /contacts`

```json
{
  "name": "Northwind Traders",
  "email": "ap@northwindtraders.example",
  "address": "9 Harbor Street",
  "address2": "",
  "city": "Astoria",
  "state": "OR",
  "zip": "97103",
  "country": "United States",
  "is_client": true
}
```

A company name, or a first and a last name, is required. `is_client` is `false` when it is left out. The reply is 201
with the client object.

There is no `client_uuid` here. A repeat after a lost reply answers 400, because the name is in use. Archived clients
count for that too.

#### `PUT /contacts/:id`

The fields of `POST`. The reply is 200 with the client object.

- `is_client`, `address2`, `fax` and `account_number` keep their value when they are left out. Every other field is
  emptied.
- `is_client: false` on an archived client also clears `archived_at`. The people of the client stay.

| Status | Code | When |
|---|---|---|
| 409 | `in_use` | `is_client` goes from true to false, and the client has projects or invoices. `details` has `projects` and `invoices` |

#### `POST /contacts/:id/archive`

No body. The reply is 200 with the client object. A client that is archived already keeps its date. Everything the
client has stays, also unbilled time and open invoices.

| Status | Code | When |
|---|---|---|
| 404 | `not_found` | No such contact in this business |
| 409 | `active_projects` | The client has projects that are not archived. `details.projects` has the first 20 by name, as `{id, name}` |
| 422 | `not_a_client` | `is_client` is false |

#### `POST /contacts/:id/restore`

No body. The reply is 200 with the client object, also when it was not archived. 404 as above. The projects of the
client stay archived.

#### `DELETE /contacts/:id`

The reply is 204. The people of the client are deleted too.

| Status | Code | When |
|---|---|---|
| 400 | none | An entry in the ledger uses the contact. This check comes first |
| 409 | `in_use` | The client has projects, time or invoices. `details` has `projects`, `time_entries` and `invoices` |

#### `GET /contacts/:id/people`

The parameters of [Lists](#lists). `order` is `name` (default), `id` or `updated_at`, and `sort` is `asc` by default. The
email takes the place of a name that is blank. `search` looks in the names and the email. It works for any contact.

```json
[
  {
    "id": 61,
    "contact_id": 14,
    "first_name": "Nora",
    "last_name": "Quist",
    "email": "nora@acmestudio.example",
    "title": "Accounts payable",
    "phone": "(503) 555-0190",
    "invoice_to": true,
    "client_uuid": null,
    "created_at": "2027-01-04T18:22:40Z",
    "updated_at": "2027-01-04T18:22:40Z"
  }
]
```

#### `POST /contacts/:id/people`

```json
{
  "first_name": "Nora",
  "last_name": "Quist",
  "email": "nora@acmestudio.example",
  "title": "Accounts payable",
  "phone": "(503) 555-0190",
  "invoice_to": true,
  "client_uuid": "0c0b8f5e-5b0e-4a43-9d0c-6f6f0f0a7c11"
}
```

The reply is 201 with the person, or 200 for a repeated `client_uuid`. A name or an email is required.

- `invoice_to` says whether the person receives the invoices. When it is left out, it is `true` for somebody with an
  email and `false` for somebody without one.
- The contact becomes a client. An archived client stays archived.
- A deleted person is really gone, so the same `client_uuid` then makes a new one.

#### `PUT /client-people/:id`

The fields of `POST` without `client_uuid`. All of them are replaced, and here a missing `invoice_to` is `false`. A person
cannot move to another client. The reply is 200 with the person.

#### `DELETE /client-people/:id`

The reply is 204. It is always allowed: an invoice keeps its own copy of who it was sent to.

Errors for people:

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | `first_name`: the names and the email are all blank. `email`: it is not an email address, it is blank while `invoice_to` is true, or somebody else at this client has it, in any letter case. Any field: names, title and phone over 100 characters, email over 255 |
| 404 | `not_found` | No such client or person in this business |
| 422 | `too_many_people` | The client has 50 people already |

### Tasks

A task is a kind of work, such as Design or Meetings. Each business has one list, and all its projects draw from
it. Every business starts with six tasks: Consulting, Design, Development, Meetings, Project Management and Admin.

- `GET POST /tasks`
- `GET PUT DELETE /tasks/:id`
- `POST /tasks/:id/archive`
- `POST /tasks/:id/restore`
- `POST /tasks/:id/add-to-projects`

Who: owner and admin, for every call.

#### `GET /tasks`

The parameters of [Lists](#lists), and:

| Parameter | Default | Values |
|---|---|---|
| `status` | `active` | `active`, `archived`, `all` |
| `is_default` | none | `true` or `false` |
| `order` | `name` | `id`, `name`, `created_at`, `updated_at` |
| `sort` | `asc` | `asc`, `desc` |
| `search` | none | Name |

With `updated_since`, also send `status=all`, or you will not see which task was archived.

```json
[
  {
    "id": 22,
    "name": "Design",
    "billable_by_default": true,
    "default_rate_cents": 11000,
    "is_default": true,
    "archived_at": null,
    "active_project_count": 0,
    "missing_project_count": 0,
    "time_entry_count": 0,
    "client_uuid": null,
    "created_at": "2027-01-04T18:20:11Z",
    "updated_at": "2027-01-09T09:02:31Z"
  }
]
```

- `billable_by_default` and `default_rate_cents` are what a project starts with when the task is added to it. A
  change counts from the next time the task is added, and changes no project and no time. A rate of 0 is no rate.
- `is_default` puts the task on every new project.
- `active_project_count` is the number of active projects that use the task, and `missing_project_count` the number
  that do not, which is what `add-to-projects` changes. A task with a `time_entry_count` above 0 cannot be deleted,
  only archived.

#### `GET /tasks/:id`

The reply is 200 with one task, archived or not.

#### `POST /tasks`

```json
{
  "name": "Copywriting",
  "billable_by_default": true,
  "default_rate_cents": 9000,
  "is_default": false,
  "client_uuid": "9a7e6c1e-2d5b-4d27-8c39-0a4a6b1b5f20"
}
```

Only `name` is required. Without the others, `billable_by_default` is `true`, `default_rate_cents` is 0 and
`is_default` is `false`. The reply is 201 with the task, or 200 for a repeated `client_uuid`. A new task is on no
project. To put it on the present ones, call `add-to-projects` afterwards.

#### `PUT /tasks/:id`

`name`, `billable_by_default`, `default_rate_cents` and `is_default`, all required. The reply is 200 with the task.
An archived task can be changed too. A new name shows everywhere at once, also on old time.

#### `POST /tasks/:id/archive` and `/restore`

No body. The reply is 200 with the task. A second call changes nothing. Archiving hides the task from every picker
and from new projects. Restoring brings it back on every project that had it.

#### `POST /tasks/:id/add-to-projects`

No body. Puts the task on every active project. The reply is 200 with the number of projects:

```json
{ "added": 5, "restored": 1, "unchanged": 2 }
```

| Result | The project |
|---|---|
| `added` | It did not have the task. It gets it with the task's `billable_by_default` and `default_rate_cents`, and no budget |
| `restored` | The task was removed from it earlier. It is back with the settings it had there |
| `unchanged` | It has the task already. Nothing changes |

#### `DELETE /tasks/:id`

The reply is 204. The task is taken off every project. The row is gone for good, so a repeat of its create makes a new task. A business that deletes all
of its tasks gets the first six again when the server starts the next time. One that archives them does not.

#### Errors

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | The name is blank, longer than 255 characters or already taken, the rate is not between 0 and 100000000, or a field is missing from a `PUT` |
| 403 | `forbidden` | The caller is a `member` |
| 404 | `not_found` | No such task in this business |
| 409 | `in_use` | `DELETE`: the task has time. `details` is `{"time_entries": 42}` |
| 409 | `timer_running` | Archive: a timer runs on the task. `details` is below |
| 409 | `task_archived` | `add-to-projects`: the task is archived |
| 422 | `too_many_tasks` | The business has 500 tasks already, archived ones included |

Spaces at the ends of a name are removed, and double spaces become one. Two names that then differ only in letter
case are the same. An archived task keeps its name, and the message then says to restore it.

```json
{
  "error": "A timer is running on this task. Stop it first.",
  "code": "timer_running",
  "details": {
    "timers": [
      { "time_entry_id": 811, "user": { "id": 109, "name": "Jane Baker" }, "date": "2027-03-02" }
    ]
  }
}
```

### Projects

A project is a piece of work for one client, with its own tasks, rates and budget. Time is always tracked to a project
and a task. Everybody in the business can track time to every active project; nobody is assigned.

- `GET POST /projects`
- `GET PUT DELETE /projects/:id`
- `PUT /projects/:id/tasks`
- `PUT /projects/:id/members`
- `POST /projects/:id/archive`
- `POST /projects/:id/restore`
- `POST /projects/:id/duplicate`
- `POST /projects/:id/reprice`, see [What an hour is worth](#what-an-hour-is-worth)
- `GET /projects/:id/summary` — not built yet

Who: owner and admin, for every call. A project holds rates and fees, so a `member` cannot read one.

| `type` | How the client pays |
|---|---|
| `time_materials` | By the hour: hours times a rate |
| `fixed_fee` | One agreed price, `fee_cents`, whatever time it takes |
| `non_billable` | Nobody pays |

| `bill_by` | Where the rate of an hour comes from |
|---|---|
| `none` | The rate is 0. The only choice for `non_billable` |
| `project` | `rate_cents` of the project |
| `task` | `rate_cents` in the row of the task |
| `person` | `rate_cents` in the row of the person, or else their default rate in the business |

| `budget_by` | What the work is measured against |
|---|---|
| `none` | No budget |
| `project_hours` | `budget_seconds` of the project |
| `project_fees` | `budget_cents` of the project. On a `fixed_fee` project, 0 means the fee |
| `task_hours` | `budget_seconds` in the row of each task |
| `task_fees` | `budget_cents` in the row of each task |
| `person_hours` | `budget_seconds` in the row of each person |

An amount that does not apply is kept and has no effect. So look at `type`, `bill_by` or `budget_by` before you use one.

#### The project object

Every endpoint for one project returns it.

```json
{
  "id": 5,
  "client": { "id": 14, "name": "Acme Studio" },
  "name": "Website refresh",
  "code": "WEB",
  "notes": "Launch before the spring fair.",
  "starts_on": "2027-01-11",
  "ends_on": "",
  "type": "time_materials",
  "bill_by": "project",
  "rate_cents": 11000,
  "fee_cents": 0,
  "fee_schedule": "single",
  "budget_by": "project_hours",
  "budget_seconds": 144000,
  "budget_cents": 0,
  "budget_is_monthly": false,
  "budget_includes_non_billable": true,
  "budget_includes_expenses": false,
  "budget_alert_enabled": true,
  "budget_alert_percent": 80,
  "tasks": [
    {
      "task_id": 26,
      "name": "Admin",
      "billable": false,
      "rate_cents": 0,
      "budget_seconds": null,
      "budget_cents": null,
      "is_active": true,
      "has_time": false
    },
    {
      "task_id": 22,
      "name": "Design",
      "billable": true,
      "rate_cents": 11000,
      "budget_seconds": null,
      "budget_cents": null,
      "is_active": true,
      "has_time": true
    }
  ],
  "removed_tasks": [
    { "task_id": 21, "name": "Consulting" }
  ],
  "members": [
    { "user_id": 142, "name": "Sam Ortiz", "rate_cents": 9000, "budget_seconds": null }
  ],
  "active_task_count": 2,
  "usage": { "time_entries": 42, "invoiced_entries": 30, "invoices": 2 },
  "budget": null,
  "archived_at": null,
  "created_by": { "id": 109, "name": "Jane Baker" },
  "client_uuid": "4e0f8a52-8b0c-4f0e-9a55-0d6d3a1f7b10",
  "created_at": "2027-01-04T19:02:10Z",
  "updated_at": "2027-01-09T09:02:31Z"
}
```

- `notes` are for the business only. Never show them to the client.
- `starts_on` and `ends_on` are for information. They never stop anybody from tracking.
- `tasks` are sorted by name. `is_active` is false for a task that is archived in the business; it comes back by itself
  when the task is restored. `has_time` says that removing the task keeps its row.
- In a row of `tasks` and `members`, a budget of `null` is no budget, and a budget of 0 is over from the first second.
  In `members`, a rate of `null` is the person's default rate, and 0 is free.
- `removed_tasks` were removed from the project and have time. They are not in `tasks`, so `tasks` can be sent back as it
  came.
- `members` has only people with their own rate or hours budget here. It says nothing about who may track. People who
  left the business keep their row.
- `usage` counts the time entries, those of them that are on an invoice, and the invoices with a line for the project.
- `budget` is `null` until the spent and left amounts can be calculated.
- `created_by` is `null` when nobody is known to have made the project.

#### `GET /projects`

The parameters of [Lists](#lists), and:

| Parameter | Default | Values |
|---|---|---|
| `status` | `active` | `active`, `archived`, `all` |
| `client_id` | none | One client, or several separated by commas |
| `type` | none | `time_materials`, `fixed_fee`, `non_billable` |
| `order` | `client` | `client`, `name`, `id`, `created_at`, `updated_at` |
| `sort` | `asc` | `asc`, `desc` |
| `search` | none | Project name, code, and the client's company, first and last name |
| `today` | Today in the time zone of the business | A day. `month_seconds` covers its month |

With `updated_since`, also send `status=all`, or you will not see which project was archived. `client` sorts by the name
of the client and then of the project, and `sort` turns both around. The projects of two clients with the same name do
not mix.

```json
[
  {
    "id": 5,
    "client": { "id": 14, "name": "Acme Studio" },
    "name": "Website refresh",
    "code": "WEB",
    "starts_on": "2027-01-11",
    "ends_on": "",
    "type": "time_materials",
    "bill_by": "project",
    "rate_cents": 11000,
    "fee_cents": 0,
    "budget_by": "project_hours",
    "budget_seconds": 144000,
    "budget_cents": 0,
    "budget_is_monthly": false,
    "active_task_count": 2,
    "month_seconds": 153000,
    "unbilled_cents": 0,
    "budget": null,
    "archived_at": null,
    "created_at": "2027-01-04T19:02:10Z",
    "updated_at": "2027-01-09T09:02:31Z"
  }
]
```

- `budget_seconds` and `budget_cents` are the size of the budget here, and not the stored fields: the sum of the parts
  for `task_hours`, `task_fees` and `person_hours`, the fee for a `fixed_fee` project whose budget in money has no amount
  of its own, and 0 when `budget_by` does not use them. Only active tasks count.
- `month_seconds` is the rounded time of everybody in the month, billable or not.
- `unbilled_cents` is always 0 and `budget` always `null`, until they can be calculated.

#### `GET /projects/:id`

The reply is 200 with the project, archived or not.

#### `POST /projects`

`client_id` and `name` are enough:

```json
{ "client_id": 14, "name": "Website refresh" }
```

All fields:

```json
{
  "client_id": 14,
  "name": "Website refresh",
  "code": "WEB",
  "notes": "Launch before the spring fair.",
  "starts_on": "2027-01-11",
  "ends_on": "",
  "type": "time_materials",
  "bill_by": "project",
  "rate_cents": 11000,
  "fee_cents": 0,
  "fee_schedule": "single",
  "budget_by": "project_hours",
  "budget_seconds": 144000,
  "budget_cents": 0,
  "budget_is_monthly": false,
  "budget_includes_non_billable": true,
  "budget_includes_expenses": false,
  "budget_alert_enabled": true,
  "budget_alert_percent": 80,
  "tasks": [
    { "task_id": 22, "billable": true, "rate_cents": 11000, "budget_seconds": null, "budget_cents": null },
    { "task_id": 26, "billable": false }
  ],
  "members": [
    { "user_id": 142, "rate_cents": 9000, "budget_seconds": null }
  ],
  "client_uuid": "4e0f8a52-8b0c-4f0e-9a55-0d6d3a1f7b10"
}
```

The reply is 201 with the project, or 200 for a repeated `client_uuid`. The contact becomes a client if it is not one.
What a project gets for a field that is left out or `null`:

| Field | Value |
|---|---|
| `type` | `time_materials` |
| `bill_by` | `project` for `time_materials`, and `none` for the other two |
| `rate_cents` | The owner's default rate when `bill_by` is `project`, else 0. It is in `GET /members`, in the row with the role `owner` |
| `budget_by` | `none` |
| `budget_includes_non_billable` | `true` |
| `budget_alert_percent` | 80 |
| `fee_schedule` | `single`, the only value |
| `tasks` | Every active task with `is_default` |
| everything else | Blank, 0, `false` or none |

#### `PUT /projects/:id`

The fields of `POST`, without `client_uuid`. The reply is 200 with the project. Values that are the same as before change
nothing, also not `updated_at`.

- `client_id`, `name`, `type`, `bill_by` and `budget_by` are required.
- Other fields that are left out become blank, 0 or `false`, except `budget_includes_non_billable` (`true`),
  `budget_alert_percent` (80) and `fee_schedule` (`single`).
- `tasks` and `members` stay as they are when they are left out. When they are sent, they replace the whole list.
- No change of a project touches time that was tracked already. An entry keeps its rate and its billable mark. So an
  entry can be billable on a project that is not `time_materials` any more: check both before you invoice by the hour.
  To also change unbilled time, call [`reprice`](#post-projectsidreprice) after this.

#### `PUT /projects/:id/tasks`

`{"tasks": [ ... ]}`, required. Replaces only the task list. The reply is 200 with the project.

- In the row of a task that is new to the project, a `billable` or `rate_cents` that is left out or `null` takes the value
  of the task. In the row of a task that is there, or was there before, it keeps its value.
- A `budget_seconds` or `budget_cents` that is left out becomes `null`.
- A task that is not sent leaves the project. Without time its row is deleted. With time it moves to `removed_tasks`; its
  time stays, and sending the task again brings it back with its rate and its billable switch. Send its budget too.
- At least one task in the list must be active in the business. Only a project whose tasks were all archived or deleted in
  the business can be sent back without one.
- A list can have 200 tasks. A project can get more from `add-to-projects`, and its list can then be sent back.
- A task that is archived in the business can stay in the list, and cannot be added to it.

#### `PUT /projects/:id/members`

`{"members": [ ... ]}`, required. Replaces only the people with their own rate or hours budget. `[]` removes them all. The
reply is 200 with the project. A row without a rate and without a budget is not stored.

#### `POST /projects/:id/archive` and `/restore`

No body. The reply is 200 with the project, and a second call changes nothing. An archived project cannot be changed or
tracked to. It can still be read, invoiced and duplicated. Unbilled time and open invoices do not stop an archive.

#### `POST /projects/:id/duplicate`

Makes a new project with the same setup. The body and each of its fields can be left out.

```json
{ "name": "Website refresh 2028", "client_id": 14, "client_uuid": "b3c1d4de-7f1f-4d1e-8a53-9f3c2f2f9c44" }
```

The reply is 201 with the new project, or 200 for a repeated `client_uuid`. Without a `name` it is "Website refresh (copy)",
then "Website refresh (copy 2)".

- Copied: the client, code, notes, type, rates, fee, every budget and alert setting, the active tasks, and the people who
  are still in the business.
- Not copied: time, invoices, `starts_on`, `ends_on`, removed and archived tasks.
- The copy of an archived project is active. When no active task is left, the copy gets the default tasks.

#### `DELETE /projects/:id`

The reply is 204. Only for a project without time and invoices. Time that was deleted before does not count. The client
and the tasks stay.

#### Errors

All problems of one request come together in `errors`. A problem in a list has its place, such as `tasks.0.rate_cents`.

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | See the next table |
| 403 | `forbidden` | The caller is a `member` |
| 404 | `not_found` | No such project in this business |
| 409 | `project_archived` | A `PUT` on an archived project |
| 409 | `has_invoices` | `client_id` changes, or `type` becomes `non_billable`, and the project has invoiced time or an invoice. `details` is the `usage` object |
| 409 | `timer_running` | Archive, or a task is removed, while somebody's timer runs there. `details` is as for a [task](#tasks) |
| 409 | `client_archived` | Restore or duplicate, and the client is archived |
| 409 | `duplicate` | Restore, and the client has another active project with this name |
| 409 | `in_use` | `DELETE`: the project has time or invoices. `details` is `{"time_entries": 42, "invoices": 2}` |

| Field | Rule |
|---|---|
| `client_id` | A contact of this business. An archived client cannot be chosen, but a project that has it can be changed |
| `name` | 1 to 100 characters. No other active project of this client has it, whatever the letter case |
| `code`, `notes` | At most 20 and 5,000 characters |
| `starts_on`, `ends_on` | A day or blank. `ends_on` is not before `starts_on` |
| `type`, `bill_by`, `budget_by` | A value from the tables above. `bill_by` is `none` for `non_billable` |
| `rate_cents`, in each place | 0 to 100000000 |
| `fee_cents`, and `budget_cents` in each place | 0 to 1000000000000 |
| `budget_by` | `project_fees` and `task_fees` need a `bill_by` other than `none` |
| `budget_seconds`, in each place | 0 to 360000000, and above 0 for `project_hours` |
| `budget_cents` | Above 0 for `project_fees`, unless the project is a `fixed_fee` with a fee |
| `budget_includes_expenses` | Only `true` for `project_fees` |
| `budget_alert_percent` | 1 to 100 |
| `tasks.N.task_id` | A task of this business, once |
| `members.N.user_id` | Somebody in the business, or with a row here already, once |

### What an hour is worth

Whether time is billable, and what an hour of it costs the client, is decided once: when the entry is made. The answer is
stored on the entry, in `billable`, `rate_cents` and `rate_source`. Invoices, budgets and reports read the entry and
never the project, so a new rate counts for new time and never changes an old report.

The first row that fits decides:

| # | Project `type` | Task `billable` | `bill_by` | Own rate on the project | `billable` | `rate_cents` | `rate_source` |
|---|---|---|---|---|---|---|---|
| 1 | `non_billable` | any | any | any | false | 0 | `non_billable` |
| 2 | any other | false | any | any | false | 0 | `non_billable` |
| 3 | any other | true | `project` | any | true | The rate of the project | `project` |
| 4 | any other | true | `task` | any | true | The rate in the row of the task | `task` |
| 5 | any other | true | `person` | set, 0 included | true | The rate in the row of the person | `person` |
| 6 | any other | true | `person` | not set | true | The default rate of the person | `member` |
| 7 | any other | true | `none` | any | true | 0 | `none` |

- There is no second choice. With `bill_by: task` and a task rate of 0, the rate is 0. It does not fall back to another
  rate.
- The default rate of a task in the business is not looked at. It is copied to the project when the task is added.
- Time on a `fixed_fee` project gets a rate like any other. It says what the hours are worth, and is never used to invoice
  by the hour.
- The amount of an entry is `rate_cents` times its rounded time, rounded to a cent. Round each entry first, and then add.

| `rate_source` | Text to show |
|---|---|
| `project` | Rate from: project |
| `task` | Rate from: task |
| `person` | Rate from: person, on this project |
| `member` | Rate from: person |
| `none` | This project has no hourly rate |
| `non_billable` | Not billable |
| `import` | Rate from: the imported file. Only an import can bring its own rate |

With a `rate_cents` of 0 and one of the first four, show "No rate set yet" and the source, such as "No rate set yet: project".

What happens to the price of an entry:

| When | New price? |
|---|---|
| It is made, by hand or with a timer | Yes |
| Its project, task or person changes | Yes |
| Its notes, time or day change, or its timer stops or goes on | No |
| The project, a task or a person gets another rate | No. Use `reprice` |
| `reprice` | Yes, when it is in range, and not invoiced and not locked |
| It goes on an invoice, comes off one, or is marked as billed | No |

Nobody sets `billable` or `rate_cents` on an entry by hand. For unpaid time on a paid project, use a task that is not
billable.

#### `POST /projects/:id/reprice`

Gives unbilled time on a project the rates that the project has now.

Who: owner and admin. An archived project answers 409.

```json
{ "from": "2027-01-01", "preview": true }
```

| Field | Rule |
|---|---|
| `from` | Required. Entries on this day and later. `""` means all unbilled time |
| `preview` | `true` changes nothing, and only says what would happen. Default `false` |
| `type`, `bill_by`, `rate_cents`, `tasks`, `members` | Optional, and only with `preview: true`. Values that are not saved yet, as in [`PUT /projects/:id`](#put-projectsid) |

The reply is 200:

```json
{
  "preview": true,
  "from": "2027-01-01",
  "entries": 31,
  "seconds": 111600,
  "amount_before_cents": 341000,
  "amount_after_cents": 372000,
  "difference_cents": 31000,
  "became_billable": 0,
  "became_non_billable": 0,
  "skipped": { "invoiced": 12, "locked": 3 }
}
```

- `entries` and `seconds` are the entries whose `billable` or `rate_cents` changes, and their rounded time. An entry that
  would keep both is left alone, and its `updated_at` does not move.
- The two amounts are those of these entries. An entry that is not billable counts as 0. On a `fixed_fee` project they say
  what the hours are worth, and not what will be invoiced.
- `became_billable` and `became_non_billable` say how many of them switch.
- `skipped` counts the entries in range that would change, but may not. `invoiced` are on an invoice. `locked` are marked
  as billed by hand, approved or on a closed day, or are for a task that is archived or was removed from the project.
- A running timer is included, with the time stored so far. Deleted time is left out.
- The call changes only `billable`, `rate_cents`, `rate_source` and `updated_at`. Calling it twice changes nothing more.
- A change writes a line in the activity feed. A preview does not.

To change a rate and the time before it: preview with the values that are not saved, save them with
`PUT /projects/:id`, and then call this with `preview: false` and without them. The numbers are worked out again, so the last
reply is the true one.

```json
{
  "from": "2027-01-01",
  "preview": true,
  "type": "time_materials",
  "bill_by": "project",
  "rate_cents": 12000,
  "tasks": [ { "task_id": 22, "billable": true, "rate_cents": 0 } ],
  "members": []
}
```

- A field that is left out or `null` has its saved value.
- `tasks` and `members` stand for the whole list when they are sent. A task that is not in the list counts as removed, so its
  time is counted under `locked`.
- The values get the checks of `PUT /projects/:id`, but no other field of the project is checked. A preview can leave out a
  task on which a timer runs. The `PUT` answers 409 `timer_running` until the timer is stopped.

#### `POST /members/:id/reprice`

Gives unbilled time of one person their default rate. `:id` is the `id` of the row, as in `PUT /members/:id`. Who: owner and
admin.

It looks at the time of this person on active projects with `bill_by: person` where they have no rate of their own. Other
projects do not use the default rate. The body and the reply are as above, with two differences:

- With `preview: true` it takes a `default_rate_cents` that is not saved yet, and not the five fields of a project.
- The reply also has the projects on which time changes, by name:

```json
"projects": [ { "id": 9, "name": "Brand guide", "entries": 4 }, { "id": 5, "name": "Website refresh", "entries": 9 } ]
```

Each of these projects gets its own line in the activity feed.

A new default rate never changes the `rate_cents` of a project. A new project copies the owner's default rate once. So an
owner who works alone and raises their rate must also change the projects that go on with `bill_by: project`.

#### Errors

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | `from` is missing, `null` or not a day |
| 400 | `validation_failed` | On `preview`: values that are not saved yet, without `preview: true`. Save them first |
| 400 | `validation_failed` | A value that is not saved yet could not be saved either. The fields and messages are those of `PUT /projects/:id` and `PUT /members/:id` |
| 403 | `forbidden` | The caller is a `member` |
| 404 | `not_found` | No such project or member in this business |
| 409 | `project_archived` | The project is archived, so its time is locked |
| 409 | `has_invoices` | A preview with `type: non_billable`, and the project has invoiced time or an invoice, so it cannot get that type. `details` is the `usage` object |

### Time entries and the timer

- `GET POST /time-entries`
- `GET PUT DELETE /time-entries/:id`
- `POST /time-entries/:id/resume`
- `GET /time-totals`
- `GET /timer`
- `POST /timer/start`
- `POST /timer/stop`
- `POST /timer/confirm`
- `GET /timer-picker`
- `GET /time-bootstrap`

A time entry is one person, one project, one task, one day and a duration, with optional notes. A timer that runs is an
entry too.

Who: every role. A `member` sees and changes only their own time, and never sees money. Owners and admins see and change
everybody's.

#### The time entry object

Every endpoint about time returns this shape:

```json
{
  "id": 4812,
  "client_uuid": "0b0f6f0e-6f0a-4f7e-9a51-3f1d2c7b8e10",
  "date": "2027-03-02",
  "user": { "id": 109, "name": "Jane Baker" },
  "client": { "id": 12, "name": "Acme Studio" },
  "project": { "id": 5, "name": "Website refresh", "code": "WEB-01" },
  "task": { "id": 3, "name": "Design" },
  "seconds": 5400,
  "hours": 1.5,
  "rounded_seconds": 5400,
  "notes": "Home page, second round",
  "is_running": false,
  "timer_started_at": null,
  "running_seconds": 0,
  "stopped_at_limit": false,
  "started_at": null,
  "ended_at": null,
  "billable": true,
  "rate_cents": 9500,
  "rate_source": "project",
  "amount_cents": 14250,
  "is_billed": false,
  "invoice": null,
  "approval_status": "unsubmitted",
  "is_locked": false,
  "lock_code": null,
  "locked_reason": null,
  "edit_level": "all",
  "external": null,
  "created_at": "2027-03-02T17:04:05.120394Z",
  "updated_at": "2027-03-02T17:04:05.120394Z",
  "deleted_at": null
}
```

- `seconds`, `hours` and `rounded_seconds` are counted time. For a running entry they leave out the part that runs now.
- `running_seconds` is the whole seconds since `timer_started_at`, by the clock of the server, and 0 when nothing runs. The
  time so far is `seconds` + `running_seconds`, which is never more than 86,400.
- `rounded_seconds` is `seconds` after the [rounding](#put-time-settings) of the business. Amounts are worked out with it.
  Show `seconds` on a timesheet.
- `rate_cents`, `rate_source` and `amount_cents` are `null` for a `member`. That means "you may not see this". A `rate_cents`
  of 0 means that there is no rate. [What an hour is worth](#what-an-hour-is-worth) explains the three.
- `amount_cents` is 0 for time that is not billable.
- `stopped_at_limit` is true when a timer was cut off at 24 hours and nobody has saved the entry since. Ask the person to
  check the time.
- `started_at` is when the first run of a timer began, and `ended_at` is when the last one stopped. With a break in between
  they are further apart than `seconds`. Time that was typed has neither.
- `is_billed` is true when the entry is on an invoice or was marked as billed by hand.
- `invoice` is always `null` for now. Later it is `{"id": 31, "number": "HS-0042"}` for time on an invoice, and still `null`
  for a `member`.
- `approval_status` is `unsubmitted`, `submitted` or `approved`.
- `external` is the work item in another service that the time is for, or `null`:
  `{"service": "github.com", "id": "482", "group_id": "hilltop/site", "permalink": "https://github.com/hilltop/site/issues/482"}`.
- `updated_at` has more digits than a whole second. Send it back as `base_updated_at` exactly as it came: a JavaScript `Date`
  loses digits.
- A name is always there. A person whose login is gone is "Former member". A deleted entry can have a "Deleted project", a
  "Deleted client" or a "Deleted task".

#### When time is locked

`lock_code` and `locked_reason` say why an entry is locked. With more than one reason, the first one in this table counts.

| `lock_code` | When | `locked_reason` |
|---|---|---|
| `invoiced` | It is on an invoice | "This time has been invoiced." |
| `billed_by_hand` | It is marked as billed | "This time is marked as billed." |
| `approved` | It was approved | "This time has been approved." |
| `closed_period` | Its day is the lock date of the business, or before it | "Time up to Feb 28, 2027 is closed." |
| `project_archived` | The project is archived | "Website refresh is archived." |
| `task_archived` | The task is archived in the business | "Design is archived." |

`edit_level` says what the person who asks may do with it now. Use it to choose which fields a form opens.

| `edit_level` | What they may do | Who gets it |
|---|---|---|
| `all` | Everything | Everybody, when the entry is not locked |
| `limited` | Change `seconds`, `notes` and `external`, and delete it | An owner or admin, for every lock but `invoiced` |
| `none` | Nothing | Everybody for `invoiced` time, a `member` for every lock, and everybody for a deleted entry |

- What is not allowed answers 409 `locked` with the sentence and `details.lock_code`. For invoiced time an owner or admin also
  reads "Take it off the invoice to change it."
- With `limited`, sending the project, task and day that the entry already has is fine.
- Nobody, also not an owner, can add time to a closed day or move it there. That is 409 `locked` with the `lock_code`
  `closed_period` and "Time up to Feb 28, 2027 is closed. Move the lock date to add time there."
- An invoice locks only its own entries. New time can go on the same project and the same days.
- `submitted` does not lock. Removing a task from a project does not lock its time either.

#### `GET /time-entries`

| Parameter | Default | Meaning |
|---|---|---|
| `from`, `to` | none | Days, both included. Either can be sent alone |
| `user_id` | the caller, or `all` with an `invoice_id` or `invoice_line_id` above 0 | One id, several with commas, or `all`. Only an owner or admin may ask for somebody else |
| `client_id`, `project_id`, `task_id` | none | One id, or several with commas |
| `billable` | none | `true` or `false` |
| `invoiced` | none | `true` is the time with `is_billed`, `false` the time without it |
| `invoice_id`, `invoice_line_id` | none | The time on one invoice, or behind one of its lines. 0 is the time on none. Owner and admin only |
| `status` | `all` | `running`, `stopped` or `all` |
| `external_service`, `external_id` | none | The time on one outside work item |
| `include_deleted` | `false` | `true` also returns deleted entries, which have a `deleted_at` |
| `search` | none | Text in the notes. Capital letters do not matter from A to Z |
| `order` | `date` | `date`, `seconds`, `created_at`, `updated_at` or `id`. Entries with the same value are sorted by `id`, oldest first |
| `sort` | `desc` | |
| `page`, `limit`, `updated_since` | | As in [Lists](#lists) |

The reply is an array of time entries. Without a `user_id` an owner also gets only their own time.

To keep a copy in step, call it with `updated_since=<newest updated_at>&include_deleted=true&order=updated_at&sort=asc`. An
owner or admin who keeps everybody's time adds `user_id=all`.

#### `GET /time-entries/:id`

The reply is the time entry. A deleted one answers 404.

#### `POST /time-entries`

Adds finished time.

```json
{
  "client_uuid": "0b0f6f0e-6f0a-4f7e-9a51-3f1d2c7b8e10",
  "project_id": 5,
  "task_id": 3,
  "date": "2027-03-02",
  "seconds": 5400,
  "notes": "Home page, second round",
  "user_id": 109,
  "external": {
    "service": "github.com",
    "id": "482",
    "group_id": "hilltop/site",
    "permalink": "https://github.com/hilltop/site/issues/482"
  }
}
```

| Field | Rule |
|---|---|
| `project_id`, `task_id` | Required. A pair from [the picker](#get-timer-picker) |
| `date` | Required. Any day that is not closed, also one in the past or the future |
| `seconds` | Required. A whole number from 0 to 86,400. A day can have more in total. Typed text such as `1h 30m` is for the [client to read](#text-that-a-person-typed) |
| `notes` | At most 2,000 characters. Spaces at both ends go, line breaks stay |
| `user_id` | Whose time it is. Default: the caller. Only an owner or admin may send somebody else |
| `external` | `service` up to 50 characters, `id` and `group_id` up to 200, `permalink` up to 500. The link starts with `https://` or `http://` |
| `client_uuid` | See [Safe retries](#safe-retries) |

The reply is 201 with the time entry. The server works out `billable`, `rate_cents` and everything else, and ignores them in
the body. Entries are never joined, also not two with the same day, project and task.

#### `PUT /time-entries/:id`

```json
{
  "project_id": 5,
  "task_id": 3,
  "date": "2027-03-02",
  "seconds": 7200,
  "notes": "Home page, second and third round",
  "base_updated_at": "2027-03-02T17:04:05.120394Z"
}
```

- `project_id`, `task_id`, `date`, `seconds` and `notes` are all required, because a field that was forgotten would wipe a
  value.
- `external` can be left out, and then stays. `null` takes it off, and an object replaces it as a whole.
- `base_updated_at` is the `updated_at` of the copy that was changed. Always send it. When the entry has changed since, the
  answer is 409 `changed_elsewhere`, and `details.entry` is the whole entry as it is now. Without it, the last one wins. When
  the entry already has every value that was sent, the answer is 200, so a change whose reply was lost can be sent again.
- `user_id` is ignored: time does not change hands.
- The entry gets a new price only when its project or its task changes. The checks of the project and the task are also
  made only then.
- A body that changes nothing leaves `updated_at` as it is.
- A locked entry whose `rounded_seconds` has an older rounding keeps it until its `seconds` change. Another rounding in
  [`PUT /time-settings`](#put-time-settings) is what rounds unbilled time again.

The reply is 200 with the time entry.

While a timer runs on the entry, the same call works and the timer goes on:

- `seconds` is the counted time without the part that runs now. Send back the `seconds` you got, and no time is lost. Also
  send `base_updated_at`: when somebody stopped the timer elsewhere, an old `seconds` would wipe the time of that run.
- `timer_started_at` is when the present run began. Leave it out to keep it. The limits are those of `started_at` in
  [`POST /timer/start`](#post-timerstart). `null` is an error, because only `/timer/stop` stops a timer.
- `started_at` moves along when there is no earlier run with time, or when the new moment is before it.

To set the time so far to what the person typed, with the [corrected clock](#how-to-draw-a-running-clock):

| The person wants | Send |
|---|---|
| `seconds` or more | `seconds` as it is, and `timer_started_at` = now − (wanted − `seconds`) |
| Less than `seconds` | `seconds` = wanted, and `timer_started_at` = now |

This also takes idle time off a timer that goes on. To take it off and stop, use `stopped_at` in
[`POST /timer/stop`](#post-timerstop).

#### `DELETE /time-entries/:id`

The reply is 204, also for an entry that was deleted before. A timer that runs on it is gone too. There is no undo.

#### `GET /time-totals`

Adds up time, so that a screen does not have to load every entry of a week or a month.

| Parameter | Default | Meaning |
|---|---|---|
| `from`, `to` | required | Days, both included, at most 366 days |
| `group_by` | `day` | `day`, `project`, `task`, `client` or `person` |
| `user_id`, `client_id`, `project_id`, `task_id`, `billable`, `invoiced` | as in the list | |

`GET /time-totals?from=2027-03-01&to=2027-03-02`:

```json
{
  "from": "2027-03-01",
  "to": "2027-03-02",
  "group_by": "day",
  "groups": [
    {
      "day": "2027-03-01",
      "seconds": 20700,
      "hours": 5.75,
      "rounded_seconds": 20700,
      "billable_seconds": 18000,
      "amount_cents": 47500,
      "entries": 4,
      "is_running": false
    },
    {
      "day": "2027-03-02",
      "seconds": 5400,
      "hours": 1.5,
      "rounded_seconds": 5400,
      "billable_seconds": 5400,
      "amount_cents": 14250,
      "entries": 2,
      "is_running": true
    }
  ],
  "total": {
    "seconds": 26100,
    "hours": 7.25,
    "rounded_seconds": 26100,
    "billable_seconds": 23400,
    "amount_cents": 61750,
    "entries": 6,
    "is_running": true
  }
}
```

- By `day`, every day of the range is there in order, also with zeros. Otherwise only groups with entries are, the longest
  first and then by name.
- In place of `day`, a group has `project` and `client`, or `task`, or `client`, or `user`: the small objects of a time entry.
- `billable_seconds` is exact time, as `seconds` is. `amount_cents` adds the amounts of the entries, each rounded by itself. It
  is `null` for a `member`.
- The part of a timer that runs now is never in the numbers. `is_running` says that one runs in the group, so that a client
  can add its seconds.

#### Errors

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | `project_id`: "Choose a project.", or "Project not found." The same for `task_id` |
| 400 | `validation_failed` | `date`: "The date field is required.", or "Use a date such as 2027-03-02." |
| 400 | `validation_failed` | `seconds`: "The seconds field is required.", "A day has 24 hours." or "Time cannot be less than zero." |
| 400 | `validation_failed` | `notes`: "The notes field is required." in a `PUT`, or "Notes can have up to 2,000 characters." |
| 400 | `validation_failed` | `user_id`: "That person is not in this business." Also for somebody who is archived |
| 400 | `validation_failed` | `external`: "The link must start with https:// or http://.", or "The outside item is too long." |
| 400 | `validation_failed` | `timer_started_at` in a `PUT`: "This entry has no running timer.", "Use /timer/stop to stop a timer.", or a text of `started_at` in [the errors of the timer](#errors-of-the-timer) |
| 400 | `invalid_parameter` | A parameter is wrong, `to` is before `from`, or the totals have no range or one of more than 366 days |
| 403 | `forbidden` | A `member` asks for the time of somebody else, for `all`, or for an invoice |
| 404 | `not_found` | No such entry in this business, it was deleted, or it is not the time of the `member` who asks |
| 409 | `locked` | See [When time is locked](#when-time-is-locked) |
| 409 | `changed_elsewhere` | `base_updated_at` is old. `details.entry` is the entry as it is now |
| 409 | `client_uuid_in_use` | A `member` repeats the `client_uuid` of somebody else |
| 409 | `project_archived`, `task_archived` | New time on it, or a move to it |
| 422 | `task_not_on_project` | The task was never on the project, or was removed from it |

#### `GET /timer-picker`

Everything that the caller can track time to, and what they used last. Every timer uses this one call.

Who: every role. The reply holds no money and no contact details. It is the same for everybody, apart from `recent`,
`last_used` and the recent projects that a search or the limit would leave out.

| Parameter | Default | Meaning |
|---|---|---|
| `search` | none | Only projects with this text in the name, the code or the name of the client, in any letter case. Needed only when `truncated` is true |

```json
{
  "recent": [
    { "project_id": 5, "task_id": 23 },
    { "project_id": 12, "task_id": 22 }
  ],
  "last_used": { "project_id": 5, "task_id": 23 },
  "clients": [
    {
      "id": 14,
      "name": "Acme Studio",
      "projects": [
        {
          "id": 5,
          "name": "Website refresh",
          "code": "WEB",
          "billable": true,
          "tasks": [
            { "id": 26, "name": "Admin", "billable": false },
            { "id": 23, "name": "Development", "billable": true }
          ]
        }
      ]
    },
    {
      "id": 17,
      "name": "Bluebird Coffee",
      "projects": [
        {
          "id": 12,
          "name": "Menu boards",
          "code": "",
          "billable": false,
          "tasks": [{ "id": 22, "name": "Design", "billable": false }]
        }
      ]
    }
  ],
  "truncated": false
}
```

- Without `search`, and when `truncated` is false, `clients` has every pair of project and task that time can go to. It
  never has another one: an archived project, an archived task, a task that was removed from the project, and a client
  with nothing left are not in it.
- Clients, projects and tasks are sorted by name, without regard to letter case.
- `id` of a task is the value to send as `task_id`.
- `billable` of a task says what an entry would be: the project is not `non_billable`, and the task is billable on it.
- `recent` has at most five different pairs that the caller used last, by when the entry was made and not by its date. It
  looks at their newest 200 entries. Each pair is in `clients` too, also when it does not match `search`.
- `last_used` is the first of `recent`, or `null`. It is for a small client that wants one default and no list.
- `truncated` is true when more than 1,000 projects match. The rest is left out, in the order of the list. There are no
  pages and there is no `updated_since`.
- A business without projects gets empty lists, and not an error.

The reply has an `ETag`, which changes when anything in the reply does. Send it back as `If-None-Match`, and the reply is
304 without a body when your copy is still good:

```
ETag: W/"5f0c2b6c9a1e4d7788c1f0a2b3d4e5f6"
Cache-Control: private, no-cache
```

`no-cache` means "keep it, but ask before using it". The header can hold several values or `*`, with or without `W/`.

How a client uses it:

- Load it at the start, when the picker opens, and when the window gets the focus. Send the `ETag` each time.
- Keep the copy on the device, for each business and each person, so that the picker works without a connection.
- Do not check whether a pair is still allowed. Send it. If that changed a minute ago, the server refuses it, and the
  client loads the picker again. The refusals are 409 `project_archived`, 409 `task_archived`, 422 `task_not_on_project`,
  and 400 `validation_failed` on `project_id` or `task_id` for one that was deleted.
- After a timer starts, move its pair to the front of `recent` yourself. The next load confirms it.

Errors:

| Status | Code | When |
|---|---|---|
| 401 | none | Not signed in, or not in this business |
| 500 | `server_error` | A fault on our side. Keep using your copy |

#### How a timer works

A timer is a time entry with a `timer_started_at`. Nothing counts in the background. The time so far is always `seconds` +
(now − `timer_started_at`), and a stop adds the second part to `seconds`. So a timer keeps the right time while every device
is off.

- A person has at most one timer in a business, whatever day it is on. Starting another one stops the first. Timers in two
  businesses do not know about each other.
- Everybody starts, resumes and confirms only their own timer. Owners and admins can also see and stop the one of somebody else.
- Only the server works out how long a timer ran: whole seconds, never less than 0.
- The entry stays on the `date` that the client sent, also when the timer runs past midnight. The server does not know what
  today is for the person, so every call that needs a day asks for it.
- An entry holds at most 86,400 seconds. A timer that ran longer is cut there when it stops: `stopped_at_limit` is then
  true, and `ended_at` is when the day was full. Until then it is still running, with `running_seconds` cut in the same way.
- A timer can always be stopped, also when its day was closed since.
- Archiving a person stops their timer and keeps the time.
- A moment that a client sends may be up to 2 minutes ahead of the server, and then counts as now. Moments are kept in whole
  seconds.
- The replies hold `server_time`, the clock of the server to the second. See
  [How to draw a running clock](#how-to-draw-a-running-clock).

#### `GET /timer`

| Parameter | Default | Meaning |
|---|---|---|
| `user_id` | the caller | One id. Only an owner or admin may ask for somebody else |

```json
{
  "timer": {
    "id": 4815,
    "date": "2027-03-02",
    "seconds": 1800,
    "is_running": true,
    "timer_started_at": "2027-03-02T18:10:00Z",
    "running_seconds": 754,
    "…": "…"
  },
  "warn_at": "2027-03-03T04:10:00Z",
  "server_time": "2027-03-02T18:22:34Z"
}
```

- `timer` is a whole [time entry](#the-time-entry-object), shortened here and below. It is `null` when nothing runs.
- `warn_at` is when to ask the person whether the timer still runs on purpose. Show the warning once the corrected clock is
  past it. It is `null` when nothing runs, when the business wants no warning, and when the person confirmed this run.
- The call only reads. It never stops or changes a timer.

Ask again when the window gets the focus, after the device wakes up, and every 60 seconds while the window is visible. Send
the `ETag` back as `If-None-Match`, and the reply is 304 without a body while nothing has changed. The time that passes does
not change the `ETag`, and neither does a new name of the project or the client: the lists bring that. `Cache-Control` is
`no-store`, because an old `server_time` would set your clock wrong. Keep the `ETag` and the reply yourself.

#### `POST /timer/start`

```json
{
  "client_uuid": "7d3f0c52-1a63-4f0c-8f0e-6f2a0d9a1b77",
  "project_id": 5,
  "task_id": 3,
  "date": "2027-03-02",
  "notes": "Contact page",
  "started_at": null,
  "external": null
}
```

| Field | Rule |
|---|---|
| `project_id`, `task_id`, `date` | Required. `date` is today, as the person sees it |
| `started_at` | When the work began, at most 24 hours ago. Left out or `null` = now |
| `notes`, `external`, `client_uuid` | As in [`POST /time-entries`](#post-time-entries) |

The reply is 201:

```json
{
  "started": { "id": 4815, "is_running": true, "timer_started_at": "2027-03-02T18:10:00Z", "…": "…" },
  "stopped": { "id": 4812, "is_running": false, "seconds": 5400, "…": "…" },
  "warn_at": "2027-03-03T04:10:00Z",
  "server_time": "2027-03-02T18:10:00Z"
}
```

- `stopped` is the timer that ran until now, or `null`.
- With a `started_at` in the past, the old timer stops at that moment, so that the two do not overlap. When the old one began
  after that moment, it stops now and the overlap stays.
- When the start is refused, the old timer goes on.
- A repeat with the same `client_uuid` answers 200 with that entry as it is now, and changes nothing. It may have been
  stopped or deleted since, so look at `started.is_running`. `stopped` is then `null`, also when the first call stopped
  something: load the day again.

#### `POST /timer/stop`

```json
{ "entry_id": 4815, "stopped_at": null }
```

Every field can be left out, and so can the body.

| Field | Meaning |
|---|---|
| `entry_id` | Stop only when this entry is the one that runs. Always send it, so that an old screen cannot stop a timer that was started elsewhere |
| `stopped_at` | When the work ended, not before `timer_started_at`. Left out or `null` = now |
| `user_id` | Whose timer. Only an owner or admin may send somebody else |

The reply is 200:

```json
{
  "stopped": { "id": 4815, "is_running": false, "seconds": 2554, "ended_at": "2027-03-02T18:22:34Z", "…": "…" },
  "timer": null,
  "server_time": "2027-03-02T18:22:34Z"
}
```

- When nothing runs, `stopped` and `timer` are both `null`. A second press or a repeat is never an error.
- When another entry than `entry_id` runs, nothing stops: `stopped` is `null` and `timer` is the entry that runs. Draw that one.
- A timer that is stopped within a second leaves an entry of 0 seconds. The person can delete it.

#### `POST /timer/confirm`

```json
{ "entry_id": 4815 }
```

Says that a long timer is right. `warn_at` is then `null` on every device until the next start. The reply is 200 with the
body of `GET /timer`. When the entry does not run any more, nothing changes, and the reply is 200 too. One that was deleted
answers 404.

#### `POST /time-entries/:id/resume`

```json
{ "date": "2027-03-02", "client_uuid": "c0a4e1b2-5a0e-4a55-8b57-1f3f3f0f6f21" }
```

`date` is required and is today, as the person sees it. Send a new `client_uuid` for every press. It is used only when a new
entry is made.

| The entry | What happens | `mode` | Status |
|---|---|---|---|
| Runs already | Nothing | `continued` | 200 |
| Is on `date`, is not locked and has less than 24 hours | The same entry runs again and keeps its price | `continued` | 200 |
| Anything else | A new entry on `date` with the same project, task, notes and outside item, 0 seconds and the price of now. The old one does not change | `copied` | 201, and 200 for a repeat |

The reply is that of a start, with `mode`:

```json
{
  "mode": "copied",
  "started": { "id": 4820, "date": "2027-03-02", "seconds": 0, "is_running": true, "…": "…" },
  "stopped": null,
  "warn_at": "2027-03-03T04:30:00Z",
  "server_time": "2027-03-02T18:30:00Z"
}
```

- A repeat of `copied` with the same `client_uuid` gives the same new entry, as a repeated start does.
- `continued` has nothing that tells a repeat from a new press. When a reply was lost and the timer was stopped elsewhere since,
  sending it again starts the timer again. Look at `GET /timer` first when some time has passed.

Time can only go on where new time may go. An archived project or task, a task that left the project and a closed day are
refused as in a start, and the timer that runs goes on.

#### `GET /time-bootstrap`

Everything that a timer app needs when it starts, in one call. `GET /time-bootstrap?date=2027-03-02`, where `date` is required
and is today, as the person sees it:

```json
{
  "server_time": "2027-03-02T18:22:34Z",
  "me": { "user_id": 109, "name": "Jane Baker", "role": "owner" },
  "business": {
    "id": 33,
    "name": "Hilltop Studio",
    "currency": "USD",
    "locale": "en-US",
    "time_zone": "America/Los_Angeles",
    "week_start": "monday",
    "active_members": 1
  },
  "settings": {
    "time_format": "hhmm",
    "timer_mode": "duration",
    "rounding_mode": "none",
    "rounding_minutes": 15,
    "long_timer_enabled": true,
    "long_timer_hours": 10,
    "lock_date": "",
    "updated_at": null
  },
  "timer": null,
  "warn_at": null,
  "picker": { "recent": [], "last_used": null, "clients": [], "truncated": false },
  "entries": []
}
```

- `settings` are the [time settings](#time-settings) of the business. `updated_at` is `null` while nobody has saved them.
- `timer` and `warn_at` are as in `GET /timer`, for the caller.
- `picker` is the body of [`GET /timer-picker`](#get-timer-picker) without a search.
- `entries` are the caller's own entries of `date`, the oldest first, all of them.
- When `active_members` is 1, hide everything about other people.

#### How to draw a running clock

1. With every reply that has a `server_time`, keep `offset` = `server_time` − the clock of the device. The corrected clock is
   the clock of the device + `offset`. A device can be minutes wrong, so never compare its own clock with a moment of the API.
2. Draw `seconds` + (corrected clock − `timer_started_at`), in whole seconds and never less than `seconds`. Work it out again
   for every tick. Do not add 1 to the last value: a browser slows down the ticks of a window that is not visible.
3. Stop at 86,400 seconds.
4. Never send ticks. Call the API only when the person does something, and to ask for the timer as described in
   [`GET /timer`](#get-timer).

Use the corrected clock too for every moment that you send, such as `started_at` and `stopped_at`.

#### Errors of the timer

Those in the table of the time entries above, and:

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | `started_at`: "A timer cannot start in the future." More than 2 minutes after the clock of the server |
| 400 | `validation_failed` | `started_at`: "A timer can start at most 24 hours ago." |
| 400 | `validation_failed` | `stopped_at`: "A timer cannot stop in the future.", or "A timer cannot stop before it started." |
| 400 | `validation_failed` | `entry_id`: "The entry_id field is required." In `/timer/confirm` |
| 400 | `invalid_parameter` | `user_id` of `GET /timer` is not one id, or `date` of `GET /time-bootstrap` is missing or wrong |
| 403 | `forbidden` | A `member` sends the `user_id` of somebody else |
| 403 | `forbidden` | An owner or admin resumes or confirms the entry of somebody else |

### Time settings

How a business shows its time, rounds it for billing, and watches for a forgotten timer. The first day of the week and the
time zone are in the [business profile](#business-profile), because invoices need them too.

- `GET PUT /time-settings`

#### `GET /time-settings`

Every role, because every client must know how to show time. The reply is 200:

```json
{
  "time_format": "hhmm",
  "timer_mode": "duration",
  "rounding_mode": "nearest",
  "rounding_minutes": 15,
  "long_timer_enabled": true,
  "long_timer_hours": 10,
  "lock_date": "",
  "updated_at": "2027-03-02T17:04:05.120394Z"
}
```

- A business that never saved its settings has `hhmm`, `none`, 15, `true` and 10, and its `updated_at` is `null`.
- `GET /time-bootstrap` has the same object in `settings`.
- `timer_mode` is always `duration` for now, and nobody can set `lock_date` yet.

#### `PUT /time-settings`

Only the owner and admins.

```json
{
  "time_format": "hhmm",
  "rounding_mode": "nearest",
  "rounding_minutes": 15,
  "long_timer_enabled": true,
  "long_timer_hours": 10
}
```

| Field | Rule | Message |
|---|---|---|
| `time_format` | `hhmm` (1:30) or `decimal` (1.50) | "Choose hhmm or decimal." |
| `rounding_mode` | `none`, `nearest` or `up` | "Choose none, nearest or up." |
| `rounding_minutes` | 6, 15 or 30, also with the mode `none` | "Choose 6, 15 or 30 minutes." |
| `long_timer_enabled` | `true` or `false` | |
| `long_timer_hours` | 1 to 23, also when the warning is off | "Type a number from 1 to 23." |

All five are required: "The time_format field is required." Everything else in the body is ignored, so you can send back what
you got.

The reply is 200 with the body of `GET` and one more field, `"rounded_entries": 42`. That is how many entries have another
`rounded_seconds` now. It is 0 when the rounding did not change. Sending the same again changes nothing, also not
`updated_at`. When two people save, the last one wins.

What a change does:

| Setting | New time | Time that is there already |
|---|---|---|
| `time_format` | Shown the new way | Shown the new way. Nothing that is stored changes |
| `rounding_mode`, `rounding_minutes` | Rounded the new way | Unbilled time is rounded again. Billed time never changes |
| `long_timer_enabled`, `long_timer_hours` | | The `warn_at` of a timer that runs now follows at once |

- Rounding is for money. It sets `rounded_seconds`, and so the amounts of unbilled time. `seconds` never changes.
- `nearest` goes to the closest step, and up from the middle: with 15 minutes, 1:07 counts as 1:00 and 1:08 as 1:15. `up`
  goes to the next step unless the time is on one: 1:01 counts as 1:15. Each entry is rounded by itself, before anything is
  added.
- Billed means on an invoice, also a draft, or marked as billed by hand. All other time is rounded again: approved time, time
  on a closed day and time on an archived project too.
- The settings and the time are saved together, or not at all. Each entry that changed gets a new `updated_at`, so a list with
  `updated_since` brings it.

#### Errors

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | A field is missing or breaks a rule above |
| 403 | `forbidden` | A `member` calls `PUT`: "Only an owner or an admin can do this." |

### Invoices

An invoice asks one client for money. It has a number, two days, lines, and if wanted a discount and up to two taxes.
Everything here is for an owner or an admin; a `member` gets 403 `forbidden` on every call.

- **A client of this API never calculates money.** A screen that shows totals while somebody types asks the server with
  `preview: true`. Every amount is a whole number of cents.
- `state` is stored: `draft`, `open` (sent, money is still due), `paid`, or `closed` (written off).
- `display_status` is the word a person sees. The first row that fits decides:

  | When | `display_status` |
  |---|---|
  | `draft` | `draft` |
  | `closed` | `written_off` |
  | `paid` | `paid` |
  | `open`, and `due_date` is before today | `late` |
  | `open`, and something was paid | `partial` |
  | `open`, and the client looked at it after it was last sent | `viewed` |
  | `open` | `sent` |

- Today is the day in the time zone of the business. An invoice that is due today is not late. `days_late` counts from
  the due date, and is 0 when `is_late` is false.
- There is no credit note. A credit is a line with a negative price.

Terms and the due date:

| `terms` | `due_date` is | In words |
|---|---|---|
| `upon_receipt` | the issue date | Due on receipt |
| `net_7`, `net_15`, `net_30`, `net_45`, `net_60` | that many days later | Net 7, Net 15, and so on |
| `custom` | the day that was sent | the day alone |

How the totals are worked out. Each step rounds half away from zero, and to a whole unit for a currency without cents:

1. The amount of a line is `quantity` × `unit_price_cents`. `subtotal_cents` is the sum of the amounts.
2. `discount_cents` is `discount_percent` of the subtotal.
3. `tax_cents` is `tax_percent` of the lines with `taxed`, less their discount. It is worked out once on the sum, and not
   for each line.
4. `tax2_cents` is the same with `tax2_percent` and `taxed2`. With `tax2_compound`, the first tax on lines that have both is
   part of what is taxed.
5. `total_cents` is the subtotal, less the discount, plus the two taxes. `due_cents` is the total less what was paid.

#### The invoice object

`GET /invoices/412` answers:

```json
{
  "id": 412,
  "client_uuid": "5f0f6a52-7d1c-4b53-9d0a-2f2d1f1f6c11",
  "number": "HS-0042",
  "po_number": "PO-7781",
  "subject": "Website refresh, January",
  "state": "open",
  "display_status": "partial",
  "is_late": false,
  "days_late": 0,
  "client": { "id": 14, "name": "Acme Studio" },
  "from": {
    "name": "Hilltop Studio",
    "address_line1": "410 Alder Street",
    "address_line2": "Suite 3",
    "city": "Newberg",
    "state": "OR",
    "zip": "97132",
    "country": "United States",
    "phone": "(503) 555-0142",
    "email": "hello@hilltopstudio.example",
    "website": "hilltopstudio.example",
    "tax_id": "EIN 12-3456789",
    "logo_url": "https://cdn.skyclerk.com/accounts/33/812_hilltop-logo.png?Expires=…",
    "address_lines": ["410 Alder Street", "Suite 3", "Newberg, OR 97132"]
  },
  "to": {
    "name": "Acme Studio",
    "address_line1": "22 Mill Road",
    "address_line2": "",
    "city": "Portland",
    "state": "OR",
    "zip": "97201",
    "country": "United States",
    "address_lines": ["22 Mill Road", "Portland, OR 97201"]
  },
  "details_are_live": false,
  "issue_date": "2027-02-01",
  "due_date": "2027-03-03",
  "terms": "net_30",
  "currency": "USD",
  "lines": [
    {
      "id": 901,
      "position": 1,
      "kind": "service",
      "description": "[WEB] Website refresh — Design\nJan 4 – Jan 29, 2027",
      "quantity": 12.5,
      "unit_price_cents": 9500,
      "amount_cents": 118750,
      "taxed": true,
      "taxed2": true,
      "project": { "id": 5, "name": "Website refresh", "code": "WEB" },
      "time": { "entry_count": 9, "seconds": 45000, "hours": 12.5 }
    },
    {
      "id": 902,
      "position": 2,
      "kind": "service",
      "description": "[WEB] Website refresh — Development\nJan 11 – Jan 28, 2027",
      "quantity": 8,
      "unit_price_cents": 11000,
      "amount_cents": 88000,
      "taxed": true,
      "taxed2": true,
      "project": { "id": 5, "name": "Website refresh", "code": "WEB" },
      "time": { "entry_count": 4, "seconds": 28800, "hours": 8 }
    },
    {
      "id": 903,
      "position": 3,
      "kind": "product",
      "description": "Stock photos",
      "quantity": 1,
      "unit_price_cents": 4500,
      "amount_cents": 4500,
      "taxed": false,
      "taxed2": true,
      "project": null,
      "time": null
    }
  ],
  "discount_percent": 10,
  "tax_name": "Sales tax",
  "tax_percent": 8.25,
  "tax2_name": "",
  "tax2_percent": 0,
  "tax2_compound": false,
  "subtotal_cents": 211250,
  "discount_cents": 21125,
  "tax_cents": 15351,
  "tax2_cents": 0,
  "total_cents": 205476,
  "paid_cents": 50000,
  "due_cents": 155476,
  "overpaid_cents": 0,
  "refunded_cents": 0,
  "notes": "Thank you for the work. Questions? Just reply to the email.",
  "sent_at": "2027-02-01T17:20:05Z",
  "first_viewed_at": "2027-02-01T18:02:44Z",
  "last_viewed_at": "2027-02-09T16:31:10Z",
  "view_count": 3,
  "paid_at": null,
  "paid_on": "",
  "closed_at": null,
  "pay_card": false,
  "pay_ach": false,
  "online_state": "none",
  "online_payment": { "available": false, "methods": [], "reason": "not_configured" },
  "payment_lock": null,
  "reminders_off": false,
  "source": "blank",
  "created_by": { "id": 109, "name": "Jane Baker" },
  "actions": ["edit", "send", "remind", "record_payment", "write_off", "duplicate"],
  "created_at": "2027-02-01T17:12:40Z",
  "updated_at": "2027-02-10T19:44:02Z"
}
```

- `client.name` is the name of the contact as it is now. `from` and `to` are what prints, and `to.name` is the name on paper.
- `details_are_live` is true for a draft: `from` and `to` are what the business and the client are now. When a draft is sent,
  they are stored with the invoice, and from then on it is false. No later change of the business, the client or the invoice
  touches them. To correct an address, take the invoice [back to draft](#post-invoicesidmark-draft), correct it, and send it
  again.
- `actions` is what the server accepts for this invoice now. See [Actions](#actions-on-an-invoice).
- `address_lines` is ready to draw: both lines, then `City, State Zip`, without the empty parts. The country is there only
  when `from` and `to` have different ones.
- `from.logo_url` works for 5 minutes, and is `null` without a logo.
- `kind` is `service`, `product`, `expense`, `fee` or `other`. The first line of a `description` is its title.
- `lines[].project` is `null` for a line without a project. `lines[].time` is the tracked time behind the line, and `null`
  when there is none. Its `seconds` are the rounded time.
- `currency` is the one the business had when the invoice was made. It never changes.
- `due_cents` is never below 0. `overpaid_cents` is what was paid too much.
- `paid_on` is the day of the last payment, and `""` until the invoice is paid. `paid_at` is when Skyclerk learned it.
- `source` says what the invoice was made from: `blank`, or `duplicate` for a copy of another invoice.
- `pay_card` and `pay_ach` are `false`, `online_state` is `none`, `payment_lock` is `null`, and `online_payment` is as above,
  until an invoice can be paid online.
- `created_by` is `null` when nobody is known to have made the invoice.

#### `GET /invoices`

The parameters of [Lists](#lists), and:

| Parameter | Default | Values |
|---|---|---|
| `state` | all | One or more, separated by commas: `draft`, `open`, `paid`, `closed` |
| `display_status` | all | One or more: `draft`, `sent`, `viewed`, `partial`, `late`, `paid`, `written_off` |
| `client_id` | all | One client, or several separated by commas |
| `project_id` | all | One or more. Invoices that have a line for one of these projects |
| `from`, `to` | none | The issue date, both days included. Each can be used alone |
| `search` | none | Part of the number, the subject or the name of the client |
| `order` | `issue_date` | `issue_date`, `due_date`, `number`, `client`, `total_cents`, `due_cents`, `paid_on`, `updated_at`, `id` |
| `sort` | `desc` | `asc`, `desc` |

An invoice has to match every filter that is sent. `number` sorts `HS-9` before `HS-10`. Of two invoices that are equal in
the order, the newest comes first. A deleted invoice does not show up with `updated_since`.

A row has no lines, no addresses and no notes:

```json
[
  {
    "id": 412,
    "number": "HS-0042",
    "client": { "id": 14, "name": "Acme Studio" },
    "subject": "Website refresh, January",
    "state": "open",
    "display_status": "partial",
    "is_late": false,
    "days_late": 0,
    "issue_date": "2027-02-01",
    "due_date": "2027-03-03",
    "terms": "net_30",
    "currency": "USD",
    "total_cents": 205476,
    "paid_cents": 50000,
    "due_cents": 155476,
    "paid_on": "",
    "closed_at": null,
    "sent_at": "2027-02-01T17:20:05Z",
    "last_viewed_at": "2027-02-09T16:31:10Z",
    "online_state": "none",
    "updated_at": "2027-02-10T19:44:02Z"
  }
]
```

#### `GET /invoices/:id`

One invoice, in any state.

#### `POST /invoices`

Makes a draft. Only `client_id` and `issue_date` are required.

```json
{
  "client_uuid": "5f0f6a52-7d1c-4b53-9d0a-2f2d1f1f6c11",
  "preview": false,
  "client_id": 14,
  "issue_date": "2027-02-01",
  "number": "HS-0042",
  "po_number": "PO-7781",
  "subject": "Website refresh, January",
  "terms": "net_30",
  "notes": "Thank you for the work. Questions? Just reply to the email.",
  "discount_percent": 10,
  "tax_name": "Sales tax",
  "tax_percent": 8.25,
  "tax2_name": "",
  "tax2_percent": 0,
  "tax2_compound": false,
  "lines": [
    {
      "kind": "service",
      "description": "Design\nHome page and two inner pages",
      "quantity": 12.5,
      "unit_price_cents": 9500,
      "taxed": true,
      "taxed2": true,
      "project_id": 5
    }
  ]
}
```

The reply is 201 with the invoice, or 200 with the first one when the `client_uuid` was used before.

- **A field that is missing or `null` gets its default. A field that is there is used as it is, also when it is `0` or
  `""`.** So "no tax on this one" is `tax_percent: 0`.
- The defaults of the terms, the discount, the taxes, the subject and the notes come from the
  [invoice settings](#invoice-settings). For a line: `kind` `service`, `quantity` 1, `unit_price_cents` 0, `taxed` and
  `taxed2` true, and no project.
- With `tax_percent: 0` the second tax of the settings is left out too. A `tax2_percent` above 0 is an error then.
- Send `due_date` only with `terms: "custom"`. With other terms it is an error, and is not ignored.
- **Send `number` only when a person typed one.** Without it the server takes the next free number when it saves, so two
  open tabs never get the same one.
- A new line with a blank description and a price of 0 is skipped, so an empty last row of a form does no harm.
- A tax above 0 without a name is called "Tax", and the second one "Tax 2".
- A line break in `subject`, `po_number` or the name of a tax becomes a space.
- Totals, `state`, `currency`, `source` and every other field of the server are ignored when they are sent.
- The contact becomes a client. An archived client, or an archived project on a line, is fine.

Numbers:

- The next number is the prefix of the business with the highest number so far, plus 1, or the `next_number` of the
  [invoice settings](#invoice-settings) when that is higher. Gaps are not filled. The number of
  a deleted invoice is free, and the highest one is offered again.
- Somebody can type any number that is not taken, up to 30 characters. Two numbers are the same only when every letter is.
- A typed number with the prefix of the business, and not below the next number, moves the series: after `HS-00500` comes
  `HS-00501`. Any other typed number changes nothing.
- A number that is typed for the very first invoice also sets the prefix, unless the numbering was set before. A later
  change of that number does not change the prefix.

#### `preview: true`

On `POST` and on `PUT`. The reply is 200 with the invoice as it would be: with the defaults, a number and the totals.
Nothing is saved, no number is used up, and `client_uuid` is ignored.

- On `POST`, `id`, `created_at`, `updated_at` and the ids of the lines are `null`, and `actions` is `[]`. On `PUT`, lines that
  exist keep their ids, and `actions` is what the save would give.
- What is wrong with the fields comes back beside the totals, in an extra object `problems`, with the keys and the messages
  of `errors` in a 400. It is `{}` when all is well.
- A line with a problem still counts, as long as its amount can be worked out. A percentage that is wrong counts as 0.
- To start a form, ask with only `client_id`, `issue_date` and `lines: []`.
- Wrong JSON, an unknown client, a role and a state that forbid it still answer with an error.
- A number that is taken, and a total below zero or below what was paid, are not in `problems`. Only the save refuses them.

#### `PUT /invoices/:id`

The body of `POST` without `client_uuid`, plus the ids of the lines. The reply is 200 with the invoice.

```json
{
  "client_id": 14,
  "number": "HS-0042",
  "issue_date": "2027-02-01",
  "terms": "custom",
  "due_date": "2027-02-20",
  "lines": [
    { "id": 902, "kind": "service", "description": "Development", "quantity": 8, "unit_price_cents": 11000, "project_id": 5 },
    { "kind": "service", "description": "Hosting, one year", "quantity": 1, "unit_price_cents": 12000, "project_id": null }
  ]
}
```

- Everything is replaced. A missing text becomes blank and a missing percentage 0.
- `client_id`, `number`, `issue_date`, `terms` and `lines` must be there. `"lines": []` removes every line.
- `lines` is the whole list, in the order in which it prints. A line with an `id` keeps it. **A line that is not in the list
  is deleted, and its tracked time is unbilled again.** Changing a line never changes the time behind it.
- When two people save the same invoice, the last one wins.

What can change depends on the state:

| State | What can change |
|---|---|
| `draft` | Everything. The client only while no line that stays holds tracked time, and each line needs a project of the new client, or none |
| `open` | Everything but the client |
| `paid` | `subject`, `notes` and `po_number`. With `edit_paid: true`, the same as `open` |
| `closed` | Nothing |

- On a paid invoice, a field that is sent as it is stored is fine. One that differs is 409 `invoice_paid`, so that a screen
  can ask first and then send `edit_paid: true`.
- After each save, an invoice with nothing due is `paid`, and one with something due is `open`. So a larger total on a paid
  invoice opens it again. Drafts stay drafts.

#### `DELETE /invoices/:id`

The reply is 204. An invoice in any state can be deleted while it has no payments. Its lines go too, its tracked time is
unbilled again, and its number is free. There is no undo. The client, the projects and the time stay.

#### Actions on an invoice

`state` changes only by an action or by a payment.

| Call | From | To | Body |
|---|---|---|---|
| `POST /invoices/:id/mark-sent` | `draft` | `open` | none |
| `POST /invoices/:id/mark-draft` | `open`, or `paid` with a total of 0 | `draft` | none |
| `POST /invoices/:id/write-off` | `open` | `closed` | `note`, optional |
| `POST /invoices/:id/reopen` | `closed` | `open` | none |
| `POST /invoices/:id/duplicate` | any | a new `draft` | `issue_date`, and `client_uuid`, optional |

- Each reply is the whole invoice. Where no body is needed, an empty one and `{}` are both fine.
- **The first four are safe to repeat.** When the invoice is already where the action leads, the reply is 200 with the invoice,
  and nothing changes. A lost reply or a double click does no harm.
- None of them sends an email.

`actions` in the invoice lists what the server accepts now, always in this order. A screen shows its buttons by it, and never
works out the rules itself. A repeat is not in the list. The rows of `GET /invoices` do not have it.

| Value | In the list when |
|---|---|
| `edit` | The state is not `closed`. For `paid`, ask first and send `edit_paid` |
| `send` | `draft` with a line, or `open` |
| `mark_sent` | `draft` with a line |
| `remind` | `open`, and `online_state` is not `processing` |
| `record_payment` | `draft` with a line, or `open`, and `due_cents` is above 0 |
| `mark_draft` | `open` without payments, or `paid` with a total of 0 |
| `write_off` | `open` |
| `reopen` | `closed` |
| `duplicate` | Always |
| `delete` | No payments |

The endpoints for `send`, `remind` and `record_payment` are not built yet.

#### `POST /invoices/:id/mark-sent`

For somebody who gives the invoice to the client without Skyclerk, such as on paper. Skyclerk sends nothing.

- `sent_at` becomes the time now, and `from` and `to` are stored as they are now. The number and the dates do not change, so an
  invoice that is sent after its due date is late from the start.
- It needs at least one line. With a total of 0 it is `paid` at once, and `paid_on` is the issue date.

#### `POST /invoices/:id/mark-draft`

- `sent_at`, `paid_at` and `paid_on` are blank again, and `from` and `to` are live again.
- Tracked time stays on its lines. `view_count` and the moments of the views stay too, but they do not make the next version
  look viewed.
- It is refused while the invoice has payments, also when they are still on their way.

#### `POST /invoices/:id/write-off`

For money that nobody expects any more. The body can say why: `{"note": "Client went out of business"}`, at most 1,000
characters. The note is for the history of the invoice and is not in the reply. That history is not built yet, and until then
the note is checked but not kept.

- `closed_at` becomes the time now. `due_cents` keeps the amount that was given up, and no figure of what is owed counts it.
- Payments stay, tracked time stays billed, and the ledger does not change.

#### `POST /invoices/:id/reopen`

`closed_at` is `null` again. `sent_at`, `from` and `to` stay as they were, so the invoice can be late again at once.

#### `POST /invoices/:id/duplicate`

```json
{ "issue_date": "2027-03-01", "client_uuid": "b3c1d4de-7f1f-4d1e-8a53-9f3c2f2f9c44" }
```

The reply is 201 with the new draft, or 200 for a repeated `client_uuid`. It has the next free number, `source` `duplicate`, and
live names and addresses.

- Copied: the client, `subject`, `po_number`, `notes`, `currency`, `terms`, the discount, both taxes, `pay_card`, `pay_ach`,
  `reminders_off`, and the lines with their projects.
- Not copied: the number, the state, the dates, tracked time, payments, views and the history.
- The due date follows the terms. With `custom` the days between the two dates stay the same.

#### `GET /invoice-summary`

The figures for the top of a list.

| Parameter | Default | Values |
|---|---|---|
| `from`, `to` | 1 January and today | The days of `paid`. Send both or neither |
| `client_id` | all | One client. Then every figure is about that client |

```json
{
  "currency": "USD",
  "today": "2027-02-12",
  "open": { "count": 4, "due_cents": 612976 },
  "late": { "count": 1, "due_cents": 84000 },
  "draft": { "count": 2, "total_cents": 190000 },
  "paid": { "from": "2027-01-01", "to": "2027-02-12", "count": 3, "amount_cents": 437500 },
  "other_currency_count": 0
}
```

- `open` holds the late invoices too, and `late` is that part of it. Drafts are in neither.
- `paid` is the money that came in on these days, whatever the issue date, and `count` is the number of payments. Both are 0
  until payments can be recorded.
- The sums hold only invoices in the present currency of the business. `other_currency_count` is the number of drafts and
  open invoices that were left out for that.

#### Errors

All problems of one request come together in `errors`. A problem of a line has its place in the list that was sent, counted
from 0, such as `lines.2.description`.

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | See the next table |
| 400 | `invalid_parameter` | An unknown state, status or order, a day that does not exist, or only one of the two days of the summary |
| 403 | `forbidden` | The caller is a `member` |
| 404 | `not_found` | No such invoice in this business |
| 409 | `wrong_state` | The state does not allow the action. `details` is `{"state": "paid"}` |
| 409 | `has_payments` | `mark-draft`: the invoice has payments. `details` is `{"payments": 1}` |
| 409 | `duplicate` | The typed number is taken. `details` is `{"field": "number", "suggested_number": "HS-0044"}` |
| 409 | `invoice_closed` | `PUT`: the invoice is written off |
| 409 | `invoice_paid` | `PUT` without `edit_paid`: a field differs that a paid invoice keeps. `details` is `{"fields": ["lines"]}` |
| 409 | `in_use` | `DELETE`: the invoice has payments. `details` is `{"payments": 1}` |
| 422 | `no_lines` | `mark-sent`: the invoice has no line |
| 422 | `total_below_zero` | The total would be less than zero |
| 422 | `total_below_paid` | The total changes and would be less than what was paid. `details` is `{"paid_cents": 50000, "minimum_total_cents": 50000}` |

| Field | Rule |
|---|---|
| `client_id` | A contact of this business. See the table of `PUT` for when it can change |
| `number` | 1 to 30 characters on one line |
| `issue_date` | Any day, past or future |
| `due_date` | A day with `custom` terms, not before `issue_date`. Left out or blank with any other terms |
| `terms` | A value from the table above |
| `po_number`, `subject`, `tax_name`, `tax2_name`, `notes` | At most 60, 200, 40, 40 and 5,000 characters |
| `discount_percent`, `tax_percent`, `tax2_percent` | 0 to 100, with up to 3 decimals. `tax2_percent` needs a `tax_percent` above 0 |
| `lines` | At most 1,000 |
| `lines.N.id` | A line of this invoice, once |
| `lines.N.kind` | A value from the list above |
| `lines.N.description` | 1 to 5,000 characters |
| `lines.N.quantity` | 0 to 999999.99, with up to 2 decimals |
| `lines.N.unit_price_cents` | The price, the amount of the line and the subtotal are each at most 1000000000000, above or below 0. Whole hundreds for a currency without cents |
| `lines.N.project_id` | A project of this client |
| `note` | `write-off`: at most 1,000 characters |

Other calls on invoices:

- `POST /invoice-from-time` — not built yet
- `GET /invoices/:id/pdf` — not built yet
- `GET /invoices/:id/events` — not built yet
- `POST /invoices/:id/rotate-link` — not built yet

### Sending invoices

- `GET /invoices/:id/message-draft` — not built yet
- `POST /invoices/:id/message-preview` — not built yet
- `POST /invoices/:id/send` — not built yet
- `GET /invoice-emails/:id` — not built yet
- `PUT /invoices/:id/reminders` — not built yet
- `POST /invoices/:id/remind` — not built yet

### Invoice settings

How invoices are numbered, what a new one starts with, and how it looks. Only an owner or an admin can call these; a
`member` gets 403 `forbidden`.

These are starting values. They are copied onto an invoice when it is made, and a later change of the settings never
changes an invoice that exists. Two are not copied: a draft is drawn with the `accent_color` and the `page_size` of today,
and a sent invoice keeps the ones it was sent with.

#### `GET /invoice-settings`

```json
{
  "number_prefix": "HS-",
  "next_number": 43,
  "number_padding": 4,
  "next_invoice_number": "HS-0043",
  "default_terms": "net_30",
  "default_tax_name": "Sales tax",
  "default_tax_percent": 8.25,
  "default_tax2_name": "",
  "default_tax2_percent": 0,
  "tax2_compound": false,
  "default_discount_percent": 0,
  "default_subject": "",
  "default_notes": "Thank you for the work. Questions? Just reply to the email.",
  "accent_color": "#2e6ea5",
  "page_size": "letter",
  "income_category_id": 0,
  "income_category": { "id": 0, "name": "Sales" },
  "updated_at": "2027-01-12T18:04:11Z"
}
```

| Field | Meaning | Before the first save |
|---|---|---|
| `number_prefix` | What every number starts with | `""` |
| `next_number` | The number that the next invoice really gets. It can be higher than the one that was saved | `1` |
| `number_padding` | The least digits of a number. Shorter ones get zeros in front | `4` |
| `next_invoice_number` | `next_number` as it prints. Read only | `"0001"` |
| `default_terms` | When an invoice is due: a value of `terms`, but not `custom` | `net_30` |
| `default_tax_name`, `default_tax_percent` | The first tax. 0 = no tax | `""`, `0` |
| `default_tax2_name`, `default_tax2_percent` | The second tax | `""`, `0` |
| `tax2_compound` | The second tax is charged on the amount plus the first tax | `false` |
| `default_discount_percent` | | `0` |
| `default_subject`, `default_notes` | | `""` |
| `accent_color` | The color of the title and the last line of the PDF | `#2e6ea5` |
| `page_size` | `letter` or `a4` | `letter` |
| `income_category_id` | Where payments go in the ledger. 0 = the category "Sales" | `0` |
| `income_category` | Its name. Read only. When the chosen category is gone, this and the id are those of "Sales" | "Sales" |
| `updated_at` | The last change, also one by a number that somebody typed on an invoice | `null` |

Reading never stores anything. A number that somebody types on an invoice can change the prefix and the digits here: see
[Numbers](#post-invoices).

#### `PUT /invoice-settings`

The same fields without the read-only ones. The reply is 200 with the whole object as it is then.

**A field that is missing or `null` keeps its value.** This is an exception to "`PUT` replaces": later versions add fields,
and an older app must not clear what it does not know. When two people save the same field, the last one wins.

- **The prefix and the next number belong together.** A new `number_prefix` without a `next_number` starts at 1, or after
  the highest number that is in use with that prefix. An app that shows both to a person should send both.
- `next_number` is checked only when it differs from the present one. So a form that sends it back unchanged is fine, but it
  is better to leave out what nobody changed: an invoice can have come in since.
- When `default_tax_percent` is 0, the second tax becomes 0 and `tax2_compound` becomes `false`. A second tax that goes to 0
  makes `tax2_compound` `false` too.
- A tax above 0 without a name is called "Tax", and the second one "Tax 2".
- A line break in the subject or in the name of a tax becomes a space.

All problems come together in `errors`, with the status 400 and the code `validation_failed`, and then nothing is saved:

| Field | Rule |
|---|---|
| `number_prefix` | Up to 20 characters. Spaces in front are removed. It cannot end in a digit, which would run into the number |
| `next_number` | 1 to 999999999, and above the highest number in use with this prefix. The message names that number |
| `number_padding` | 1 to 8. A number that somebody typed on an invoice can have made it up to 12, and that can be sent back |
| `default_terms`, `page_size` | A value from the list |
| `default_discount_percent`, `default_tax_percent`, `default_tax2_percent` | 0 to 100, with up to 3 decimals. The second tax needs a first one |
| `default_tax_name`, `default_tax2_name`, `default_subject`, `default_notes` | At most 40, 40, 200 and 5,000 characters |
| `accent_color` | `#` and six hex digits. It is stored in lower case |
| `income_category_id` | 0, or an income category of this business |

Other calls:

- `POST /invoice-email-preview` — not built yet

### Customer pages (root)

- `GET /public/invoices/:token` — not built yet
- `GET /public/invoices/:token/pdf` — not built yet
- `POST /public/invoices/:token/view` — not built yet
- `POST /public/invoices/:token/pay` — not built yet
- `GET /public/invoices/:token/payment-status` — not built yet

### Payments

- `GET POST /invoices/:id/payments` — not built yet
- `DELETE /invoice-payments/:id` — not built yet
- `GET PUT /payment-settings` — not built yet
- `PUT /invoices/:id/payment-methods` — not built yet
- `GET /payment-reviews` — not built yet
- `POST /payment-reviews/:id/done` — not built yet
- `GET DELETE /stripe/connection` — not built yet
- `POST /stripe/connect` — not built yet
- `GET /stripe/auth/callback` (root) — exists for the old Stripe connection; the new one is not built yet
- `POST /webhooks/stripe-connect` (root) — not built yet

### Reports

- `GET /reports/time` — not built yet
- `GET /reports/time-entries` — not built yet
- `GET /reports/time-entries/pdf` — not built yet
- `GET /reports/unbilled` — not built yet
- `GET /reports/invoices` — not built yet
- `GET /reports/payments` — not built yet
- `GET /reports/receivables` — not built yet
- `GET /reports/project-budgets` — not built yet
- `GET /reports/work-summary` — not built yet

### Getting started

- `GET PUT /getting-started` — not built yet

### Scheduled jobs (root)

`POST /cron/tick` runs the scheduled jobs that are due, and wakes the server if it sleeps. Who: anybody with the
secret, in the header `X-Cron-Secret`. No body.

```json
{
  "ran_at": "2027-03-06T15:15:02Z",
  "jobs": [
    { "job": "expire-trials", "status": "skipped", "detail": "" },
    { "job": "stripe-import", "status": "ok", "detail": "" },
    { "job": "read-receipts", "status": "running", "detail": "" },
    { "job": "clean-job-runs", "status": "failed", "detail": "See job_runs." }
  ]
}
```

| `status` | Meaning |
|---|---|
| `ok` | It ran. `detail` may say what it did, in counts |
| `failed` | It failed. The table `job_runs` has the error, or only the log when the database was busy. The reply is still a 200 |
| `skipped` | It is not due yet |
| `running` | It is still busy, or its turn has not come yet. It goes on after the reply |

The reply comes after 50 seconds at the latest.

Errors: 401 `unauthorized` when the header is missing or wrong, or when the server has no secret.

The jobs and the rules for a new one are in `backend/cron/jobs.go`.

### Emails to customers

An email to a customer shows the business as its sender, and a reply goes to the business. It is a row in
`email_messages`, also when it has several recipients. Endpoints that show an email give its `status`:

| `status` | Meaning |
|---|---|
| `queued` | It waits for its first try, or for the next one. `error` has the reason of the last failed try |
| `sent` | The mail provider accepted it. It stays like this when the provider sends no delivery reports |
| `failed` | It did not go out, and nobody tries again. `error` says why |
| `delivered` | It arrived at the mail server of a recipient |
| `bounced` | At least one recipient did not get it, or marked it as spam. `error` starts with the address |

- An email is tried at most 5 times. After a failed try the next one waits 1 minute, 5 minutes, 30 minutes and then
  2 hours, and a little longer while the server sleeps. When the provider has blocked all its addresses, it fails at
  once.
- An email with several recipients has one status. When it bounced for one of them, the others may have it. When the
  provider has blocked only some of them, it is `bounced` as soon as the others are sent theirs.
- `failed` can still become `delivered` or `bounced`, when the answer of the provider was lost. `bounced` is final.
- When such an answer is lost and no report comes before the next try, the email goes out twice.

A link in an email to somebody who uses Skyclerk names the business: `SITE_URL`, the path, and
`account=<id of the business>` in the query, such as `/projects/31?account=7`. The web app shows the business that was
open last, so without it the link could open the wrong one. A link for a customer never has it.

To send an email, use `backend/library/mailer`; the order of the calls is at the top of `mailer.go`. Draw it with
`emails.CustomerHTML`, and never build its HTML by hand. In a test, `mailer.UseStandIn(t)` takes the place of the mail
provider and the object store.

### Calls from other services (root)

- `POST /webhooks/postmark-events`

#### `POST /webhooks/postmark-events`

The mail provider says what happened to an email. Who: HTTP basic auth with the user `postmark` and the secret
`POSTMARK_WEBHOOK_SECRET`. The body has at most 1 MB.

```json
{
  "RecordType": "Delivery",
  "MessageID": "883953f4-6105-42a2-a16a-77a8eac79483",
  "Recipient": "billing@acmestudio.example",
  "DeliveredAt": "2027-03-02T17:04:09Z",
  "Metadata": { "email_message_id": "512" }
}
```

| `RecordType` | What happens |
|---|---|
| `Delivery` | The email becomes `delivered`, unless it is `bounced` |
| `Bounce` | It becomes `bounced`. Nothing happens for the `Type` `Transient`, `AutoResponder`, `Subscribe`, `Unsubscribe` and `AddressChange` |
| `SpamComplaint` | It becomes `bounced` |
| Anything else | Nothing |

The email is found by `MessageID`, and else by `Metadata.email_message_id`, which is the `id` of our row. The reply is
200 `{}`, also for an email that we do not know.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_json` | The body is not JSON, or too long |
| 401 | `unauthorized` | The sign-in is missing or wrong, or the server has no secret |
| 500 | `server_error` | The database failed. The provider then sends the report again |
