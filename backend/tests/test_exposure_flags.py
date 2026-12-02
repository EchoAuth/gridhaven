from gridhaven.exposure.flags import compute_flags


def flags(**kw):  # type: ignore[no-untyped-def]
    base = {
        "kind": "port_forward",
        "hostname": "",
        "external_port": 8080,
        "internal_port": 80,
        "node_id": 1,
        "intended": True,
        "domains": ["example.home"],
    }
    return compute_flags(**(base | kw))


def test_clean_exposure_has_no_flags() -> None:
    assert flags() == []


def test_unintended_and_no_target() -> None:
    assert flags(intended=False, node_id=None) == ["unintended", "no_target"]


def test_admin_ports_either_side() -> None:
    assert flags(external_port=22) == ["admin_port"]
    assert flags(internal_port=3389) == ["admin_port"]


def test_admin_hostname_prefix() -> None:
    assert "admin_port" in flags(kind="tunnel", hostname="pve.example.home")
    assert "admin_port" not in flags(kind="tunnel", hostname="grafana.example.home")


def test_unknown_domain_only_for_tunnels() -> None:
    assert flags(kind="tunnel", hostname="a.other.test") == ["unknown_domain"]
    assert flags(kind="tunnel", hostname="example.home") == []
    assert flags(kind="tunnel", hostname="a.notexample.home") == ["unknown_domain"]
    assert flags(kind="other", hostname="a.other.test") == []
