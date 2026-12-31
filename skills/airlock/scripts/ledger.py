"""Local baseline store for diff-first skill checks and explicit user approval.

`check` is read-only against the store: it compares the current skill's bundle
fingerprint against the last approved snapshot and returns structured JSON for
the host agent or hook. Only `approve` updates the baseline.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

if __package__:
    from . import review
else:
    import review

SCHEMA_VERSION = 1
LOCK_NAME = "lock.json"
SNAPSHOTS_DIR = "snapshots"


def default_store() -> Path:
    env = os.environ.get("AIRLOCK_HOME")
    if env:
        return Path(env).expanduser()
    return Path.home() / ".airlock"


def _fingerprint(inventory: dict[str, str]) -> str:
    manifest = json.dumps(inventory, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(manifest.encode("utf-8")).hexdigest()


def _skill_key(path: Path) -> str:
    resolved = path.resolve()
    digest = hashlib.sha256(str(resolved).encode("utf-8")).hexdigest()[:16]
    slug = re.sub(r"[^a-z0-9_-]+", "-", resolved.name.lower()).strip("-") or "skill"
    return f"{slug[:32]}-{digest}"


def _resolve_target(skill_path: Path) -> tuple[Path, str]:
    path = Path(skill_path)
    if path.is_symlink() or path.is_junction():
        raise ValueError("Select a regular skill file or folder")
    if path.is_dir():
        if not (path / "SKILL.md").is_file():
            raise ValueError("Select a skill directory containing SKILL.md")
        return path.resolve(), "dir"
    if path.is_file():
        return path.resolve(), "file"
    raise ValueError("Skill path unavailable")


def _ensure_separate_store(target: Path, store: Path) -> Path:
    resolved_store = store.resolve()
    target_root = target if target.is_dir() else target.parent
    if resolved_store == target_root or resolved_store.is_relative_to(target_root):
        raise ValueError("Keep the Airlock baseline store outside the skill directory")
    return resolved_store


def _load_lock(store: Path) -> dict:
    lock_path = store / LOCK_NAME
    if not lock_path.exists():
        return {"schema_version": SCHEMA_VERSION, "skills": {}}
    data = json.loads(lock_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("schema_version") != SCHEMA_VERSION or not isinstance(data.get("skills"), dict):
        raise ValueError(f"Invalid baseline store lockfile: {lock_path}")
    return data


def _save_lock(store: Path, data: dict) -> None:
    store.mkdir(parents=True, exist_ok=True)
    lock_path = store / LOCK_NAME
    fd, tmp_name = tempfile.mkstemp(dir=store, prefix=".lock-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(data, stream, indent=2, ensure_ascii=False, sort_keys=True)
        os.replace(tmp_name, lock_path)
    except BaseException:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def _resolve_baseline(store: Path, entry: dict, kind: str) -> Path | None:
    rel = entry.get("snapshot")
    if not isinstance(rel, str) or not rel:
        return None
    snapshots_root = (store / SNAPSHOTS_DIR).resolve()
    candidate = (store / rel).resolve()
    if not candidate.is_relative_to(snapshots_root) or not candidate.is_dir():
        return None
    if kind == "file":
        stored_files = list(candidate.iterdir())
        if len(stored_files) == 1 and stored_files[0].is_file():
            return stored_files[0]
        target_name = Path(entry.get("path", "")).name
        file_path = candidate / target_name
        return file_path if file_path.is_file() else None
    return candidate if (candidate / "SKILL.md").is_file() else None


def _write_snapshot(target: Path, kind: str, inventory: dict[str, str], store: Path, key: str, fp: str) -> str:
    rel = f"{SNAPSHOTS_DIR}/{key}/{fp}"
    dest = store / rel
    if dest.exists():
        return rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    root = target if kind == "dir" else target.parent
    tmp_dir = Path(tempfile.mkdtemp(dir=dest.parent, prefix=".snap-"))
    try:
        for name, expected_sha in inventory.items():
            src = root / name
            data = src.read_bytes()
            if hashlib.sha256(data).hexdigest() != expected_sha:
                raise ValueError(f"Skill file changed during approval: {name}")
            out = tmp_dir / name
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(data)
        try:
            os.replace(tmp_dir, dest)
        except OSError:
            if not dest.exists():
                raise
            shutil.rmtree(tmp_dir, ignore_errors=True)
    except BaseException:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise
    return rel


def is_unchanged(skill_path: Path, store: Path | None = None) -> bool:
    """Fast read-only check whether a skill matches its approved fingerprint with no skipped files."""
    target, _ = _resolve_target(skill_path)
    store_dir = _ensure_separate_store(target, store or default_store())
    entry = _load_lock(store_dir)["skills"].get(_skill_key(target))
    if not entry:
        return False
    inventory, _, skipped = review.scan(target)
    return not skipped and entry.get("fingerprint") == _fingerprint(inventory)


def check(skill_path: Path, store: Path | None = None, *, model: str | None = None, adapter=None) -> dict:
    """Compare a skill against its approved baseline without modifying the store."""
    target, kind = _resolve_target(skill_path)
    store_dir = _ensure_separate_store(target, store or default_store())
    key = _skill_key(target)
    lock = _load_lock(store_dir)
    entry = lock["skills"].get(key)

    inventory, _, skipped = review.scan(target)
    fp = _fingerprint(inventory)

    if entry and entry.get("fingerprint") == fp and not skipped:
        return {
            "state": "UNCHANGED",
            "status": "OK",
            "action": "proceed",
            "skill": key,
            "path": str(target),
            "fingerprint": fp,
            "baseline": fp,
            "approved_at": entry.get("approved_at"),
            "files": inventory,
            "findings": [],
            "skipped": [],
        }

    if not entry:
        report = review.review(target, model=model, adapter=adapter)
        return {
            "state": "NEW",
            "status": "REVIEW",
            "action": "ask_user",
            "skill": key,
            "path": str(target),
            "fingerprint": report["fingerprint"],
            "baseline": None,
            "approved_at": None,
            "files": report["files"],
            "findings": report["findings"],
            "skipped": report["skipped"],
            **({"model_review": report["model_review"]} if "model_review" in report else {}),
            "next_step": f'After user approval, run: approve "{target}"',
        }

    baseline_path = _resolve_baseline(store_dir, entry, entry.get("kind", kind))
    report = review.review(target, baseline=baseline_path, model=model, adapter=adapter)
    result = {
        "state": "CHANGED",
        "status": "REVIEW",
        "action": "ask_user",
        "skill": key,
        "path": str(target),
        "fingerprint": report["fingerprint"],
        "baseline": entry.get("fingerprint"),
        "approved_at": entry.get("approved_at"),
        "baseline_available": baseline_path is not None,
        "files": report["files"],
        "findings": report["findings"],
        "skipped": report["skipped"],
        "next_step": f'After user approval, run: approve "{target}"',
    }
    if "changes" in report:
        result["changes"] = report["changes"]
    if "model_review" in report:
        result["model_review"] = report["model_review"]
    return result


def approve(skill_path: Path, store: Path | None = None, *, allow_incomplete: bool = False) -> dict:
    """Save the current skill snapshot and fingerprint as the approved baseline."""
    target, kind = _resolve_target(skill_path)
    store_dir = _ensure_separate_store(target, store or default_store())
    inventory, findings, skipped = review.scan(target)
    if skipped and not allow_incomplete:
        raise ValueError("Cannot approve a skill with skipped files unless --allow-incomplete is set")
    fp = _fingerprint(inventory)
    key = _skill_key(target)
    lock = _load_lock(store_dir)
    previous = lock["skills"].get(key)
    previous_fp = previous.get("fingerprint") if previous else None
    snapshot_rel = _write_snapshot(target, kind, inventory, store_dir, key, fp)
    approved_at = datetime.now(timezone.utc).isoformat()
    lock["skills"][key] = {
        "path": str(target),
        "kind": kind,
        "fingerprint": fp,
        "approved_at": approved_at,
        "snapshot": snapshot_rel,
        "files": inventory,
    }
    _save_lock(store_dir, lock)
    return {
        "status": "APPROVED",
        "skill": key,
        "path": str(target),
        "fingerprint": fp,
        "previous_fingerprint": previous_fp,
        "approved_at": approved_at,
        "files": inventory,
        "skipped": skipped,
        "findings_count": len(findings),
    }
