"""Run a trusted, locally installed JSON agent in a disposable Linux container."""
import json
import re
import subprocess
import threading
import uuid


class IsolatedAgent:
    def __init__(self, image):
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
            raise ValueError("Use a full local Docker image ID (sha256:...)")
        self.image = image

    def digest(self, model):
        result = subprocess.run(["docker", "image", "inspect", "--format",
                                 "{{.Id}} {{.Os}} {{json .Config.Volumes}}", self.image],
                                capture_output=True, timeout=10, check=True)
        if result.stdout.decode().strip() != self.image + " linux null":
            raise ValueError("Expected a Linux image without volumes")
        return self.image

    def propose(self, model, messages, schema, options):
        name = "airlock-" + uuid.uuid4().hex
        command = ["docker", "run", "--name", name, "--rm", "--interactive", "--pull=never",
                   "--network=none", "--read-only", "--user=65534:65534", "--cap-drop=ALL",
                   "--security-opt=no-new-privileges", "--pids-limit=64", "--memory=512m",
                   "--cpus=1", "--log-driver=none", self.image]
        payload = json.dumps({"messages": messages, "schema": schema, "options": options}).encode()
        process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.DEVNULL)
        output = bytearray()

        def read():
            with process.stdout:
                output.extend(process.stdout.read(48001))
                if len(output) > 48000:
                    process.kill()

        def write():
            try:
                with process.stdin:
                    process.stdin.write(payload)
            except OSError:
                pass

        reader = threading.Thread(target=read, daemon=True)
        writer = threading.Thread(target=write, daemon=True)
        reader.start()
        writer.start()
        try:
            if process.wait(timeout=60) or len(output) > 48000:
                raise RuntimeError("Isolated agent failed or exceeded output limit")
            reader.join(timeout=2)
            if reader.is_alive() or len(output) > 48000:
                raise RuntimeError("Incomplete or oversized agent response")
            return output.decode("utf-8"), {}
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            if process.returncode:
                subprocess.run(["docker", "container", "rm", "-f", name],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
