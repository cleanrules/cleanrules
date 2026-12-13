"""Comparing two versions and the statistics of a run in Python (`spec/comparison.md`, T.9b)."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import cleanrules
import pytest
from cleanrules import (
    Bundle,
    Case,
    CaseDecision,
    CaseFile,
    Cases,
    CaseStatus,
    ChangedPart,
    ChangeKind,
    ComparedRunLimits,
    CoverageMeasure,
    DecisionTable,
    Expectation,
    ExpectedOutput,
    F,
    Interrupted,
    Interruption,
    Missed,
    OutcomeCounts,
    Relation,
    Rule,
    RuleSet,
    Statistics,
    TestComparison,
    Truth,
    Unstated,
)


def discount(value: int, *, extra: bool = False) -> RuleSet:
    rules = [Rule("vip", F.years > 5, {"discount": value})]
    if extra:
        rules.append(Rule("new", F.years < 1, {"discount": 1}))
    return RuleSet(rules, hit_policy="first")


def cases() -> CaseFile:
    return CaseFile(
        Cases(
            [
                Case("seven", {"years": 7}, expect=Expectation(output={"discount": 15})),
                Case("nine", {"years": 9}),
                Case("one", {"years": 1}),
                Case("zero", {"years": 0}),
                Case("none", {}),
            ]
        ),
        path="cases/c.json",
    )


def test_diff_lists_changes_expected_or_not() -> None:
    comparison = discount(10).diff(discount(15, extra=True), cases())
    assert isinstance(comparison, TestComparison)
    assert comparison.relation is Relation.OTHER_RULES_SAME_ENGINE
    assert comparison.bundles is None
    assert [(i.id, i.kind, i.expected) for i in comparison.items] == [
        ("seven", ChangeKind.SAME_SELECTION_OTHER_OUTPUT, True),
        ("nine", ChangeKind.SAME_SELECTION_OTHER_OUTPUT, False),
        ("zero", ChangeKind.OTHER_SELECTION_OTHER_OUTPUT, False),
        ("none", ChangeKind.OTHER_UNKNOWN, False),
    ]
    nine = comparison.items[1]
    assert nine.differences == (ChangedPart.OUTPUT,)
    assert nine.unstated == (Unstated.OUTPUT,)
    assert nine.is_change and nine.path == "cases/c.json"
    assert nine.a is not None and nine.b is not None
    assert nine.a.status is CaseStatus.PASSED
    assert isinstance(nine.a.decision, CaseDecision)
    assert nine.a.decision.output == {"discount": 10}
    assert nine.b.decision is not None and nine.b.decision.outputs == ({"discount": 15},)
    zero = comparison.items[2]
    assert zero.a is not None and zero.a.decision is not None
    assert zero.a.decision.output is ExpectedOutput.NOTHING_SELECTED
    assert zero.a.decision.selected == () and zero.a.decision.outputs == ()
    summary = comparison.summary
    assert (summary.total, summary.unchanged, summary.expected, summary.unexpected) == (5, 1, 1, 3)
    assert (summary.compared, summary.differs) == (5, 4)
    assert summary.by_change[ChangeKind.SAME_SELECTION_OTHER_OUTPUT] == 2
    assert list(summary.by_change) == [
        "same_selection_other_output",
        "other_selection_same_output",
        "other_selection_other_output",
        "other_unknown",
        "error",
    ]
    assert comparison.has_unexpected_changes and comparison.is_complete
    assert not comparison.is_partial
    assert comparison.a.outcomes == OutcomeCounts(5, 3, 1, 0)
    assert comparison.a.ruleset_digest == cleanrules.digest(discount(10))
    assert comparison.a.engine.is_current and comparison.a.limits == ComparedRunLimits()
    assert comparison.a.statistics is None and comparison.a.summary.total == 5
    # Unexpected changes are explained first, up to `max_explained` (5).
    assert nine.a.explanation_text is not None and "vip" in nine.a.explanation_text
    text = str(comparison)
    assert text.startswith("Comparison of two test runs: other rules, same engine")
    assert repr(comparison).startswith("<TestComparison other_rules_same_engine: 4 changed")
    document = comparison.to_dict()
    assert document["version"] == cleanrules.FORMAT_VERSION
    assert document["test_comparison"]["items"][0] == comparison.items[0].to_dict()
    with pytest.raises(cleanrules.UnsupportedError):
        cleanrules.loads(json.dumps(document))


def test_objects_are_immutable_and_values_fresh() -> None:
    comparison = discount(10).diff(discount(15), cases())
    item = comparison.items[0]
    with pytest.raises(AttributeError, match="immutable"):
        item.kind = ChangeKind.ERROR  # type: ignore[misc]
    with pytest.raises(AttributeError, match="immutable"):
        setattr(comparison, "items", ())  # noqa: B010
    with pytest.raises(TypeError):
        comparison.summary.by_change["error"] = 1  # type: ignore[index]
    assert item.a is not None and item.a.decision is not None
    output = item.a.decision.output
    assert isinstance(output, dict)
    output["discount"] = 0
    assert item.a.decision.output == {"discount": 10}
    again = discount(10).diff(discount(15), cases()).items[0]
    assert item == again and hash(item) == hash(again)
    assert item != comparison.items[1]
    assert "ComparedItem 'cases/c.json' 'seven'" in repr(item)


def test_other_files_added_removed_and_tables() -> None:
    before = Cases([Case("a", {"years": 7}), Case("b", {"years": 1})])
    after = Cases([Case("b", {"years": 1}), Case("c", {"years": 9})])
    table = cleanrules.loads(
        json.dumps(
            {
                "version": 1,
                "decision_table": {
                    "hit_policy": "first",
                    "inputs": ["years"],
                    "outputs": [{"name": "discount"}],
                    "rows": [{"name": "vip", "inputs": ["> 5"], "outputs": ["10"]}],
                },
            }
        )
    )
    assert isinstance(table, DecisionTable)
    comparison = table.diff(discount(10), before, other_files=after)
    assert [(i.id, i.kind, i.expected) for i in comparison.items] == [
        ("a", ChangeKind.REMOVED, None),
        ("c", ChangeKind.ADDED, None),
    ]
    assert comparison.items[0].b is None and not comparison.items[0].is_change
    assert (comparison.summary.compared, comparison.summary.differs) == (1, 2)
    assert comparison.a.source == "decision_table" and comparison.b.source == "ruleset"
    assert comparison.relation is Relation.SAME_RULES_SAME_ENGINE
    # A one-shot iterable of files is read once and given to both sides.
    once = table.diff(discount(10), (f for f in [CaseFile(before, path="c.json")]))
    assert once.summary.unchanged == 2 and once.items == ()
    assert len(once.b.files) == 1 and once.b.summary.total == 2


def test_limits_per_side_and_cancellation() -> None:
    comparison = discount(10).diff(
        discount(15), cases(), max_results=5, other_limits=ComparedRunLimits(max_results=2)
    )
    assert comparison.a.limits == ComparedRunLimits(max_results=5)
    assert comparison.b.limits == ComparedRunLimits(max_results=2)
    assert comparison.b.summary.interrupted == Interrupted(Interruption.MAX_RESULTS, 3)
    assert comparison.is_partial and not comparison.is_complete
    assert comparison.summary.not_compared == 3
    asked: list[int] = []

    def cancel() -> bool:
        asked.append(1)
        return len(asked) > 7

    stopped = discount(10).diff(discount(15), cases(), cancel=cancel)
    assert len(asked) == 8
    assert stopped.b.summary.interrupted == Interrupted(Interruption.CANCELLED, 3)
    with pytest.raises(TypeError, match="ComparedRunLimits"):
        discount(10).diff(discount(15), cases(), other_limits={"max_results": 1})  # type: ignore[arg-type]
    with pytest.raises(ValueError, match=r"other_limits\.max_steps"):
        discount(10).diff(discount(15), cases(), other_limits=ComparedRunLimits(max_steps=-1))


def test_a_cancel_that_raises_stops_both_sides() -> None:
    asked: list[int] = []

    def cancel() -> bool:
        asked.append(1)
        raise LookupError("deadline service is down")

    with pytest.raises(LookupError, match="deadline"):
        discount(10).diff(discount(15), cases(), cancel=cancel)
    assert len(asked) == 1, "both sides stop at the first answer"


def test_a_one_shot_iterable_of_files_reaches_both_sides(tmp_path: Path) -> None:
    path = tmp_path / "c.json"
    held = cases().cases
    assert held is not None
    path.write_text(cleanrules.dumps(held), encoding="utf-8")
    comparison = discount(10).diff(discount(15, extra=True), (p for p in [path]))
    assert comparison.summary.unexpected == 3 and comparison.has_unexpected_changes
    assert comparison.summary.removed == 0 and comparison.b.summary.total == 5
    assert comparison.a.files == comparison.b.files


def test_arguments_are_checked() -> None:
    bundle = Bundle(discount(10), id="acme/d", revision="1")
    with pytest.raises(TypeError, match=r"Bundle\.diff"):
        discount(10).diff(bundle, cases())  # type: ignore[arg-type]
    with pytest.raises(TypeError, match=r"bundle\.rules .*a\.compare\(b\)\.relation"):
        discount(10).diff(bundle, cases())  # type: ignore[arg-type]
    with pytest.raises(TypeError, match="RuleSet or a DecisionTable"):
        discount(10).diff("rules", cases())  # type: ignore[arg-type]
    with pytest.raises(TypeError, match=r"compared with a Bundle.*bundle\.rules\.diff"):
        bundle.diff(discount(10), lambda ref: b"")  # type: ignore[arg-type]
    with pytest.raises(TypeError, match="cancel"):
        discount(10).diff(discount(15), cases(), cancel=1)  # type: ignore[arg-type]
    with pytest.raises(TypeError, match="statistics"):
        discount(10).diff(discount(15), cases(), statistics=1)  # type: ignore[arg-type]
    with pytest.raises(ValueError, match="max_results"):
        discount(10).diff(discount(15), cases(), max_results=-1)


def test_two_bundles_and_a_conflict(tmp_path: Path) -> None:
    held = cases().cases
    assert held is not None
    content = cleanrules.dumps(held).encode()
    old = Bundle(discount(10), id="acme/d", revision="1", cases=[("cases/c.json", content)])
    new = Bundle(discount(15), id="acme/d", revision="2", cases=[("cases/c.json", content)])
    (tmp_path / "cases").mkdir()
    (tmp_path / "cases" / "c.json").write_bytes(content)
    comparison = old.diff(new, tmp_path)
    assert comparison.bundles is not None
    assert comparison.bundles == old.compare(new)
    assert comparison.a.bundle is not None and comparison.a.bundle.revision == "1"
    assert comparison.summary.changed == 2
    other = old.diff(new, tmp_path, other_read=lambda ref: content)
    assert [i.id for i in other.items] == ["seven", "nine"]
    conflict = Bundle(discount(15), id="acme/d", revision="1", cases=[("cases/c.json", content)])
    with pytest.raises(cleanrules.CleanRulesError) as raised:
        old.diff(conflict, tmp_path)
    assert raised.value.code == "decision_mismatch"
    assert old.compare(conflict).relation is Relation.CONFLICT


def test_relation_is_shared_by_bundles_and_comparisons() -> None:
    assert Relation("same_rules_same_engine") is Relation.SAME_RULES_SAME_ENGINE
    assert not hasattr(cleanrules, "BundleRelation")
    comparison = discount(10).diff(discount(10), cases())
    assert comparison.relation is Relation.SAME_RULES_SAME_ENGINE
    assert comparison.items == () and comparison.summary.unchanged == 5


def test_statistics_of_a_run_and_of_each_side() -> None:
    run = discount(10).test(cases(), statistics=True)
    statistics = run.statistics
    assert isinstance(statistics, Statistics)
    assert (statistics.cases, statistics.decisions) == (5, 5)
    (vip,) = statistics.rules
    assert (vip.name, vip.selected, vip.fired, vip.not_fired, vip.unknown) == ("vip", 2, 2, 2, 1)
    (condition,) = vip.conditions
    assert (condition.true_count, condition.false_count, condition.unknown_count) == (2, 2, 1)
    assert condition.count(Truth.UNKNOWN) == 1 and condition.constant is None
    assert vip.constant is None and statistics.outputs is None
    selected = statistics.measure(CoverageMeasure.RULE_SELECTED)
    assert selected is not None and (selected.covered, selected.total) == (1, 1)
    assert statistics.measure("later_measure") is None
    assert str(run).endswith(str(statistics))
    assert statistics.to_dict() == run.to_dict()["test_run"]["statistics"]
    assert discount(10).test(cases()).statistics is None
    comparison = discount(10).diff(discount(15), cases(), statistics=True)
    assert comparison.a.statistics == statistics
    assert comparison.b.statistics is not None
    iterated = discount(10).iter_test(cases(), statistics=True)
    assert len(list(iterated)) == 5
    assert iterated.test_run().statistics == statistics
    assert hash(statistics) == hash(iterated.test_run().statistics)
    assert repr(statistics) == "<Statistics: 5 cases, 1 rule>"
    with pytest.raises(AttributeError, match="immutable"):
        statistics.cases = 0  # type: ignore[misc]


def test_statistics_of_a_table_with_output_values_and_a_constant_row() -> None:
    table = DecisionTable(
        ["years", "THEN band IN ('gold', 'silver', 'none')"],
        [["> 5", "'gold'"], ["> 2", "'silver'"], ["-", "'none'"]],
        hit_policy="FIRST",
    )
    run = table.test(Cases([Case("a", {"years": 7}), Case("b", {"years": 0})]), statistics=True)
    statistics = run.statistics
    assert statistics is not None and statistics.outputs is not None
    (band,) = statistics.outputs
    assert band.output == "band"
    assert [(v.value, v.selected) for v in band.values] == [("gold", 1), ("silver", 0), ("none", 1)]
    assert band.values[1].pointer == "/decision_table/outputs/0/values/1"
    last = statistics.rules[2]
    assert last.row == 2 and last.constant is Truth.TRUE and last.conditions == ()
    output_value = statistics.measure(CoverageMeasure.OUTPUT_VALUE)
    assert output_value is not None
    assert output_value.missed == (
        Missed("/decision_table/outputs/0/values/1", output="band", value="silver"),
    )
    not_fired = statistics.measure(CoverageMeasure.RULE_NOT_FIRED)
    assert not_fired is not None and not_fired.unreachable == 1


def test_decimal_outputs_come_back_as_decimals() -> None:
    old = RuleSet([Rule("vip", F.years > 5, {"rate": Decimal("0.10")})])
    new = RuleSet([Rule("vip", F.years > 5, {"rate": Decimal("0.15")})])
    (item,) = old.diff(new, Cases([Case("x", {"years": 7})])).items
    assert item.b is not None and item.b.decision is not None
    assert item.b.decision.output == {"rate": Decimal("0.15")}
    assert item.to_dict()["b"]["output"] == {"rate": {"$decimal": "0.15"}}
