"""Generate and check the vectors of reports (`spec/presentation.md`).

A report holds a test run, a test comparison and an audit of one version of
the rules, and details the first problems of each part, lists the next ones
and counts the rest. Its parts are the documents the runner, the comparator
and the audit write, whose expected forms are already in their own vectors
(`tests/`, `comparison/`, `audit/`), written by hand from the spec. So each
report vector here takes the `given` of one or more of those vectors, and its
expected report is made from their `expect` by the selection rules of the
spec, implemented here on their own: the problems of a test run are its
results that did not pass, in run order; those of a comparison are its items,
the unexpected changes first; the first `max_details` are detailed, the next
`max_listed` listed in one line, and the rest counted. The header comes from
the rules; their rule set digest from the oracle of `canonical_vectors.py`.

    python3 conformance/tools/report_vectors.py --write   # vectors/report/{parts,errors}.json
    python3 conformance/tools/report_vectors.py --check   # CI: files up to date
"""

from __future__ import annotations

import copy
import json
import sys
from typing import Any

from canonical_vectors import (
    DEFAULT_LIMITS,
    LIMIT_KEYS,
    VECTORS,
    IntLit,
    digest,
    dump,
    ruleset_digest_of,
    table_basic,
)
from test_run_vectors import ENGINE_PLACEHOLDER, numbers

PARTS = "presentation.md#report-parts"
DETAILS = "presentation.md#report-details"
STATUS = "presentation.md#report-status"
JSON = "presentation.md#report-json"
SEVERITIES = ("info", "warning", "error")
DEFAULT_DETAILS = 5
DEFAULT_LISTED = 100


def source_vectors() -> dict[str, Any]:
    """Every vector of the areas a report is made from, by id."""
    found: dict[str, Any] = {}
    for area in ("tests", "comparison", "audit"):
        for path in sorted((VECTORS / area).glob("*.json")):
            for vector in json.loads(path.read_text(encoding="utf-8"))["vectors"]:
                found[vector["id"]] = vector
    return found


SOURCES = source_vectors()


def given_of(vector_id: str) -> dict[str, Any]:
    """A source vector's `given`, without its kind."""
    given = copy.deepcopy(SOURCES[vector_id]["given"])
    given.pop("kind")
    return given


def expected_of(vector_id: str, key: str) -> Any:
    """What a source vector expects under `key`."""
    return copy.deepcopy(SOURCES[vector_id]["expect"][key])


def header(document: Any, digest: str | None = None) -> dict[str, Any]:
    """The header of a report of a document's rules (*Report JSON*)."""
    bundle = None
    if "bundle" in document:
        content = document["bundle"]
        bundle = {"id": content["id"], "revision": content["revision"]}
        digest = digest or content["ruleset_digest"]
    else:
        content = document
    source = "decision_table" if "decision_table" in content else "ruleset"
    rules = content.get("ruleset") or content["decision_table"]
    if digest is None:
        digest = ruleset_digest_of(numbers(content["ruleset"]))
    out: dict[str, Any] = {"source": source, "hit_policy": rules["hit_policy"]}
    if "aggregate" in rules:
        out["aggregate"] = rules["aggregate"]
    out["logic"] = rules.get("logic", "boolean")
    if rules.get("strict"):
        out["strict"] = True
    out["ruleset_digest"] = digest
    if bundle is not None:
        out["bundle"] = bundle
    return out


def cut(problems: list[Any], details: int, listed: int) -> tuple[list[Any], list[Any], int]:
    """The detailed, the listed and the number omitted (*Report details*)."""
    return (
        problems[:details],
        problems[details : details + listed],
        max(0, len(problems) - details - listed),
    )


def listed_result(result: dict[str, Any]) -> dict[str, Any]:
    """A result in one line: its place, status, and keys or error code."""
    out = {k: result[k] for k in ("path", "id") if k in result}
    out["status"] = result["status"]
    if result["status"] == "failed":
        out["keys"] = [m["key"] for m in result["mismatches"]]
    else:
        out["code"] = result["error"]["code"]
    return out


def listed_item(item: dict[str, Any]) -> dict[str, Any]:
    """An item in one line: its place, kind, and, for a change, expected and differences."""
    out = {k: item[k] for k in ("path", "id") if k in item}
    out["change"] = item["change"]
    if "expected" in item:
        out["expected"] = item["expected"]
        out["differences"] = item["differences"]
    return out


