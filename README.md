# WikiVectors for AnythingLLM

Official zero-dependency **Custom Agent Skill** and **MCP** integration connecting [AnythingLLM](https://anythingllm.com/) to [WikiVectors](https://wikivectors.com) — current English Wikipedia (updated within the hour) with exact revision permalinks and CC BY-SA 4.0 attribution.

## Option 1: MCP server (recommended — all 11 tools)

Add WikiVectors to your AnythingLLM `plugins/anythingllm_mcp_servers.json` file (Docker: `<STORAGE_DIR>/plugins/anythingllm_mcp_servers.json`; Desktop: `storage/plugins/anythingllm_mcp_servers.json`).

**Streamable HTTP** (no local Node/npx required — note `"type": "streamable"` is required so AnythingLLM uses Streamable HTTP instead of SSE):

```json
{
  "mcpServers": {
    "wikivectors": {
      "type": "streamable",
      "url": "https://wikivectors.com/mcp",
      "headers": {
        "Authorization": "Bearer wv_live_YOUR_KEY"
      }
    }
  }
}
```

**Local stdio** (via `npx`):

```json
{
  "mcpServers": {
    "wikivectors": {
      "command": "npx",
      "args": ["-y", "wikivectors"],
      "env": {
        "WIKIVECTORS_API_KEY": "wv_live_YOUR_KEY"
      }
    }
  }
}
```

Get a free API key (1,000 searches/month, no credit card) at https://wikivectors.com.

## Option 2: Official Custom Agent Skill (zero dependencies)

Download the prepackaged zip from https://wikivectors.com/files/wikivectors-anythingllm.zip (or copy `wikivectors-wikipedia/` from this repo) into your AnythingLLM `plugins/agent-skills/` directory:

- **Docker**: `<STORAGE_DIR>/plugins/agent-skills/wikivectors-wikipedia/`
- **Desktop (macOS)**: `~/Library/Application Support/anythingllm-desktop/storage/plugins/agent-skills/wikivectors-wikipedia/`
- **Desktop (Windows)**: `%APPDATA%\anythingllm-desktop\storage\plugins\agent-skills\wikivectors-wikipedia\`
- **Desktop (Linux)**: `~/.config/anythingllm-desktop/storage/plugins/agent-skills/wikivectors-wikipedia/`

Then open **Workspace Settings > Agent Configuration > Configure Agent Skills**, enable **WikiVectors Wikipedia**, paste your API key into `WIKIVECTORS_API_KEY` (masked password field; or set the `WIKIVECTORS_API_KEY` environment variable), and click **Save**.

### Six supported actions

| Action | Endpoint | What it does |
| --- | --- | --- |
| `search` (default) | `POST /v1/search` | Hybrid search over current English Wikipedia paragraphs with revision permalinks |
| `answer` | `POST /v1/answer` | Short factual answer citing its paragraphs, or `answered: false` instead of guessing |
| `checks` | `POST /v1/answer` | Batch fact-check 1 to 10 typed claims (`yes_no`, `choice`, `number`, `text`) in one call |
| `page` | `POST /v1/pages` | Read a page summary, full sectioned text (`full: true`), or historical revision (`as_of`) |
| `facts` | `GET /v1/pages/{title}/facts` | Structured infobox facts (birth date, founders, population, etc.) |
| `tables` | `GET /v1/pages/{title}/tables` | Structured data tables (columns and rows) from a Wikipedia page |

## Running tests

Requires Node.js 18+ with zero external packages:

```bash
node --test tests/handler.test.js
```

## Links

- Documentation: https://wikivectors.com/docs/frameworks#anythingllm
- MCP documentation: https://wikivectors.com/docs/mcp
- Get a free API key: https://wikivectors.com

## License

MIT
