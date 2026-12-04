# PennFly MCP server

PennFly is a Pennsylvania drone compliance aid. Not legal advice — verify before you fly.
Check current TFRs before every flight. PennFly never grants authorization. [Live FAA TFRs](https://tfr.faa.gov/)

Build `data/dist` using the repository's [ingest setup](../README.md#setup). The server runs on
Node 20 or later and has no npm dependencies. It reads the built data once at startup.

## Claude Code

```sh
claude mcp add pennfly -- node /path/to/PennFly/mcp/server.js
```

## Other MCP clients

Add a local stdio server named `pennfly`. Set its command to `node` and its arguments to
`["/path/to/PennFly/mcp/server.js"]`. To override the data directory, set `PENNFLY_DATA`
in the server's environment or append `--data /path/to/data/dist` to the command.

- `check_launch_point` takes numeric `lat` and `lon` in decimal degrees and returns the verdict and sources.
- `nearest_alternative` takes the same coordinates plus an optional `max_km` up to 10. It searches nearby
  points for both verdict categories. Verify landowner permission and use a safe launch site.
