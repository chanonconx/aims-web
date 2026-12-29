# AIMS Web

Piping inspection data management with a chatbot. This project was developed with an AI coding assistant (Claude Code); this file holds the rules it works by.

## Commands
- `npm start` runs the server (needs `npm run build` once). `npm run dev:server` + `npm run dev:web` for development.
- `npm test` and `npm run typecheck` must both pass before a change is finished.
- `TEST_DATABASE_URL` runs the tests on a real PostgreSQL (use an empty database per test file). Default is in-memory PGlite.

## Architecture
- One Node process serves the API and the built React app. Node runs the TypeScript directly, so use only erasable syntax (no enums, no parameter properties) and `.ts` import extensions.
- `server/domain/calc.ts` is pure: no database, no framework. All engineering formulas live there.
- `server/domain/entities.ts` defines each table once; validation, CRUD, import and audit all use it.
- `server/services/inspection.ts` is the only code that reads or writes inspection data. Web routes, importer and chatbot all go through it.
- Database changes are new numbered files in `server/db/migrations`. Never edit an applied one. SQL must work on both PostgreSQL and PGlite.

## Rules
- Never store calculated values (outside diameter, design, structural and required thickness, rates, remaining life). Derive them on read.
- Never guess engineering values silently. Return `null` plus a note, or a safe-side value plus a note.
- Every write records an audit entry in the same transaction.
- The import preview runs the real import and rolls back. Do not write separate preview logic.
- The chatbot has no tool that saves data. Only the user's confirmation does.
- Chatbot facts come from tools in the current turn; when nothing is found it says so.
- Throw `AppError` for messages the user should see. Other errors are logged and hidden.
- The exam PDFs and workbook belong to the company: keep them in `exam-files/` (git-ignored).

## Reference checks
- 6" line, 1015 psi, 20000 psi stress, E = 1: design and required thickness 4.186 mm.
- 3" line: required 2.211 mm. 2" line: required 1.8 mm (structural governs).
- Remaining life must match the six rows of `Piping Thickness Calculation.pdf` (`test/calc.test.ts`).

## Interface language

- Every text in `web/src` goes through `tr('English text')`; the Thai text lives in `web/src/i18n.ts` under the English key.
- The server always answers in English. New server messages need a Thai entry, or a pattern in `SERVER_PATTERNS`. `test/i18n.test.ts` fails when one is missing.
