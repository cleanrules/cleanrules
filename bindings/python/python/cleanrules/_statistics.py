# pyright: reportPrivateUsage=false
"""The statistics and coverage of a run of test cases (`spec/tests.md`, *Statistics*).

    run = rules.test(files, statistics=True)
    for rule in run.statistics.rules:
        print(rule.name, rule.selected, rule.fired)
    for measure in run.statistics.coverage:
        print(measure.measure, measure.covered, "of", measure.total)

The core counts, from each case's decision and before the next case is
evaluated, how many times each rule was selected, fired, did not fire or was
unknown, and how many times each of its conditions was true, false or
unknown; this module builds the objects from what it counts.

Within version 1 of the format new measures may appear: they come as plain
strings, not as members of `CoverageMeasure`.
"""

from __future__ import annotations

import enum
import json
from dataclasses import dataclass
from typing import Any, NoReturn

from cleanrules._rules import Truth

__all__ = [
    "ConditionStatistics",
    "Coverage",
    "CoverageMeasure",
    "Missed",
    "OutputStatistics",
    "OutputValueStatistics",
    "RuleStatistics",
    "Statistics",
]


class CoverageMeasure(enum.StrEnum):
    """A measure of coverage (`spec/tests.md`, *Coverage*). New measures may appear."""

    RULE_SELECTED = "rule_selected"
    """Rules selected at least once."""
    RULE_FIRED = "rule_fired"
    """Rules that fired at least once."""
    RULE_NOT_FIRED = "rule_not_fired"
    """Rules whose condition was false at least once."""
    RULE_UNKNOWN = "rule_unknown"
    """Rules whose condition was unknown at least once."""
    CONDITION_TRUE = "condition_true"
    """Conditions true at least once."""
    CONDITION_FALSE = "condition_false"
    """Conditions false at least once."""
    CONDITION_UNKNOWN = "condition_unknown"
    """Conditions unknown at least once."""
    OUTPUT_VALUE = "output_value"
    """Output values of a decision table given at least once."""


def _truth(name: str | None) -> Truth | None:
    return None if name is None else Truth(name)


@dataclass(frozen=True, slots=True)
class ConditionStatistics:
    """The counts of one condition: a test of a rule set's condition, or a table's input cell.

    Attributes:
        pointer: Where it is: a JSON Pointer into the document of the rules
            tested (a decision table's cell, for its test).
        op: The `op` of the test's node.
        true_count: The decisions in which it was true.
        false_count: The decisions in which it was false.
        unknown_count: The decisions in which it was unknown.
        constant: Its truth value when it reads no field, the same for every
            input; `None` otherwise. A constant item has one truth value, so
            the measures of the others leave it out (`Coverage.unreachable`).
    """

    pointer: str
    op: str
    true_count: int
    false_count: int
    unknown_count: int
    constant: Truth | None = None

    def count(self, truth: Truth) -> int:
        """The decisions in which it had the truth value `truth`."""
        return {
            Truth.TRUE: self.true_count,
            Truth.FALSE: self.false_count,
            Truth.UNKNOWN: self.unknown_count,
        }[Truth(truth)]


@dataclass(frozen=True, slots=True)
class RuleStatistics:
    """The counts of one rule (`spec/tests.md`, *Rules*).

    Attributes:
        name: Its name, as decisions and audits name rules.
        id: Its id, or `None`.
        row: For a decision table, the row's position, from 0; otherwise `None`.
        pointer: A JSON Pointer to the rule, or to a decision table's row.
        selected: The decisions that selected it.
        fired: The decisions in which its condition was true, selected or not.
            This is not the status `Status.FIRED` of an explanation (a rule
            that fired and was not selected), which is `fired - selected`.
        not_fired: The decisions in which its condition was false.
        unknown: The decisions in which its condition was unknown.
        conditions: Its conditions, in order.
        constant: The truth value of its condition when it reads no field
            (such as a table row of `-` only); `None` otherwise.
    """

    name: str
    id: str | None
    row: int | None
    pointer: str
    selected: int
    fired: int
    not_fired: int
    unknown: int
    conditions: tuple[ConditionStatistics, ...]
    constant: Truth | None = None


@dataclass(frozen=True, slots=True)
class OutputValueStatistics:
    """An output value of a decision table and how many times it was given.

    Attributes:
        value: The value.
        selected: The selections of rows whose cell holds it.
        pointer: Where it is listed: a JSON Pointer to the value in its
            output's `values`.
    """

    value: Any
    selected: int
    pointer: str


@dataclass(frozen=True, slots=True)
class OutputStatistics:
    """An output column of a decision table with output values.

    Attributes:
        output: The output's name.
        values: Its values, in its order.
    """

    output: str
    values: tuple[OutputValueStatistics, ...]


@dataclass(frozen=True, slots=True)
class Missed:
    """An item of a measure that the cases never reached, with its place.

    Attributes:
        pointer: Its place: the rule's pointer for a rule, the condition's for
            a condition, and the value's in its output's `values` for an
            output value.
        rule: The rule's name, for a rule or a condition; otherwise `None`.
        output: The output's name, for an output value; otherwise `None`.
        value: The value, for an output value; otherwise `None`.
    """

    pointer: str
    rule: str | None = None
    output: str | None = None
    value: Any = None


