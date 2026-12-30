"""The Java backend: template, checks and taking things up later (contract 1.12)."""

from __future__ import annotations

import sys

from rib.backends import BACKENDS, expand_check
from rib.retrofit import _with_gradle

OLD = """plugins {
    application
}

dependencies {
    testImplementation("org.junit.jupiter:junit-jupiter")
}

application {
    mainClass = "app.Main"
}
"""

NEW = """plugins {
    application
}

dependencies {
    testImplementation("org.junit.jupiter:junit-jupiter")
    implementation("io.javalin:javalin:7.3.0")
}

application {
    mainClass = "app.Main"
}

tasks.register<JavaExec>("api") {
    mainClass = "app.api.ApiMain"
}
"""


def test_the_check_runs_the_projects_own_gradle(tmp_path, monkeypatch):
    command = BACKENDS["java"].checks[0][1]
    monkeypatch.setattr(sys, "platform", "linux")
    assert expand_check(command, tmp_path)[:3] == ["sh", "gradlew", "check"]
    monkeypatch.setattr(sys, "platform", "win32")
    assert expand_check(command, tmp_path)[0] == str(tmp_path / "gradlew.bat")


def test_a_changed_build_file_gets_the_new_library_and_task():
    mine = OLD.replace("    application\n}", '    application\n    id("x")\n}')
    merged = _with_gradle(mine, OLD, NEW)
    assert merged is not None
    assert 'id("x")' in merged
    assert merged.index("javalin") < merged.index("application {")
    assert merged.count('tasks.register<JavaExec>("api")') == 1


def test_it_keeps_windows_line_endings():
    merged = _with_gradle(OLD.replace("\n", "\r\n"), OLD, NEW)
    assert merged is not None and "\n" not in merged.replace("\r\n", "")


def test_it_leaves_the_file_alone_where_it_cannot_be_sure():
    assert _with_gradle(OLD, OLD, NEW.replace('"app.Main"', '"app.Other"')) is None
    assert _with_gradle("// my own build\n", OLD, NEW) is None
