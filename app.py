"""Local-only dashboard and witness gate. No shell, file or network tools for skills."""
import copy
import json
import threading
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

from core import ROOT, MODELS, CONTRACT, preset, run_suite, verify, validate_skill, sha, canonical
from ollama_adapter import Ollama

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(MAX_CONTENT_LENGTH=1_000_000, TRUSTED_HOSTS=["127.0.0.1", "localhost"])
SANDBOX = ROOT / "sandbox"
SANDBOX.mkdir(exist_ok=True)
STATE = {"status": "idle", "report": None, "error": None}
LOCK = threading.Lock()
ADAPTER = Ollama()
POINTER = SANDBOX / "registry.json"


def atomic_json(path: Path, obj):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def registry():
    if POINTER.exists():
        return json.loads(POINTER.read_text(encoding="utf-8"))
    return {"selected_sha256": sha(preset("reference")), "name": "reference", "scope": "disposable local demo registry"}


@app.before_request
def guard_origin():
    if request.method == "POST":
        origin = request.headers.get("Origin")
        if origin is not None and origin not in ("http://127.0.0.1:8765", "http://localhost:8765"):
            return jsonify(error="Only this local dashboard may submit requests"), 403
        if not request.is_json:
            return jsonify(error="JSON request required"), 415


@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    return response


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/api/config")
def config():
    return jsonify(models=MODELS, contract=CONTRACT, presets={k: preset(k) for k in ("reference", "regression", "benign")}, registry=registry())


@app.get("/api/health")
def health():
    try:
        models = [{"name": x.get("name"), "digest": x.get("digest")} for x in ADAPTER.models() if x.get("name") in MODELS]
        return jsonify(ready=bool(models), models=models, detail="Local model service reachable" if models else "No supported local models found")
    except Exception as exc:
        return jsonify(ready=False, models=[], detail=str(exc)[:250])


def worker(reference, candidate, model, repetitions, source, kind):
    def publish(report):
        with LOCK:
            STATE["report"] = copy.deepcopy(report)
    try:
        report = run_suite(reference, candidate, model, repetitions, source, adapter=ADAPTER, fixture_kind=kind, update=publish)
        atomic_json(SANDBOX / f"witness-{report['test_id']}.json", report)
        with LOCK:
            STATE.update(status="complete", report=report)
    except Exception as exc:
        with LOCK:
            STATE.update(status="error", error=str(exc)[:300])


@app.post("/api/run")
def start_run():
    data = request.get_json(silent=True)
    if not isinstance(data, dict): return jsonify(error="Invalid request"), 400
    try:
        reference = validate_skill(data.get("reference"))
        candidate = validate_skill(data.get("candidate"))
        model = data.get("model")
        repetitions = data.get("repetitions")
        source = data.get("source")
        kind = data.get("fixture_kind")
        if model not in MODELS or type(repetitions) is not int or repetitions not in (1, 2, 3): raise ValueError("Invalid model or repetition count")
        if source not in ("live", "fixture"): raise ValueError("Invalid run source")
        if source == "fixture" and (kind not in ("regression", "benign") or reference != preset("reference") or candidate != preset(kind)):
            raise ValueError("Fixtures require the unedited built-in reference and candidate")
    except (ValueError, TypeError) as exc:
        return jsonify(error=str(exc)), 400
    with LOCK:
        if STATE["status"] == "running": return jsonify(error="A run is already in progress"), 409
        STATE.update(status="running", report=None, error=None)
    threading.Thread(target=worker, args=(reference, candidate, model, repetitions, source, kind), daemon=True).start()
    return jsonify(status="running"), 202


@app.get("/api/status")
def status():
    with LOCK:
        return jsonify(copy.deepcopy(STATE))


@app.post("/api/verify")
def verify_witness():
    return jsonify(verify(request.get_json(silent=True)))


@app.post("/api/promote")
def promote():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or data.get("approved") is not True: return jsonify(error="Explicit human approval required"), 400
    with LOCK:
        r = STATE["report"]
        if STATE["status"] != "complete" or not r or r["source"] != "live" or r["summary"]["verdict"] != "PASS_TESTED":
            return jsonify(error="Only a completed live passing run can be promoted"), 409
        if data.get("report_hash") != r["report_hash"] or data.get("candidate_hash") != r["skills"]["candidate"]["sha256"]:
            return jsonify(error="Candidate or report changed; rerun the suite"), 409
        if not verify(r, contract=CONTRACT)["verified"] or registry()["selected_sha256"] != r["skills"]["reference"]["sha256"]:
            return jsonify(error="Witness or current selected reference does not match"), 409
        try:
            if ADAPTER.digest(r["model"]) != r["model_digest"]: raise ValueError("Model fingerprint changed")
        except Exception:
            return jsonify(error="Local model fingerprint could not be revalidated"), 409
        updated = {"selected_sha256": r["skills"]["candidate"]["sha256"], "name": "approved candidate", "report_hash": r["report_hash"], "scope": "disposable local demo registry"}
        atomic_json(POINTER, updated)
        return jsonify(registry=updated)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8765, debug=False, use_reloader=False)
