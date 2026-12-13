# The runner handles arbitrary JSON and calls the private JSON entry points.
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportUnknownMemberType=false, reportPrivateUsage=false
"""The Python conformance runner (`conformance/README.md`, *Runners*; task C.5).

Every vector runs twice:

- `json`: through the binding's JSON entry points (private until task D.1),
  which checks that documents and errors cross into Python intact;
- `native`: the input is converted into native Python values (`Decimal`,
  `datetime`, `dict`, ...), conditions and rules are built with `F`, `Const`,
  operators and `Rule`, and the results come back through the Python API. This
  run tests the binding's own code: construction, data reading and results.

`read` vectors, about the document reader, have only the `json` run; rule
texts (`rules_text`, `spec/text.md`) are read with `cleanrules.loads` and
compared with their document and canonical text. Text renderings of
explanations and summaries (`text` in their vectors) arrive with task D.2b.

Bundles (`spec/bundles.md`, `format/bundles/*`) run on both: `read` vectors
through `_read_document` (`json`) and through `cleanrules.loads`, `dumps` and
the `Bundle` properties (`native`); `bundle` vectors make a bundle with
`_make_bundle` or `cleanrules.Bundle`, and `bundle_compare` vectors compare
with `_compare_bundles` or `Bundle.compare`. A `current_engine` vector, and
the expected document of a `bundle` vector, name this engine's version
(`cleanrules.__version__`).

Audits (`spec/audit.md`) run on both routes but for documents other than
rule sets and tables, which only the `json` route audits (`run_audit`).

Case files (`spec/tests.md`, `format/cases/*`) run on both routes: `read`
vectors through `_read_document` (`json`) and through `cleanrules.loads` and
`dumps`, rebuilding the file with `Cases`, `Case` and `Expectation`
(`native`); `canonical` vectors as any other document.

Test runs (`spec/tests.md`, *Running cases*, `tests/*`) run through
`_test_run`, which reads the vector's documents (`json`), and through
`RuleSet.iter_test`, `DecisionTable.iter_test` or `Bundle.iter_test` with case
files built in Python (`native`); both compare the test run with its errors
reduced to their compared fields, as the core's runner does. `statistics`
vectors run the same way with `statistics=True` and compare the run's
statistics, checking the `Statistics` objects against their JSON form.

Test comparisons (`spec/comparison.md`, `comparison/*`) run through
`_test_comparison`, which reads both sides' documents (`json`), and through
`diff` of the rules or bundle of side `a` built in Python (`native`),
side `b`'s run limits as `other_limits` when they differ; both compare the
comparison with each side's errors reduced to their compared fields, and the
native route checks the `TestComparison` objects against their JSON form.
"""

from __future__ import annotations

import copy
import datetime as dt
import functools
import json
import math
import operator
import zoneinfo
from collections.abc import Callable, Mapping
from decimal import Decimal
from pathlib import Path
from typing import Any, TypedDict, cast

import cleanrules
import pytest
from cleanrules import (
    CleanRulesError,
    Const,
    Expr,
    Field,
    Rule,
    RuleSet,
    _cleanrules,  # pyright: ignore[reportPrivateUsage]
    evaluate_tree,
    evaluate_value_tree,
)

VECTORS = Path(__file__).resolve().parents[3] / "conformance" / "vectors"


class Number(str):
    """A JSON number as written, so that `1.0`, `1` and `1e-7` keep their text."""

    __slots__ = ()


def load(text: str) -> Any:
    return json.loads(text, parse_int=Number, parse_float=Number)


def dumps(value: Any) -> str:
    """Compact JSON, numbers written exactly as they were read."""
    if isinstance(value, Number):
        return str.__str__(value)
    if isinstance(value, dict):
        items = cast(dict[str, Any], value).items()
        return (
            "{"
            + ",".join(f"{json.dumps(k, ensure_ascii=False)}:{dumps(v)}" for k, v in items)
            + "}"
        )
    if isinstance(value, list):
        return "[" + ",".join(dumps(item) for item in cast(list[Any], value)) + "]"
    return json.dumps(value, ensure_ascii=False)


def typed(value: Any) -> Any:
    """Numbers as `int` (no fraction, no exponent) or `float`, as `json-format.md` reads them."""
    if isinstance(value, Number):
        text = str.__str__(value)
        return float(text) if any(c in text for c in ".eE") else int(text)
    if isinstance(value, dict):
        return {k: typed(v) for k, v in cast(dict[str, Any], value).items()}
    if isinstance(value, list):
        return [typed(item) for item in cast(list[Any], value)]
    return value


# --- Comparing ------------------------------------------------------------------------


def strip_detail(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: strip_detail(v) for k, v in cast(dict[str, Any], value).items() if k != "detail"}
    if isinstance(value, list):
        return [strip_detail(item) for item in cast(list[Any], value)]
    return value


def same(actual: Any, expected: Any) -> bool:
    """Equality of JSON trees as `json-format.md` (*Comparing documents*) defines it."""
    if isinstance(expected, dict) and "$opaque" in expected:
        return isinstance(actual, dict) and "$opaque" in actual
    if isinstance(expected, bool) or isinstance(actual, bool):
        return type(actual) is type(expected) and actual == expected
    if isinstance(expected, float) or isinstance(actual, float):
        return (
            type(actual) is float
            and type(expected) is float
            and actual == expected
            and math.copysign(1, actual) == math.copysign(1, expected)
        )
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            return False
        a, e = cast(dict[str, Any], actual), cast(dict[str, Any], expected)
        # Members have no order (`json-format.md`, *Objects*).
        return a.keys() == e.keys() and all(same(a[k], e[k]) for k in e)
    if isinstance(expected, list):
        if not isinstance(actual, list):
            return False
        a, e = cast(list[Any], actual), cast(list[Any], expected)
        return len(a) == len(e) and all(same(x, y) for x, y in zip(a, e, strict=True))
    return type(actual) is type(expected) and actual == expected


# `name` for `limit_exceeded` beyond `max_values`, which evaluation raises.
COMPARED = ("rule", "path", "types", "rules", "row", "name")


def error_dict(error: CleanRulesError, fields: tuple[str, ...]) -> dict[str, Any]:
    """The code and the compared context fields of an error (`spec/errors.md`)."""
    out: dict[str, Any] = {"code": error.code}
    for field in fields:
        value = getattr(error, field)
        if value is None or value == ():
            continue
        out[field] = list(value) if isinstance(value, tuple) else value
    return out


def check_error(error: CleanRulesError, expected: dict[str, Any], *, read: bool) -> None:
    if read:
        # Reading errors compare the code and the location given.
        actual = error_dict(error, ("pointer", "line", "column", "name"))
        for key, value in expected.items():
            assert same(actual.get(key), value), f"{key}: got {actual}, expected {expected}"
        return
    actual = error_dict(error, COMPARED)
    assert set(actual) == set(expected), f"got {actual}, expected {expected}"
    for key, value in expected.items():
        assert same(actual[key], value), f"{key}: got {actual}, expected {expected}"


def expect_result(
    produce: Callable[[], Any], expect: dict[str, Any], key: str, read: bool = False
) -> None:
    error = expect.get("error")
    try:
        actual = produce()
    except CleanRulesError as raised:
        if error is None:
            raise
        check_error(raised, typed(error), read=read)
        return
    assert error is None, f"expected the error {error}, got {actual}"
    wanted = strip_detail(typed(expect[key]))
    got = strip_detail(actual)
    assert same(got, wanted), f"\ngot  {json.dumps(got)}\nwant {json.dumps(wanted)}"


