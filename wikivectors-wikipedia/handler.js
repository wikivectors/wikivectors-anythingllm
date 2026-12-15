"use strict";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const USER_AGENT = "wikivectors-anythingllm/0.1.1 (+https://wikivectors.com)";
const DEFAULT_BASE_URL = "https://wikivectors.com";
const DEFAULT_LIMIT = 5;
const DEFAULT_TIMEOUT_MS = 20000;

function pick(obj, keys) {
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined && val !== null && val !== "") {
      out[key] = val;
    }
  }
  return out;
}

function redact(text, secret) {
  const str = String(text || "");
  if (secret && str.includes(secret)) {
    return str.split(secret).join("[redacted]");
  }
  return str;
}

function unquote(val) {
  return val.length >= 2 && (val[0] === '"' || val[0] === "'") && val.at(-1) === val[0]
    ? val.slice(1, -1).trim()
    : val;
}

function cleanApiKey(raw) {
  if (raw === undefined || raw === null) return "";
  let val = unquote(String(raw).trim());
  if (/^bearer\s+/i.test(val)) {
    val = unquote(val.replace(/^bearer\s+/i, "").trim());
  }
  return val;
}

function resolveConfig(ctx) {
  const runtimeArgs = (ctx && ctx.runtimeArgs && typeof ctx.runtimeArgs === "object")
    ? ctx.runtimeArgs
    : {};
  const apiKey =
    cleanApiKey(runtimeArgs.WIKIVECTORS_API_KEY) ||
    cleanApiKey(process.env.WIKIVECTORS_KEY) ||
    cleanApiKey(process.env.WIKIVECTORS_API_KEY);

  const rawBase = runtimeArgs.WIKIVECTORS_BASE_URL || process.env.WIKIVECTORS_BASE_URL || DEFAULT_BASE_URL;
  const baseUrl = String(rawBase).trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;

  const parsedLimit = Number.parseInt(String(runtimeArgs.WIKIVECTORS_DEFAULT_LIMIT || ""), 10);
  const defaultLimit = Number.isFinite(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 20
    ? parsedLimit
    : DEFAULT_LIMIT;

  return { apiKey, baseUrl, defaultLimit };
}

function introspect(ctx, message) {
  if (ctx && typeof ctx.introspect === "function") {
    try {
      ctx.introspect(message);
    } catch (_) {
      // Ignore UI status hook failures.
    }
  }
}

function parseOptions(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  const str = String(raw).trim();
  if (!str) return null;
  if (str.startsWith("[")) {
    const parsed = JSON.parse(str);
    if (!Array.isArray(parsed)) {
      throw new Error("options must be a JSON array or comma-separated list.");
    }
    return parsed.map((x) => String(x).trim()).filter(Boolean);
  }
  return str.split(",").map((x) => x.trim()).filter(Boolean);
}

async function callApi(cfg, method, apiPath, { payload = null, params = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!cfg.apiKey) {
    return {
      data: null,
      error:
        "WikiVectors API key is not configured. Set WIKIVECTORS_API_KEY in the skill's setup settings (or WIKIVECTORS_KEY / WIKIVECTORS_API_KEY as an environment variable). Get a free key (1,000 searches/month) at https://wikivectors.com.",
    };
  }

  let url = cfg.baseUrl + apiPath;
  if (params) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v) !== "") {
        qs.set(k, String(v));
      }
    }
    const qsStr = qs.toString();
    if (qsStr) url += "?" + qsStr;
  }

  const headers = {
    Authorization: `Bearer ${cfg.apiKey}`,
    Accept: "application/json",
    "User-Agent": USER_AGENT,
  };
  const init = { method, headers };
  if (payload !== null) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(payload);
  }

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null;
  if (controller) {
    init.signal = controller.signal;
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  let resp;
  let rawText = "";
  try {
    resp = await fetch(url, init);
    rawText = await resp.text();
  } catch (err) {
    const msg = redact(err && err.message ? err.message : String(err), cfg.apiKey);
    return { data: null, error: `WikiVectors request failed: ${msg}` };
  } finally {
    if (timer) clearTimeout(timer);
  }

  let body = {};
  if (rawText) {
    try {
      body = JSON.parse(rawText);
    } catch (_) {
      body = { raw: rawText };
    }
  }

  if (!resp.ok) {
    let errMsg = "";
    if (body && typeof body === "object") {
      if (body.error && typeof body.error === "object") {
        errMsg = String(body.error.message || body.error.code || "");
      } else if (typeof body.raw === "string") {
        errMsg = body.raw.slice(0, 200);
      }
    }
    errMsg = redact(errMsg || "Request failed", cfg.apiKey);
    return { data: null, error: `WikiVectors API error (${resp.status}): ${errMsg}` };
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { data: null, error: "WikiVectors API returned an unexpected response." };
  }
  return { data: body, error: null };
}