def test_run_part(run: Any, details: int, listed: int) -> dict[str, Any]:
    """The `test_run` and `more_results` of a report of a test run."""
    problems = [r for r in run["results"] if r["status"] != "passed"]
    detailed, more, omitted = cut(problems, details, listed)
    run["results"] = detailed
    return {
        "test_run": run,
        "more_results": {"listed": [listed_result(r) for r in more], "omitted": omitted},
    }


def comparison_part(comparison: Any, details: int, listed: int) -> dict[str, Any]:
    """The `test_comparison` and `more_items` of a comparison, unexpected changes first."""
    items = comparison["items"]
    unexpected = [i for i in items if i.get("expected") is False]
    others = [i for i in items if i.get("expected") is not False]
    detailed, more, omitted = cut(unexpected + others, details, listed)
    comparison["items"] = detailed
    return {
        "test_comparison": comparison,
        "more_items": {"listed": [listed_item(i) for i in more], "omitted": omitted},
    }


def run_passes(run: Any) -> bool:
    """A test run passes: complete, with a result, every result passed (*Report status*)."""
    summary = run["summary"]
    return (
        not summary["partial"]
        and summary["total"] > 0
        and summary["failed"] == 0
        and summary["error"] == 0
    )


def comparison_passes(comparison: Any) -> bool:
    """A comparison passes: no unexpected change, complete, and something compared."""
    summary = comparison["summary"]
    compared = summary["unchanged"] + summary["changed"]
    return (
        summary["unexpected"] == 0
        and not summary["partial"]
        and summary["not_compared"] == 0
        and compared > 0
    )


def audit_status(audit: Any, fail_on: str | None) -> str:
    """An audit's status: failed at or above the threshold, informational without one."""
    if fail_on is None:
        return "informational"
    at_least = SEVERITIES.index(fail_on)
    found = any(SEVERITIES.index(d["severity"]) >= at_least for d in audit["diagnostics"])
    return "failed" if found else "passed"


def status_of(report: dict[str, Any], fail_on: str | None) -> dict[str, Any]:
    """The `status` of a report from its parts as the spec decides them."""
    status: dict[str, Any] = {}
    if "test_run" in report:
        status["test_run"] = "passed" if run_passes(report["test_run"]) else "failed"
    if "test_comparison" in report:
        status["test_comparison"] = (
            "passed" if comparison_passes(report["test_comparison"]) else "failed"
        )
    if "audit" in report:
        status["audit"] = audit_status(report["audit"], fail_on)
    status["passes"] = all(v != "failed" for v in status.values())
    return status


def all_passed_run(document: Any, given: Any, side: Any | None = None) -> dict[str, Any]:
    """The expected test run of cases that all pass, derived from the spec.

    From the rules' header, the files given (`[{}]` for a case file given
    without a path), the default engine limits and `max_explained` 5, and a
    summary in which every case passed: `side`, the expected side `b` of a
    comparison that ran the same files, gives the summary and the files;
    else the case file given counts the cases. Its results are not
    needed: a report lists only results that did not pass.
    """
    out = {k: v for k, v in header(document).items() if k not in ("ruleset_digest", "bundle")}
    out["engine"] = {
        "name": "cleanrules",
        "version": ENGINE_PLACEHOLDER,
        "limits": {k: DEFAULT_LIMITS[k] for k in LIMIT_KEYS},
    }
    if side is not None:
        out["files"] = side["files"]
        summary = side["summary"]
    else:
        out["files"] = [{}]
        total = len(given["cases"]["cases"]["items"])
        summary = {"total": total, "passed": total, "failed": 0, "error": 0, "partial": False}
    assert summary["passed"] == summary["total"], "a run of cases that all pass"
    out["limits"] = {"max_explained": 5}
    out["summary"] = summary
    out["results"] = []
    return out


