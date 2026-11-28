# Kunavo for Claude Code

A Claude Code plugin for [Kunavo](https://kunavo.com), an AI API gateway: text,
image, video and music models from several providers behind one API key and
one prepaid balance.

It adds two things:

- **The Kunavo MCP server** ([`kunavo-mcp`](https://www.npmjs.com/package/kunavo-mcp)),
  with tools to list the models and their live prices, ask another text model,
  generate and edit images, start video and music jobs and follow them, read
  what your API key can still spend, and read what it has spent.
- **A skill**, `kunavo`, that tells Claude how to use them: read the catalog
  before naming a model, state a video's listed price before making it, submit
  a job once and poll it, know what a failure means before trying again, stop
  when the balance is too low.

## Install

In Claude Code:

```
/plugin marketplace add cooldk/kunavo-claude-plugin
/plugin install kunavo@kunavo
```

When the plugin is enabled, Claude Code asks for your Kunavo API key (create
one at <https://kunavo.com/app/keys>; it starts with `sk-kn-`). The plugin
declares it a sensitive setting, which is how Claude Code is told to keep it
out of its settings file, and hands it to the MCP server, which sends it to
the Kunavo API and nowhere else.

The MCP server is started with `npx`, so Node.js 20.3 or newer has to be
installed.

## Use

Ask in plain words:

- "Which Kunavo model is cheapest for summarising long documents?"
- "Generate a hero image for this landing page with Kunavo and save it to `public/`."
- "Make a 6-second clip from `shot.png`. Tell me the price first."
- "How much did this API key spend last week, by model?"

Or start the skill yourself with `/kunavo:kunavo`.

Everything except listing models, reading the balance, reading a task and
reading usage is charged to your Kunavo balance. The skill has Claude state a model's listed price
before it makes a video, and read what was charged from your key's usage
afterwards: the listed price is not a promise of the charge.

A local image you use as a source is uploaded to Kunavo, which stores it under
a public address with a random name for the model to fetch.

## The skill on its own

The skill does not need the plugin. Copy `skills/kunavo` into
`~/.claude/skills/` (or a project's `.claude/skills/`), set `KUNAVO_API_KEY` in
your environment, and it works with curl: every call is written out in
[`skills/kunavo/references/api.md`](skills/kunavo/references/api.md). The same
folder is an [Agent Skill](https://agentskills.io) for other agents that read
`SKILL.md`.

## Models and prices

<!-- catalog:start (generated from Kunavo's model catalog; do not edit) -->

Listed prices in US dollars on 2026-11-27, from Kunavo's own catalog: 47 models. Models are switched on and off and prices change, so the live list, `GET /v1/models`, is the one to act on.

**Text** (`chat`)

| Model | `model` id | Input, per 1M tokens | Output, per 1M tokens | Context window |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5 | `claude-sonnet-5` | $1.40 | $7.00 | 1,000,000 |
| Claude Fable 5.2 | `claude-fable-5-2` | $5.60 | $28.00 | 1,000,000 |
| Claude Fable 5.1 | `claude-fable-5-1` | $7.00 | $35.00 | 1,000,000 |
| Claude Fable 5 | `claude-fable-5` | $7.00 | $35.00 | 1,000,000 |
| Claude Opus 5.5 | `claude-opus-5-5` | $2.80 | $14.00 | 1,000,000 |
| Claude Opus 5 | `claude-opus-5` | $3.50 | $17.50 | 1,000,000 |
| Claude Opus 4.8 | `claude-opus-4-8` | $3.50 | $17.50 | 1,000,000 |
| Claude Opus 4.7 | `claude-opus-4-7` | $3.50 | $17.50 | 1,000,000 |
| Claude Opus 4.6 | `claude-opus-4-6` | $3.50 | $17.50 | 1,000,000 |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $1.40 | $7.00 | 1,000,000 |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | $2.10 | $10.50 | 1,000,000 |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $0.07 | $0.35 | 1,000,000 |
| Claude Haiku 4.5 | `claude-haiku-4-5` | $0.70 | $3.50 | 200,000 |
| GPT-6.2 Astra | `gpt-6-2-astra` | $3.20 | $16.00 | 1,050,000 |
| GPT-6.2 Sol | `gpt-6-2-sol` | $0.80 | $4.00 | 1,050,000 |
| GPT-6.1 Sol | `gpt-6-1-sol` | $0.80 | $4.00 | 1,050,000 |
| GPT-6.1 Terra | `gpt-6-1-terra` | $0.40 | $2.00 | 1,050,000 |
| GPT-6 Astra | `gpt-6-astra` | $4.00 | $20.00 | 1,050,000 |
| GPT-6 Sol | `gpt-6-sol` | $0.80 | $4.00 | 1,050,000 |
| GPT-6 Luna | `gpt-6-luna` | $0.04 | $0.20 | 1,050,000 |
| GPT-5.6 Sol | `gpt-5-6-sol` | $2.00 | $12.00 | 1,050,000 |
| GPT-5.6 Terra | `gpt-5-6-terra` | $0.70 | $4.20 | 1,050,000 |
| GPT-5.5 | `gpt-5-5` | $2.00 | $12.00 | 1,050,000 |

On `claude-haiku-5-5`, a request with more than 100,000 input tokens is billed whole at 5x the input price and 5x the output price. On `gpt-6-2-astra`, `gpt-6-2-sol`, `gpt-6-1-sol`, `gpt-6-1-terra`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5-6-sol`, `gpt-5-6-terra`, `gpt-5-5`, a request with more than 272,000 input tokens is billed whole at 2x the input price and 1.5x the output price.

**Image generation** (`image`)

| Model | `model` id | Listed price |
| --- | --- | --- |
| Nano Banana | `nano-banana` | $0.0273 per image |
| Nano Banana 2 | `nano-banana-2` | $0.0469 at 1K (default), $0.0707 at 2K, $0.1057 at 4K per image |
| Nano Banana 2.1 | `nano-banana-2-1` | $0.079 per image |
| Nano Banana 2 Lite | `nano-banana-2-lite` | $0.0255 per image |
| Nano Banana Pro | `nano-banana-pro` | $0.067 at 2K (default), $0.12 at 4K per image |
| GPT-Image-2 | `gpt-image-2` | $0.0633 at 1K, 2K, 4K per image |
| Ideogram v3 | `ideogram-v3` | $0.02625 at TURBO, $0.0525 at BALANCED (default), $0.075 at QUALITY per image |
| Grok Imagine Image 2.0 | `grok-imagine-image-2` | $0.028 per image |

**Image editing** (`image_edit`)

| Model | `model` id | Listed price |
| --- | --- | --- |
| Nano Banana Edit | `nano-banana-edit` | $0.0273 per image |
| GPT-Image-2 Edit | `gpt-image-2-edit` | $0.0633 at 1K, 2K, 4K per image |
| Ideogram v3 Edit | `ideogram-v3-edit` | $0.02625 at TURBO, $0.0525 at BALANCED (default), $0.075 at QUALITY per image |

**Video** (`video`)

| Model | `model` id | Listed price |
| --- | --- | --- |
| Veo 3.1 Fast | `veo-3` | $0.36 at 720p (default), $0.42 at 1080p, $1.08 at 4k per video |
| Veo 3.1 Quality | `veo-3-quality` | $1.60 at 720p (default), $1.60 at 1080p, $2.40 at 4k per video |
| Veo 3.1 Lite | `veo-3-lite` | $0.18 at 720p (default), $0.224 at 1080p per video |
| Seedance 2 | `seedance-2` | $0.114 at 480p, $0.246 at 720p (default), $0.612 at 1080p per second |
| Seedance 2 Fast | `seedance-2-fast` | $0.093 at 480p, $0.198 at 720p (default) per second |
| Seedance 2.5 | `seedance-2-5` | $0.1764 at 480p, $0.3784 at 720p (default), $0.7392 at 1080p per second |
| Seedance 2.0 Mini | `seedance-2-mini` | $0.0245 at 480p, $0.0526 at 720p (default) per second |
| Wan 2.7 | `wan-2-7` | $0.096 at 720p (default), $0.144 at 1080p per second |
| Gemini Omni 1.2 Flash | `gemini-omni-flash-1-2` | $0.0624 per second |
| MiniMax H3 | `minimax-h3` | $0.05 at 768P (default), $0.08 at 2K per second |
| Grok Imagine Video 1.5 | `grok-imagine-video-1-5` | $0.024 at 480p, $0.042 at 720p (default), $0.075 at 1080p per second |

**Music** (`audio_music`)

| Model | `model` id | Listed price |
| --- | --- | --- |
| Suno V5 | `suno-v5` | $0.09 per song |
| Suno V5.5 | `suno-v5-5` | $0.09 per song |

A media price is the listed price of one request at each resolution or render-speed tier; "default" marks the tier of a request that names none. What a request was charged is what the usage endpoint reports.

No model is on sale today for: text to speech, speech to text, embeddings. The API has those endpoints; nothing is behind them.

<!-- catalog:end -->

## What is in this repository

| | |
| --- | --- |
| `.claude-plugin/plugin.json` | The plugin: its name, version, and the API key it asks for |
| `.claude-plugin/marketplace.json` | Lets this repository be added as a plugin marketplace |
| `.mcp.json` | Starts the Kunavo MCP server with your key |
| `skills/kunavo/SKILL.md` | The skill |
| `skills/kunavo/references/api.md` | The Kunavo API with curl |
| `test/` | Checks the manifests and runs every curl example against a stand-in for the API |

## Development

```bash
npm install
npm test
claude plugin validate . --strict
```

## License

MIT
