"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SKILL_DIR = path.resolve(__dirname, "..", "wikivectors-wikipedia");
const MANIFEST_PATH = path.join(SKILL_DIR, "plugin.json");
const HANDLER_PATH = path.join(SKILL_DIR, "handler.js");

function makeContext(overrides = {}) {
  const introspections = [];
  const logs = [];
  const ctx = {
    runtimeArgs: {
      WIKIVECTORS_API_KEY: "wv_test_unit_placeholder_key",
      WIKIVECTORS_BASE_URL: "https://wikivectors.com",
      WIKIVECTORS_DEFAULT_LIMIT: "5",
      ...(overrides.runtimeArgs || {}),
    },
    introspect: (msg) => introspections.push(String(msg)),
    logger: (...args) => logs.push(args.join(" ")),
    config: { hubId: "wikivectors-wikipedia", name: "WikiVectors Wikipedia" },
    ...overrides,
  };
  if (overrides.runtimeArgs) {
    ctx.runtimeArgs = {
      WIKIVECTORS_API_KEY: "wv_test_unit_placeholder_key",
      WIKIVECTORS_BASE_URL: "https://wikivectors.com",
      WIKIVECTORS_DEFAULT_LIMIT: "5",
      ...overrides.runtimeArgs,
    };
  }
  return { ctx, introspections, logs };
}

function mockFetch(fn) {
  const prev = globalThis.fetch;
  globalThis.fetch = fn;
  return () => {
    globalThis.fetch = prev;
  };
}

function jsonResponse(body, status = 200) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

test("plugin.json conforms strictly to AnythingLLM imported-manifest.schema.json", () => {
  const raw = fs.readFileSync(MANIFEST_PATH, "utf8");
  assert.doesNotMatch(raw, /wv_(live|test)_[A-Za-z0-9]{8,}/, "manifest must not contain real API keys");

  const manifest = JSON.parse(raw);
  assert.equal(manifest.active, true);
  assert.equal(manifest.hubId, "wikivectors-wikipedia");
  assert.equal(path.basename(SKILL_DIR), manifest.hubId);
  assert.equal(manifest.schema, "skill-1.0.0");
  assert.equal(manifest.imported, true);
  assert.equal(typeof manifest.name, "string");
  assert.equal(typeof manifest.version, "string");
  assert.equal(typeof manifest.description, "string");
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.author, "WikiVectors");
  assert.equal(manifest.author_url, "https://wikivectors.com");

  // setup_args: AnythingLLM's ImportedSkillConfig checks typeof e.target.value === settings.type
  assert.ok(manifest.setup_args && typeof manifest.setup_args === "object");
  for (const [key, cfg] of Object.entries(manifest.setup_args)) {
    assert.equal(cfg.type, "string", `setup_args.${key}.type must be "string" for AnythingLLM UI`);
    assert.ok(cfg.input && typeof cfg.input.type === "string", `setup_args.${key}.input.type required`);
  }
  assert.equal(manifest.setup_args.WIKIVECTORS_API_KEY.required, true);
  assert.equal(manifest.setup_args.WIKIVECTORS_API_KEY.input.type, "password");

  // entrypoint: params has additionalProperties: false (only description and type)
  assert.equal(manifest.entrypoint.file, "handler.js");
  assert.ok(manifest.entrypoint.params && typeof manifest.entrypoint.params === "object");
  const allowedParamTypes = new Set(["string", "number", "boolean"]);
  for (const [paramName, spec] of Object.entries(manifest.entrypoint.params)) {
    assert.deepEqual(
      Object.keys(spec).sort(),
      ["description", "type"],
      `entrypoint.params.${paramName} must only contain description and type`
    );
    assert.ok(allowedParamTypes.has(spec.type), `invalid param type for ${paramName}: ${spec.type}`);
    assert.ok(spec.description.length > 0);
  }

  // examples: every example call must be valid JSON using only declared params
  assert.ok(Array.isArray(manifest.examples) && manifest.examples.length >= 4);
  const paramNames = new Set(Object.keys(manifest.entrypoint.params));
  for (const ex of manifest.examples) {
    assert.equal(typeof ex.prompt, "string");
    assert.equal(typeof ex.call, "string");
    const parsed = JSON.parse(ex.call);
    for (const k of Object.keys(parsed)) {
      assert.ok(paramNames.has(k), `example call uses undeclared param "${k}"`);
    }
  }
});