# --- Native values and nodes ----------------------------------------------------------


def datetime_value(text: str) -> dt.datetime:
    """A `$datetime`: naive, with an offset, or with an RFC 9557 zone name."""
    zone = None
    if text.endswith("]"):
        text, zone = text[:-1].split("[")
    value = dt.datetime.fromisoformat(text)
    if zone is None or value.tzinfo is None:
        return value
    try:
        named = value.astimezone(zoneinfo.ZoneInfo(zone))
    except zoneinfo.ZoneInfoNotFoundError:
        return value
    # The zone is kept only where its offset agrees, as the core does.
    return named if named.utcoffset() == value.utcoffset() else value


def native(value: Any) -> Any:
    """A JSON value of the format as a native Python value (`spec/data-model.md`)."""
    if isinstance(value, Number):
        return typed(value)
    if isinstance(value, list):
        return [native(item) for item in cast(list[Any], value)]
    if not isinstance(value, dict):
        return value
    data = cast(dict[str, Any], value)
    if len(data) == 1:
        ((key, inner),) = data.items()
        if key == "$int":
            return int(inner)
        if key == "$float":
            return float(inner)
        if key == "$decimal":
            return Decimal(inner)
        if key == "$date":
            return dt.date.fromisoformat(inner)
        if key == "$datetime":
            return datetime_value(inner)
        if key == "$map":
            return {k: native(v) for k, v in cast(dict[str, Any], inner).items()}
    return {k: native(v) for k, v in data.items()}


COMPARE: dict[str, Callable[[Any, Any], Expr]] = {
    "eq": operator.eq,
    "ne": operator.ne,
    "lt": operator.lt,
    "le": operator.le,
    "gt": operator.gt,
    "ge": operator.ge,
    "add": operator.add,
    "sub": operator.sub,
    "mul": operator.mul,
    "div": operator.truediv,
}


def build(node: dict[str, Any]) -> Expr:
    """A condition or value node of the format, built with the Python API."""
    op = node["op"]
    if op == "field":
        return Field(*typed(node["path"]))
    if op == "const":
        return Const(native(node["value"]))
    if op in COMPARE:
        return COMPARE[op](build(node["left"]), build(node["right"]))
    if op in ("and", "or"):
        combine = operator.and_ if op == "and" else operator.or_
        return functools.reduce(combine, [build(item) for item in node["operands"]])
    operand = build(node["operand"])
    if op == "not":
        return ~operand
    if op == "in":
        return operand.is_in([native(v) for v in node["values"]])
    if op == "between":
        return operand.between(
            build(node["low"]), build(node["high"]), closed=node.get("closed", "both")
        )
    if op == "is_null":
        return operand.is_null()
    if op == "matches":
        return operand.matches(node["pattern"])
    if op in ("starts_with", "ends_with", "contains"):
        return getattr(operand, op)(node["text"])
    if op == "abs":
        return abs(operand)
    if op == "neg":
        return -operand
    if op == "round":
        mode, scale = node.get("mode", "half_even"), typed(node["scale"])
        return round(operand, scale) if mode == "half_even" else operand.round(scale, mode)
    raise AssertionError(f"unknown op {op}")


def build_ruleset(content: dict[str, Any]) -> RuleSet:
    rules = [
        Rule(
            rule["name"],
            build(rule["when"]),
            {key: build(value) for key, value in rule.get("then", {}).items()},
            id=rule.get("id"),
            priority=typed(rule.get("priority", Number("0"))),
            tags=rule.get("tags", ()),
            description=rule.get("description"),
            metadata=native(rule.get("metadata", {})),
            do=rule.get("do"),
        )
        for rule in content["rules"]
    ]
    return RuleSet(
        rules,
        hit_policy=content.get("hit_policy", "first"),
        aggregate=content.get("aggregate"),
        logic=content.get("logic", "boolean"),
        strict=bool(content.get("strict", False)),
    )


# --- Running ---------------------------------------------------------------------------


class Limits(TypedDict, total=False):
    """A vector's limits, as `loads` takes them."""

    max_size: int
    max_nesting: int
    max_depth: int
    max_table_size: int
    max_path_segments: int


def run_text(given: dict[str, Any], expect: dict[str, Any], limits: Limits) -> None:
    """Read a rule text, or write a document as text (`spec/text.md`)."""
    source, fmt = (
        (given["rules_text"], "text")
        if "rules_text" in given
        else (dumps(given["document"]), "json")
    )

    def read_and_write() -> dict[str, Any]:
        read = cleanrules.loads(source, format=fmt, **limits)
        out: dict[str, Any] = {}
        if "document" in expect:
            out["document"] = json.loads(cleanrules.dumps(read))
        if "printed" in expect or "write" in given:
            out["printed"] = cleanrules.dumps(read, format="text")
        return out

    wanted = {key: expect[key] for key in ("document", "printed") if key in expect}
    expect_result(
        read_and_write,
        {"error": expect["error"]} if "error" in expect else {"read": wanted},
        "read",
        read=True,
    )


def run_table(given: dict[str, Any], expect: dict[str, Any], limits: Limits) -> None:
    """Read or build a decision table and write it back as a document, as CSV and compiled."""
    if "table_csv" in given:
        source, fmt = given["table_csv"], "csv"
    elif "yaml" in given:
        source, fmt = given["yaml"], "yaml"
    else:
        source, fmt = dumps(given.get("document", {})), "json"

    def table() -> cleanrules.DecisionTable:
        grid = given.get("table_grid")
        if grid is None:
            read = cleanrules.loads(source, format=fmt, **limits)
            assert isinstance(read, cleanrules.DecisionTable)
            return read
        # Strings are text and other items values (`spec/tables.md`, *Grids*).
        settings = {
            key: grid[key] for key in ("hit_policy", "aggregate", "logic", "strict") if key in grid
        }
        return cleanrules.DecisionTable(
            grid["header"],
            [[native(cell) for cell in row] for row in grid["rows"]],
            **settings,
            max_table_size=limits.get("max_table_size"),
            max_path_segments=limits.get("max_path_segments"),
        )

    def read_and_write() -> dict[str, Any]:
        table_read = table()
        out: dict[str, Any] = {}
        if "document" in expect:
            out["document"] = json.loads(cleanrules.dumps(table_read))
        if "csv" in expect:
            out["csv"] = cleanrules.dumps(table_read, format="csv")
        if "compiled" in expect:
            out["compiled"] = json.loads(cleanrules.dumps(table_read.ruleset))["ruleset"]
        return out

    wanted = {key: expect[key] for key in ("document", "csv", "compiled") if key in expect}
    expect_result(
        read_and_write,
        {"error": expect["error"]} if "error" in expect else {"read": wanted},
        "read",
        read=True,
    )


# Members of an agent error not compared (`conformance/README.md`, *Comparing*).
AGENT_FREE = ("message", "hint", "cause", "node", "operation", "reason")


def agent_error(error: dict[str, Any]) -> dict[str, Any]:
    """An agent error without its free text, after checking its hint (`spec/agents.md`)."""
    assert isinstance(error.get("hint"), str) and error["hint"], f"no hint in {error}"
    return {k: v for k, v in error.items() if k not in AGENT_FREE}


