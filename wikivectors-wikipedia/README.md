# WikiVectors Wikipedia — AnythingLLM Custom Agent Skill

Official zero-dependency Custom Agent Skill for [AnythingLLM](https://anythingllm.com/) backed by [WikiVectors](https://wikivectors.com) (current English Wikipedia, updated within the hour, with exact revision permalinks and CC BY-SA 4.0 attribution).

## Install

1. Copy the `wikivectors-wikipedia` folder into your AnythingLLM agent-skills directory:
   - **Docker**: `<STORAGE_DIR>/plugins/agent-skills/wikivectors-wikipedia/`
   - **Desktop (macOS)**: `~/Library/Application Support/anythingllm-desktop/storage/plugins/agent-skills/wikivectors-wikipedia/`
   - **Desktop (Windows)**: `%APPDATA%\anythingllm-desktop\storage\plugins\agent-skills\wikivectors-wikipedia\`
   - **Desktop (Linux)**: `~/.config/anythingllm-desktop/storage/plugins/agent-skills/wikivectors-wikipedia/`
2. Open AnythingLLM -> **Workspace Settings** -> **Agent Configuration** -> **Configure Agent Skills**.
3. Turn on **WikiVectors Wikipedia**, paste your API key into `WIKIVECTORS_API_KEY` (get a free key with 1,000 searches/month at https://wikivectors.com), and click **Save**.
4. In chat, use `@agent` (for example: `@agent search Wikipedia for Ada Lovelace` or `@agent fact-check whether Mount Fuji is over 3,700 meters tall`).

## Supported actions

- `search` (default): hybrid search over current English Wikipedia paragraphs with revision permalinks.
- `answer`: short cited factual answer, or `answered: false` instead of guessing.
- `checks`: batch fact-check 1 to 10 typed claims (`yes_no`, `choice`, `number`, `text`) in one call.
- `page`: read a page summary, full sectioned text (`full: true`), or historical revision (`as_of`).
- `facts`: structured infobox facts (birth date, founders, population, etc.).
- `tables`: structured data tables (columns and rows) from a Wikipedia page.

## Documentation

- Full guide (including AnythingLLM MCP setup): https://wikivectors.com/docs/frameworks#anythingllm
- Source repository: https://github.com/wikivectors/wikivectors-anythingllm
