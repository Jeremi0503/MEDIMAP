"""Host-side pilot probe. Run from any directory with Docker access and trusted TLS."""

import argparse
import json
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--threshold", type=int, default=5)
    args = parser.parse_args()
    parsed = urlsplit(args.origin)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.netloc != args.origin[8:]
        or args.threshold < 1
    ):
        parser.error("Use an HTTPS origin and a positive threshold.")
    ready = False
    try:
        with urlopen(args.origin + "/api/v1/ready", timeout=5) as response:
            ready = response.geturl() == args.origin + "/api/v1/ready" and json.loads(
                response.read(256)
            ) == {"status": "ready"}
    except (OSError, URLError, ValueError):
        pass
    counts = {"api_response": 0, "edge_error": 0}
    collected = False
    try:
        result = subprocess.run(
            [
                "docker",
                "compose",
                "--env-file",
                ".env.pilot",
                "-f",
                "compose.pilot.yml",
                "logs",
                "--since",
                "5m",
                "--no-color",
                "--no-log-prefix",
                "backend",
                "frontend",
            ],
            cwd=ROOT,
            capture_output=True,
            timeout=15,
            check=True,
        )
        collected = True
        for line in result.stdout.splitlines():
            try:
                event = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            if (
                isinstance(event, dict)
                and event.get("event") in counts
                and event.get("status") in range(500, 600)
            ):
                counts[event["event"]] += 1
    except (OSError, subprocess.SubprocessError):
        pass
    print(
        json.dumps(
            {
                "at": datetime.now(UTC).isoformat(),
                "ready": ready,
                "logs_read": collected,
                "api_5xx": counts["api_response"],
                "edge_5xx": counts["edge_error"],
            }
        )
    )
    return 0 if ready and collected and max(counts.values()) < args.threshold else 1


if __name__ == "__main__":
    raise SystemExit(main())