def vector(
    name: str,
    description: str,
    document: Any,
    *,
    error: str | None = None,
    spec: list[str] | None = None,
    test_run: str | None = None,
    run_given: Any = None,
    run_expected: Any = None,
    own_document: bool = False,
    comparison: str | None = None,
    comparison_given: Any = None,
    comparison_expected: Any = None,
    audit: str | None = None,
    audit_expected: Any = None,
    audit_document: Any = None,
    details: int | None = None,
    listed: int | None = None,
    title: str | None = None,
    fail_on: str | None = "error",
) -> dict[str, Any]:
    """A report vector of `document`, its parts given by source vectors.

    A test run comes from a `test_run` vector, or from `run_given` with its
    `run_expected`; with `own_document`, it keeps the document it was given.
    With `error`, the report refuses a part with that code.
    """
    given: dict[str, Any] = {"kind": "report", "document": document}
    if title is not None:
        given["title"] = title
    if fail_on != "error":
        given["fail_on"] = fail_on
    limits: dict[str, Any] = {}
    if details is not None:
        limits["max_details"] = details
    if listed is not None:
        limits["max_listed"] = listed
    if limits:
        given["limits"] = limits
    report: dict[str, Any] = {}
    if title is not None:
        report["title"] = title
    if error is None:
        report.update(header(document))
    report["fail_on"] = fail_on
    report["limits"] = {
        "max_details": DEFAULT_DETAILS if details is None else details,
        "max_listed": DEFAULT_LISTED if listed is None else listed,
    }
    d = report["limits"]["max_details"]
    n = report["limits"]["max_listed"]
    parts: dict[str, Any] = {}
    if test_run is not None:
        run_given = given_of(test_run)
        run_expected = expected_of(test_run, "test_run")
    if run_given is not None:
        run_given = copy.deepcopy(run_given)
        if not own_document:
            run_given.pop("document", None)
        given["test_run"] = run_given
        if error is None:
            parts.update(test_run_part(copy.deepcopy(run_expected), d, n))
    if comparison is not None:
        comparison_given = given_of(comparison)
        comparison_expected = expected_of(comparison, "test_comparison")
    if comparison_given is not None:
        given["test_comparison"] = comparison_given
        if error is None:
            parts.update(comparison_part(copy.deepcopy(comparison_expected), d, n))
    if audit is not None or audit_expected is not None:
        options = (
            {k: v for k, v in given_of(audit).items() if k in ("limits", "ruleset_digest")}
            if audit is not None
            else {}
        )
        if audit_document is not None:
            options["document"] = audit_document
        given["audit"] = options
        if error is None:
            parts["audit"] = audit_expected or expected_of(audit, "audit")  # type: ignore[arg-type]
    report["status"] = status_of(parts, fail_on)
    report.update(parts)
    expect = {"report": report} if error is None else {"error": {"code": error}}
    return {
        "id": f"report/{name}",
        "spec": spec or [PARTS, DETAILS, STATUS, JSON],
        "description": description,
        "given": given,
        "expect": expect,
    }