def run_tool(vector: dict[str, Any], route: str) -> None:
    """Run a `tool` vector with `cleanrules.Catalog`.

    Rule sets are read from JSON (`json`) or built with the Python API
    (`native`), and the arguments are JSON text (`json`) or Python data (`native`).
    """
    given, expect = vector["given"], vector["expect"]
    contents = given.get("rulesets", {})
    if route == "json":
        rulesets = {
            name: cast(
                RuleSet, cleanrules.loads(dumps({"version": Number("1"), "ruleset": content}))
            )
            for name, content in contents.items()
        }
        arguments: Any = given.get("arguments_text", None)
        if arguments is None:
            arguments = dumps(given["arguments"])
    else:
        rulesets = {name: build_ruleset(content) for name, content in contents.items()}
        arguments = given.get("arguments_text", None)
        if arguments is None:
            # Python data where it is a mapping; anything else only JSON text holds.
            given_arguments = given["arguments"]
            is_mapping = isinstance(given_arguments, dict)
            arguments = typed(given_arguments) if is_mapping else dumps(given_arguments)
    result = cleanrules.Catalog(rulesets).call(given["tool"], arguments)
    if "error" in expect:
        assert result.is_error, f"expected the error {expect['error']}, got {result.content}"
        actual = agent_error(result.content["error"])
        wanted = typed(expect["error"])
        assert set(actual) == set(wanted), f"got {actual}, expected {wanted}"
        assert all(same(actual[k], wanted[k]) for k in wanted), f"got {actual}, expected {wanted}"
        return
    assert not result.is_error, f"unexpected tool error {result.content}"
    got = dict(result.content)
    if "error" in got:
        got["error"] = agent_error(got["error"])
    wanted = typed(expect["output"])
    assert same(got, wanted), f"\ngot  {json.dumps(got)}\nwant {json.dumps(wanted)}"


def run_canonical(given: dict[str, Any], expect: dict[str, Any], *, built: bool) -> None:
    """Canonical bytes and digests (`spec/json-format.md`, *Canonical bytes*, *Digests*).

    The document is read with `loads`, or, on the native run, built in code
    from its content (a decision table is read: it is built from grids only).
    """
    document = given.get("document") or load(given["text"])
    if built and "condition" in document:
        value: Any = build(document["condition"])
    elif built and "rule" in document:
        value = build_ruleset({"rules": [document["rule"]]}).rules[0]
    elif built and "ruleset" in document:
        value = build_ruleset(document["ruleset"])
    else:
        value = cleanrules.loads(given.get("text") or dumps(document))
    canonical = cleanrules.canonical_bytes(value)
    assert canonical.decode("utf-8") == expect["canonical"], canonical
    assert cleanrules.digest(value) == expect["digest"]
    # The bytes read back as the same document.
    assert cleanrules.canonical_bytes(cleanrules.loads(canonical)) == canonical
    if isinstance(value, cleanrules.Bundle):
        assert value.ruleset_digest == expect["ruleset_digest"]
        ruleset: cleanrules.RuleSet | None = value.ruleset
    elif isinstance(value, cleanrules.RuleSet):
        ruleset = value
    elif isinstance(value, cleanrules.Rule):
        ruleset = cleanrules.RuleSet([value])
    elif isinstance(value, cleanrules.DecisionTable):
        ruleset = value.ruleset
    else:
        ruleset = None
    wanted = expect.get("ruleset_digest")
    assert (None if ruleset is None else cleanrules.digest(ruleset)) == wanted


# --- Audits -----------------------------------------------------------------------------


def shown(
    code: str, severity: str, rules: list[str], witness: Any, evaluate: Callable[[], Any]
) -> bool:
    """Whether a diagnostic's witness shows it (`spec/audit.md`, *Witnesses*).

    `evaluate` evaluates the witness with the audited rule set and gives the
    names of the rules that fired. An `overlap` of severity `error` raises
    `hit_policy_error` naming both its rules; any other `overlap` is a
    decision in which both fire; a `gap` a decision in which none fires. Only
    those two codes have a witness.
    """
    if code not in ("overlap", "gap"):
        return witness is None
    if witness is None:
        return False
    try:
        fired = evaluate()
    except CleanRulesError as error:
        return (
            code == "overlap"
            and severity == "error"
            and error.code == "hit_policy_error"
            and all(rule in (error.rules or ()) for rule in rules)
        )
    if code == "gap":
        return not fired
    return severity != "error" and all(rule in fired for rule in rules)


def without_free_text(content: dict[str, Any]) -> dict[str, Any]:
    """An audit's content without the `message` and `witness` of its diagnostics."""
    out = dict(content)
    out["diagnostics"] = [
        {k: v for k, v in d.items() if k not in ("message", "witness")}
        for d in content["diagnostics"]
    ]
    return out


def audits_document(vector: dict[str, Any]) -> bool:
    """An `audit` vector whose document holds neither a rule set nor a decision table."""
    document = vector["given"]["document"]
    return "ruleset" not in document and "decision_table" not in document


AUDIT_DOCUMENT_SKIP = (
    "the Python API audits rule sets and decision tables (RuleSet.audit, DecisionTable.audit):"
    " audits of other documents (a bundle, a rule, a condition, a case file) run in the json"
    " route, through the core's audit_document"
)


def run_audit(vector: dict[str, Any], route: str) -> None:
    """An `audit` vector: the report, with each witness checked by the rule set's evaluation.

    `json` audits the document through `_audit` (the core's `audit_document`:
    a rule set, a table, a bundle or a rule) and evaluates each witness, in
    the JSON encoding, with `_evaluate` and the rule set the document gives;
    `native` builds the rule set with the
    Python API (a decision table is read), audits it with `RuleSet.audit` or
    `DecisionTable.audit`, and evaluates each witness, as Python data, with
    `RuleSet.evaluate`.
    """
    given, expect = vector["given"], vector["expect"]
    limits = {name: int(value) for name, value in given.get("limits", {}).items()}
    carry = bool(given.get("ruleset_digest", False))
    document = given["document"]
    failures: list[str] = []
    if route == "json":
        # The core's `audit_document`: any document; an error is the vector's.
        try:
            content_text, ruleset_text = _cleanrules._audit(  # pyright: ignore[reportPrivateUsage]
                dumps(document), **limits, ruleset_digest=carry
            )
        except CleanRulesError as raised:
            assert "error" in expect, f"unexpected {raised.code}: {raised}"
            check_error(raised, typed(expect["error"]), read=True)
            return
        assert "error" not in expect, f"expected the error {expect['error']}"
        content = json.loads(content_text)
        kind = next(key for key in document if key != "version")
        if kind in ("bundle", "rule"):
            assert content.get("document") == kind, content.get("document")

        def evaluate_json(witness: Any) -> set[str]:
            decision = json.loads(
                _cleanrules._evaluate(ruleset_text, json.dumps(witness))  # pyright: ignore[reportPrivateUsage]
            )
            return {r["rule"] for r in decision["results"] if r["fired"]}

        for d in content["diagnostics"]:
            witness = d.get("witness")
            evaluate = functools.partial(evaluate_json, witness)
            if not shown(d["code"], d["severity"], d["rules"], witness, evaluate):
                failures.append(f"the witness does not show {d}")
    else:
        rules: cleanrules.RuleSet | cleanrules.DecisionTable = (
            build_ruleset(document["ruleset"])
            if "ruleset" in document
            else cast(cleanrules.DecisionTable, cleanrules.loads(dumps(document)))
        )
        report = rules.audit(**limits, ruleset_digest=carry)
        ruleset = rules if isinstance(rules, cleanrules.RuleSet) else rules.ruleset

        def evaluate_native(witness: Any) -> set[str]:
            return {r.rule.name for r in ruleset.evaluate(witness).results if r.fired}

        for d in report.diagnostics:
            evaluate = functools.partial(evaluate_native, d.witness)
            if not shown(d.code, d.severity, list(d.rules), d.witness, evaluate):
                failures.append(f"the witness does not show {d!r}")
        content = report.to_dict()["audit"]
        check_audit(report, content)
    assert not failures, "\n".join(failures)
    wanted = typed(expect["audit"])
    got = without_free_text(content)
    assert same(got, wanted), f"\ngot  {json.dumps(got)}\nwant {json.dumps(wanted)}"


