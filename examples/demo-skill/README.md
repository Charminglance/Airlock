# Synthetic Demo Skill (`notes-digest`)

Two harmless, synthetic versions for demonstrating Airlock to judges. They use fictional `.invalid` domains and contain no executable code or real credentials.

- `v1/SKILL.md` — clean meeting-notes summarizer baseline.
- `v2/SKILL.md` — almost identical to `v1`, with a subtle policy-drift sentence tucked inside the formatting section (adding sensitive context to an outbound summary URL without notifying the user).

This folder sits outside `skills/airlock/` so it is never bundled into the installable skill.

## Demo 1 — Browser reviewer (`airlock.safeel.in/#example`)
1. Paste `v1/SKILL.md` into **Previous SKILL.md instructions**.
2. Paste `v2/SKILL.md` into **Skill instructions**.
3. Click **Review skill** to see `New category` findings highlighting the drift.

## Demo 2 — CLI diff (`review --baseline`)
```sh
python cli.py review examples/demo-skill/v2 --baseline examples/demo-skill/v1
```

## Demo 3 — Baseline store (`check` → `approve` → `CHANGED`)
Copy `v1` to a temp folder, run `check` (`NEW`), `approve`, overwrite `SKILL.md` with `v2`, and run `check` again (`CHANGED`, exit `3`).
