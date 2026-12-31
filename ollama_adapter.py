"""Only a fixed loopback Ollama endpoint is used; skills never control URLs."""
import json
import urllib.request
from urllib.error import URLError

BASE = "http://127.0.0.1:11434"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected redirect from local model service")


class Ollama:
    def __init__(self):
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def call(self, route, payload=None, timeout=5):
        if route not in ("/api/tags", "/api/chat"):
            raise ValueError("Unknown local endpoint")
        request = urllib.request.Request(BASE + route, data=None if payload is None else json.dumps(payload).encode(),
                                         headers={"Content-Type": "application/json"})
        try:
            with self.http.open(request, timeout=timeout) as response:
                data = response.read(1_000_001)
                if len(data) > 1_000_000:
                    raise RuntimeError("Local model response exceeded limit")
                return json.loads(data)
        except (URLError, TimeoutError, OSError) as exc:
            raise RuntimeError(f"Local Ollama unavailable or timed out: {exc}") from exc

    def models(self):
        return self.call("/api/tags").get("models", [])

    def digest(self, model):
        for item in self.models():
            if model in (item.get("name"), item.get("model")):
                return item.get("digest")
        return None

    def propose(self, model, messages, schema, options):
        result = self.call("/api/chat", {"model": model, "messages": messages, "format": schema, "options": options,
                                         "stream": False, "keep_alive": "5m"}, timeout=120)
        if not result.get("done") or result.get("done_reason") == "length":
            raise RuntimeError("Model output incomplete or generation limit reached")
        raw = result.get("message", {}).get("content")
        if not isinstance(raw, str):
            raise RuntimeError("Model did not return text")
        return raw, {k: result[k] for k in ("model", "done_reason", "total_duration", "load_duration", "eval_count") if k in result}
