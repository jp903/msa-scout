# Security

- Report vulnerabilities privately to jp@msascoutai.com. Do not open public issues for security problems.
- API keys are read only from environment variables (names in README). The engine never logs, stores, or hard-codes keys. `npm run check:secrets` scans the repo for key-like strings.
- The MCP server is read-only and makes no network calls unless `MSA_SCOUT_ONLINE=1`.
- Network adapters only contact the public endpoints listed in the README; responses are cached under `data/cache/` (git-ignored).
- This is a release candidate (0.4.0-rc.2). No support guarantees yet.