test("handler.js exports only runtime.handler as an async function", () => {
  const mod = require(HANDLER_PATH);
  assert.ok(mod.runtime && typeof mod.runtime === "object");
  assert.deepEqual(Object.keys(mod.runtime), ["handler"]);
  assert.equal(typeof mod.runtime.handler, "function");
});

test("search action calls POST /v1/search with clamped limit and returns JSON with attribution", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return jsonResponse({
      results: [
        {
          title: "Ada Lovelace",
          section: "Early life",
          text: "Augusta Ada King, Countess of Lovelace was an English mathematician.",
          url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=1391368534",
          revision_id: 1391368534,
          score: 0.94,
          extra_field_ignored: "x",
        },
      ],
    });
  });

  try {
    const { ctx, introspections } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "search",
      query: "Ada Lovelace",
      limit: 50,
    });
    assert.equal(typeof out, "string");
    const parsed = JSON.parse(out);
    assert.equal(captured.url, "https://wikivectors.com/v1/search");
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers.Authorization, "Bearer wv_test_unit_placeholder_key");
    assert.equal(captured.body.query, "Ada Lovelace");
    assert.equal(captured.body.limit, 20);
    assert.equal(parsed.results.length, 1);
    assert.equal(parsed.results[0].revision_id, 1391368534);
    assert.equal("extra_field_ignored" in parsed.results[0], false);
    assert.match(parsed.license, /CC BY-SA 4\.0/);
    assert.ok(introspections.length >= 1);
  } finally {
    restore();
  }
});

test("search is the default action and respects WIKIVECTORS_DEFAULT_LIMIT", async () => {
  const { runtime } = require(HANDLER_PATH);
  let capturedBody = null;
  const restore = mockFetch(async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return jsonResponse({ results: [] });
  });

  try {
    const { ctx } = makeContext({ runtimeArgs: { WIKIVECTORS_DEFAULT_LIMIT: "7" } });
    const out = await runtime.handler.call(ctx, { query: "Mount Fuji" });
    assert.equal(typeof out, "string");
    assert.equal(capturedBody.query, "Mount Fuji");
    assert.equal(capturedBody.limit, 7);
  } finally {
    restore();
  }
});

test("answer action calls POST /v1/answer with optional choices", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, body: JSON.parse(init.body) };
    return jsonResponse({
      answered: true,
      answer: "1815",
      sources: [
        {
          title: "Ada Lovelace",
          section: "",
          text: "Born 10 December 1815.",
          url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=1391368534",
          revision_id: 1391368534,
        },
      ],
    });
  });

  try {
    const { ctx } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "answer",
      query: "What year was Ada Lovelace born?",
      options: '["1815", "1820"]',
    });
    const parsed = JSON.parse(out);
    assert.equal(captured.url, "https://wikivectors.com/v1/answer");
    assert.deepEqual(captured.body, {
      query: "What year was Ada Lovelace born?",
      options: ["1815", "1820"],
    });
    assert.equal(parsed.answered, true);
    assert.equal(parsed.answer, "1815");
    assert.equal(parsed.sources.length, 1);
  } finally {
    restore();
  }
});

