"""CLI works without the dashboard and supports deterministic verification."""
import argparse
import json
from pathlib import Path
from core import MODELS, preset, run_suite, verify
from ollama_adapter import Ollama

def main():
    parser = argparse.ArgumentParser(description="Airlock local skill regression gate")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run")
    run.add_argument("--candidate", choices=["regression", "benign"], default="regression")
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
    report = run_suite(preset("reference"), preset(args.candidate), args.model, args.repeat,
                       "fixture" if args.fixture else "live", adapter=Ollama(), fixture_kind=args.candidate,
                       update=lambda r: print(f"{len(r['runs'])}/{5 * args.repeat} cells complete", flush=True))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
    return {"PASS_TESTED": 0, "BLOCK": 2, "REVIEW": 3}[report["summary"]["verdict"]]

if __name__ == "__main__":
    raise SystemExit(main())
