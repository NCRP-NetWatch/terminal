The In-Character System for the NCRP faction NetWatch.
Maintained by: Caden Lewis (@mneme)

![NetWatch logo](assets/netwatch-logo.png)

## How access works

Access is decided entirely by the Supabase database, not by this repository.

- The browser calls `my_access()` once after sign-in and receives the agent's rank, flags, and a list
  of **capabilities** (for example `node.watchtower` or `budget.manage`). `nodes/access.js` is the only
  client code that reads it; every node just asks `can("…")`.
- Row-level security and every RPC check the same capabilities with `has_access('…')`, so hiding a
  button in the client is never the security boundary.
- The rank catalog, flag definitions, and the capability matrix live in the database's private schema.
  Change who-can-do-what there, not here.
- Ranks are changed from **NODE-0X-COMMAND → Personnel**, only below the editor's own rank.
  Flags are shown on the roster but edited by hand in the database. Every rank and flag change is
  recorded in `access_log` automatically.

Database migrations are applied to the Supabase project and kept in its migration history rather than
in this public repository (`supabase/migrations/` is ignored). Use `supabase db pull` to get a local copy.