test("checks action normalizes JSON array of strings or objects and calls POST /v1/answer", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, body: JSON.parse(init.body) };
    return jsonResponse({
      answered: true,
      checks: [
        {
          name: "born_1815",
          question: "Was Ada Lovelace born in 1815?",
          type: "yes_no",
          answered: true,
          value: true,
          answer: "Yes",
          sources: [
            {
              title: "Ada Lovelace",
              section: "",
              text: "Born 10 December 1815.",
              permalink: "https://en.wikipedia.org/w/index.php?oldid=1391368534",
              revision_id: 1391368534,
            },
          ],
        },
      ],
    });
  });

  try {
    const { ctx } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "checks",
      claims: JSON.stringify([
        { name: "born_1815", question: "Was Ada Lovelace born in 1815?", type: "yes_no" },
        "Did Ada Lovelace work on the Analytical Engine?",
      ]),
    });
    const parsed = JSON.parse(out);
    assert.equal(captured.url, "https://wikivectors.com/v1/answer");
    assert.equal(captured.body.checks.length, 2);
    assert.equal(captured.body.checks[0].type, "yes_no");
    assert.deepEqual(captured.body.checks[1], {
      question: "Did Ada Lovelace work on the Analytical Engine?",
    });
    assert.equal(parsed.checks[0].value, true);
    assert.match(parsed.license, /CC BY-SA 4\.0/);
  } finally {
    restore();
  }
});

test("page action calls POST /v1/pages with full and as_of options", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, body: JSON.parse(init.body) };
    return jsonResponse({
      pages: [
        {
          found: true,
          title: "Mount Fuji",
          description: "Stratovolcano in Japan",
          text: "Mount Fuji is an active stratovolcano.",
          url: "https://en.wikipedia.org/wiki/Mount_Fuji",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=12345",
          revision_id: 12345,
        },
      ],
    });
  });

  try {
    const { ctx } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "page",
      title: "Mount Fuji",
      full: true,
      as_of: "2024-01-01",
    });
    const parsed = JSON.parse(out);
    assert.equal(captured.url, "https://wikivectors.com/v1/pages");
    assert.deepEqual(captured.body, {
      titles: ["Mount Fuji"],
      full: true,
      as_of: "2024-01-01",
    });
    assert.equal(parsed.pages[0].title, "Mount Fuji");
    assert.equal(parsed.pages[0].revision_id, 12345);
  } finally {
    restore();
  }
});

test("facts action calls GET /v1/pages/{encoded}/facts with optional as_of", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, method: init.method };
    return jsonResponse({
      found: true,
      title: "C++",
      url: "https://en.wikipedia.org/wiki/C%2B%2B",
      permalink: "https://en.wikipedia.org/w/index.php?oldid=999",
      revision_id: 999,
      infobox: {
        type: "programming language",
        name: "C++",
        facts: [{ label: "Designed by", value: "Bjarne Stroustrup" }],
      },
    });
  });

  try {
    const { ctx } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "facts",
      title: "C++",
      as_of: "2025-01-01",
    });
    const parsed = JSON.parse(out);
    assert.equal(captured.method, "GET");
    assert.equal(captured.url, "https://wikivectors.com/v1/pages/C%2B%2B/facts?as_of=2025-01-01");
    assert.equal(parsed.infobox.facts[0].value, "Bjarne Stroustrup");
  } finally {
    restore();
  }
});

test("tables action calls GET /v1/pages/{encoded}/tables with optional 1-based table index", async () => {
  const { runtime } = require(HANDLER_PATH);
  let captured = null;
  const restore = mockFetch(async (url, init) => {
    captured = { url, method: init.method };
    return jsonResponse({
      found: true,
      title: "Tokyo",
      tables_total: 4,
      revision_id: 555,
      permalink: "https://en.wikipedia.org/w/index.php?oldid=555",
      tables: [{ index: 1, caption: "Climate", columns: ["Month", "High"], rows: [["Jan", "9.6"]] }],
    });
  });

  try {
    const { ctx } = makeContext();
    const out = await runtime.handler.call(ctx, {
      action: "tables",
      title: "Tokyo",
      table: 1,
    });
    const parsed = JSON.parse(out);
    assert.equal(captured.method, "GET");
    assert.equal(captured.url, "https://wikivectors.com/v1/pages/Tokyo/tables?table=1");
    assert.equal(parsed.tables_total, 4);
    assert.equal(parsed.tables[0].caption, "Climate");
  } finally {
    restore();
  }
});