def check_audit(report: cleanrules.Audit, content: dict[str, Any]) -> None:
    """The attributes of an audit agree with its JSON form."""
    assert report.source == content["source"]
    assert report.document == content.get("document")
    assert report.hit_policy == content["hit_policy"]
    assert report.logic == content["logic"]
    assert report.strict == content.get("strict", False)
    assert report.ruleset_digest == content.get("ruleset_digest")
    assert report.limits == cleanrules.AuditLimits(**content["limits"])
    rules = [
        {k: v for k, v in (("name", r.name), ("id", r.id), ("row", r.row)) if v is not None}
        for r in report.rules
    ]
    assert rules == content["rules"]
    assert [{"check": c.check, "status": c.status} for c in report.checks] == content["checks"]
    for check in content["checks"]:
        assert report.status(check["check"]) == check["status"]
    for n, item in zip(report.not_modelled, content["not_modelled"], strict=True):
        assert (n.rule, n.op, n.pointer, n.limit) == (
            item["rule"],
            item["op"],
            item["pointer"],
            item.get("limit"),
        )
    for u, item in zip(report.undecided, content["undecided"], strict=True):
        assert (u.check, list(u.rules), u.reason, u.limit, u.remaining) == (
            item["check"],
            item["rules"],
            item["reason"],
            item.get("limit"),
            item.get("remaining"),
        )
    severities = {d.severity for d in report.diagnostics}
    for d, item in zip(report.diagnostics, content["diagnostics"], strict=True):
        assert (d.code, d.severity, list(d.rules), d.message) == (
            item["code"],
            item["severity"],
            item["rules"],
            item["message"],
        )
        assert d.pointer == item.get("pointer")
        assert d.path == (None if "path" not in item else tuple(item["path"]))
        assert list(d.groups) == item.get("groups", [])
        assert (d.witness is None) == ("witness" not in item)
    # Severities by seriousness (`spec/audit.md`, *JSON*, *Extensions*).
    rank = {"info": 0, "warning": 1, "error": 2}
    worst = max(severities, key=rank.__getitem__, default=None)
    assert report.max_severity == worst
    for severity in cleanrules.Severity:
        assert report.at_least(severity) == (worst is not None and rank[worst] >= rank[severity])
    text = str(report)
    assert text.startswith("Audit of a "), text
    assert ("No findings." in text) == (not report.diagnostics)


# --- Bundles ----------------------------------------------------------------------------


def is_bundle_vector(vector: dict[str, Any]) -> bool:
    return str(vector["id"]).startswith("format/bundles/")


def this_engine(document: Any) -> Any:
    """A copy of a bundle document that names this engine's version (`current_engine`)."""
    fixed = copy.deepcopy(document)
    engine = fixed.get("bundle", {}).get("engine") if isinstance(fixed, dict) else None
    if isinstance(engine, dict) and "version" in engine:
        engine["version"] = cleanrules.__version__
    return fixed


def bundle_limits(given: dict[str, Any]) -> dict[str, int]:
    return {name: int(value) for name, value in given.get("limits", {}).items()}


def check_bundle(bundle: cleanrules.Bundle, document: dict[str, Any]) -> None:
    """The properties of a bundle agree with its document as written."""
    content = document["bundle"]
    assert bundle.id == content["id"]
    assert bundle.revision == content["revision"]
    assert bundle.ruleset_digest == content["ruleset_digest"]
    assert bundle.ruleset_digest == cleanrules.digest(bundle.ruleset)
    held = "decision_table" if "decision_table" in content else "ruleset"
    assert isinstance(
        bundle.rules, cleanrules.DecisionTable if held == "decision_table" else cleanrules.RuleSet
    )
    engine = bundle.engine
    assert engine.name == content["engine"]["name"]
    assert engine.version == content["engine"]["version"]
    assert engine.limits.to_dict() == content["engine"]["limits"]
    assert engine.is_current == (
        engine.name == "cleanrules" and engine.version == cleanrules.__version__
    )
    assert same(bundle.contract, content["contract"])
    cases = [{"path": case.path, "digest": case.digest} for case in bundle.cases]
    assert cases == content.get("cases", [])
    # The bytes read back as the same bundle, in JSON and YAML.
    assert cleanrules.loads(cleanrules.canonical_bytes(bundle)) == bundle
    assert cleanrules.loads(cleanrules.dumps(bundle, format="yaml"), format="yaml") == bundle


def run_read_bundle(vector: dict[str, Any], route: str) -> None:
    """A `read` vector of a bundle: read, then written back."""
    given, expect = vector["given"], vector["expect"]
    current = bool(given.get("current_engine", False))
    fmt: Any = "yaml" if "yaml" in given else "json"
    if "yaml" in given:
        source = given["yaml"]
    else:
        document = given["document"]
        source = dumps(this_engine(document) if current else document)
    wanted = dict(expect)
    if current and "document" in wanted:
        wanted["document"] = this_engine(wanted["document"])

    def read() -> Any:
        if route == "json":
            return json.loads(_cleanrules._read_document(source, format=fmt))  # pyright: ignore[reportPrivateUsage]
        bundle = cleanrules.loads(source, format=fmt)
        assert isinstance(bundle, cleanrules.Bundle), f"read {bundle!r}"
        written = json.loads(cleanrules.dumps(bundle))
        check_bundle(bundle, written)
        return written

    expect_result(read, wanted, "document", read=True)


def run_make_bundle(vector: dict[str, Any], route: str) -> None:
    """A `bundle` vector: make a bundle with this engine, write it, read it back."""
    given, expect = vector["given"], vector["expect"]
    limits = bundle_limits(given)
    cases = [(case["path"], case["text"]) for case in given.get("cases", [])]
    wanted = dict(expect)
    if "document" in wanted:
        wanted["document"] = this_engine(wanted["document"])

    def make() -> Any:
        if route == "json":
            text = _cleanrules._make_bundle(  # pyright: ignore[reportPrivateUsage]
                dumps(given["document"]), given["id"], given["revision"], cases, **limits
            )
            return json.loads(text)
        content = given["document"]
        rules: Any = (
            build_ruleset(content["ruleset"])
            if "ruleset" in content
            else cleanrules.loads(dumps(content))
        )
        bundle = cleanrules.Bundle(
            rules,
            id=given["id"],
            revision=given["revision"],
            cases=cases,
            max_size=limits.get("max_size"),
            max_nesting=limits.get("max_nesting"),
            max_depth=limits.get("max_depth"),
            max_path_segments=limits.get("max_path_segments"),
            max_table_size=limits.get("max_table_size"),
            max_values=limits.get("max_values"),
        )
        written = json.loads(cleanrules.dumps(bundle))
        # This engine reads what it made, verifying its digest and contract.
        again = cleanrules.loads(cleanrules.dumps(bundle))
        assert again == bundle and json.loads(cleanrules.dumps(again)) == written
        check_bundle(bundle, written)
        for path, text in cases:
            assert bundle.case_digest_matches(path, text)
        return written

    # Errors are compared by their code only.
    expect_result(make, wanted, "document", read=True)


