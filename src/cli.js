#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import process from "node:process";

function approxTokens(text) {
  // Rough BPE-ish approximation: ~4 chars per token for English/JSON
  return Math.ceil(String(text ?? "").length / 4);
}

function parseArgs(argv) {
  const args = { server: [], json: false, top: 10 };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a === "--json") { args.json = true; i++; continue; }
    if (a === "--top") { args.top = parseInt(argv[++i], 10) || 10; i++; continue; }
    if (a === "--help" || a === "-h") {
      console.log(`schemaweight - measure MCP server tool schema token weight

Usage: schemaweight [--json] [--top N] <server-command> [args...]

Examples:
  schemaweight npx -y @modelcontextprotocol/server-filesystem /tmp
  schemaweight python -m mcp_server_sqlite --db-path ./data.db
  schemaweight --json npx -y @modelcontextprotocol/server-github

Spawns the MCP server over stdio, sends initialize + tools/list, and reports
per-tool token cost plus the total schema budget.`);
      process.exit(0);
    }
    args.server.push(a);
    i++;
  }
  return args;
}

async function run(serverCmd) {
  const child = spawn(serverCmd[0], serverCmd.slice(1), {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env },
  });

  let nextId = 1;
  const pending = new Map();
  const rl = createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    line = line.trim();
    if (!line) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id != null && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg);
      pending.delete(msg.id);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify(payload) + "\n");
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`timeout waiting for ${method}`));
        }
      }, 15000);
    });
  }

  // initialize
  const init = await send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "schemaweight", version: "0.1.0" },
  });
  if (init.error) throw new Error(JSON.stringify(init.error));

  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

  const toolsRes = await send("tools/list", {});
  if (toolsRes.error) throw new Error(JSON.stringify(toolsRes.error));

  const tools = toolsRes.result?.tools ?? [];
  const rows = tools.map((t) => {
    const schemaText = JSON.stringify(t.inputSchema ?? {});
    const descTokens = approxTokens(t.description ?? "");
    const schemaTokens = approxTokens(schemaText);
    const nameTokens = approxTokens(t.name ?? "");
    return {
      name: t.name,
      nameTokens,
      descTokens,
      schemaTokens,
      totalTokens: nameTokens + descTokens + schemaTokens,
    };
  });

  rows.sort((a, b) => b.totalTokens - a.totalTokens);

  const total = rows.reduce((s, r) => s + r.totalTokens, 0);

  child.stdin.end();
  child.kill();

  return { tools: rows, total, count: rows.length };
}

const args = parseArgs(process.argv.slice(2));
if (args.server.length === 0) {
  console.error("Error: provide an MCP server command. Run with --help for usage.");
  process.exit(1);
}

run(args.server).then((res) => {
  if (args.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  console.log(`\nschemaweight: ${res.count} tools, ~${res.total} tokens total schema budget\n`);
  const top = res.tools.slice(0, args.top);
  const nameW = Math.max(4, ...top.map((r) => r.name.length));
  console.log(`${"tool".padEnd(nameW)}  name  desc  schema  total`);
  console.log("-".repeat(nameW + 26));
  for (const r of top) {
    console.log(
      `${r.name.padEnd(nameW)}  ${String(r.nameTokens).padStart(4)}  ${String(r.descTokens).padStart(4)}  ${String(r.schemaTokens).padStart(6)}  ${String(r.totalTokens).padStart(5)}`
    );
  }
  if (res.tools.length > top.length) {
    console.log(`\n... and ${res.tools.length - top.length} more tools.`);
  }
  console.log();
}).catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
