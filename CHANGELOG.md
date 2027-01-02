# Vapor Quota changelog

## Unreleased

## 0.2.12

- Hourly charts now use local clock hours and spaced, whole-hour labels. Past 24h keeps both partial hours and shows their actual ranges on hover.
- Usage combines recognized model aliases across providers in Model and Token type. Provider retains separate totals and pricing stays per route.
- Balance cards align the meter and values with the quota grid. Share and Amount label the balance ratio and currency, with total spending shown separately.
- The header panel slides and fades in and out, respecting reduced motion.
- The desktop header now opens a panel directly below the indicator, aligned to its right edge. Wide and Narrow resize the entire floating panel. Commands retain the dialog fallback.
- Turn off **Refresh on open** to view cached readings from the header. It defaults to on. Manual refresh and passive updates are unchanged.
- Usage now keeps model names inside expandable Provider and Token type rows, including groups with just one model.
- Renamed two OpenAI settings on desktop and in the terminal: **Use Codex CLI credentials** and **Show available resets**. The second option only displays remaining resets and their expiry dates. It never uses a reset. Existing preferences are unchanged.