def report_vectors() -> list[Any]:
    """The vectors of `vectors/report/`: `parts/...` and `errors/...`."""
    out = []
    doc = SOURCES["tests/files/unreadable"]["given"]["document"]
    out.append(
        vector(
            "parts/tests-detailed",
            "a test run's results that did not pass are detailed, up to max_details (5), in run "
            "order; passed results are left out",
            doc,
            test_run="tests/files/unreadable",
        )
    )
    out.append(
        vector(
            "parts/tests-cut",
            "after the first max_details results that did not pass, the next max_listed are "
            "listed in one line each (keys or error code) and the rest counted",
            doc,
            test_run="tests/files/unreadable",
            details=1,
            listed=2,
        )
    )
    keys_doc = SOURCES["tests/matching/output-keys-and-null"]["given"]["document"]
    out.append(
        vector(
            "parts/tests-listed-keys",
            "a listed failure gives the keys of its mismatches in their order; nothing listed, "
            "the rest is counted",
            keys_doc,
            test_run="tests/matching/output-keys-and-null",
            details=0,
            listed=2,
        )
    )
    bundle_doc = SOURCES["tests/bundles/digest-mismatch"]["given"]["document"]
    out.append(
        vector(
            "parts/tests-of-a-bundle",
            "a report of a bundle's rules carries its id and revision, and holds a run of the "
            "bundle's own case files",
            bundle_doc,
            test_run="tests/bundles/digest-mismatch",
        )
    )
    stats = SOURCES["tests/statistics/constants"]
    stats_given = given_of("tests/statistics/constants")
    run = all_passed_run(stats["given"]["document"], stats_given)
    run["statistics"] = copy.deepcopy(stats["expect"]["statistics"])
    out.append(
        vector(
            "parts/tests-with-statistics",
            "a test run part keeps the run's statistics whole, and a run whose cases all pass "
            "has no result in the report",
            stats["given"]["document"],
            run_given={**stats_given, "statistics": True},
            run_expected=run,
        )
    )
    explained = SOURCES["comparison/changes/explained"]["given"]
    out.append(
        vector(
            "parts/comparison-unexpected-first",
            "a comparison's items are reported with the unexpected changes first, then the "
            "others, each in comparison order; an expected change after the details is listed",
            explained["b"]["document"],
            comparison="comparison/changes/explained",
            details=1,
        )
    )
    side_b = SOURCES["comparison/changes/explained"]["expect"]["test_comparison"]["b"]
    out.append(
        vector(
            "parts/test-run-and-comparison",
            "a report holds a test run of side b's cases and the comparison together: the run "
            "passes while the comparison has an unexpected change",
            explained["b"]["document"],
            run_given=explained["b"],
            run_expected=all_passed_run(explained["b"]["document"], explained["b"], side_b),
            comparison="comparison/changes/explained",
        )
    )
    identical = SOURCES["comparison/changes/identical"]["given"]
    out.append(
        vector(
            "parts/comparison-passes",
            "a comparison without unexpected changes, complete, that compared its cases passes",
            identical["b"]["document"],
            comparison="comparison/changes/identical",
        )
    )
    out.append(nothing_compared(identical))
    joined = SOURCES["comparison/joining/added-and-removed"]["given"]
    out.append(
        vector(
            "parts/comparison-added-and-removed",
            "added and removed cases are listed by their kind, without expected and differences",
            joined["b"]["document"],
            comparison="comparison/joining/added-and-removed",
            details=0,
        )
    )
    two = SOURCES["comparison/bundles/two-bundles"]["given"]
    out.append(
        vector(
            "parts/comparison-of-two-bundles",
            "a report of bundle b holds the comparison of two bundles, whose side b ran b's own "
            "case files",
            two["b"]["document"],
            comparison="comparison/bundles/two-bundles",
        )
    )
    audited = SOURCES["audit/shadowed/first"]["given"]["document"]
    out.append(
        vector(
            "parts/audit",
            "a report holds the audit of its rules whole, as an audit document holds it, and its "
            "status by the threshold error",
            audited,
            audit="audit/shadowed/first",
        )
    )
    for threshold in ("warning", None):
        out.append(
            vector(
                f"parts/audit-fail-on-{threshold or 'none'}",
                (
                    "a report records its threshold, and the audit fails at a warning"
                    if threshold
                    else "without a threshold (fail_on null) the audit is informational, "
                    "never passed, and the report passes"
                ),
                audited,
                audit="audit/shadowed/first",
                fail_on=threshold,
            )
        )
    out.append(all_parts())
    out.append(
        vector(
            "parts/rules-only",
            "a report with no part holds its header, with the title the caller gives, its "
            "limits, and a status that passes",
            doc,
            title="nightly run",
        )
    )
    out.extend(error_vectors(explained))
    return out


def error_vectors(explained: Any) -> list[Any]:
    """The parts that are not of the rules reported on: `decision_mismatch`."""
    out = [
        vector(
            "errors/test-run-of-other-rules",
            "a test run of other rules than those reported on is a decision_mismatch",
            explained["b"]["document"],
            error="decision_mismatch",
            test_run="tests/files/unreadable",
            own_document=True,
        ),
        vector(
            "errors/comparison-of-other-rules",
            "a comparison whose side b ran other rules than those reported on is a "
            "decision_mismatch, even when its side a ran them",
            explained["a"]["document"],
            error="decision_mismatch",
            comparison="comparison/changes/explained",
        ),
        vector(
            "errors/audit-of-other-rules",
            "an audit of other rules than those reported on is a decision_mismatch",
            explained["b"]["document"],
            error="decision_mismatch",
            audit="audit/shadowed/first",
            audit_document=SOURCES["audit/shadowed/first"]["given"]["document"],
        ),
    ]
    # A table's run reported on the rule set it compiles to: the same rule
    # set digest, another source.
    table, compiled = table_basic()
    cases = {"version": 1, "cases": {"items": []}}
    table_run = {"document": table, "cases": cases}
    out.append(
        vector(
            "errors/table-run-on-its-rule-set",
            "a test run of a decision table reported on the rule set it compiles to is a "
            "decision_mismatch: the same rule set digest, another source",
            {"version": 1, "ruleset": compiled},
            error="decision_mismatch",
            run_given=table_run,
            own_document=True,
        )
    )
    # A bundle's own cases reported on its rules alone, or on another
    # revision of the bundle.
    bundle_run = "tests/bundles/case-files"
    bundle = SOURCES[bundle_run]["given"]["document"]
    content = bundle["bundle"]
    rules_key = "decision_table" if "decision_table" in content else "ruleset"
    plain = {"version": 1, rules_key: content[rules_key]}
    other = copy.deepcopy(bundle)
    other["bundle"]["revision"] = content["revision"] + "-other"
    for name, reported, description in [
        (
            "bundle-cases-on-its-rules",
            plain,
            "a run of a bundle's own case files reported on the bundle's rules alone",
        ),
        (
            "bundle-cases-on-another-revision",
            other,
            "a run of a bundle's own case files reported on another revision of the bundle",
        ),
    ]:
        out.append(
            vector(
                f"errors/{name}",
                f"{description} is a decision_mismatch",
                reported,
                error="decision_mismatch",
                test_run=bundle_run,
                own_document=True,
            )
        )
    return out


