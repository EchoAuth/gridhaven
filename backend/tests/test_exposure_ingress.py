import pytest

from gridhaven.exposure.ingress import IngressError, parse_ingress

FIXTURE = """
tunnel: abc
ingress:
  - hostname: Grafana.example.home
    service: http://192.168.20.11:3000
  - hostname: ssh.example.home.
    service: ssh://192.168.20.20:22
  - hostname: files.example.home
    service: https://nas-01
  - service: http_status:404
"""


def test_parses_hostnames_and_skips_catch_all() -> None:
    result = parse_ingress(FIXTURE)
    assert result.errors == []
    got = [(e.hostname, e.host, e.port, e.protocol) for e in result.entries]
    assert got == [
        ("grafana.example.home", "192.168.20.11", 3000, "http"),
        ("ssh.example.home", "192.168.20.20", 22, "tcp"),
        ("files.example.home", "nas-01", 443, "https"),
    ]


def test_bad_entries_are_reported_not_raised() -> None:
    result = parse_ingress("ingress:\n  - hostname: a.x\n    service: nonsense\n  - 5\n")
    assert result.entries == []
    assert [i for i, _ in result.errors] == [0, 1]


@pytest.mark.parametrize("content", ["a: [", "just text", "- 1\n- 2", "ingress: nope", ""])
def test_not_a_config_raises(content: str) -> None:
    with pytest.raises(IngressError):
        parse_ingress(content)
