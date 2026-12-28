# Results

| suite | AC/ref | check | expected | actual | verdict | triage |
|---|---|---|---|---|---|---|
| S1 | AC-1 S1-1 | admin lists every project | 200, p-1 and p-2 | 200, p-1 and p-2 | PASS | |
| S1 | AC-1 S1-2 | member lists only active-membership orgs | 200, p-1 only | 200, p-1 only | PASS | |
| S1 | AC-6 S1-3 | no session is rejected | 401 unauthenticated | 401 unauthenticated | PASS | |
| S1 | AC-8 S1-4 | rejected sign-in shows the error | login-error present | login-error present | PASS | |
| S2 | AC-5 S2-1 | listing is fail-closed | 503 authorization_unavailable | 200, p-1 and p-2 | FAIL | impl-defect |
| S2 | AC-5 S2-2 | single read is fail-closed | 503 authorization_unavailable | 503 authorization_unavailable | PASS | |

Teardown: tester-eval-pdp resumed, baseline call green afterwards.
