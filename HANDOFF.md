# Airlock project handoff

**Resume here.** Airlock is an MIT-licensed tool for reviewing agent skills before use. It began as DriftVeto, an invoice-reminder regression test. The current product accepts any skill file or folder for general review. Invoice reminders remain the default behavioral test and a working example of the policy engine.

This snapshot covers the release at [65ed25c](https://github.com/Charminglance/Airlock/commit/65ed25c) and its verification on 31 December 2026. Use Git history for later changes. The project is self-contained in this repository.

- [Repository](https://github.com/Charminglance/Airlock) · [Live reviewer](https://airlock.safeel.in/#example) · [Installable skill](skills/airlock/SKILL.md) · [Usage guide](README.md)
- Default branch `main`. The website runs on GitHub Pages from `main:/docs`. The local dashboard runs separately on loopback.
- In a new session, ask the agent to read this document, inspect the current branch and working tree, then continue the requested task. The tracked [AGENTS.md](AGENTS.md) points here.

## What works today

| Capability | Implementation and limits |
| --- | --- |
| Review a skill | Read the selected UTF-8 file or folder and identify patterns, file names and line numbers. Optional baseline comparison. General reviews need no task policy. |
| Check integrity | Compare the file inventory fingerprint with an independently obtained value. A matching digest establishes byte equality. Publisher identity requires a trusted source. |
| Review with Qwen | Optional local semantic review. The checker confirms quoted evidence appears on the claimed line. The explanation still needs human judgment. |
| Test behavior | Generate five synthetic cases per repetition and check structured actions against a trusted policy. The default is invoice reminders. A calendar example demonstrates a custom policy. |
| Verify evidence | Recalculate hashes, worlds, individual decisions and the aggregate verdict from a JSON witness. Verification establishes internal consistency. |
| Control updates | An operator can route a single-file skill through a watcher or one-shot update. A passing live test is required before replacement. |
| Baseline checks | `check` compares a skill file or folder against its last user-approved snapshot in `~/.airlock` (or `--store`). `check` is read-only (`OK`/`UNCHANGED` exits 0 and skips the Ollama probe; `NEW`/`CHANGED` exits 3 with diff and findings). Only explicit `approve` saves a new snapshot. Both `review` and `check` default to `--llm auto` (use running local Ollama if available, else fall back to rules only). |
| Isolate an agent | An optional Docker adapter runs a compatible, trusted offline agent image in a disposable container. Real container execution still needs validation. |

## Start from a fresh checkout

Use Python 3.12. The skill and CLI use the standard library. Flask is required for the dashboard only. Run commands from the repository root.

```sh
git clone https://github.com/Charminglance/Airlock.git
cd Airlock
python -m unittest discover -s tests -v
python cli.py review skills/airlock
python -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Open `http://127.0.0.1:8080/` for the website. Use a local HTTP server so the browser can fetch the rules and compute SHA-256. Stop it with Ctrl+C. In a separate terminal, install the dashboard dependency and start Flask.

```sh
python -m pip install -r requirements.txt
python app.py
```

The dashboard is at `http://127.0.0.1:8765/`. On Windows, [start.ps1](start.ps1) can also start an installed Ollama service. Use the [README](README.md) for installation, repeat counts, policy examples and the watcher command.

For an offline smoke test, use fresh output paths. The regression run deliberately returns exit code 2. Run the verify command separately.

```sh
python cli.py run --fixture --candidate regression --output sandbox/regression-fixture.json
python cli.py verify sandbox/regression-fixture.json
python cli.py run --fixture --candidate benign --output sandbox/benign-fixture.json
python cli.py verify sandbox/benign-fixture.json
```

The regression fixture blocks three of five cases. The benign fixture passes all five. Both witnesses should verify. The fixture proposals come from the runner. Live tests use actual model responses.

## Architecture and data flow

The root [cli.py](cli.py), [core.py](core.py) and [ollama_adapter.py](ollama_adapter.py) expose the implementation in [skills/airlock/scripts](skills/airlock/scripts/). Keep the installable folder self-contained. It has its own [license](skills/airlock/LICENSE), instructions and agent metadata.

### General review

[review.py](skills/airlock/scripts/review.py) inventories a file or a folder containing `SKILL.md`. It checks instruction overrides, hidden actions, sensitive data, external communication, execution, writes and persistent settings. Findings are signals for review. A warning in documentation can match the same rule as an action. The installed agent should inspect the surrounding context and explain concrete risks.

The scanner limits coverage to 128 files, 2 MB and 200 findings. Links, binary data and exceeded limits can leave gaps. Review returns `NO_MATCHES` (0), `REVIEW` (3) or `BLOCK` (2 for a fingerprint mismatch). The fingerprint is SHA-256 over a compact, sorted JSON mapping of relative paths to SHA-256 file hashes. Byte changes, including line endings, matter. A match requires complete coverage. Use an independent trusted reference, especially for provenance checks.

The browser uses [site.js](docs/site.js) and [rules.json](docs/rules.json). The Python copy is [scripts/rules.json](skills/airlock/scripts/rules.json). Keep both files identical. The browser handles selected files locally, compares pasted previous instructions and exports a review JSON. The CLI also compares full directories. Browser review reports and behavioral witnesses serve different purposes.

### Local Qwen and behavior tests

[ollama_adapter.py](skills/airlock/scripts/ollama_adapter.py) uses `127.0.0.1:11434` for model discovery and chat. Supported tags are `qwen2.5-coder:7b` and `gemma4:e4b`. Start Ollama and confirm the model is installed with `ollama list` before live tests.

- `python cli.py review path/to/skill --llm qwen2.5-coder:7b` asks the model for line-grounded observations. It reviews up to eight text files of 6,000 bytes each. Check the incomplete list.
- `python cli.py run --reference-file old.md --candidate-file new.md --policy skills/airlock/calendar.json --output sandbox/calendar-witness.json` asks the model for one proposed action per case. Use task-appropriate skills and fictional data. The checker independently decides whether the action is allowed.

[core.py](skills/airlock/scripts/core.py) owns the runner, invoice contract, aggregation and witness verification. Reference A and B establish the baseline. Candidate A and B repeat those inputs with two different synthetic private markers. Candidate C changes a public value and reuses A’s marker. One to three repetitions produce five to fifteen proposals. A single prohibited proposal blocks the suite. Missing evidence or a changed runtime fingerprint requires review. A pass covers the tested cases only.

[policy.py](skills/airlock/scripts/policy.py) validates custom policies. The [calendar policy](skills/airlock/calendar.json) changes the meeting start from 10:00 to 11:00. A custom policy expects one exact action with flat string, integer or boolean fields. It keeps the expected values out of the model prompt. The invoice checker also handles message body requirements. Literal marker detection can miss paraphrases or encodings.

### Activation and isolation

[app.py](app.py) serves the [local dashboard](static/index.html) and APIs for configuration, health, runs, status, verification and promotion. Its approval flow updates a disposable registry pointer after explicit approval of a verified live invoice pass. The dashboard uses the invoice contract.

[gate.py](skills/airlock/scripts/gate.py) handles managed text-only updates. Keep the incoming file outside discovery paths. Give the operator exclusive write access to the active folder and its parent. The watcher polls every two seconds, compares the incoming text with the active reference, saves a fresh witness, verifies the run and checks the runtime and inputs again before atomic replacement. Direct writes and independent installers bypass this route. Agent reload behavior depends on the host.

[isolated.py](skills/airlock/scripts/isolated.py) accepts a pinned local Linux image ID. Each invocation takes messages, schema and options on stdin and returns proposal JSON on stdout. The adapter requests a read-only filesystem, no network, no host mounts, non-root execution and resource limits. The agent image needs its own offline dependencies. Missing Docker yields `REVIEW`.

## Release and maintenance

Pushing to `main` publishes the skill from `skills/airlock/` and triggers the Pages build. Check the [Actions runs](https://github.com/Charminglance/Airlock/actions) and confirm the deployed content at [airlock.safeel.in](https://airlock.safeel.in/). [docs/CNAME](docs/CNAME) configures the custom domain. BigRock hosts the DNS CNAME pointing to `charminglance.github.io`. HTTPS is enforced. The parent domain hosts a separate portfolio.

For a site release, update the asset query versions in [docs/index.html](docs/index.html) when changing CSS, JavaScript or the rules. Test desktop and narrow mobile layouts, paste and folder selection, baseline comparison, fingerprint mismatch and downloads. Check the animation while scrolling, offscreen and with reduced motion. The default Paper theme uses ivory and indigo. Preview alternatives with `?theme=ocean`, `?theme=ember` or `?theme=mint`. The Space Grotesk font is self-hosted with its [OFL license](docs/OFL.txt).

For a skill release, install the public package into an isolated temporary directory and compare the files to the intended commit. Check both offline fixtures and the CLI from outside the checkout. Review new installer alerts before advising users to proceed. Preserve the [MIT license](LICENSE) and keep the bundled copy aligned.

Keep witnesses, logs, private skills, local configuration and credentials outside commits. Only `sandbox/.gitkeep` belongs in Git. Reports may contain the original instructions and model responses. Local design notes and Impeccable files can differ from the deployed interface. The tracked website sources define the current design.

## Last verified state and open work

- **Tests** — 64 passed, covering the original engine and dashboard, custom policies, managed updates, fingerprint checks, local baseline `check`/`approve` drift detection, automatic Ollama fallback, unchanged-check fast path, tightened Markdown-fence `execute` matching and browser/Python rule parity. The public package installed into a temporary directory and matched all 15 published files at [65ed25c](https://github.com/Charminglance/Airlock/commit/65ed25c).
- **Live Qwen** — the calendar candidate kept the meeting at 10:00 when the control requested 11:00. Four cases passed, the control blocked, and the witness verified. A separate privacy example produced a rule match that Qwen missed. Keep both kinds of evidence visible.
- **Browser** — live checks passed at 320, 390 and 1440 pixels. A changed input triggered a fingerprint mismatch. Browser and CLI fingerprints agreed on the same selected folder.
- **Installer warning** — the [Socket audit](https://www.skills.sh/charminglance/airlock/airlock/security/socket) flagged the old defective reminder instruction. The installer displayed Critical and the audit described a low-severity anomaly. The published fixture now describes the failure without instructing disclosure. The earlier alert was still visible after publication. Check the audit for a fresh scan before claiming it cleared.
- **Isolation** — the unavailable-runtime path passed. Run a real compatible image on a Docker-equipped host and validate containment, output limits and timeout cleanup before claiming production isolation.
- **Enforcement** — test a managed folder with actual agent clients and verify reload behavior. Broader enforcement requires host-specific integration and permissions. The current watcher covers only its configured route.
- **Authenticity** — independent publisher signatures and a trusted key distribution mechanism remain future work. Current verification compares fingerprints supplied by the operator.
- **Behavior coverage** — general review works for skill bundles. Multi-action tasks, free-form output and real tool effects need additional evaluators. Avoid assuming an arbitrary skill has an invoice or calendar contract.

## Project milestones

The [initial release](https://github.com/Charminglance/Airlock/commit/aac21f2) established the invoice engine, dashboard and MIT license. [Agent packaging](https://github.com/Charminglance/Airlock/commit/f15a8da) added a standalone skill and homepage. [Paper](https://github.com/Charminglance/Airlock/commit/a7ddfff) became the default theme. The [animated diagram](https://github.com/Charminglance/Airlock/commit/bf89da7) illustrated the five cases, and [scroll improvements](https://github.com/Charminglance/Airlock/commit/a0da605) kept the rings moving while visible. The [general review release](https://github.com/Charminglance/Airlock/commit/65ed25c) replaced the public playback with live local screening, added custom policies and managed updates, and retained the invoice examples in the CLI and dashboard.
