# Google steps in automations: build plan

Spec: `docs/superpowers/specs/2026-11-26-google-automation-steps-design.md`. Native, TDD, no commits.

## Review focus
1. Test panel never reaches Google for any of the four steps (tests with a fetch spy).
2. A Google error is logged and the flow continues.
3. Sheets uses only `drive.file`; missing scope gives a plain "Reconnect Google" message.
4. `book` never double books (goes through `createBooking`) and its `booked`/`other` paths are followed.

## Tasks
1. **Types, flow metadata, placeholders**: four `Step` variants, `FlowState.pick`, `GoogleConnection.scopes`; `STEP_META` ("Google" group), `STEP_ORDER`, `newStep`, `outputsOf` (book → booked/other), `describeStep`; `lib/template.ts` `fillTemplate()`. Tests.
2. **Google client**: `drive.file` scope; `exchangeCode` returns granted scopes; `createSheet(title, headers)`, `appendRow(id, values)`, `insertOwnerEvent(...)`. Tests (stubbed fetch).
3. **Engine**: run the four steps (live / dry / not connected); `book` pauses and continues in `continueFlow`. Tests through `processIncoming` + `handleIncoming`.
4. **API + Settings**: `POST /api/google/sheets`; status shows `canSheets`; guide step for the Sheets API and a reconnect note.
5. **Canvas**: icons (Google logos), fields for each step, Create sheet button, placeholder hint.
6. **Build with AI**: schema + `toStep` + demo parser. Tests.
7. **Verify + docs**: build, browser check on the canvas and test panel, AGENTS/README, ledger, dashboard.
