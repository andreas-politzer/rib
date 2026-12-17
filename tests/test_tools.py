def test_command_environment_drops_the_virtual_env(monkeypatch):
    from rib.tools import command_environment

    monkeypatch.setenv("VIRTUAL_ENV", "/somewhere/.venv")
    assert "VIRTUAL_ENV" not in command_environment()