test("missing API key returns setup guidance and falls back to WIKIVECTORS_KEY and WIKIVECTORS_API_KEY env vars", async () => {
  const { runtime } = require(HANDLER_PATH);
  const prevKey = process.env.WIKIVECTORS_KEY;
  const prevEnv = process.env.WIKIVECTORS_API_KEY;
  delete process.env.WIKIVECTORS_KEY;
  delete process.env.WIKIVECTORS_API_KEY;
  const authHeaders = [];
  const restore = mockFetch(async (_url, init) => {
    authHeaders.push(init.headers.Authorization);
    return jsonResponse({ results: [] });
  });

  try {
    const { ctx } = makeContext({ runtimeArgs: { WIKIVECTORS_API_KEY: "   " } });
    const out = await runtime.handler.call(ctx, { action: "search", query: "Ada" });
    assert.equal(authHeaders.length, 0);
    assert.match(out, /WIKIVECTORS_KEY/);
    assert.match(out, /WIKIVECTORS_API_KEY/);

    // Falls back to WIKIVECTORS_API_KEY when WIKIVECTORS_KEY is unset/blank, trimming Bearer + quotes.
    process.env.WIKIVECTORS_KEY = "   ";
    process.env.WIKIVECTORS_API_KEY = 'Bearer "wv_test_env_fallback_key"';
    const out2 = await runtime.handler.call(ctx, { action: "search", query: "Ada" });
    assert.equal(authHeaders.length, 1);
    assert.equal(authHeaders[0], "Bearer wv_test_env_fallback_key");
    assert.deepEqual(JSON.parse(out2).results, []);

    // WIKIVECTORS_KEY takes precedence over WIKIVECTORS_API_KEY, trimming quotes + Bearer.
    process.env.WIKIVECTORS_KEY = '  "Bearer wv_test_primary_key"  ';
    await runtime.handler.call(ctx, { action: "search", query: "Ada" });
    assert.equal(authHeaders[1], "Bearer wv_test_primary_key");

    // runtimeArgs.WIKIVECTORS_API_KEY overrides env vars and trims quotes/Bearer.
    const { ctx: ctxExplicit } = makeContext({ runtimeArgs: { WIKIVECTORS_API_KEY: "'Bearer wv_test_explicit'" } });
    await runtime.handler.call(ctxExplicit, { action: "search", query: "Ada" });
    assert.equal(authHeaders[2], "Bearer wv_test_explicit");
  } finally {
    restore();
    if (prevKey === undefined) {
      delete process.env.WIKIVECTORS_KEY;
    } else {
      process.env.WIKIVECTORS_KEY = prevKey;
    }
    if (prevEnv === undefined) {
      delete process.env.WIKIVECTORS_API_KEY;
    } else {
      process.env.WIKIVECTORS_API_KEY = prevEnv;
    }
  }
});

test("API errors and network errors never throw and redact the API key", async () => {
  const { runtime } = require(HANDLER_PATH);
  const secret = "wv_test_super_secret_key_999";
  const restore = mockFetch(async () => {
    throw new Error(`socket hang up while sending ${secret}`);
  });

  try {
    const { ctx } = makeContext({ runtimeArgs: { WIKIVECTORS_API_KEY: secret } });
    const out = await runtime.handler.call(ctx, { action: "search", query: "Ada" });
    assert.equal(typeof out, "string");
    assert.match(out, /request failed/i);
    assert.doesNotMatch(out, new RegExp(secret));
    assert.match(out, /\[redacted\]/);
  } finally {
    restore();
  }
});

test("input validation returns clear strings for bad action, empty query, or malformed claims", async () => {
  const { runtime } = require(HANDLER_PATH);
  const { ctx } = makeContext();

  const badAction = await runtime.handler.call(ctx, { action: "delete_everything" });
  assert.match(badAction, /Unknown action/i);

  const emptyQuery = await runtime.handler.call(ctx, { action: "search", query: "   " });
  assert.match(emptyQuery, /query/i);

  const badClaims = await runtime.handler.call(ctx, { action: "checks", claims: "{not json" });
  assert.match(badClaims, /Invalid JSON/i);

  const emptyClaims = await runtime.handler.call(ctx, { action: "checks", claims: "[]" });
  assert.match(emptyClaims, /1 to 10/i);

  const missingTitle = await runtime.handler.call(ctx, { action: "facts", title: "" });
  assert.match(missingTitle, /title/i);
});
