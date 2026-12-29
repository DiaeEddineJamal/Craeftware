# Cræftware, the platform

A local app that creates client projects, shows them, and upgrades their core (DECISIONS.md D44).

```
npm install
npm run build        # the engine packages, the back office and the platform
npm run platform     # prints the address to open, with this launch's token
```

- Only this machine can reach it, and only with the printed address (a new token on every start).
- Its data (the project list, canvas positions) lives in `~/.craeftware/`; set `CRAEFTWARE_HOME` to use another folder.
- New projects go in `~/Craeftware/clients` unless you change the projects folder.
- "Open in VS Code" needs VS Code's `code` command.
- Development: `npm run dev -w @craeftware/platform` serves the UI on port 4401, with the API proxied to a running `npm run platform`.
