# Soul Hospitality database export

The database structure (schema) of the Soul Hospitality platform, prepared for the design of the finance system. It covers structure only: no customer, guest, staff or financial data, and no passwords or keys.

Start with `DATABASE_GUIDE.md`.

| File | What it is |
|---|---|
| `DATABASE_GUIDE.md` | How the database is organised, how records are identified and linked, and how money flows into the ledger |
| `DATA_DICTIONARY.md` | Every table and column: type, required or not, default, keys and links, allowed values, indexes, triggers |
| `RESTRUCTURE_PROPOSAL.md` | Recommended changes for the finance build and the status of each (built, on hold, not started) |
| `diagrams/00-overview.png` (`.svg` in the repository) | The 11 areas and how many links run between them |
| `diagrams/01-finance-spine.png` | From a stay to ledger lines: units, reservations, payments, expenses, owners, payroll, ledger |
| `diagrams/02-…12-*.png` | One diagram per area (ledger, finance operations, reservations, units, channels, guests, owners, inbox, HR, KPIs, system) |
| `diagrams/*.svg` | The same diagrams as zoomable vector files (open in a browser) |
| `diagrams/source/*.mmd` | Mermaid source for each diagram |
| `schema.dbml` | Whole schema in DBML. Paste it into dbdiagram.io to explore it interactively |
| `schema.json` | Machine-readable dump of the schema |

Reading the diagrams:

- Solid lines are links the database enforces (foreign keys).
- Dashed lines are links that exist in meaning but are not enforced.
- Each table shows its key and link columns plus a count of the other columns. The dictionary has every column.
- Links that only record "who created / approved this" (to `staff_users`) are left out of the drawings to keep them readable; the dictionary lists them.

Source: the 194 migrations in `Server/supabase/migrations` (including 193 and 194, which enforce the finance links and add descriptions), applied in order to an empty PostgreSQL 17 database on 14 December 2026.
