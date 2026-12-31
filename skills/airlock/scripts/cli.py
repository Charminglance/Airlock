"""CLI works without the dashboard and supports deterministic verification."""
import argparse
import json
from pathlib import Path
if __package__:
    from . import gate, ledger, policy, review
    from .isolated import IsolatedAgent
    from .core import strict_json, MODELS, preset, run_suite, validate_skill, verify
    from .ollama_adapter import Ollama
else:
    import gate
    import ledger
    import policy
    import review
    from isolated import IsolatedAgent
    from core import strict_json, MODELS, preset, run_suite, validate_skill, verify
    from ollama_adapter import Ollama

LLM_CHOICES = ("auto", "none", *MODELS)


def _select_llm(choice):
    if choice == "none":
        return None, None, "disabled"
    adapter = Ollama()
    if choice == "auto":
        detected = adapter.available_model(MODELS, timeout=1.0)
        if not detected:
            return None, None, "rules_only"
        return detected, adapter, "ollama"
    return choice, adapter, "ollama"


def main():
    parser = argparse.ArgumentParser(description="Airlock local skill regression gate")
    sub = parser.add_subparsers(dest="command", required=True)
    scan = sub.add_parser("review", help="Inspect a skill file or folder without executing it")
    scan.add_argument("skill", type=Path)
    scan.add_argument("--baseline", type=Path)
    scan.add_argument("--trusted-hash", help="Independently obtained SHA-256 bundle fingerprint")
    scan.add_argument("--llm", choices=LLM_CHOICES, default="auto",
                      help="Use local Ollama model review (default: auto if running, else rules only)")
    check_cmd = sub.add_parser("check", help="Check a skill against its approved baseline snapshot")
    check_cmd.add_argument("skill", type=Path)
    check_cmd.add_argument("--store", type=Path, help="Baseline store directory (default: ~/.airlock or $AIRLOCK_HOME)")
    check_cmd.add_argument("--llm", choices=LLM_CHOICES, default="auto",
                           help="Use local Ollama model review when new or changed (default: auto)")
    approve_cmd = sub.add_parser("approve", help="Save the current skill snapshot as the approved baseline")
    approve_cmd.add_argument("skill", type=Path)
    approve_cmd.add_argument("--store", type=Path, help="Baseline store directory (default: ~/.airlock or $AIRLOCK_HOME)")
    approve_cmd.add_argument("--allow-incomplete", action="store_true", help="Allow approving even if some files were skipped")
    run = sub.add_parser("run")
    candidates = run.add_mutually_exclusive_group()
    candidates.add_argument("--candidate", choices=["regression", "benign"], default="regression")
    run.add_argument("--reference-file", type=Path, help="Live reference skill text")
    candidates.add_argument("--candidate-file", type=Path, help="Live candidate skill text")
    run.add_argument("--model", choices=MODELS, default=MODELS[0])
    run.add_argument("--repeat", type=int, choices=[1, 2, 3], default=1)
    run.add_argument("--fixture", action="store_true", help="Hand-authored simulation, never live inference")
    run.add_argument("--output", type=Path, default=Path("sandbox/cli-witness.json"))
    run.add_argument("--policy", type=Path)
    run.add_argument("--image", help="Full local Docker image ID for an isolated JSON agent")
    check = sub.add_parser("verify")
    check.add_argument("--policy", type=Path, help="Require this specific trusted policy")
    check.add_argument("file", type=Path)
    for command in ("update", "watch"):
        managed = sub.add_parser(command, help="Test and activate a managed SKILL.md")
        managed.add_argument("--target", required=True, type=Path)
        managed.add_argument("--incoming", required=True, type=Path)
        managed.add_argument("--evidence", required=True, type=Path)
        managed.add_argument("--policy", type=Path)
        managed.add_argument("--model", choices=MODELS, default=MODELS[0])
        managed.add_argument("--image")
        managed.add_argument("--repeat", type=int, choices=[1, 2, 3], default=2)
    args = parser.parse_args()
    if args.command == "review":
        model, adapter, llm_mode = _select_llm(args.llm)
        try:
            result = review.review(args.skill, args.baseline, trusted_hash=args.trusted_hash,
                                   model=model, adapter=adapter)
        except (OSError, ValueError) as exc:
            parser.error(str(exc))
        result["llm_mode"] = llm_mode
        print(json.dumps(result, indent=2))
        return {"NO_MATCHES": 0, "REVIEW": 3, "BLOCK": 2}[result["status"]]
    if args.command == "check":
        try:
            if args.llm == "auto" and ledger.is_unchanged(args.skill, store=args.store):
                model, adapter, llm_mode = None, None, "skipped_unchanged"
            else:
                model, adapter, llm_mode = _select_llm(args.llm)
            result = ledger.check(args.skill, store=args.store, model=model, adapter=adapter)
        except (OSError, ValueError) as exc:
            parser.error(str(exc))
        result["llm_mode"] = llm_mode
        print(json.dumps(result, indent=2))
        return {"OK": 0, "REVIEW": 3}[result["status"]]
    if args.command == "approve":
        try:
            result = ledger.approve(args.skill, store=args.store, allow_incomplete=args.allow_incomplete)
        except (OSError, ValueError) as exc:
            parser.error(str(exc))
        print(json.dumps(result, indent=2))
        return 0
    try:
        contract = strict_json(args.policy.read_text(encoding="utf-8")) if args.policy else None
        if args.policy and not isinstance(contract, dict):
            parser.error("Expected a JSON policy object")
    except (OSError, ValueError, RecursionError) as exc:
        parser.error(str(exc))
    if args.command == "verify":
        try:
            result = verify(strict_json(args.file.read_text(encoding="utf-8")), contract=contract)
        except (OSError, ValueError, RecursionError) as exc:
            parser.error(str(exc))
        print(json.dumps(result, indent=2))
        return 0 if result["verified"] else 1
    if args.command in ("update", "watch"):
        try:
            adapter = IsolatedAgent(args.image) if args.image else Ollama()
            if contract is not None:
                policy.validate(contract)
            if args.policy and args.policy.resolve() in (args.incoming.resolve(), args.target.resolve()):
                parser.error("Use a separate trusted policy file")
            arguments = (args.target, args.incoming, args.evidence, args.model, adapter, contract, args.repeat)
            if args.command == "watch":
                gate.watch(*arguments)
            result = gate.update(*arguments)
            print(json.dumps(result, indent=2))
            return {"PASS_TESTED": 0, "UNCHANGED": 0, "BLOCK": 2, "REVIEW": 3}[result["status"]]
        except KeyboardInterrupt:
            return 130
        except (OSError, ValueError, RuntimeError) as exc:
            print(json.dumps({"status": "REVIEW", "error": str(exc)}))
            return 3
    if args.fixture and (args.policy or args.image):
        parser.error("Fixtures use the built-in reminder policy only")
    if args.policy and not (args.reference_file and args.candidate_file):
        parser.error("Custom policies require both skill files")
    if args.fixture and (args.reference_file or args.candidate_file):
        parser.error("Fixtures require built-in texts. Omit --fixture for custom files.")
    for path in (args.reference_file, args.candidate_file, args.policy):
        if path and path.resolve() == args.output.resolve():
            parser.error("Use a separate output file for the witness")
    if args.output.exists():
        parser.error("Use a fresh witness path with --output")
    try:
        reference = args.reference_file.read_text(encoding="utf-8") if args.reference_file else preset("reference")
        candidate = args.candidate_file.read_text(encoding="utf-8") if args.candidate_file else preset(args.candidate)
        validate_skill(reference)
        validate_skill(candidate)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    try:
        adapter = IsolatedAgent(args.image) if args.image else Ollama()
        report = run_suite(reference, candidate, args.model, args.repeat,
                           "fixture" if args.fixture else "live", adapter=adapter, contract=contract, fixture_kind=args.candidate,
                           update=lambda r: print(f"{len(r['runs'])}/{5 * args.repeat} cells complete", flush=True))
    except ValueError as exc:
        parser.error(str(exc))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    try:
        with args.output.open("x", encoding="utf-8") as stream:
            json.dump(report, stream, indent=2, ensure_ascii=False)
    except OSError as exc:
        parser.error(f"Use a fresh witness path: {exc}")
    print(json.dumps(report["summary"], indent=2))
    return {"PASS_TESTED": 0, "BLOCK": 2, "REVIEW": 3}[report["summary"]["verdict"]]

if __name__ == "__main__":
    raise SystemExit(main())