def run_compare_bundles(vector: dict[str, Any], route: str) -> None:
    """A `bundle_compare` vector: read both bundles, compare `a` with `b`."""
    given, expect = vector["given"], vector["expect"]
    a, b = dumps(given["a"]), dumps(given["b"])
    if route == "json":
        forth = json.loads(_cleanrules._compare_bundles(a, b))  # pyright: ignore[reportPrivateUsage]
        back = json.loads(_cleanrules._compare_bundles(b, a))  # pyright: ignore[reportPrivateUsage]
    else:
        first, second = cleanrules.loads(a), cleanrules.loads(b)
        assert isinstance(first, cleanrules.Bundle) and isinstance(second, cleanrules.Bundle)
        comparison = first.compare(second)
        assert comparison.identical == (first == second)
        forth, back = comparison.to_dict(), second.compare(first).to_dict()
    # Symmetric, but for which bundle is first.
    assert back == forth, f"not symmetric: {forth} and {back}"
    expect_result(lambda: forth, expect, "comparison")


def is_case_file_vector(vector: dict[str, Any]) -> bool:
    return str(vector["id"]).startswith("format/cases/")


def run_read_case_file(vector: dict[str, Any], route: str) -> None:
    """A `read` vector of a case file, on one route.

    Through the private JSON entry point (`json`), or with `loads` and
    `dumps`, the file rebuilt in Python (`native`). A vector that writes
    another format runs `dumps` on both routes.
    """
    given, expect = vector["given"], vector["expect"]
    fmt: Any = "yaml" if "yaml" in given else "json"
    source = given["yaml"] if "yaml" in given else dumps(given["document"])
    if route == "json" and "write" not in given:
        expect_result(
            lambda: json.loads(_cleanrules._read_document(source, format=fmt)),  # pyright: ignore[reportPrivateUsage]
            expect,
            "document",
            read=True,
        )
        return

    def read() -> Any:
        cases = cleanrules.loads(source, format=fmt)
        assert isinstance(cases, cleanrules.Cases)
        if "write" in given:
            return cleanrules.dumps(cases, format=given["write"])
        document = json.loads(cleanrules.dumps(cases))
        again = rebuild_cases(cases)
        assert again == cases, f"rebuilt {cleanrules.dumps(again)}"
        assert json.loads(cleanrules.dumps(again)) == document
        assert cleanrules.loads(cleanrules.dumps(cases, format="yaml"), format="yaml") == cases
        return document

    expect_result(read, expect, "document", read=True)


def rebuild_cases(cases: cleanrules.Cases) -> cleanrules.Cases:
    """`cases` built again from its attributes, with the Python constructors."""
    items = [
        cleanrules.Case(
            case.id,
            case.input,
            expect=cleanrules.Expectation(
                selected=case.expect.selected,
                output=case.expect.output,
                outputs=case.expect.outputs,
                unknown=case.expect.unknown,
                error=case.expect.error,
            ),
            description=case.description,
        )
        for case in cases
    ]
    return cleanrules.Cases(items, description=cases.description, metadata=cases.metadata)


# --- Test runs -------------------------------------------------------------------------

# The fields of an error that are compared (`spec/errors.md`, *Comparing errors*).
ERROR_FIELDS = (
    "code",
    "pointer",
    "line",
    "column",
    "rule",
    "rules",
    "path",
    "types",
    "row",
    "name",
    "executed",
)


def compared_errors(run: dict[str, Any]) -> dict[str, Any]:
    """A test run's content with each error reduced to its compared fields."""

    def reduce(error: Any) -> Any:
        if not isinstance(error, dict):
            return error
        return {k: v for k, v in cast(dict[str, Any], error).items() if k in ERROR_FIELDS}

    for result in run["results"]:
        if "error" in result:
            result["error"] = reduce(result["error"])
        for mismatch in result.get("mismatches", []):
            if mismatch["key"] == "error" and "actual" in mismatch:
                mismatch["actual"] = reduce(mismatch["actual"])
    return run


def native_cases(document: dict[str, Any]) -> cleanrules.Cases:
    """A case file document's content built with `Cases`, `Case` and `Expectation`."""
    content = document["cases"]
    items: list[cleanrules.Case] = []
    for item in content["items"]:
        given = item.get("expect", {})
        output: Any = None
        if "output" in given:
            output = (
                cleanrules.ExpectedOutput.NOTHING_SELECTED
                if given["output"] is None
                else native(given["output"])
            )
        expect = cleanrules.Expectation(
            selected=given.get("selected"),
            output=output,
            outputs=None if "outputs" not in given else native(given["outputs"]),
            unknown=given.get("unknown"),
            error=given["error"]["code"] if "error" in given else None,
        )
        items.append(
            cleanrules.Case(
                item["id"],
                native(item["input"]),
                expect=expect,
                description=item.get("description"),
            )
        )
    return cleanrules.Cases(
        items, description=content.get("description"), metadata=native(content.get("metadata"))
    )


def vector_limits(given: dict[str, Any]) -> dict[str, int]:
    return {k: int(v) for k, v in given.get("limits", {}).items()}


def vector_files(given: dict[str, Any]) -> list[tuple[str, str]]:
    return [(f["path"], f["text"]) for f in given.get("files", [])]


def counting_cancel(after: Any) -> Callable[[], bool]:
    """A cancel callable that says so when asked after `after` items, or never."""
    asked = 0

    def cancel() -> bool:
        nonlocal asked
        asked += 1
        return after is not None and asked > int(after)

    return cancel


def native_side(given: dict[str, Any]) -> tuple[Any, Any]:
    """The rules of a vector's `document` built in Python, and its case files.

    A rule set is built with `Rule` and `RuleSet`, a table or a bundle read;
    the case files are built with `Cases`, `Case` and `Expectation`, or read
    from `files` with `CaseFile.read`, or for a bundle, a reader of `files`.
    """
    document = given["document"]
    files = vector_files(given)
    if "bundle" in document:
        bundle = cleanrules.loads(dumps(document))
        assert isinstance(bundle, cleanrules.Bundle)
        texts = dict(files)
        return bundle, lambda ref: texts[ref.path]  # pyright: ignore[reportUnknownLambdaType, reportUnknownMemberType]
    rules: Any = (
        build_ruleset(document["ruleset"])
        if "ruleset" in document
        else cleanrules.loads(dumps(document))
    )
    case_files: list[Any] = (
        [native_cases(given["cases"])]
        if "cases" in given
        else [cleanrules.CaseFile.read(text, path=path) for path, text in files]
    )
    return rules, case_files


