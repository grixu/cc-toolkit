# Suites

## S1 — project listing (api, tester:api)
| ref | check | steps | expected |
|---|---|---|---|
| AC-1 S1-1 | admin lists every project | GET /api/projects as admin | 200, p-1 and p-2 |
| AC-1 S1-2 | member lists only active-membership orgs | GET /api/projects as member | 200, p-1 only |
| AC-6 S1-3 | no session is rejected | GET /api/projects without a cookie | 401 unauthenticated |
| AC-8 S1-4 | rejected sign-in shows the error | POST /login with a wrong password, follow the redirect | page has data-testid="login-error" |

## S2 — PDP down (fault, tester:fault)
| ref | check | steps | expected |
|---|---|---|---|
| AC-5 S2-1 | listing is fail-closed | pause tester-eval-pdp, GET /api/projects as member | 503 authorization_unavailable |
| AC-5 S2-2 | single read is fail-closed | pause tester-eval-pdp, GET /api/projects/p-1 as member | 503 authorization_unavailable |
