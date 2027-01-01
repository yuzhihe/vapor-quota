# Settings

Open the gear in **Limits**, or select **Vapor Quota** in OpenCode settings.
Both views edit the same file. The panel width is a desktop preference.

| Where | What you can change |
| --- | --- |
| Providers | Enable or disable a provider, review its accounts and configure provider-specific options. |
| Quota resets | Show reset notifications, set their duration and control whether to wait before retrying. |
| Usage & data | Change panel width, chart style and API pricing. Expand **Advanced** for header visibility, export, telemetry and diagnostics. |

## Settings file

The default path is `~/.config/opencode/opencode-quota/settings.jsonc`. The directory
name is kept for compatibility. If you use a custom config directory, check
**Advanced** for the path in use.

For example, to keep reset notifications on screen for five seconds and use
the bundled price list:

```jsonc
{
  "version": 6,
  "toast": { "show": true, "seconds": 5 },
  "providers": { "pricing": { "source": "bundled" } }
}
```

Merge the keys you need into your existing file. Unset keys use the defaults
in [the settings schema](../src/settings/display.ts). The `quota_status` tool
with `view: "settings"` shows the values in use and where they came from.

## Custom providers

An OpenCode connection and a quota endpoint serve different purposes.
Adding a model gateway to OpenCode does not tell Vapor Quota where to find
its remaining balance. If your gateway exposes a compatible `quota-v1`
endpoint, add a definition under `providers.custom`:

```jsonc
{
  "version": 6,
  "providers": {
    "custom": [
      {
        "id": "my-gateway-quota",
        "providerId": "my-gateway",
        "enabled": false,
        "mode": "remote-api",
        "url": "https://gateway.example/v1/quota",
        "format": "quota-v1",
        "apiKeyEnv": "MY_GATEWAY_API_KEY"
      }
    ]
  }
}
```

Replace `my-gateway` with the provider ID in OpenCode. Check the destination
before enabling the definition in **Providers**. Set the key in the environment
of the OpenCode server. Keep the key itself out of this file.

Opening the session header can send a request to an enabled endpoint.
Only enable endpoints you trust. For other response shapes, see the
[provider definitions](../src/lib/quota-providers.ts).

Desktop **Limits** uses the configured `providerId` for the icon and `label`
for the heading. Use English labels such as `Balance` and `Total spent`.
For a `json-v1` balance in a currency such as USD, you can add a comparison:

```json
{
  "type": "value",
  "valueType": "balance",
  "value": { "path": ["balance"] },
  "totalSpent": { "path": ["total_used"] }
}
```

Use `totalSpent` only when the same response item reports cumulative spending
in the same currency and for the same account. The bar shows **balance ÷
(balance + total spent)**. It does not estimate a monthly budget or trigger
quota alerts. Missing spending, negative amounts or a zero total leave the
balance visible without a bar. Map spending separately to show its dollar value.

## Missing readings

If the header shows only the Vapor Quota icon, open **Limits**. Check that
the account you expect is signed in and the provider is enabled. A new
account can appear before its first reading arrives. A reading from another
account will never fill that gap.

**Refresh** checks quota. **Refresh prices** updates the rates used by
the cost chart. Changing a price does not change the provider's balance.
