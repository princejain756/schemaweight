# schemaweight

Measure the token weight of MCP server tool schemas before they eat your context window.

MCP servers advertise their tools via `tools/list`. Every tool ships a name, a description, and a JSON Schema for its arguments. All of that lands in the model's context on turn one, before the user says anything. `schemaweight` spawns an MCP server over stdio, asks for its tool list, and reports per-tool token cost plus the total schema budget.

## Install

```
npm i -g schemaweight
```

Or run without installing:

```
npx schemaweight <server-command> [args...]
```

## Usage

```
schemaweight npx -y @modelcontextprotocol/server-filesystem /tmp
schemaweight python -m mcp_server_sqlite --db-path ./data.db
schemaweight --json npx -y @modelcontextprotocol/server-github
schemaweight --top 5 npx -y @modelcontextprotocol/server-memory
```

## Output

```
schemaweight: 18 tools, ~3958 tokens total schema budget

tool                       name  desc  schema  total
---------------------------------------------------
edit_file                     3   193     277    473
directory_tree                4   119     237    360
search_files                  3   119     222    344
...
```

Token counts are approximations (~4 chars per token). Use `--json` for machine-readable output.

## Why

A 30k-token schema budget means the model compacts earlier, costs more per turn, and has less room for your actual task. Most MCP servers can cut 30-50% of their schema weight by dropping redundant `outputSchema` declarations and flattening nested `anyOf` unions. `schemaweight` tells you where the weight is.

## License

MIT
EOF
echo "done"