import os


def test_command_environment_drops_the_virtual_env(monkeypatch):
    from rib.tools import command_environment

    monkeypatch.setenv("VIRTUAL_ENV", "/somewhere/.venv")
    assert "VIRTUAL_ENV" not in command_environment()


def _fake_node(home, folder, version, bin_folder="bin"):
    bin_dir = home / folder / version / bin_folder
    bin_dir.mkdir(parents=True)
    return str(bin_dir)


def test_search_path_finds_the_newest_nvm_node(tmp_path, monkeypatch):
    from rib.tools import search_path_extras

    _fake_node(tmp_path, ".nvm/versions/node", "v18.20.4")
    newest = _fake_node(tmp_path, ".nvm/versions/node", "v22.23.1")
    _fake_node(tmp_path, ".nvm/versions/node", "v9.11.2")  # "9" is below "22"
    monkeypatch.setattr("rib.tools.Path.home", lambda: tmp_path)

    extras = search_path_extras()

    assert newest in extras
    assert sum(".nvm" in item for item in extras) == 1


def test_search_path_contains_the_folders_of_docker_desktop(tmp_path, monkeypatch):
    from rib.tools import search_path_extras

    monkeypatch.setattr("rib.tools.Path.home", lambda: tmp_path)

    extras = search_path_extras()

    assert str(tmp_path / ".docker/bin") in extras
    assert "/Applications/Docker.app/Contents/Resources/bin" in extras


def test_search_path_finds_fnm_and_volta_and_asdf(tmp_path, monkeypatch):
    from rib.tools import search_path_extras

    fnm = _fake_node(
        tmp_path, ".local/share/fnm/node-versions", "v20.1.0", "installation/bin"
    )
    monkeypatch.setattr("rib.tools.Path.home", lambda: tmp_path)

    extras = search_path_extras()

    assert fnm in extras
    assert str(tmp_path / ".volta/bin") in extras
    assert str(tmp_path / ".asdf/shims") in extras


def test_search_path_ignores_missing_or_empty_version_folders(tmp_path, monkeypatch):
    from rib.tools import search_path_extras

    (tmp_path / ".nvm/versions/node/v22.0.0").mkdir(parents=True)  # no bin inside
    (tmp_path / ".nvm/versions/node/notes.txt").parent.mkdir(exist_ok=True)
    (tmp_path / ".nvm/versions/node/notes.txt").write_text("x")
    monkeypatch.setattr("rib.tools.Path.home", lambda: tmp_path)

    assert not any(".nvm" in item for item in search_path_extras())


def test_command_environment_puts_nvm_node_on_the_path(tmp_path, monkeypatch):
    from rib.tools import command_environment, which

    bin_dir = _fake_node(tmp_path, ".nvm/versions/node", "v22.23.1")
    # Windows only finds files with an extension from PATHEXT.
    name = "ribfakenode.cmd" if os.name == "nt" else "ribfakenode"
    node = tmp_path / ".nvm/versions/node/v22.23.1/bin" / name
    node.write_text("#!/bin/sh\n")
    node.chmod(0o755)
    monkeypatch.setattr("rib.tools.Path.home", lambda: tmp_path)
    monkeypatch.setenv("PATH", str(tmp_path / "empty"))

    assert bin_dir in command_environment()["PATH"].split(os.pathsep)
    assert os.path.normcase(which("ribfakenode")) == os.path.normcase(node)


def test_hooks_let_branches_without_a_config_commit():
    from rib.tools import command_environment

    assert command_environment()["PRE_COMMIT_ALLOW_NO_CONFIG"] == "1"
