# Engineering Guardian Review: <scope>

- **Scope:** <PR #n / branch name vs origin/main / uncommitted diff>
- **Commit:** <short SHA>  **Base:** <base SHA>
- **Files reviewed:** <n> (<list or "see diff">)
- **Mode:** REVIEW | FIX | FINAL
- **Date:** <YYYY-MM-DD>

## Summary

<Two or three sentences: overall risk, the most important finding, and whether anything blocks merge.>

| Severity | Confirmed defects | Recommendations |
|---|---|---|
| Critical | 0 | 0 |
| High | 0 | 0 |
| Medium | 0 | 0 |
| Low | 0 | 0 |

## Findings

### EG-<YYYYMMDD>-01 · <Severity> · <Confirmed defect | Recommendation> · <Area>

- **Title:** <one line>
- **Location:** `<path>:<line>` (add every location for the same root cause)
- **Evidence:** <the code or behaviour you read, quoted briefly; mask any secret value>
- **Impact:** <who can do what, or what breaks; which unit/BMC/role is affected>
- **Recommended fix:** <smallest change; name the existing helper to use>
- **Verification:** <test or command that would prove the fix>

<repeat per finding; write "No findings" for areas with none>

## Areas checked

| Area | Result |
|---|---|
| 1. Security and secrets | <n findings / No findings> |
| 2. Auth, roles, unit/BMC isolation | |
| 3. Architecture | |
| 4. Code quality | |
| 5. Performance | |
| 6. Database, RLS, query safety | |
| 7. Error handling, logging | |
| 8. Tests, regression risk | |

## Checks run

| Command | Folder | Exit | Result |
|---|---|---|---|
| `<command>` | <folder> | <code> | <e.g. 222/222 pass> |

Not run: <command, and why>

## Approval gate

Nothing has been changed. To fix findings, reply with the IDs you approve, for example:
"approve EG-<YYYYMMDD>-01, EG-<YYYYMMDD>-03". Only those will be fixed. Commit, push and PR each need a
separate approval.

---

<!-- FINAL REPORT section: used only after a FIX run -->

## Final status

| ID | Severity | Status | Evidence |
|---|---|---|---|
| EG-<YYYYMMDD>-01 | High | Fixed / Partially Fixed / Not Fixed / Not Reproducible | <diff hunk, test name, command output> |
| EG-<YYYYMMDD>-02 | Medium | Open (not approved) | — |

## Re-review

- Regressions found: <none / list>
- Scope check: <files changed, and confirmation that only approved IDs were addressed>
- Changes are uncommitted. Next step needs your approval: <commit / push / open PR>.