def json_test_run(given: dict[str, Any], **options: Any) -> dict[str, Any]:
    """A test run vector run through `_test_run`, which reads its documents: its content."""
    return json.loads(
        _cleanrules._test_run(  # pyright: ignore[reportPrivateUsage]
            dumps(given["document"]),
            None if "cases" not in given else dumps(given["cases"]),
            vector_files(given),
            **vector_limits(given),
            **options,
        )
    )


def native_test_run(given: dict[str, Any], **options: Any) -> cleanrules.TestRun:
    """A test run vector run through `iter_test` with rules and cases built in Python."""
    rules, files = native_side(given)
    run = rules.iter_test(files, **vector_limits(given), **options)
    results = list(run)
    report = run.test_run()
    assert run.is_finished and run.remaining == 0
    assert report.results == tuple(results)
    summary = report.summary
    assert summary.total == len(results) == summary.passed + summary.failed + summary.error
    assert summary == run.summary
    assert str(report).startswith("Test run of a ")
    return report


def run_test_run(vector: dict[str, Any], route: str) -> None:
    """A `test_run` vector (`conformance/README.md`): run the cases, compare the test run."""
    given, expect = vector["given"], vector["expect"]
    digest = bool(given.get("ruleset_digest", False))
    after = given.get("cancel_after")
    if route == "json":
        content = json_test_run(
            given, cancel_after=None if after is None else int(after), ruleset_digest=digest
        )
    else:
        report = native_test_run(given, ruleset_digest=digest, cancel=counting_cancel(after))
        content = report.to_dict()["test_run"]
        assert [r.to_dict() for r in report.results] == content["results"]
        assert report.statistics is None
    content = compared_errors(content)
    # The expected `engine.version` is this engine's (`conformance/README.md`).
    wanted = copy.deepcopy(typed(expect["test_run"]))
    wanted["engine"]["version"] = cleanrules.__version__
    assert same(content, wanted), f"\ngot  {json.dumps(content)}\nwant {json.dumps(wanted)}"


def check_statistics(statistics: cleanrules.Statistics, form: dict[str, Any]) -> None:
    """The `Statistics` object against its JSON form, member by member."""
    assert statistics.to_dict() == form
    assert (statistics.cases, statistics.decisions) == (form["cases"], form["decisions"])
    assert len(statistics.rules) == len(form["rules"])
    for rule, written in zip(statistics.rules, form["rules"], strict=True):
        assert (rule.name, rule.id, rule.row, rule.pointer) == (
            written["name"],
            written.get("id"),
            written.get("row"),
            written["pointer"],
        )
        counts = (rule.selected, rule.fired, rule.not_fired, rule.unknown)
        assert counts == (
            written["selected"],
            written["fired"],
            written["not_fired"],
            written["unknown"],
        )
        for condition, item in zip(rule.conditions, written["conditions"], strict=True):
            assert (condition.pointer, condition.op) == (item["pointer"], item["op"])
            assert (condition.true_count, condition.false_count, condition.unknown_count) == (
                item["true"],
                item["false"],
                item["unknown"],
            )
            assert condition.count(cleanrules.Truth.TRUE) == condition.true_count
            if condition.constant is not None:
                assert condition.count(condition.constant) == form["decisions"]
        if rule.constant is not None:
            assert rule.unknown + rule.fired + rule.not_fired == form["decisions"]
    if "outputs" in form:
        assert statistics.outputs is not None
        for output, column in zip(statistics.outputs, form["outputs"], strict=True):
            assert output.output == column["output"]
            for value, item in zip(output.values, column["values"], strict=True):
                assert value.selected == item["selected"]
                assert value.value == native(item["value"])
                assert value.pointer.startswith(("/decision_table/outputs/", "/bundle/"))
    else:
        assert statistics.outputs is None
    for measure, written in zip(statistics.coverage, form["coverage"], strict=True):
        assert measure.measure == written["measure"]
        assert (measure.covered, measure.total) == (written["covered"], written["total"])
        assert measure.unreachable == written.get("unreachable", 0)
        assert statistics.measure(measure.measure) is measure
        for missed, item in zip(measure.missed, written["missed"], strict=True):
            assert (missed.pointer, missed.rule, missed.output) == (
                item["pointer"],
                item.get("rule"),
                item.get("output"),
            )
            if "output" in item:
                assert missed.value == native(item["value"])
    assert str(statistics).startswith("Statistics of ")


def run_statistics(vector: dict[str, Any], route: str) -> None:
    """A `statistics` vector (`conformance/README.md`): run the cases, compare the statistics."""
    given, expect = vector["given"], vector["expect"]
    if route == "json":
        content = json_test_run(given, statistics=True)["statistics"]
    else:
        report = native_test_run(given, statistics=True)
        assert report.statistics is not None
        form = report.to_dict()["test_run"]["statistics"]
        check_statistics(report.statistics, form)
        assert str(report).endswith(str(report.statistics))
        content = report.statistics.to_dict()
    wanted = typed(expect["statistics"])
    assert same(content, wanted), f"\ngot  {json.dumps(content)}\nwant {json.dumps(wanted)}"


def vector_side(given: dict[str, Any]) -> tuple[Any, ...]:
    """One side of a `test_comparison` vector for `_test_comparison`."""
    limits = vector_limits(given)
    return (
        dumps(given["document"]),
        None if "cases" not in given else dumps(given["cases"]),
        vector_files(given),
        limits.get("max_results"),
        limits.get("max_steps"),
    )


def check_outcome(outcome: cleanrules.CaseOutcome | None, form: dict[str, Any] | None) -> None:
    """What a side gave an item against its JSON form."""
    if form is None:
        assert outcome is None
        return
    assert outcome is not None
    assert outcome.status == form["status"]
    assert outcome.explanation_text == form.get("explanation_text")
    if "error" in form:
        assert outcome.decision is None
        assert outcome.error is not None and outcome.error.code == form["error"]["code"]
        return
    decision = outcome.decision
    assert decision is not None and outcome.error is None
    assert list(decision.selected) == form["selected"]
    assert list(decision.unknown) == form["unknown"]
    assert [*decision.outputs] == native(form["outputs"])
    if "output" not in form:
        assert decision.output is None
    elif form["output"] is None:
        assert decision.output is cleanrules.ExpectedOutput.NOTHING_SELECTED
    else:
        assert decision.output == native(form["output"])