@dataclass(frozen=True, slots=True)
class Coverage:
    """One measure of coverage (`spec/tests.md`, *Coverage*).

    Attributes:
        measure: The measure: a `CoverageMeasure`, or a name a later version
            adds, as a string.
        covered: The items reached at least once.
        total: The items that can be reached.
        missed: The items never reached, in order.
        unreachable: The items that read no field and so can never be
            reached, left out of `total` and `missed`.
    """

    measure: CoverageMeasure | str
    covered: int
    total: int
    missed: tuple[Missed, ...]
    unreachable: int = 0


def _measure(name: str) -> CoverageMeasure | str:
    try:
        return CoverageMeasure(name)
    except ValueError:
        return name


_StatisticsData = tuple[
    str,
    str,
    list[tuple[str | None, list[str | None]]],
    list[list[tuple[Any, str]]] | None,
    list[list[Any]],
]


class Statistics:
    """What a run's cases made the rules do (`spec/tests.md`, *Statistics*); immutable.

    Asked for with `statistics=True` when running cases (`test`, `iter_test`,
    `diff`). Errors count as cases and in nothing else; a run that stopped
    early counts what it ran. Equal when their JSON forms are.

    Attributes:
        cases: The cases run, with or without a decision.
        decisions: The cases whose evaluation gave a decision.
        rules: Each rule, in rule order.
        outputs: For a decision table, each output column with output
            values, in column order; `None` for a rule set.
        coverage: The coverage, one measure per entry in order;
            `output_value` only for a decision table with output values.
    """

    __slots__ = ("_json", "_text", "cases", "coverage", "decisions", "outputs", "rules")

    _json: str
    _text: str
    cases: int
    decisions: int
    rules: tuple[RuleStatistics, ...]
    outputs: tuple[OutputStatistics, ...] | None
    coverage: tuple[Coverage, ...]

    def __init__(self, data: _StatisticsData) -> None:
        """Internal: runs and comparisons make statistics, from what the core gives."""
        form_json, text, constants, values, missed_values = data
        form: dict[str, Any] = json.loads(form_json)
        rules: list[RuleStatistics] = []
        for i, rule in enumerate(form["rules"]):
            constant, condition_constants = constants[i]
            conditions = tuple(
                ConditionStatistics(
                    c["pointer"],
                    c["op"],
                    c["true"],
                    c["false"],
                    c["unknown"],
                    _truth(condition_constants[j]),
                )
                for j, c in enumerate(rule["conditions"])
            )
            rules.append(
                RuleStatistics(
                    rule["name"],
                    rule.get("id"),
                    rule.get("row"),
                    rule["pointer"],
                    rule["selected"],
                    rule["fired"],
                    rule["not_fired"],
                    rule["unknown"],
                    conditions,
                    _truth(constant),
                )
            )
        outputs = None
        if "outputs" in form and values is not None:
            outputs = tuple(
                OutputStatistics(
                    column["output"],
                    tuple(
                        OutputValueStatistics(values[i][j][0], item["selected"], values[i][j][1])
                        for j, item in enumerate(column["values"])
                    ),
                )
                for i, column in enumerate(form["outputs"])
            )
        coverage: list[Coverage] = []
        for i, measure in enumerate(form["coverage"]):
            missed = tuple(
                Missed(
                    item["pointer"],
                    item.get("rule"),
                    item.get("output"),
                    missed_values[i][j] if "output" in item else None,
                )
                for j, item in enumerate(measure["missed"])
            )
            coverage.append(
                Coverage(
                    _measure(measure["measure"]),
                    measure["covered"],
                    measure["total"],
                    missed,
                    measure.get("unreachable", 0),
                )
            )
        set_ = object.__setattr__
        set_(self, "_json", form_json)
        set_(self, "_text", text)
        set_(self, "cases", form["cases"])
        set_(self, "decisions", form["decisions"])
        set_(self, "rules", tuple(rules))
        set_(self, "outputs", outputs)
        set_(self, "coverage", tuple(coverage))

    def measure(self, measure: CoverageMeasure | str) -> Coverage | None:
        """The coverage of `measure`, or `None` when it is not given."""
        return next((item for item in self.coverage if item.measure == measure), None)

    def to_dict(self) -> dict[str, Any]:
        """The statistics' JSON form, the `statistics` member of a test run (`spec/tests.md`).

        Values are in the JSON encoding of values (a decimal is
        `{"$decimal": "0.15"}`), so the form is JSON as it is.
        """
        return json.loads(self._json)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Statistics):
            return NotImplemented
        return self._json == other._json

    def __hash__(self) -> int:
        return hash(self._json)

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"statistics are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"statistics are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        cases = f"{self.cases} case{'' if self.cases == 1 else 's'}"
        rules = f"{len(self.rules)} rule{'' if len(self.rules) == 1 else 's'}"
        return f"<Statistics: {cases}, {rules}>"

    def __str__(self) -> str:
        """The statistics as text, the same in every language (`spec/tests.md`, *Text*)."""
        return self._text


def _statistics(data: _StatisticsData | None) -> Statistics | None:  # pyright: ignore[reportUnusedFunction]  # used by TestRun and TestComparison
    """The statistics the core gives, or `None`."""
    return None if data is None else Statistics(data)
