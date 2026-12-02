from datetime import UTC, datetime

from gridhaven.configlogs.diff import diff_stats, unified_diff
from gridhaven.configlogs.syslog import parse_line

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)


def test_identical_is_empty() -> None:
    assert unified_diff("a\nb\n", "a\nb\n", "x", "y") == ""
    assert diff_stats("") == {"added": 0, "removed": 0}


def test_one_line_change() -> None:
    diff = unified_diff("a\nb\nc\n", "a\nB\nc\n", "old", "new")
    assert diff.startswith("--- old\n+++ new\n@@")
    assert "-b\n+B\n" in diff
    assert diff_stats(diff) == {"added": 1, "removed": 1}


def test_context_and_dash_lines() -> None:
    a = "\n".join(str(i) for i in range(20)) + "\n"
    b = a.replace("10\n", "-- 10\n")
    narrow = unified_diff(a, b, "a", "b", context=1)
    assert "\n 9\n" in narrow and "\n 7\n" not in narrow
    assert diff_stats(narrow) == {"added": 1, "removed": 1}


def test_adds_and_removes() -> None:
    assert diff_stats(unified_diff("a\n", "a\nb\nc\n", "x", "y")) == {"added": 2, "removed": 0}
    assert diff_stats(unified_diff("a\nb\n", "", "x", "y")) == {"added": 0, "removed": 2}


def test_parse_rfc3164() -> None:
    p = parse_line("<34>Oct 11 22:14:15 mymachine su[12]: 'su root' failed", NOW)
    assert (p.facility, p.severity, p.host, p.app) == ("auth", 2, "mymachine", "su")
    assert p.message == "'su root' failed"
    assert p.ts == datetime(2026, 10, 11, 22, 14, 15, tzinfo=UTC)


def test_parse_rfc5424() -> None:
    line = '<165>1 2026-12-02T10:00:00Z host1 app1 77 ID47 [x@1 a="b"] hello there'
    p = parse_line(line, NOW)
    assert (p.facility, p.severity, p.host, p.app) == ("local4", 5, "host1", "app1")
    assert p.message == "hello there"
    assert p.ts == datetime(2026, 12, 2, 10, 0, tzinfo=UTC)


def test_parse_garbage() -> None:
    p = parse_line("just some text", NOW)
    assert (p.severity, p.facility, p.app, p.message) == (6, "", "", "just some text")
    assert parse_line("<999>x", NOW).severity == 6