def nothing_compared(identical: Any) -> dict[str, Any]:
    """A comparison of a case file without items: complete, and nothing compared.

    Derived from `comparison/changes/identical`, its sides given one empty case
    file each: no result, no outcome, no item, and the files' digests from the
    oracle.
    """
    text = '{"version": 1, "cases": {"items": []}}'
    given = copy.deepcopy(given_of("comparison/changes/identical"))
    for side in ("a", "b"):
        given[side]["files"] = [{"path": "c.json", "text": text}]
    expected = expected_of("comparison/changes/identical", "test_comparison")
    zero = {"total": 0, "passed": 0, "failed": 0, "error": 0, "partial": False}
    for side in ("a", "b"):
        expected[side]["files"] = [{"path": "c.json", "digest": digest(text)}]
        expected[side]["summary"] = dict(zero)
        expected[side]["outcomes"] = {
            "decisions": 0,
            "nothing_selected": 0,
            "with_unknown": 0,
            "error": 0,
        }
    summary = expected["summary"]
    for key in ("total", "unchanged", "expected", "unexpected", "added", "removed"):
        summary[key] = 0
    summary["changed"] = 0
    summary["not_compared"] = 0
    summary["by_change"] = {k: 0 for k in summary["by_change"]}
    expected["items"] = []
    return vector(
        "parts/comparison-of-nothing",
        "a complete comparison that compared no case fails: a check of nothing does not pass "
        "unnoticed",
        identical["b"]["document"],
        comparison_given=given,
        comparison_expected=expected,
    )


def all_parts() -> dict[str, Any]:
    """A report of the rules of `tests/files/unreadable` with its run and its audit.

    The audit is written by hand: one rule `x > 0` under `first` has a gap at
    `x <= 0`, and nothing else to report.
    """
    doc = SOURCES["tests/files/unreadable"]["given"]["document"]
    audit = {
        "source": "ruleset",
        "hit_policy": "first",
        "logic": "boolean",
        "limits": {"max_terms": 256, "max_steps": 1000000},
        "rules": [{"name": "a"}],
        "checks": [
            {"check": "types", "status": "complete"},
            {"check": "fields", "status": "not_applicable"},
            {"check": "unsatisfiable", "status": "complete"},
            {"check": "shadowed", "status": "complete"},
            {"check": "overlap", "status": "complete"},
            {"check": "gap", "status": "complete"},
        ],
        "not_modelled": [],
        "undecided": [],
        "diagnostics": [{"code": "gap", "severity": "warning", "rules": []}],
    }
    return vector(
        "parts/test-run-and-audit",
        "a report holds a test run and the audit of the same rules, the audit whole and after "
        "the run",
        doc,
        test_run="tests/files/unreadable",
        audit_expected=audit,
        details=2,
        listed=1,
    )


def build(topic: str) -> str:
    """The text of the vector file of a topic: `parts` or `errors`."""
    vectors = [numbers(v) for v in report_vectors() if v["id"].startswith(f"report/{topic}/")]
    return dump({"version": IntLit("1"), "area": "report", "vectors": vectors}) + "\n"


def main() -> int:
    """Write or check the files; return the exit code."""
    mode = sys.argv[1] if len(sys.argv) > 1 else "--check"
    folder = VECTORS / "report"
    problems = []
    for topic in ("parts", "errors"):
        path = folder / f"{topic}.json"
        written = build(topic)
        if mode == "--write":
            folder.mkdir(exist_ok=True)
            path.write_text(written, encoding="utf-8")
        elif not path.exists() or path.read_text(encoding="utf-8") != written:
            problems.append(path)
    for problem in problems:
        print(f"{problem}: out of date; run with --write", file=sys.stderr)
    print(f"2 files, {len(problems)} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
