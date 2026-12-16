# n8n-nodes-onepost

Community node for [OnePost](https://1post.kr), a service that publishes one post to several social networks at once.

> Drafts created through the API are **not published automatically**. A person reviews and approves each draft in OnePost. The API has no publish or approve endpoint.

## Installation

In n8n, go to **Settings → Community Nodes → Install** and enter `n8n-nodes-onepost`.

## Credentials

1. Sign in to OnePost and create an API key at <https://1post.kr/mcp/keys>.
2. If you want to use the **OnePost Trigger** or the Webhook operations, enable **Manage webhooks (webhooks:write)** on the key.
3. In n8n, create an **OnePost API** credential and paste the key. The key is sent as `Authorization: Bearer <key>`.

## Nodes

### OnePost

| Resource | Operations |
| --- | --- |
| Account | Get (key owner, scopes, plan), Get Usage |
| Brand | Get Many, Get Channels (connection status and default channels) |
| Media | Upload From URL, Upload From Binary, Get Many |
| Draft | Create, Get, Get Many, Update (before approval), Request Approval (returns the approval URL) |
| Publishing Job | Get (per-channel results), Get Many |
| Webhook | Create, Get, Get Many, Delete, Send Test |

### OnePost Trigger

Starts a workflow when OnePost sends an event. When the workflow is activated, the node registers its HTTPS webhook URL with `POST /api/v1/webhooks`, and removes it when the workflow is deactivated.

Events: `draft.created`, `draft.approved`, `post.channel_published`, `post.channel_failed`, `post.published`, `post.failed`, `channel.disconnected`, or all events.

By default the node checks the `OnePost-Signature` header (`t=<seconds>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>`) with the signing secret returned when the webhook was created, and rejects requests older than 5 minutes. The n8n webhook URL must use HTTPS, because OnePost only delivers to HTTPS endpoints.

## Example: create a draft from a Google Sheet row

1. Google Sheets Trigger → OnePost (Media → Upload From URL, with the image URL)
2. OnePost (Draft → Create, Media Type = Images, Media Upload IDs = the IDs from step 1)
3. Send the `approvalUrl` from the draft to the approver by email or Slack.

## Development

```bash
pnpm install
pnpm run build
pnpm run lint
pnpm test
```

## Links

- API documentation: <https://1post.kr/en/developers>
- OpenAPI: <https://1post.kr/api/v1/openapi.json>
- Privacy policy: <https://1post.kr/en/privacy>
- Terms: <https://1post.kr/en/terms>
- Support: ether@1post.kr

## License

MIT
