import json

import pytest

from gridhaven.imports.parse import ImportTooLargeError, ParseError, parse_csv, parse_json


def test_csv_bom_semicolon_mixed_case_and_unknown_column() -> None:
    text = "﻿Label;TYPE;IP;Rack\nweb-1;vm;10.0.0.5;A1\n"
    parsed = parse_csv(text)
    assert parsed.warnings == ["unknown column: rack"]
    (row,) = parsed.rows
    assert (row.row, row.label, row.type, row.ip, row.errors) == (2, "web-1", "vm", "10.0.0.5", [])


def test_csv_defaults_and_row_numbers() -> None:
    parsed = parse_csv("label,notes\na,x\n\nb,y\n")
    assert [r.row for r in parsed.rows] == [2, 4]
    assert parsed.rows[0].type == ""


def test_invalid_fields_give_row_errors() -> None:
    parsed = parse_csv(
        "label,type,ip,mac\na,toaster,999.1.1.1,zz:zz\nb,,10.0.0.1,AA-BB-CC-DD-EE-FF\n"
    )
    bad, ok = parsed.rows
    assert {e.split(":")[0] for e in bad.errors} == {"type", "ip", "mac"}
    assert ok.errors == [] and ok.mac == "aa:bb:cc:dd:ee:ff"


def test_label_length_and_empty() -> None:
    parsed = parse_csv(f'label\n{"x" * 121}\n" "\n,\n')
    assert len(parsed.rows) == 1 and parsed.rows[0].errors[0].startswith("label:")


@pytest.mark.parametrize("text", ["", "   \n", "name,ip\na,1.1.1.1\n"])
def test_csv_without_header_or_label_column(text: str) -> None:
    with pytest.raises(ParseError):
        parse_csv(text)


def test_json_object_and_bare_array() -> None:
    obj = parse_json(
        json.dumps(
            {"nodes": [{"label": "a", "color": "red"}], "links": [{"source": "a", "target": "b"}]}
        )
    )
    assert obj.rows[0].row == 1 and obj.warnings == ["unknown field: color"]
    assert obj.links[0].source == "a"
    assert parse_json('[{"label": "a"}]').rows[0].label == "a"


def test_json_errors() -> None:
    with pytest.raises(ParseError, match="malformed JSON"):
        parse_json("{nope")
    with pytest.raises(ParseError):
        parse_json('"text"')
    parsed = parse_json('[{"label": "a", "ip": "nope", "type": "x"}, 5, {"label": 7, "mac": 1}]')
    assert parsed.rows[0].errors and parsed.rows[1].errors
    assert any(e.startswith("mac:") for e in parsed.rows[2].errors)


def test_limits() -> None:
    with pytest.raises(ImportTooLargeError):
        parse_csv("label\n" + "a" * 1_000_001)
    with pytest.raises(ImportTooLargeError):
        parse_csv("label\n" + "a\n" * 2001)
    with pytest.raises(ImportTooLargeError):
        parse_json(json.dumps([{"label": "a"}] * 2001))