async function handleSearch(ctx, cfg, args) {
  const query = String(args.query || "").trim();
  if (!query) return "Please provide a non-empty query for action=search.";

  const parsedLimit = Number(args.limit);
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
    ? Math.min(Math.max(1, Math.trunc(parsedLimit)), 20)
    : cfg.defaultLimit;

  introspect(ctx, `Searching Wikipedia via WikiVectors: "${query}"`);
  const { data, error } = await callApi(cfg, "POST", "/v1/search", {
    payload: { query, limit },
  });
  if (error) return error;

  const results = (Array.isArray(data.results) ? data.results : []).map((item) =>
    pick(item, ["title", "section", "text", "url", "permalink", "revision_id", "score"])
  );
  introspect(ctx, `Found ${results.length} Wikipedia passage${results.length === 1 ? "" : "s"}.`);
  return JSON.stringify({ results, license: LICENSE });
}

async function handleAnswer(ctx, cfg, args) {
  const query = String(args.query || "").trim();
  if (!query) return "Please provide a non-empty query for action=answer.";

  const payload = { query };
  if (args.options !== undefined && args.options !== null && String(args.options).trim() !== "") {
    let opts;
    try {
      opts = parseOptions(args.options);
    } catch (err) {
      return `Invalid options: ${err.message}`;
    }
    if (opts && opts.length > 0) payload.options = opts;
  }

  introspect(ctx, `Checking Wikipedia via WikiVectors: "${query}"`);
  const { data, error } = await callApi(cfg, "POST", "/v1/answer", { payload });
  if (error) return error;

  const sources = (Array.isArray(data.sources) ? data.sources : []).map((s) =>
    pick(s, ["title", "section", "text", "url", "permalink", "revision_id"])
  );
  const out = {
    answered: Boolean(data.answered),
    answer: data.answer !== undefined ? data.answer : null,
    sources,
    license: LICENSE,
  };
  if (data.detail) out.detail = data.detail;
  return JSON.stringify(out);
}

async function handleChecks(ctx, cfg, args) {
  if (args.claims === undefined || args.claims === null || String(args.claims).trim() === "") {
    return "Please provide a claims JSON array (1 to 10 items) for action=checks.";
  }

  let rawChecks;
  try {
    rawChecks = typeof args.claims === "string" ? JSON.parse(args.claims) : args.claims;
  } catch (err) {
    return `Invalid JSON for claims: ${err.message}`;
  }

  if (!Array.isArray(rawChecks) || rawChecks.length < 1 || rawChecks.length > 10) {
    return "claims must be a JSON array with 1 to 10 checks.";
  }

  const defaultType = String(args.default_type || "").trim();
  const normalized = [];
  for (const item of rawChecks) {
    let entry;
    if (typeof item === "string") {
      entry = { question: item };
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      entry = {};
      for (const [k, v] of Object.entries(item)) {
        if (v !== undefined && v !== null) entry[k] = v;
      }
    } else {
      return "Each check in claims must be a string or an object with a question field.";
    }
    if (!String(entry.question || "").trim()) {
      return "Each check must include a non-empty question.";
    }
    if (defaultType && !entry.type) {
      entry.type = defaultType;
    }
    normalized.push(entry);
  }

  introspect(ctx, `Fact-checking ${normalized.length} claim${normalized.length === 1 ? "" : "s"} on Wikipedia...`);
  const timeoutMs = Math.max(DEFAULT_TIMEOUT_MS, 60000 + 6000 * normalized.length);
  const { data, error } = await callApi(cfg, "POST", "/v1/answer", {
    payload: { checks: normalized },
    timeoutMs,
  });
  if (error) return error;

  const checks = (Array.isArray(data.checks) ? data.checks : []).map((chk) => {
    const cSources = (Array.isArray(chk.sources) ? chk.sources : []).map((s) =>
      pick(s, ["ref", "title", "section", "text", "url", "permalink", "revision_id"])
    );
    return {
      ...pick(chk, ["name", "question", "type", "answered", "answer", "detail", "no_answer_reason"]),
      value: chk.value !== undefined ? chk.value : null,
      sources: cSources,
    };
  });
  return JSON.stringify({
    answered: Boolean(data.answered),
    checks,
    license: LICENSE,
  });
}

