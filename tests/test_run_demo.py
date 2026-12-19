"""Run from the repository root with the backend virtual environment."""

import sys
import webbrowser
from pathlib import Path
from unittest.mock import Mock

import pytest

from scripts import run_demo


def test_existing_demo_reopens_without_starting_services(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sys, "argv", ["run_demo.py"])
    monkeypatch.setattr(run_demo, "listening", lambda port: True)
    monkeypatch.setattr(run_demo, "ready", lambda: True)
    start, browser = Mock(), Mock()
    monkeypatch.setattr(run_demo, "start_services", start)
    monkeypatch.setattr(webbrowser, "open", browser)
    run_demo.main()
    start.assert_not_called()
    browser.assert_called_once_with("http://127.0.0.1:5173/?demo=true")


def test_conflicting_port_does_not_start_or_open(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sys, "argv", ["run_demo.py"])
    monkeypatch.setattr(run_demo, "listening", lambda port: port == 8000)
    monkeypatch.setattr(run_demo, "ready", lambda: False)
    start, browser = Mock(), Mock()
    monkeypatch.setattr(run_demo, "start_services", start)
    monkeypatch.setattr(webbrowser, "open", browser)
    with pytest.raises(RuntimeError, match="busy"):
        run_demo.main()
    start.assert_not_called()
    browser.assert_not_called()


def test_existing_credentials_are_never_replaced(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(run_demo, "DEMO", tmp_path)
    first = run_demo.password("owner", new=True)
    assert len(first) >= 24
    assert run_demo.password("owner", new=False) == first
    with pytest.raises(RuntimeError, match="missing"):
        run_demo.password("staff", new=False)
    assert not (tmp_path / "staff").exists()