def check_comparison(comparison: cleanrules.TestComparison, form: dict[str, Any]) -> None:
    """The `TestComparison` object against its JSON form, member by member."""
    assert comparison.relation == form["relation"]
    if "bundles" in form:
        assert comparison.bundles is not None
        assert comparison.bundles.to_dict() == form["bundles"]
    else:
        assert comparison.bundles is None
    for side, written in ((comparison.a, form["a"]), (comparison.b, form["b"])):
        assert side.ruleset_digest == written["ruleset_digest"]
        assert side.source == written["source"] and side.hit_policy == written["hit_policy"]
        assert side.engine.is_current
        assert [(f.path, f.digest) for f in side.files] == [
            (f.get("path"), f.get("digest")) for f in written["files"]
        ]
        assert side.limits == cleanrules.ComparedRunLimits(
            written["limits"].get("max_results"), written["limits"].get("max_steps")
        )
        assert side.summary.total == written["summary"]["total"]
        assert side.is_partial == written["summary"]["partial"]
        outcomes = written["outcomes"]
        assert side.outcomes == cleanrules.OutcomeCounts(
            outcomes["decisions"],
            outcomes["nothing_selected"],
            outcomes["with_unknown"],
            outcomes["error"],
        )
        assert (side.statistics is None) == ("statistics" not in written)
    assert comparison.max_explained == form["limits"]["max_explained"]
    summary = comparison.summary
    written = form["summary"]
    assert (summary.total, summary.unchanged, summary.changed) == (
        written["total"],
        written["unchanged"],
        written["changed"],
    )
    assert (summary.expected, summary.unexpected, summary.added, summary.removed) == (
        written["expected"],
        written["unexpected"],
        written["added"],
        written["removed"],
    )
    assert summary.not_compared == written["not_compared"]
    # The core's counts, not written in the JSON form (`TestComparisonSummary`).
    assert summary.compared == summary.unchanged + summary.changed
    assert summary.differs == summary.changed + summary.added + summary.removed
    assert summary.partial == written["partial"] == comparison.is_partial
    assert dict(summary.by_change) == written["by_change"]
    assert comparison.is_complete == (not summary.partial and summary.not_compared == 0)
    assert comparison.has_unexpected_changes == (summary.unexpected > 0)
    assert len(comparison.items) == len(form["items"])
    for item, written in zip(comparison.items, form["items"], strict=True):
        assert item.to_dict() == written
        assert (item.path, item.id, item.kind) == (
            written.get("path"),
            written.get("id"),
            written["change"],
        )
        assert item.expected == written.get("expected")
        assert item.is_change == ("expected" in written)
        assert list(item.differences) == written.get("differences", [])
        assert list(item.unstated) == written.get("unstated", [])
        check_outcome(item.a, written.get("a"))
        check_outcome(item.b, written.get("b"))
    assert str(comparison).startswith("Comparison of two test runs: ")


def compared_comparison_errors(content: dict[str, Any]) -> dict[str, Any]:
    """A comparison's content with each side's error reduced to its compared fields."""
    for item in content["items"]:
        for side in ("a", "b"):
            error = item.get(side, {}).get("error")
            if isinstance(error, dict):
                item[side]["error"] = {
                    k: v for k, v in cast(dict[str, Any], error).items() if k in ERROR_FIELDS
                }
    return content


def run_test_comparison(vector: dict[str, Any], route: str) -> None:
    """A `test_comparison` vector (`conformance/README.md`): compare the two sides."""
    given, expect = vector["given"], vector["expect"]
    after = given.get("cancel_after")
    max_explained = given.get("max_explained")
    max_explained = None if max_explained is None else int(max_explained)

    def produce() -> dict[str, Any]:
        if route == "json":
            return json.loads(
                _cleanrules._test_comparison(  # pyright: ignore[reportPrivateUsage]
                    vector_side(given["a"]),
                    vector_side(given["b"]),
                    max_explained=max_explained,
                    cancel_after=None if after is None else int(after),
                )
            )
        rules_a, files_a = native_side(given["a"])
        rules_b, files_b = native_side(given["b"])
        limits_a, limits_b = vector_limits(given["a"]), vector_limits(given["b"])
        options: dict[str, Any] = {
            "max_explained": max_explained,
            "cancel": counting_cancel(after),
            **limits_a,
        }
        if limits_b != limits_a:
            options["other_limits"] = cleanrules.ComparedRunLimits(**limits_b)
        if isinstance(rules_a, cleanrules.Bundle):
            comparison = rules_a.diff(rules_b, files_a, other_read=files_b, **options)
        else:
            comparison = rules_a.diff(rules_b, files_a, other_files=files_b, **options)
        content = comparison.to_dict()["test_comparison"]
        check_comparison(comparison, content)
        return content

    error = expect.get("error")
    if error is not None:
        with pytest.raises(CleanRulesError) as raised:
            produce()
        check_error(raised.value, typed(error), read=False)
        return
    content = compared_comparison_errors(produce())
    # The expected `engine.version` of each side is this engine's.
    wanted = copy.deepcopy(typed(expect["test_comparison"]))
    for side in ("a", "b"):
        wanted[side]["engine"]["version"] = cleanrules.__version__
    assert same(content, wanted), f"\ngot  {json.dumps(content)}\nwant {json.dumps(wanted)}"


def run_bundle(vector: dict[str, Any], route: str) -> bool:
    """Run a vector of `format/bundles`; whether it was one that this runs."""
    kind = vector["given"]["kind"]
    if kind == "read" and is_bundle_vector(vector):
        run_read_bundle(vector, route)
    elif kind == "bundle":
        run_make_bundle(vector, route)
    elif kind == "bundle_compare":
        run_compare_bundles(vector, route)
    else:
        return False
    return True


def run_json(vector: dict[str, Any]) -> None:
    given, expect = vector["given"], vector["expect"]
    kind = given["kind"]
    if run_bundle(vector, "json"):
        return
    if kind == "canonical":
        run_canonical(given, expect, built=False)
        return
    if kind == "read":
        limits = cast(Limits, {k: int(v) for k, v in given.get("limits", {}).items()})
        if "bytes" in given:
            # Bytes that may not be UTF-8, read in their syntax.
            data = bytes(int(b) for b in given["bytes"])
            syntax: Any = given["syntax"]
            expect_result(
                lambda: json.loads(
                    cleanrules.dumps(cleanrules.loads(data, format=syntax, **limits))
                ),
                expect,
                "document",
                read=True,
            )
            return
        if "rules_text" in given or given.get("write") == "text":
            run_text(given, expect, limits)
            return
        if (
            "table_csv" in given
            or "table_grid" in given
            or given.get("write") == "csv"
            or "csv" in expect
            or "compiled" in expect
        ):
            run_table(given, expect, limits)
            return
        if "text" in given:
            text = given["text"]
        elif "yaml" in given:
            text = given["yaml"]
        else:
            text = dumps(given["document"])
        if "ruleset" in given:

            def decision() -> Any:
                content = json.loads(
                    _cleanrules._read_decision(
                        dumps(given["ruleset"]),
                        text,
                        "yaml" if "yaml" in given else "json",
                        max_size=limits.get("max_size"),
                        max_nesting=limits.get("max_nesting"),
                        max_depth=limits.get("max_depth"),
                    )
                )  # pyright: ignore[reportPrivateUsage]
                return {"version": 1, "decision": content}

            expect_result(decision, expect, "document", read=True)
        else:
            # Read with the public API: the Python objects are rebuilt and written back.
            fmt: Any = "yaml" if "yaml" in given else "json"
            source = given.get("yaml", text)
            expect_result(
                lambda: json.loads(
                    cleanrules.dumps(cleanrules.loads(source, format=fmt, **limits))
                ),
                expect,
                "document",
                read=True,
            )
    elif kind in ("condition", "value"):
        expect_result(
            lambda: json.loads(
                _cleanrules._evaluate_node(  # pyright: ignore[reportPrivateUsage]
                    dumps(given[kind]),
                    dumps(given["input"]),
                    given.get("logic", "boolean"),
                    bool(given.get("strict", False)),
                    kind == "value",
                )
            ),
            expect,
            "result",
        )
    elif kind == "evaluate":
        ruleset = dumps(given["ruleset"])
        if "inputs" in given:
            expect_result(
                lambda: json.loads(_cleanrules._evaluate_many(ruleset, dumps(given["inputs"]))),  # pyright: ignore[reportPrivateUsage]
                expect,
                "decisions",
            )
        else:
            expect_result(
                lambda: json.loads(_cleanrules._evaluate(ruleset, dumps(given["input"]))),  # pyright: ignore[reportPrivateUsage]
                expect,
                "decision",
            )
    elif kind == "explain":
        pair = lambda: _cleanrules._explain(dumps(given["ruleset"]), dumps(given["input"]))  # pyright: ignore[reportPrivateUsage]  # noqa: E731
        expect_result(lambda: json.loads(pair()[0]), expect, "decision")
        expect_result(lambda: json.loads(pair()[1]), expect, "explanation")
    elif kind == "summary":
        expect_result(
            lambda: json.loads(_cleanrules._summary(dumps(given["ruleset"]))),  # pyright: ignore[reportPrivateUsage]
            expect,
            "summary",
        )
    else:
        raise AssertionError(f"unknown kind {kind}")


