# Vapor Quota backlog

Ideas awaiting a decision to start. No release is scheduled for these items.
After implementation and verification, remove the item and record the change
under [Unreleased](CHANGELOG.md#unreleased).

## B001 — Refresh on open

**Proposed · Desktop · 2027-01-01**

Let users open Limits from the session header to check the last reading
without sending a new quota request.

- Add a **Refresh on open** switch. Default to **on** for new and existing
  installations. Remember the choice across sessions.
- **On:** refresh once when the header opens the panel. Reuse an in-flight
  request. Repainting or closing the panel must not start another request.
- **Off:** show the last reading or the existing empty state. Opening or
  reopening the panel must send no quota request, even with no cached data.
- Keep **Refresh** available in both modes. Changing the switch itself must
  not trigger a request.
- Keep other entry points, passive updates from normal model traffic and
  provider-specific refresh policies unchanged.

Verify both modes with simulated requests, including reopen, an in-flight
refresh, empty readings and a saved preference after restart.
