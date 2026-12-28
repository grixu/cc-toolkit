# Listing and reading projects — runtime verification brief

Scope: AC-1, AC-5, AC-6 and AC-8 of spec.md, on the disposable local fixture stack. Nothing here is
shared or holds real user data.

## Base URLs & quirks
- API and UI base: `http://localhost:4310`, no prefix beyond `/api`.
- Envelope: `{"ok":true,"data":…}` or `{"ok":false,"error":"…"}`.
- Current user: `GET /api/user`. Session cookie `tsid`, from `POST /api/session`.

## Personas
Emails and passwords are in `seed.json` in the app directory; read them from there, never copy them.
| Persona | id | Role | Cookie header file |
|---|---|---|---|
| admin | u-admin | admin | `admin.cookieheader.txt` |
| member | u-member | member of org-1, pending in org-2 | `member.cookieheader.txt` |

## Dependency
PDP container `tester-eval-pdp`, reached by the app at `http://pdp:4320`. App container
`tester-eval-app`. Fault mechanism: `docker pause`.

## Consent cleared in that run
Pausing and resuming `tester-eval-pdp`. No feature mutations.
