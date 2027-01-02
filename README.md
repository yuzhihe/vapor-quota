# Vapor Quota

See how much quota you have left and when it resets, right in the OpenCode session header.

<img src="docs/header.png" alt="OpenCode session header showing remaining five-hour and weekly quota and reset times" width="444">

Click the indicator to open **Limits**. It shows the last reading while it checks
for a new one. If you use several accounts, the header follows the active login.
The other accounts stay in the panel.

**Usage** answers a different question: where did the tokens go? Pick a provider,
session or date range, then switch between token counts and estimated API cost.
Drag the chart sideways to inspect earlier intervals. **Past 24h** keeps a rolling
window with local clock-hour boundaries. Hover over a bar for its exact range.
**Model** combines recognized aliases for the same release. Choose **Provider**
to compare routes. Costs are estimated separately for each route and can differ
from your bill, especially on a subscription.

<p>
  <img src="docs/limits.png" width="47%" align="top" alt="Limits showing two OpenAI accounts and a Vercel AI Gateway balance">
  <img src="docs/usage.png" width="47%" align="top" alt="Usage over seven days with daily token totals and estimated API costs by model">
</p>

## Install

Use OpenCode 2 with Node.js 24 or 26. The desktop panel requires a build that
supports the 1.21 GUI plugin contract. If you already have OpenCode Quota,
remove its plugin entry first. Both plugins use the same settings file and commands.

From your OpenCode config directory (usually `~/.config/opencode`), run:

```sh
npm install --prefix ./vapor --no-save --ignore-scripts --prefer-online https://github.com/yuzhihe/vapor-quota/releases/latest/download/vapor-quota.tgz
```

Add the following path to `plugins` in `opencode.json` or `opencode.jsonc`.
Keep any other plugins in the list.

```json
{
  "plugins": ["./vapor/node_modules/vapor-quota"]
}
```

Approve **Vapor Quota** if OpenCode prompts you. The desktop plugin requests
`server-write` to refresh readings and save settings. Open a session and look
for the dial in the upper right. It changes to the provider icon when a reading
is available.

### Updates

This installation uses a local path. OpenCode skips local paths when checking
for package updates. To get the [latest release](https://github.com/yuzhihe/vapor-quota/releases/latest),
run the same install command from the same directory, then reload the plugin.
Check the version in the panel title. You don't need to edit `plugins` again.

To go back to a previous release, use the URL of `vapor-quota.tgz` from that
release in the install command. To uninstall, remove the entry from `plugins`.
Your settings stay on disk.

## Terminal

| Command | Opens |
| --- | --- |
| `/quota` | Account limits and reset times |
| `/quota_usage 30d` | Usage over the last 30 days |
| `/quota_settings` | Plugin settings |
| `/quota_status` | Diagnostics |

## Network and privacy

OpenAI and Claude readings can come from normal model responses. By default, opening
**Limits** from the desktop header runs **Refresh** once, which can contact
all enabled providers, including custom endpoints. To see cached readings
without requesting that refresh, disable **Refresh on open** or open
**Vapor Quota** from the command palette. **Refresh** remains available in both modes.
Other providers may run scheduled checks.

Usage is calculated from local OpenCode history. The plugin can download prices
from models.dev. Select **Bundled** to use the price list included in the release.
JSON export and telemetry are off by default.

[Settings and custom providers](docs/settings.md) | [Building from source](docs/development.md)

## License

[MIT](LICENSE). See [Notices](NOTICE.md) for credits and third-party licenses.
