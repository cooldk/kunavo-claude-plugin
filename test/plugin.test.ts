import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { KEYS, startStandIn, type StandIn } from "./stand-in.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const json = (file: string) => JSON.parse(read(file));

const plugin = json(".claude-plugin/plugin.json");
const marketplace = json(".claude-plugin/marketplace.json");
const mcp = json(".mcp.json");
const skill = read("skills/kunavo/SKILL.md");
const reference = read("skills/kunavo/references/api.md");

/** A text as it reads, whatever column its lines were wrapped at. */
const flat = (text: string) => text.replace(/\s+/g, " ");

/** The YAML between the two --- lines, read as "key: value" with folded blocks. */
function frontmatter(text: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) throw new Error("no frontmatter");
  const out: Record<string, string> = {};
  let key: string | null = null;
  for (const line of m[1]!.split("\n")) {
    const top = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (top) {
      key = top[1]!;
      out[key] = top[2] === ">-" || top[2] === ">" || top[2] === "|" ? "" : top[2]!.replace(/^"(.*)"$/, "$1");
    } else if (key && /^\s+\S/.test(line)) {
      out[key] = `${out[key]} ${line.trim()}`.trim();
    }
  }
  return out;
}

describe("the plugin manifest", () => {
  it("has a name Claude Code accepts", () => {
    expect(plugin.name).toBe("kunavo");
    expect(plugin.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    // Names Claude Code reserves for its own plugins.
    expect(plugin.name).not.toMatch(/^(claude-|anthropic-|anthropics-|cc-plugin-)/);
  });

  it("says who made it and where it lives", () => {
    expect(plugin.author.name).toBe("Kunavo");
    expect(new URL(plugin.homepage).hostname).toBe("kunavo.com");
    expect(plugin.repository).toMatch(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/);
    expect(plugin.license).toBe("MIT");
    expect(plugin.description.length).toBeGreaterThan(60);
    expect(read("LICENSE")).toContain("MIT License");
  });

  it("asks for the API key as a secret, and requires it", () => {
    const key = plugin.userConfig.kunavo_api_key;
    expect(key).toMatchObject({ type: "string", sensitive: true, required: true });
    expect(key.title).toBeTruthy();
    expect(key.description).toContain("https://kunavo.com/app/keys");
  });

  it("carries one version in every place that states it", () => {
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(json("package.json").version).toBe(plugin.version);
    // The skill states its version under `metadata:`, once.
    const stated = [...skill.matchAll(/^\s+version: "([^"]+)"$/gm)].map((m) => m[1]);
    expect(stated).toEqual([plugin.version]);
  });
});

describe("the marketplace manifest", () => {
  it("lists this plugin at the repository root", () => {
    expect(marketplace.name).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    expect(marketplace.owner.name).toBe("Kunavo");
    expect(marketplace.plugins).toHaveLength(1);
    expect(marketplace.plugins[0]).toMatchObject({ name: plugin.name, source: "." });
  });

  it("is installed with the two commands the README gives", () => {
    const readme = read("README.md");
    const repo = String(plugin.repository).replace("https://github.com/", "");
    expect(readme).toContain(`/plugin marketplace add ${repo}`);
    expect(readme).toContain(`/plugin install ${plugin.name}@${marketplace.name}`);
  });
});

describe("the MCP server the plugin starts", () => {
  it("is the Kunavo server from npm, given the key the user entered", () => {
    expect(Object.keys(mcp.mcpServers)).toEqual(["kunavo"]);
    const server = mcp.mcpServers.kunavo;
    expect(server.command).toBe("npx");
    expect(server.args[0]).toBe("-y");
    expect(server.args[1]).toMatch(/^kunavo-mcp@\d+\.\d+$/);
    expect(server.env).toEqual({ KUNAVO_API_KEY: "${user_config.kunavo_api_key}" });
  });

  it("refers only to settings the manifest declares", () => {
    const used = [...JSON.stringify(mcp).matchAll(/\$\{user_config\.([A-Za-z0-9_]+)\}/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) expect(Object.keys(plugin.userConfig)).toContain(name);
  });

  it("holds no key of its own", () => {
    for (const file of [".mcp.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "skills/kunavo/SKILL.md", "skills/kunavo/references/api.md", "README.md"]) {
      expect(read(file), file).not.toMatch(/sk-kn-[A-Za-z0-9_-]{8,}/);
    }
  });
});

describe("the skill", () => {
  const meta = frontmatter(skill);

  it("has the frontmatter the Agent Skills format asks for", () => {
    expect(meta.name).toBe("kunavo");
    // The name is the folder's, 1-64 characters of a-z, 0-9 and single hyphens.
    expect(meta.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(meta.name!.length).toBeLessThanOrEqual(64);
    expect(meta.description!.length).toBeGreaterThan(80);
    expect(meta.description!.length).toBeLessThanOrEqual(1024);
    expect(meta.license).toBe("MIT");
    // Only keys the format knows, so the same folder uploads elsewhere.
    const keys = [...skill.matchAll(/^([A-Za-z_-]+):/gm)].map((m) => m[1]);
    const top = keys.slice(0, keys.indexOf("metadata") + 1);
    for (const key of top) {
      expect(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]).toContain(key);
    }
  });

  it("says when to use it, in the description an agent reads first", () => {
    for (const word of ["image", "video", "prices", "spent", "MCP", "curl"]) {
      expect(meta.description, word).toContain(word);
    }
  });

  it("names the nine tools of the MCP server, and no other", () => {
    const tools = ["list_models", "chat", "generate_image", "edit_image", "generate_video", "generate_music", "get_task", "get_balance", "get_usage"];
    for (const tool of tools) expect(skill, tool).toContain(`\`${tool}\``);
    const named = new Set([...skill.matchAll(/`((?:list|get|generate|edit)_[a-z_]+)`/g)].map((m) => m[1]));
    for (const name of named) expect(tools, name).toContain(name);
  });

  it("links to a reference file that exists", () => {
    const links = [...skill.matchAll(/\]\((references\/[^)]+)\)/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(() => read(`skills/kunavo/${link}`)).not.toThrow();
  });

  it("tells the agent the things that cost money when they go wrong", () => {
    expect(skill).toContain("Read the catalog first");
    expect(skill).toContain("Do not use a model id from memory");
    expect(skill).toContain("One submit per result");
    expect(skill).toContain("Stop on 402");
    expect(skill).toContain("Usage is not the balance");
    expect(skill).toContain("`get_balance` is the balance");
    expect(flat(skill)).toContain("Check the balance before an expensive request");
    expect(skill).not.toMatch(/no balance endpoint/);
    expect(skill).toContain("Never ask the user to paste an API key");
    expect(skill).toContain("Know what a failure means before trying again");
    expect(skill).toContain("and the request to the model");
  });

  it("does not tell the agent that a failed submit is free to send again", () => {
    // A submit answered 5xx, or not at all, may have made the task.
    for (const text of [skill, reference]) {
      expect(text).not.toMatch(/4xx or 5xx,? cost nothing/);
      expect(text).not.toMatch(/5xx[^|\n]*not charged[^|\n]*\|\s*Retry/);
      expect(flat(text)).toContain("may have been received all the same");
    }
    expect(flat(skill)).toContain("Without the key, a second submit may be a second image, video or song");
    // Usage cannot tell whether a lost image submit went through, and neither text says it can.
    for (const text of [skill, reference]) {
      expect(flat(text)).not.toMatch(/(check|read)( the)? `?(get_)?usage`?( first)?[^.]*(whether|before sending)/i);
      expect(flat(text)).toMatch(/only counts an image once it is finished/);
    }
    // A lost image is found with its key, as a video or a song is.
    expect(flat(skill)).toContain(
      "For an image as for a video or a song, send it again with the same arguments and the **same** `idempotency_key`"
    );
    expect(flat(reference)).toContain("Send it again with the **same** `Idempotency-Key`, an image's as a video's or a song's");
    for (const text of [skill, reference]) {
      expect(flat(text)).not.toMatch(/image tools take no|image examples below send no|ask the user first/);
    }
  });

  it("calls a listed price a listed price, and sends the agent to usage for the charge", () => {
    expect(skill).toContain("Say the listed price before spending much");
    expect(flat(skill)).toContain("Call it the listed price, not the cost");
    expect(flat(skill)).toContain("what a request was actually charged is what `get_usage` reports");
    expect(flat(reference)).toContain("What a request was charged is what the usage endpoint reports");
    for (const text of [skill, reference, read("README.md")]) {
      expect(text).not.toMatch(/usually return/);
      expect(text).not.toMatch(/at the model's listed price\./);
    }
  });

  it("says where a local source image ends up", () => {
    for (const text of [skill, reference, read("README.md")]) {
      expect(flat(text)).toContain("under a public address with a random name");
    }
  });
});

// --------------------------------------------------------------- the recipes

type Recipe = { title: string; script: string };

/** Every ```bash block of the reference, with the heading it stands under. */
function recipes(markdown: string): Recipe[] {
  const out: Recipe[] = [];
  let title = "";
  let block: string[] | null = null;
  for (const line of markdown.split("\n")) {
    if (block) {
      if (line.startsWith("```")) {
        out.push({ title, script: block.join("\n") });
        block = null;
      } else block.push(line);
    } else if (line.startsWith("## ")) title = line.slice(3).trim();
    else if (line.trim() === "```bash") block = [];
  }
  return out;
}

describe("the curl recipes of the reference", () => {
  let api: StandIn;
  let scratch: string;
  const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(48, 1)]);
  const all = recipes(reference);

  beforeAll(async () => {
    api = await startStandIn();
    // A task is done on its first poll, so no recipe sleeps.
    api.pollsBeforeDone = 0;
    scratch = mkdtempSync(path.join(tmpdir(), "kunavo-skill-"));
    writeFileSync(path.join(scratch, "photo.png"), PNG);
  });
  afterAll(async () => {
    await api.close();
    rmSync(scratch, { recursive: true, force: true });
  });
  afterEach(() => {
    api.reset();
    api.pollsBeforeDone = 0;
  });

  /**
   * Run a recipe as written, with the placeholder model replaced by a real
   * id. Not spawnSync: the stand-in lives in this process and has to answer
   * while the recipe runs. `env` adds to the recipe's environment; `noSleep`
   * runs it without its pauses, for the cases that poll many times.
   */
  function run(
    recipe: Recipe,
    key: string = KEYS.rich,
    opts: { env?: Record<string, string>; noSleep?: boolean; killAfterMs?: number } = {}
  ) {
    const placeholder = /^MODEL="<(\w+) model id>"$/m.exec(recipe.script);
    let script = recipe.script;
    if (placeholder) {
      const model = api.models.find((m) => m.kunavo.endpoint === placeholder[1]);
      if (!model) throw new Error(`no ${placeholder[1]} model in the catalog`);
      script = script.replace(placeholder[0], `MODEL="${model.id}"`);
    }
    if (opts.noSleep) script = script.replace(/^(\s*)sleep \d+$/gm, "$1sleep 0");
    return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn("bash", ["-c", `set -eu\n${script}`], {
        cwd: scratch,
        env: { PATH: process.env.PATH ?? "", KUNAVO_API_KEY: key, KUNAVO_BASE_URL: api.url, ...opts.env },
        // A group of its own, so that cutting it off takes the example's
        // subshell and its curl with it, as a shell's time limit does.
        detached: true,
      });
      const end = (signal: NodeJS.Signals) => {
        try {
          process.kill(-child.pid!, signal);
        } catch {
          // Gone already.
        }
      };
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
      child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf8")));
      const timer = setTimeout(() => end("SIGKILL"), 20_000);
      // What a shell does to a command that outstays its time.
      const cut = opts.killAfterMs ? setTimeout(() => end("SIGTERM"), opts.killAfterMs) : null;
      child.on("close", (status) => {
        clearTimeout(timer);
        if (cut) clearTimeout(cut);
        resolve({ status, stdout, stderr });
      });
    });
  }

  const byTitle = (title: string) => all.filter((r) => r.title === title);
  const last = (stdout: string) => JSON.parse(stdout.trim().split("\n").at(-1)!);

  it("has a recipe under every heading that promises one", () => {
    expect(all.map((r) => r.title)).toEqual([
      "List the models and their prices",
      "Ask a text model",
      "Generate an image",
      "Edit an image",
      "Edit an image",
      "Make a video",
      "Make music",
      "Read usage",
      "Read the balance",
    ]);
  });

  it("each names its model by a placeholder, never by an id", () => {
    for (const r of all) {
      for (const m of api.models) expect(r.script, `${r.title}: ${m.id}`).not.toContain(m.id);
    }
    for (const m of api.models) {
      expect(reference, m.id).not.toContain(`"${m.id}"`);
      expect(skill, m.id).not.toContain(m.id);
    }
  });

  it("lists the models", async () => {
    const out = await run(byTitle("List the models and their prices")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const body = last(out.stdout);
    expect(body.data).toHaveLength(api.models.length);
    expect(api.requests[0]!.headers.authorization).toBe(`Bearer ${KEYS.rich}`);
  });

  it("asks a text model", async () => {
    const out = await run(byTitle("Ask a text model")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const body = last(out.stdout);
    expect(body.choices[0].message.content).toBe("echo: Say hi (system: Be brief.)");
    expect(body.usage.total_tokens).toBeGreaterThan(0);
  });

  it("generates an image: submit, poll, result", async () => {
    const out = await run(byTitle("Generate an image")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const task = last(out.stdout);
    expect(task.status).toBe("completed");
    expect(task.output.url).toMatch(/^https:\/\/files\.kunavo\.com\//);
    const submit = api.requests.find((r) => r.path === "/v1/images/generations")!;
    expect(submit.body).toMatchObject({ size: "16:9", async: true });
    expect(submit.headers["idempotency-key"]).toMatch(/^image-\d+-[0-9a-f]{8}$/);
    expect(out.stdout.startsWith(`Idempotency-Key: ${submit.headers["idempotency-key"]}\n`)).toBe(true);
    expect(api.requests.some((r) => r.path === `/v1/images/${task.id}`)).toBe(true);
  });

  it("edits an image from a URL, and from a local file sent inline, each under a key", async () => {
    const [fromUrl, fromFile] = byTitle("Edit an image");
    const a = await run(fromUrl!);
    expect(a.status, a.stderr).toBe(0);
    expect(last(a.stdout).id).toMatch(/^img_/);
    expect(api.requests.at(-1)!.body).toMatchObject({ image: "https://example.com/street.png", async: true });
    expect(api.requests.at(-1)!.headers["idempotency-key"]).toMatch(/^edit-\d+-[0-9a-f]{8}$/);

    const b = await run(fromFile!);
    expect(b.status, b.stderr).toBe(0);
    expect(last(b.stdout).id).toMatch(/^img_/);
    const body = api.requests.at(-1)!.body as { image: string; prompt: string };
    expect(body.image).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(body.prompt).toBe("add a hat");
    const key = api.requests.at(-1)!.headers["idempotency-key"]!;
    expect(key).toMatch(/^edit-\d+-[0-9a-f]{8}$/);

    // The local file sent again under its key is the same image.
    const before = api.tasks.size;
    const again = await run(fromFile!, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: key } });
    expect(again.status, again.stderr).toBe(0);
    expect(last(again.stdout).id).toBe(last(b.stdout).id);
    expect(api.tasks.size).toBe(before);
  });

  it("makes a video: an Idempotency-Key on the submit, then the poll", async () => {
    const out = await run(byTitle("Make a video")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const task = last(out.stdout);
    expect(task).toMatchObject({ object: "video", status: "completed" });
    expect(task.output.url).toMatch(/\.mp4$/);
    const submit = api.requests.find((r) => r.method === "POST" && r.path === "/v1/videos")!;
    expect(submit.headers["idempotency-key"]).toMatch(/^clip-\d+-[0-9a-f]{8}$/);
    expect(submit.body).toMatchObject({ aspect_ratio: "16:9" });
  });

  it("makes music: two tracks", async () => {
    const out = await run(byTitle("Make music")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const task = last(out.stdout);
    expect(task.status).toBe("completed");
    expect(task.output.tracks).toHaveLength(2);
    const submit = api.requests.find((r) => r.method === "POST" && r.path === "/v1/audio/music/jobs")!;
    expect(submit.body).toMatchObject({ instrumental: true });
    expect(submit.headers["idempotency-key"]).toMatch(/^song-/);
  });

  it("reads a week of usage by model", async () => {
    const out = await run(byTitle("Read usage")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const body = last(out.stdout);
    expect(body.object).toBe("list");
    const q = api.requests[0]!.query;
    expect(q.group_by).toBe("model");
    const days = (Date.parse(q.end_date!) - Date.parse(q.start_date!)) / 86_400_000;
    expect(days).toBe(6);
    expect(q.end_date).toBe(new Date().toISOString().slice(0, 10));
  });

  it("reads the balance, and the limit of a key that has one", async () => {
    const out = await run(byTitle("Read the balance")[0]!);
    expect(out.status, out.stderr).toBe(0);
    const body = last(out.stdout);
    expect(body).toMatchObject({ object: "balance", balance_usd: 50, api_key: { monthly_limit: null } });
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /v1/balance"]);
    api.reset();
    const limited = last((await run(byTitle("Read the balance")[0]!, KEYS.limited)).stdout);
    expect(limited.api_key.monthly_limit).toMatchObject({ limit_usd: 5, remaining_usd: 3.75 });
  });

  it("says in the reference what the balance is compared with, and that the estimate is not the charge", () => {
    const text = flat(reference);
    expect(text).toContain("It refuses the request with a 402 when that is more than `available_usd`, or more than a `remaining_usd`.");
    expect(text).toContain(
      "The limits count settled spend only, on a count the API keeps for up to a minute: near a limit a request under `remaining_usd` can be refused, or one over it admitted by as much as was charged in the last minute, and requests running at the same time can together pass a limit."
    );
    expect(text).toContain("or 32,000 output tokens when it sets none");
    expect(text).toContain("The estimate is not the charge");
    expect(text).not.toMatch(/no balance endpoint/);
  });

  it("requires a new confirmation after a balance or spending-limit refusal", () => {
    for (const page of [skill, reference]) {
      const text = flat(page);
      expect(text).toContain("Do not retry a 402 automatically.");
      expect(text).toContain("resolve the balance or limit and confirm before any new billable request");
      expect(text).not.toMatch(/auto[-_ ]?recharge|retry-after/i);
    }
  });

  const bad = { status: 502, body: { error: { message: "Upstream provider error", type: "upstream_error" } } };
  const polls = (prefix: string) => api.requests.filter((r) => r.method === "GET" && r.path.startsWith(prefix));

  it("gives every call a time limit, and every loop an end", () => {
    const scripts = all.map((r) => r.script).join("\n");
    const calls = scripts.match(/\bcurl\b/g) ?? [];
    expect(calls.length).toBeGreaterThan(10);
    expect(scripts.match(/\bcurl -sS --max-time \d+ /g) ?? []).toHaveLength(calls.length);
    const loops = scripts.match(/^while .*$/gm) ?? [];
    expect(loops).toHaveLength(3);
    for (const loop of loops) expect(loop).toMatch(/^while \[ "\$n" -lt \d+ \] && \[ "\$unread" -lt 5 \]; do$/);
  });

  it("a retried video is the same video: the key is printed and taken back", async () => {
    const recipe = byTitle("Make a video")[0]!;
    const before = api.tasks.size;
    const first = await run(recipe);
    expect(first.status, first.stderr).toBe(0);
    const key = api.requests.find((r) => r.method === "POST" && r.path === "/v1/videos")!.headers["idempotency-key"]!;
    expect(first.stdout).toContain(`Idempotency-Key: ${key}\n`);

    const again = await run(recipe, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: key } });
    expect(again.status, again.stderr).toBe(0);
    expect(last(again.stdout).id).toBe(last(first.stdout).id);
    expect(api.tasks.size).toBe(before + 1);
    // Run afresh, without the key, it is a new clip.
    const other = await run(recipe);
    expect(last(other.stdout).id).not.toBe(last(first.stdout).id);
  });

  it("a start that went unanswered says how to find it, and doing so starts no second one", async () => {
    for (const [title, route, prefix] of [
      ["Generate an image", "/images/generations", "image-"],
      ["Edit an image", "/images/edits", "edit-"],
      ["Make a video", "/videos", "clip-"],
      ["Make music", "/audio/music/jobs", "song-"],
    ] as const) {
      const recipe = byTitle(title)[0]!;
      // The task is made, and the answer is a 502; then one that is lost.
      for (const answer of [{ after: bad }, { after: { drop: true } }] as const) {
        const before = api.tasks.size;
        api.force(`POST ${route}`, answer);
        const lost = await run(recipe);
        expect(lost.status, title).toBe(1);
        const key = /KEY="([^"]+)"/.exec(lost.stdout)?.[1];
        expect(key, title).toMatch(new RegExp(`^${prefix}\\d+-[0-9a-f]{8}$`));
        expect(lost.stdout, title).toContain("to find out whether");
        expect(api.tasks.size, title).toBe(before + 1);
        const made = [...api.tasks.keys()].at(-1)!;

        const found = await run(recipe, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: key! } });
        expect(found.status, `${title}: ${found.stderr}`).toBe(0);
        expect(found.stdout, title).toContain(`task ${made}\n`);
        if (title !== "Edit an image") expect(last(found.stdout).status, title).toBe("completed");
        expect(api.tasks.size, title).toBe(before + 1);
        api.reset();
        api.pollsBeforeDone = 0;
      }
    }
  });

  /** The three recipes that follow a task, with the route each polls. */
  const followed = [
    ["Generate an image", "/images", "img"],
    ["Make a video", "/videos", "vid"],
    ["Make music", "/audio/music/jobs", "msc"],
  ] as const;

  it("a loop gets over polls that fail, and keeps to the task", async () => {
    for (const [title, route] of followed) {
      api.requests.length = 0;
      api.force(`GET ${route}/*`, bad, { drop: true }, bad);
      const out = await run(byTitle(title)[0]!, KEYS.rich, { noSleep: true });
      expect(out.status, `${title}: ${out.stderr}`).toBe(0);
      expect(last(out.stdout).status, title).toBe("completed");
      expect(polls(`/v1${route}/`), title).toHaveLength(4);
      expect(api.requests.filter((r) => r.method === "POST"), title).toHaveLength(1);
    }
  });

  it("a loop ends when the API stops answering with the task, with the id in hand", async () => {
    const refused = { status: 401, body: { error: { message: "Missing or invalid API key", type: "authentication_error" } } };
    for (const [title, route, prefix] of followed) {
      api.requests.length = 0;
      api.force(`GET ${route}/*`, ...Array.from({ length: 50 }, () => refused));
      const out = await run(byTitle(title)[0]!, KEYS.rich, { noSleep: true });
      api.reset();
      api.pollsBeforeDone = 0;
      expect(out.status, title).toBe(2);
      expect(out.stdout, title).toMatch(new RegExp(`^HTTP 20[02], task ${prefix}_[0-9a-f]+$`, "m"));
      expect(last(out.stdout).error.type, title).toBe("authentication_error");
    }
  });

  it("gives up on a task after five answers in a row that are not the task", async () => {
    const refused = { status: 401, body: { error: { message: "Missing or invalid API key", type: "authentication_error" } } };
    for (const [title, route] of followed) {
      api.requests.length = 0;
      api.force(`GET ${route}/*`, ...Array.from({ length: 50 }, () => refused));
      await run(byTitle(title)[0]!, KEYS.rich, { noSleep: true });
      expect(polls(`/v1${route}/`), title).toHaveLength(5);
      api.reset();
      api.pollsBeforeDone = 0;
    }
  });

  it("a loop ends after its count when the task never finishes, and says where the task is", async () => {
    api.pollsBeforeDone = 100_000;
    for (const [title, prefix, most] of [
      ["Generate an image", "/v1/images/", 100],
      ["Make music", "/v1/audio/music/jobs/", 120],
    ] as const) {
      api.requests.length = 0;
      const out = await run(byTitle(title)[0]!, KEYS.rich, { noSleep: true });
      expect(out.status, title).toBe(2);
      expect(polls(prefix), title).toHaveLength(most);
      expect(out.stdout, title).toMatch(/^HTTP 20[02], task (img|msc)_[0-9a-f]+$/m);
      expect(last(out.stdout).status, title).toBe("in_progress");
    }
  }, 120_000);

  it("a failed task ends the loop with a status that says it is not a result", async () => {
    // Read from the reference: a prompt of the stand-in's that fails.
    const recipe = byTitle("Make music")[0]!;
    const failing = { ...recipe, script: recipe.script.replace("rain on a tin roof, slow piano", "rain [fail]") };
    expect(failing.script).not.toBe(recipe.script);
    const out = await run(failing);
    expect(out.status).toBe(2);
    expect(last(out.stdout)).toMatchObject({ status: "failed", error: { code: "task_failed" } });
  });

  it("shows the task's id, and its key, before it waits: a shell cut off in the wait has them", async () => {
    api.pollsBeforeDone = 100_000;
    for (const [title, , prefix] of followed) {
      const before = api.tasks.size;
      // As written, with its pauses, and cut off a second and a half in.
      const out = await run(byTitle(title)[0]!, KEYS.rich, { killAfterMs: 1_500 });
      expect(out.status, title).not.toBe(0);
      expect(api.tasks.size, title).toBe(before + 1);
      const made = [...api.tasks.keys()].at(-1)!;
      expect(out.stdout, title).toContain(`task ${made}\n`);
      expect(made.startsWith(`${prefix}_`), title).toBe(true);
      const sent = api.requests.findLast((r) => r.method === "POST")!.headers["idempotency-key"]!;
      expect(out.stdout, title).toContain(`Idempotency-Key: ${sent}\n`);
      // The key is on the page before the request went out.
      expect(out.stdout.indexOf("Idempotency-Key:"), title).toBeLessThan(out.stdout.indexOf("HTTP "));
    }
  }, 30_000);

  it("ends itself and not the shell it is pasted into", () => {
    for (const r of all) {
      if (!/\bexit\b/.test(r.script)) continue;
      expect(r.script.startsWith("(\n"), r.title).toBe(true);
      expect(r.script.endsWith("\n)"), r.title).toBe(true);
    }
    // Every example that submits is one of those.
    expect(all.filter((r) => r.script.startsWith("(\n")).map((r) => r.title)).toEqual([
      "Generate an image",
      "Edit an image",
      "Edit an image",
      "Make a video",
      "Make music",
    ]);
  });

  it("takes its key from a variable of its own, not from one some other tool may have set", async () => {
    const out = await run(byTitle("Make a video")[0]!, KEYS.rich, { env: { KEY: "ghp_SomeOtherToolsSecret123" } });
    expect(out.status, out.stderr).toBe(0);
    const sent = api.requests.find((r) => r.method === "POST")!.headers["idempotency-key"]!;
    expect(sent).toMatch(/^clip-\d+-[0-9a-f]{8}$/);
    expect(out.stdout).not.toContain("ghp_SomeOtherToolsSecret123");
  });

  it("run several at once from one shell, each is a clip of its own", async () => {
    // Three examples started together by one parent, in the same second:
    // the process id a subshell reports is its parent's, so a key made of
    // the time and that id would be one key, and one clip for three prompts.
    const recipe = byTitle("Make a video")[0]!;
    const before = api.tasks.size;
    const model = api.models.find((m) => m.kunavo.endpoint === "video")!.id;
    const one = recipe.script.replace(/^MODEL="<\w+ model id>"$/m, `MODEL="${model}"`);
    const together = `set -eu\n${[1, 2, 3].map(() => `${one} &`).join("\n")}\nwait`;
    const out = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn("bash", ["-c", together], {
        cwd: scratch,
        env: { PATH: process.env.PATH ?? "", KUNAVO_API_KEY: KEYS.rich, KUNAVO_BASE_URL: api.url },
      });
      let stdout = "";
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
      child.on("close", (status) => resolve({ status, stdout }));
    });
    expect(out.status).toBe(0);
    const keys = api.requests.filter((r) => r.method === "POST").map((r) => r.headers["idempotency-key"]!);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
    expect(api.tasks.size).toBe(before + 3);
    expect(out.stdout).not.toContain("this key already had a task");
  });

  it("says so when the answer is a task the key already had, not a new one", async () => {
    const recipe = byTitle("Make music")[0]!;
    const first = await run(recipe, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: "song-of-the-day" } });
    expect(first.stdout).toMatch(/^HTTP 202, task msc_/m);
    expect(first.stdout).not.toContain("already had a task");
    const again = await run(recipe, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: "song-of-the-day" } });
    expect(again.stdout).toMatch(/^HTTP 200, task msc_/m);
    expect(again.stdout).toContain("200, not 202: this key already had a task. This is that task, not a new song.");
  });

  it("refuses a key the API would refuse, before anything is sent", async () => {
    for (const title of ["Generate an image", "Edit an image", "Make a video", "Make music"]) {
      const out = await run(byTitle(title)[0]!, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: "k".repeat(129) } });
      expect(out.status, title).toBe(1);
      expect(out.stdout, title).toContain("longer than 128 bytes");
      expect(api.requests, title).toHaveLength(0);
      // The API counts bytes: sixty letters that take 120 of them fit, and are
      // refused here all the same for not being ASCII, like a key with a blank.
      for (const key of ["é".repeat(60), "two words", "tab\there"]) {
        const odd = await run(byTitle(title)[0]!, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: key, LANG: "en_US.UTF-8" } });
        expect(odd.status, `${title}: ${key}`).toBe(1);
        expect(odd.stdout, `${title}: ${key}`).toContain("a blank or a character outside ASCII");
      }
      expect(api.requests, title).toHaveLength(0);
      const fits = await run(byTitle(title)[0]!, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: "k".repeat(128) + title.length } });
      expect(fits.status, title).toBe(1);
      api.reset();
      api.pollsBeforeDone = 0;
    }
    const ok = await run(byTitle("Make a video")[0]!, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: "k".repeat(128) } });
    expect(ok.status, ok.stderr).toBe(0);
  });

  it("prints the status of what it submitted, which is what tells a refusal from the rest", async () => {
    const [fromUrl] = byTitle("Edit an image");
    const edit = await run(fromUrl!);
    expect(edit.stdout).toMatch(/^HTTP 200, task img_/m);
    const video = await run(byTitle("Make a video")[0]!);
    expect(video.stdout).toMatch(/^HTTP 202, task vid_/m);
    api.force("POST /audio/music/jobs", bad);
    const failed = await run(byTitle("Make music")[0]!);
    expect(failed.stdout).toMatch(/^HTTP 502, no task id\. A 4xx is a refusal and made nothing\. Otherwise run this again with KUNAVO_IDEMPOTENCY_KEY="song-\d+-[0-9a-f]{8}"/m);
  });

  it("an edit that got no answer, or a server error, does not end as if it had worked", async () => {
    for (const recipe of byTitle("Edit an image")) {
      for (const answer of [{ after: { drop: true } }, { after: bad }] as const) {
        const before = api.tasks.size;
        api.force("POST /images/edits", answer);
        const out = await run(recipe);
        // The task was made; the example must not report success, and says how to find out.
        expect(api.tasks.size).toBe(before + 1);
        expect(out.status).toBe(1);
        expect(out.stdout).toMatch(/^HTTP (none|502), no task id\./m);
        const key = api.requests.findLast((r) => r.method === "POST")!.headers["idempotency-key"]!;
        expect(out.stdout).toContain(
          `Otherwise run this again with KUNAVO_IDEMPOTENCY_KEY="${key}" to find out whether the image was made.`
        );
        // Doing so is the same image, its inline source sent again included.
        const found = await run(recipe, KEYS.rich, { env: { KUNAVO_IDEMPOTENCY_KEY: key } });
        expect(found.status, found.stderr).toBe(0);
        expect(api.tasks.size).toBe(before + 1);
        api.reset();
        api.pollsBeforeDone = 0;
      }
    }
  });

  it("an image example gives its key before it submits", async () => {
    for (const recipe of [...byTitle("Generate an image"), ...byTitle("Edit an image")]) {
      // The API never answers; the shell gives up on the example.
      api.force(`POST ${recipe.title === "Generate an image" ? "/images/generations" : "/images/edits"}`, { hang: true });
      const out = await run(recipe, KEYS.rich, { killAfterMs: 700 });
      const sent = api.requests.findLast((r) => r.method === "POST")!.headers["idempotency-key"]!;
      expect(out.stdout, recipe.title).toBe(`Idempotency-Key: ${sent}\n`);
      api.reset();
      api.pollsBeforeDone = 0;
    }
  });

  it("a recipe that is refused prints the API's answer and stops", async () => {
    const out = await run(byTitle("Make a video")[0]!, KEYS.broke);
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/^HTTP 402, no task id\./m);
    const body = last(out.stdout);
    expect(body.error.code).toBe("insufficient_balance");
    expect(body.error.topup_url).toBe("https://kunavo.com/app/billing?topup=20");
    // One refused submission. No retry and no polling.
    expect(api.requests.filter((r) => r.method === "POST")).toHaveLength(1);
    expect(api.requests.filter((r) => r.method === "GET")).toHaveLength(0);
  });
});