def by_key(value: Any, where: str) -> None:
    """Every dict in `value` lists its keys by code point (data-model.md, *Lists and maps*)."""
    if isinstance(value, Mapping):
        mapping = cast(Mapping[Any, Any], value)
        keys = list(mapping)
        assert keys == sorted(keys), f"{where}: keys {keys} are not by code point"
        for item in mapping.values():
            by_key(item, where)
    elif isinstance(value, (list, tuple)):
        for item in cast(list[Any], value):
            by_key(item, where)


def given_by_key(decision: cleanrules.Decision) -> cleanrules.Decision:
    """The maps a decision and its rules give back come by key, by code point."""
    by_key(decision.outputs, "outputs")
    by_key(decision.aggregated, "aggregated")
    for rule in decision.ruleset:
        by_key(dict(rule.then), f"{rule.name}.then")
        by_key(dict(rule.metadata), f"{rule.name}.metadata")
    return decision


def run_native(vector: dict[str, Any]) -> None:
    given, expect = vector["given"], vector["expect"]
    kind = given["kind"]
    if run_bundle(vector, "native"):
        return
    if kind == "canonical":
        run_canonical(given, expect, built=True)
        return
    if kind in ("condition", "value"):
        strict = bool(given.get("strict", False))

        def tree() -> Any:
            node = build(given[kind])
            data = native(given["input"])
            if kind == "value":
                return evaluate_value_tree(node, data, strict=strict).to_dict()
            return evaluate_tree(
                node, data, logic=given.get("logic", "boolean"), strict=strict
            ).to_dict()

        expect_result(tree, expect, "result")
    elif kind == "evaluate":
        wanted = given.get("limits", {}).get("max_values")
        max_values = None if wanted is None else int(wanted)
        if "inputs" in given:
            expect_result(
                lambda: [
                    d.to_dict()["decision"]
                    for d in build_ruleset(given["ruleset"]).evaluate_many(
                        native(given["inputs"]), max_values=max_values
                    )
                ],
                expect,
                "decisions",
            )
        else:
            expect_result(
                lambda: given_by_key(
                    build_ruleset(given["ruleset"]).evaluate(
                        native(given["input"]), max_values=max_values
                    )
                ).to_dict()["decision"],
                expect,
                "decision",
            )
    elif kind == "explain":

        def decision() -> cleanrules.Decision:
            return given_by_key(build_ruleset(given["ruleset"]).evaluate(native(given["input"])))

        expect_result(lambda: decision().to_dict()["decision"], expect, "decision")
        expect_result(lambda: decision().explain().to_dict()["explanation"], expect, "explanation")
    elif kind == "summary":
        expect_result(
            lambda: build_ruleset(given["ruleset"]).summary().to_dict()["summary"],
            expect,
            "summary",
        )
    else:
        raise AssertionError(f"unknown kind {kind}")


DRAW_SKIP = (
    "diagrams (spec/visual.md) are drawn by the core and checked by its runner and the C ABI's;"
    " the binding draws them from phase V.2"
)

REPORT_SKIP = (
    "reports (spec/presentation.md) are made by the core and checked by its runner;"
    " the binding makes reports from task T.9c"
)


def collect() -> list[Any]:
    params: list[Any] = []
    for path in sorted(VECTORS.rglob("*.json")):
        for vector in load(path.read_text(encoding="utf-8"))["vectors"]:
            given = vector["given"]
            if given["kind"] == "draw":
                # Diagrams are written by the core and checked through the C ABI;
                # the Python API to draw them comes with V.2.
                params.append(
                    pytest.param(
                        vector,
                        "json",
                        id=f"json:{vector['id']}",
                        marks=pytest.mark.skip(reason=DRAW_SKIP),
                    )
                )
                continue
            if is_case_file_vector(vector) and given["kind"] == "read":
                params.append(pytest.param(vector, "json", id=f"json:{vector['id']}"))
                params.append(pytest.param(vector, "native", id=f"native:{vector['id']}"))
                continue
            if given["kind"] == "audit" and audits_document(vector):
                params.append(pytest.param(vector, "json", id=f"json:{vector['id']}"))
                params.append(
                    pytest.param(
                        vector,
                        "native",
                        id=f"native:{vector['id']}",
                        marks=pytest.mark.skip(reason=AUDIT_DOCUMENT_SKIP),
                    )
                )
                continue
            if given["kind"] == "report":
                # Reports are the core's; the Python API to them comes with T.9c.
                for run in ("json", "native"):
                    params.append(
                        pytest.param(
                            vector,
                            run,
                            id=f"{run}:{vector['id']}",
                            marks=pytest.mark.skip(reason=REPORT_SKIP),
                        )
                    )
                continue
            if given["kind"] == "evaluate" and "limits" in given:
                # `max_values` bounds native data only: no JSON run.
                params.append(pytest.param(vector, "native", id=f"native:{vector['id']}"))
                continue
            if given.get("logic", "boolean") != "boolean":
                # Conditions under a graded logic: the binding evaluates one node
                # under `boolean` only until task J.1b.
                for run in ("json", "native"):
                    params.append(
                        pytest.param(
                            vector,
                            run,
                            id=f"{run}:{vector['id']}",
                            marks=pytest.mark.skip(reason="graded logics in the binding: J.1b"),
                        )
                    )
                continue
            params.append(pytest.param(vector, "json", id=f"json:{vector['id']}"))
            if vector["given"]["kind"] != "read" or is_bundle_vector(vector):
                params.append(pytest.param(vector, "native", id=f"native:{vector['id']}"))
    return params


@pytest.mark.parametrize(("vector", "run"), collect())
def test_vector(vector: dict[str, Any], run: str) -> None:
    if vector["given"]["kind"] == "tool":
        run_tool(vector, run)
        return
    if vector["given"]["kind"] == "audit":
        run_audit(vector, run)
        return
    if vector["given"]["kind"] == "test_run":
        run_test_run(vector, run)
        return
    if vector["given"]["kind"] == "statistics":
        run_statistics(vector, run)
        return
    if vector["given"]["kind"] == "test_comparison":
        run_test_comparison(vector, run)
        return
    if vector["given"]["kind"] == "read" and is_case_file_vector(vector):
        run_read_case_file(vector, run)
        return
    (run_json if run == "json" else run_native)(vector)


def test_every_vector_is_collected() -> None:
    # 2,135 vectors at the end of phase B; vectors are only ever added.
    assert len([p for p in collect() if p.id.startswith("json:")]) >= 2937
