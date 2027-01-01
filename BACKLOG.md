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

## B002 — Resize the entire quota panel

**Proposed · Desktop · 2027-01-01**

Wide and Narrow should change the visible outer width, including the background,
border and shadow. Today the `tall` dialog keeps its 480-point frame while
Narrow centers a smaller layout inside it.

- Reuse the saved width preference. Start with 480 and 360 points for the
  outer widths, constrained by available window space. Keep the right edge
  fixed when switching widths from the header.
- Verify the actual outer bounds in both modes, including after reopening.
  Check Limits, Usage and Settings for clipping, extra margins and scroll access.
- Plan alongside B003. The host dialog presets have no 360-point option.

## B003 — Open the panel below the session header indicator

**Proposed · Desktop · 2027-01-01**

Open directly below the quota indicator with their **right edges aligned**,
a small gap and no dimming of the rest of the window. Use a short, subtle
opening and closing transition and respect reduced motion.

- Prototype an anchored `AddPopover` with `side: "bottom"`, `align: "end"`
  and the host's default transition. Check actual positioning, background
  and motion in the installed desktop app before committing to the design.
- Keep the panel inside the viewport when resizing or zooming. Verify
  dismissal by outside click and Escape, focus return, and a second click
  on the indicator. Ensure provider filters and settings menus do not close
  the parent panel: opening a second plugin popover can replace the first.
- Preserve the existing refresh behavior and honor B001 if implemented.
  Switching views or resizing must not trigger another refresh.
- Scope: the header entry point. Keep a usable fallback for commands and
  other entry points when the indicator is hidden or unavailable.