async function handlePage(ctx, cfg, args) {
  const title = String(args.title || "").trim();
  if (!title) return "Please provide a non-empty title for action=page.";

  const payload = { titles: [title] };
  if (args.full === true || args.full === "true") payload.full = true;
  if (args.as_of && String(args.as_of).trim()) payload.as_of = String(args.as_of).trim();

  introspect(ctx, `Loading Wikipedia page: "${title}"`);
  const { data, error } = await callApi(cfg, "POST", "/v1/pages", { payload });
  if (error) return error;

  const pages = (Array.isArray(data.pages) ? data.pages : []).map((p) =>
    pick(p, [
      "query",
      "found",
      "title",
      "redirected_from",
      "description",
      "text",
      "sections",
      "passages",
      "url",
      "permalink",
      "revision_id",
      "revised_at",
      "reason",
    ])
  );
  return JSON.stringify({ pages, license: LICENSE });
}

async function handleFacts(ctx, cfg, args) {
  const title = String(args.title || "").trim();
  if (!title) return "Please provide a non-empty title for action=facts.";

  const params = args.as_of && String(args.as_of).trim()
    ? { as_of: String(args.as_of).trim() }
    : null;
  introspect(ctx, `Fetching Wikipedia infobox facts: "${title}"`);
  const { data, error } = await callApi(
    cfg,
    "GET",
    `/v1/pages/${encodeURIComponent(title)}/facts`,
    { params }
  );
  if (error) return error;

  const out = {
    ...pick(data, [
      "found",
      "title",
      "redirected_from",
      "description",
      "status",
      "url",
      "permalink",
      "revision_id",
      "revised_at",
      "reason",
    ]),
    license: LICENSE,
  };
  if (data.infobox && typeof data.infobox === "object") {
    if (Array.isArray(data.infobox.facts)) {
      out.infobox = {
        ...pick(data.infobox, ["type", "name"]),
        facts: data.infobox.facts.map((f) => pick(f, ["section", "label", "value", "date"])),
      };
    } else {
      out.infobox = data.infobox;
    }
  }
  return JSON.stringify(out);
}

async function handleTables(ctx, cfg, args) {
  const title = String(args.title || "").trim();
  if (!title) return "Please provide a non-empty title for action=tables.";

  const parsedTable = Number(args.table);
  const params = Number.isFinite(parsedTable) && parsedTable > 0
    ? { table: Math.trunc(parsedTable) }
    : null;

  introspect(ctx, `Fetching Wikipedia tables: "${title}"`);
  const { data, error } = await callApi(
    cfg,
    "GET",
    `/v1/pages/${encodeURIComponent(title)}/tables`,
    { params }
  );
  if (error) return error;

  const out = {
    ...pick(data, [
      "found",
      "title",
      "redirected_from",
      "status",
      "tables_total",
      "url",
      "permalink",
      "revision_id",
      "revised_at",
      "reason",
    ]),
    tables: Array.isArray(data.tables) ? data.tables : [],
    license: LICENSE,
  };
  return JSON.stringify(out);
}

module.exports.runtime = {
  handler: async function (args = {}) {
    const cfg = resolveConfig(this);
    try {
      const safeArgs = args && typeof args === "object" ? args : {};
      const action = String(safeArgs.action || "search").trim().toLowerCase();

      switch (action) {
        case "search":
          return await handleSearch(this, cfg, safeArgs);
        case "answer":
          return await handleAnswer(this, cfg, safeArgs);
        case "checks":
          return await handleChecks(this, cfg, safeArgs);
        case "page":
          return await handlePage(this, cfg, safeArgs);
        case "facts":
          return await handleFacts(this, cfg, safeArgs);
        case "tables":
          return await handleTables(this, cfg, safeArgs);
        default:
          return `Unknown action "${action}". Supported actions: search, answer, checks, page, facts, tables.`;
      }
    } catch (err) {
      const msg = redact(err && err.message ? err.message : String(err), cfg.apiKey);
      if (this && typeof this.logger === "function") {
        this.logger(`wikivectors-wikipedia error: ${msg}`);
      }
      return `WikiVectors skill error: ${msg}`;
    }
  },
};
