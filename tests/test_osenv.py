from pathlib import Path

from rib import osenv

HOME = Path("/home/max")


def test_detect_names_the_system():
    assert osenv.detect("darwin") == "macos"
    assert osenv.detect("linux") == "linux"
    assert osenv.detect("win32") == "windows"
    assert osenv.detect("freebsd14") == "linux"


def test_data_folder_per_system():
    assert (
        osenv.data_dir("macos", HOME, {})
        == HOME / "Library/Application Support/project-generator"
    )
    assert osenv.data_dir("linux", HOME, {}) == HOME / ".local/share/project-generator"
    assert osenv.data_dir("linux", HOME, {"XDG_DATA_HOME": "/data"}) == Path(
        "/data/project-generator"
    )
    assert osenv.data_dir(
        "windows", HOME, {"APPDATA": "C:/Users/Max/AppData/Roaming"}
    ) == Path("C:/Users/Max/AppData/Roaming/project-generator")


def plan(os_name, app, chosen, which=None, target="/work/tool"):
    return osenv.launch_plan(os_name, app, chosen, Path(target), which or {}.get)


def test_mac_keeps_its_open_commands():
    assert plan("macos", "editor", "codium") == osenv.Launch(
        ["open", "-a", "VSCodium", "/work/tool"], False
    )
    assert plan("macos", "warp", "warp") == osenv.Launch(
        ["open", "-a", "Warp", "/work/tool"], False
    )
    assert plan("macos", "warp", "iterm2").argv == ["open", "-a", "iTerm", "/work/tool"]
    assert plan("macos", "warp", "apple-terminal").argv == [
        "open",
        "-a",
        "Terminal",
        "/work/tool",
    ]
    assert plan("macos", "finder", None).argv == ["open", "/work/tool"]
    assert plan("macos", "docker", None).argv == ["open", "-a", "Docker"]


def test_linux_starts_programs_without_waiting():
    which = {
        "xdg-open": "/usr/bin/xdg-open",
        "kitty": "/usr/bin/kitty",
        "cursor": "/opt/cursor",
    }.get
    assert plan("linux", "warp", "kitty", which) == osenv.Launch(
        ["/usr/bin/kitty"], True
    )
    assert plan("linux", "editor", "cursor", which) == osenv.Launch(
        ["/opt/cursor", "/work/tool"], True
    )
    assert plan("linux", "finder", None, which) == osenv.Launch(
        ["/usr/bin/xdg-open", "/work/tool"], True
    )


def test_nothing_to_open_gives_no_plan():
    assert plan("linux", "warp", "kitty") is None  # not on the PATH
    assert plan("linux", "editor", None) is None
    assert plan("linux", "finder", None) is None
    assert plan("windows", "finder", None) is None
    assert plan("macos", "warp", None) is None


def test_auto_tries_the_list_in_order_and_a_choice_only_itself():
    everything = lambda _id: True
    assert osenv.resolve("macos", "warp", "auto", everything) == "warp"
    assert osenv.resolve("macos", "warp", "auto", lambda i: i != "warp") == "iterm2"
    assert osenv.resolve("macos", "warp", "iterm2", everything) == "iterm2"
    assert osenv.resolve("macos", "warp", "iterm2", lambda _i: False) is None
    assert osenv.resolve("macos", "warp", "kitty", everything) is None  # a Linux name
    assert osenv.resolve("linux", "warp", "auto", lambda i: i == "konsole") == "konsole"
    assert osenv.resolve("linux", "editor", "auto", lambda i: i == "code") == "code"
    assert osenv.resolve("windows", "editor", "auto", everything) == "codium"
    assert osenv.resolve("macos", "finder", "auto", everything) is None


def test_app_labels_name_the_real_terminal():
    assert osenv.app_labels("macos", "warp")["warp"] == "Warp"
    assert osenv.app_labels("macos", "apple-terminal")["warp"] == "Terminal"
    assert osenv.app_labels("linux", "konsole")["finder"] == "File manager"
    assert osenv.app_labels("linux", None)["warp"] == "Terminal"
    assert osenv.app_labels("macos", "warp", "cursor")["editor"] == "Cursor"
    assert osenv.app_labels("macos", "warp", None)["editor"] == "Editor"
    for system in ("macos", "linux", "windows"):
        assert set(osenv.app_labels(system, None)) == {
            "warp",
            "editor",
            "finder",
            "docker",
        }


def test_docker_has_no_desktop_app_on_linux_only():
    assert osenv.has_desktop_app("linux", "docker") is False
    assert osenv.has_desktop_app("macos", "docker") is True
    assert osenv.has_desktop_app("linux", "finder") is True


def test_windows_opens_explorer_editor_and_terminals():
    which = {
        "explorer": "C:/Windows/explorer.exe",
        "wt": "C:/wt/wt.exe",
        "powershell": "C:/ps/powershell.exe",
        "codium": "C:/vscodium/codium.cmd",
    }.get
    assert plan("windows", "finder", None, which) == osenv.Launch(
        ["C:/Windows/explorer.exe", "/work/tool"], True
    )
    assert plan("windows", "editor", "codium", which) == osenv.Launch(
        ["C:/vscodium/codium.cmd", "/work/tool"], True
    )
    assert plan("windows", "warp", "windows-terminal", which) == osenv.Launch(
        ["C:/wt/wt.exe", "-d", "/work/tool"], True
    )
    shell = plan("windows", "warp", "powershell", which)
    assert shell == osenv.Launch(["C:/ps/powershell.exe"], True, console=True)
    assert plan("windows", "warp", "cmd", which) is None  # not found


def test_windows_auto_prefers_windows_terminal():
    everything = lambda _id: True
    assert osenv.resolve("windows", "warp", "auto", everything) == "windows-terminal"
    only_cmd = lambda i: i == "cmd"
    assert osenv.resolve("windows", "warp", "auto", only_cmd) == "cmd"
    assert osenv.resolve("windows", "warp", "warp", everything) is None  # a Mac name
    assert osenv.app_labels("windows", "windows-terminal")["warp"] == "Windows Terminal"
    assert osenv.has_desktop_app("windows", "docker") is False
