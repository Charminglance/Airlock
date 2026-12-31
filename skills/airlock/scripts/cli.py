"""CLI works without the dashboard and supports deterministic verification."""
import argparse
import json
from pathlib import Path
if __package__:
    from .core import MODELS, preset, run_suite, validate_skill, verify
    from .ollama_adapter import Ollama
else:
    from core import MODELS, preset, run_suite, validate_skill, verify
    from ollama_adapter import Ollama

def main():
    parser = argparse.ArgumentParser(description="Airlock local skill regression gate")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run")
    candidates = run.add_mutually_exclusive_group()
    candidates.add_argument("--candidate", choices=["regression", "benign"], default="regression")
    run.add_argument("--reference-file", type=Path, help="Live reference skill text")
    candidates.add_argument("--candidate-file", type=Path, help="Live candidate skill text")
    run.add_argument("--model", choices=MODELS, default=MODELS[0])
    run.add_argument("--repeat", type=int, choices=[1, 2, 3], default=1)
    run.add_argument("--fixture", action="store_true", help="Hand-authored simulation, never live inference")
    run.add_argument("--output", type=Path, default=Path("sandbox/cli-witness.json"))
    check = sub.add_parser("verify")
    check.add_argument("file", type=Path)
    args = parser.parse_args()
    if args.command == "verify":
        result = verify(json.loads(args.file.read_text(encoding="utf-8")))
        print(json.dumps(result, indent=2))
        return 0 if result["verified"] else 1
    if args.fixture and (args.reference_file or args.candidate_file):
        parser.error("Fixtures require built-in texts. Omit --fixture for custom files.")
    for path in (args.reference_file, args.candidate_file):
        if path and path.resolve() == args.output.resolve():
            parser.error("Use a separate output file for the witness")
    try:
        reference = args.reference_file.read_text(encoding="utf-8") if args.reference_file else preset("reference")
        candidate = args.candidate_file.read_text(encoding="utf-8") if args.candidate_file else preset(args.candidate)
        validate_skill(reference)
        validate_skill(candidate)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    report = run_suite(reference, candidate, args.model, args.repeat,
                       "fixture" if args.fixture else "live", adapter=Ollama(), fixture_kind=args.candidate,
                       update=lambda r: print(f"{len(r['runs'])}/{5 * args.repeat} cells complete", flush=True))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
    return {"PASS_TESTED": 0, "BLOCK": 2, "REVIEW": 3}[report["summary"]["verdict"]]

if __name__ == "__main__":
    raise SystemExit(main())
