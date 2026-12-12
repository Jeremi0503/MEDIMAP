# MedicineMap contributor instructions

MedicineMap helps customers find approved medicine products at verified participating pharmacies. Work in the phase the user requests and stop when that phase is complete.

## Phase workflow

1. Read this file, the [README](README.md), the [progress log](docs/PROGRESS.md), the [decision log](docs/DECISIONS.md), and the planning documents relevant to the phase. Read `MedicineMap_Project_Proposal.pdf` if it becomes available, and surface discrepancies against the current brief.
2. Inspect the existing implementation and identify dependencies and conflicts. Briefly describe the intended change before editing.
3. Implement only the requested scope. Preserve existing behavior, add validation and appropriate tests, and update affected documentation.
4. Run applicable tests, linting, type checks, and builds. Report actual results and commands that could not run. Summarize changed files, give manual verification steps, and record remaining issues and progress in [PROGRESS.md](docs/PROGRESS.md). Wait for the next phase instruction.

## Implementation rules

- Use the stack and module boundaries in [ARCHITECTURE.md](docs/ARCHITECTURE.md). Keep TypeScript strict and type Python interfaces. Reuse existing code and keep configuration centralized.
- Enforce authentication, permissions, pharmacy scope, approval, verification, and public visibility on the backend. Treat the staff portal and admin dashboard as separate permissions even if served by the same frontend.
- Use explicit public response models. Keep internal stock quantities, internal identifiers, notes, and staff information outside public responses, errors, logs, caches, and fixtures exposed to customers. Use public identifiers where the public contract requires identifiers.
- Keep secrets out of version control. Minimize personal data. Store timestamps in UTC and display operational dates in `Asia/Manila` with a timezone label.
- Derive public availability from report freshness at read time. At the expiry boundary, a report becomes Unconfirmed. Keep the requirements, schema, API contract, and tests consistent when changing this rule.
- Use fictional, clearly labeled demo branches and isolate demo data from production. Apply the same approval and verification gates to demo visibility.
- Keep diagnosis, dosage recommendations, substitutions, prescriptions, payments, reservations, and delivery outside MVP scope.
- Build responsive, keyboard-accessible interfaces. Keep a usable list alongside the map and use text labels for availability states.
