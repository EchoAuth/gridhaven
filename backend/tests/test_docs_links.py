from gridhaven.docs.links import extract_links, slugify


def test_slugify() -> None:
    assert slugify("  Café  Zürich -- NAS!! ") == "cafe-zurich-nas"
    assert slugify("!!!") == ""
    assert len(slugify("a" * 300)) == 120


def test_extract_links_basic() -> None:
    md = "see [[Page B]] and [[nas|the NAS]] and [[Page B]] again"
    assert extract_links(md) == ["page-b", "nas"]


def test_extract_links_ignores_code() -> None:
    md = "`[[inline]]` and\n```\n[[fenced]]\n```\n~~~\n[[tilde]]\n~~~\n[[real]]"
    assert extract_links(md) == ["real"]


def test_extract_links_empty_target() -> None:
    assert extract_links("[[ ]] [[|x]]") == []
