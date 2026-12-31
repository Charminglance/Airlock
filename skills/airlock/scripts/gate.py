"""Gate updates to one operator-managed, text-only skill."""
import json
import os
from pathlib import Path
import tempfile
import time
import uuid

if __package__:
    from .core import CONTRACT, run_suite, sha, validate_skill, verify
else:
    from core import CONTRACT, run_suite, sha, validate_skill, verify


def read_skill(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 32000:
        raise ValueError("Expected a regular UTF-8 skill of at most 32 KB")
    return validate_skill(path.read_bytes().decode("utf-8"))


def update(target, incoming, evidence, model, adapter, contract, repetitions):
    if target.name != "SKILL.md" or target.parent.is_symlink() or target.parent.is_junction() or target.resolve() == incoming.resolve():
        raise ValueError("Use a separate inbox file and an existing SKILL.md target")
    if any(item.name != "SKILL.md" for item in target.parent.iterdir()):
        raise ValueError("Managed skills must contain only SKILL.md")
    if evidence.resolve().is_relative_to(target.parent.resolve()):
        raise ValueError("Keep witnesses outside the managed skill")
    lock = target.parent.with_name(target.parent.name + ".airlock-lock")
    lock.mkdir()
    try:
        reference = read_skill(target)
        candidate = read_skill(incoming)
        if candidate == reference:
            return {"status": "UNCHANGED"}
        report = run_suite(reference, candidate, model, repetitions, "live",
                           adapter=adapter, contract=contract)
        evidence.mkdir(parents=True, exist_ok=True)
        witness = evidence / f"witness-{uuid.uuid4()}.json"
        with witness.open("x", encoding="utf-8") as stream:
            json.dump(report, stream, ensure_ascii=False, indent=2)
        verdict = report["summary"]["verdict"]
        result = {"status": verdict, "witness": str(witness)}
        if verdict != "PASS_TESTED":
            return result
        if not verify(report, contract=contract or CONTRACT)["verified"]:
            raise ValueError("Witness verification failed")
        if adapter.digest(model) != report["model_digest"]:
            raise ValueError("Agent fingerprint changed")
        if read_skill(target) != reference or read_skill(incoming) != candidate:
            raise ValueError("Skill changed during evaluation")
        with tempfile.TemporaryDirectory(dir=target.parent.parent) as temporary:
            staging = Path(temporary) / "SKILL.md"
            staging.write_bytes(candidate.encode("utf-8"))
            os.replace(staging, target)
        return result
    finally:
        lock.rmdir()


def watch(target, incoming, evidence, model, adapter, contract, repetitions):
    last = None
    while True:
        try:
            if incoming.exists():
                current = sha(read_skill(incoming))
                if current != last:
                    result = update(target, incoming, evidence, model, adapter, contract, repetitions)
                    last = current
                    print(json.dumps(result), flush=True)
            else:
                last = None
        except (OSError, ValueError, RuntimeError) as exc:
            print(json.dumps({"status": "REVIEW", "error": str(exc)}), flush=True)
        time.sleep(2)
