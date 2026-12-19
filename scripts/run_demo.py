"""Windows launcher for the isolated, fictional MedicineMap demo."""

import argparse
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import time
import webbrowser
from contextlib import ExitStack
from pathlib import Path
from threading import Thread
from urllib.request import ProxyHandler, build_opener

import psycopg
import uvicorn

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
DEMO = ROOT / ".venv" / "mm15"
DATA = DEMO / "data"
HOST = "127.0.0.1"
DB_PORT = 55441
DB_NAME = "mm15_browser"
API = f"http://{HOST}:8000"
WEB = f"http://{HOST}:5173"
HOME = WEB + "/?demo=true"
LOCAL_HTTP = build_opener(ProxyHandler({}))


def listening(port: int) -> bool:
    try:
        with socket.create_connection((HOST, port), timeout=0.5):
            return True
    except OSError:
        return False


def ready() -> bool:
    try:
        with LOCAL_HTTP.open(WEB + "/", timeout=2) as response:
            if b"<title>MedicineMap</title>" not in response.read(65536):
                return False
        with LOCAL_HTTP.open(WEB + "/api/v1/ready", timeout=2) as response:
            if json.load(response).get("status") != "ready":
                return False
        with LOCAL_HTTP.open(
            WEB + "/api/v1/medicines?demo=true&q=Demo&page_size=1", timeout=2
        ) as response:
            return any(item.get("is_demo") for item in json.load(response)["items"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False


def postgres_bin() -> Path:
    installed = (
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "PostgreSQL" / "18"
    )
    for base in (ROOT / ".venv" / "preview-db", installed):
        if (base / "bin" / "pg_ctl.exe").is_file() and (
            base / "share" / "extension" / "postgis.control"
        ).is_file():
            return base / "bin"
    raise RuntimeError(
        "Install PostgreSQL 18 with PostGIS 3 for Windows, then try again."
    )


def password(name: str, *, new: bool) -> str:
    path = DEMO / name
    if not path.exists():
        if not new:
            raise RuntimeError(
                f"Restore the missing local demo credential file: {path}"
            )
        with path.open("x", encoding="ascii") as output:
            output.write(secrets.token_urlsafe(24))
    return path.read_text(encoding="utf-8-sig").strip()


def start_database(stack: ExitStack) -> None:
    pg = postgres_bin()
    DEMO.mkdir(parents=True, exist_ok=True)
    new = not (DATA / "PG_VERSION").exists()
    running = listening(DB_PORT)
    if running and new:
        raise RuntimeError(
            f"Port {DB_PORT} is in use. Close the conflicting service first."
        )
    if new and DATA.exists() and any(DATA.iterdir()):
        raise RuntimeError(
            f"Incomplete database at {DATA}. Check the files before retrying."
        )
    owner = password("owner", new=new)
    seed_env = {}
    for role in ("staff", "manager", "admin"):
        seed_env[f"MEDICINEMAP_DEMO_{role.upper()}_PASSWORD"] = password(role, new=new)
    if new:
        print("Creating a private demo database for this checkout...")
        subprocess.run(
            [
                pg / "initdb.exe",
                "-D",
                DATA,
                "-U",
                "mm_test",
                "-A",
                "scram-sha-256",
                "--encoding=UTF8",
                "--locale=C",
                "--pwfile",
                DEMO / "owner",
            ],
            check=True,
        )
    ctl = [str(pg / "pg_ctl.exe"), "-D", str(DATA), "-w"]
    if running:
        if subprocess.run([*ctl, "status"], stdout=subprocess.DEVNULL).returncode:
            raise RuntimeError(
                f"Port {DB_PORT} belongs to another database. Nothing was changed."
            )
    else:
        subprocess.run(
            [*ctl, "-l", DEMO / "db.log", "-o", f"-h {HOST} -p {DB_PORT}", "start"],
            check=True,
        )
        stack.callback(subprocess.check_call, [*ctl, "stop", "-m", "fast"])

    with psycopg.connect(
        host=HOST,
        port=DB_PORT,
        dbname="postgres",
        user="mm_test",
        password=owner,
        autocommit=True,
        connect_timeout=5,
    ) as db:
        directory = db.execute("SHOW data_directory").fetchone()
        if not directory or not DATA.samefile(directory[0]):
            raise RuntimeError(
                "The database is outside this demo folder. Setup stopped."
            )
        if not db.execute(
            "SELECT 1 FROM pg_database WHERE datname=%s", (DB_NAME,)
        ).fetchone():
            db.execute("CREATE DATABASE mm15_browser")

    os.environ.update(
        APP_ENV="development",
        POSTGRES_HOST=HOST,
        POSTGRES_PORT=str(DB_PORT),
        POSTGRES_DB=DB_NAME,
        POSTGRES_USER="mm_test",
        POSTGRES_PASSWORD=owner,
        CORS_ORIGINS=json.dumps([WEB, "http://localhost:5173"]),
    )
    print("Checking the schema and demo catalog...")
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, check=True
    )
    subprocess.run(
        [sys.executable, "-m", "app.seed"],
        cwd=BACKEND,
        check=True,
        env=os.environ | seed_env,
    )


def start_services(stack: ExitStack) -> None:
    node = shutil.which("node.exe")
    if not node:
        raise RuntimeError("Install Node.js 24, then try again.")
    # Keep the database credentials out of the frontend process.
    web_env = os.environ | {"API_PROXY_TARGET": API, "VITE_PILOT": "false"}
    start_database(stack)
    print("Starting the API and website...")
    sys.path.insert(0, str(BACKEND))
    server = uvicorn.Server(
        uvicorn.Config(
            "app.main:app", host=HOST, port=8000, access_log=False, log_level="warning"
        )
    )
    api = Thread(target=server.run, daemon=True)
    api.start()

    def stop_api() -> None:
        server.should_exit = True
        api.join(timeout=10)

    stack.callback(stop_api)
    vite = subprocess.Popen(
        [
            node,
            "node_modules/vite/bin/vite.js",
            "--host",
            HOST,
            "--port",
            "5173",
            "--strictPort",
        ],
        cwd=FRONTEND,
        env=web_env,
        stdin=subprocess.PIPE,
    )

    def stop_web() -> None:
        if vite.stdin:
            vite.stdin.close()
        if vite.poll() is None:
            vite.terminate()
        vite.wait(timeout=10)

    stack.callback(stop_web)
    for _ in range(100):
        if not api.is_alive() or vite.poll() is not None:
            raise RuntimeError("A service stopped during startup. See the error above.")
        if server.started and ready():
            return
        time.sleep(0.3)
    raise RuntimeError("The demo did not become ready. Check the API and demo catalog.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--no-browser", action="store_true", help="Print the link without opening it."
    )
    args = parser.parse_args()
    with ExitStack() as stack:
        existing = listening(5173) or listening(8000)
        if existing:
            if not ready():
                raise RuntimeError(
                    "Ports 5173 or 8000 are busy. Close the other server and retry."
                )
            print("MedicineMap is already running.")
        else:
            start_services(stack)
        print(f"\nMedicineMap is ready: {HOME}")
        print("Try Demo Fictional Product 02 in Manila.")
        if not args.no_browser:
            webbrowser.open(HOME)
        if not existing:
            input("\nKeep this window open. Press Enter here to stop MedicineMap.\n")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        pass
    except (RuntimeError, OSError, subprocess.SubprocessError, psycopg.Error) as error:
        sys.exit(f"Startup error: {error}")
