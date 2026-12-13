# The classes of this module build one another from their native objects, and
# check at run time the arguments their types already describe.
# pyright: reportPrivateUsage=false, reportUnnecessaryIsInstance=false
"""Comparing two versions of rules on the same cases (`spec/comparison.md`).

    comparison = old.diff(new, ["cases/discounts.json"])
    comparison.has_unexpected_changes  # what a command line fails on
    for item in comparison.items:
        print(item.path, item.id, item.kind, item.expected)
    print(comparison)  # the core's text

Both versions run the same case files (or each its own), side `a` (`self`,
the version you start from) and then side `b` (the new one); their results
are joined by path and id, and each case whose decision differs is a change,
expected when side `b`'s case states it in its expectation. The core runs,
joins, classifies and explains every item; this module builds the objects
from what it gives.

Within version 1 of the format new kinds of change, parts and reasons may
appear: they come as plain strings, not as members of the enums below.
Whether a change is expected is a closed set (`True` or `False`).
"""

from __future__ import annotations

import enum
import json
import types
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, ClassVar, NoReturn

from cleanrules import _cleanrules as _native
from cleanrules._bundles import BundleComparison, BundleDifference, Relation
from cleanrules._cases import (
    CaseStatus,
    ExpectedOutput,
    Interrupted,
    Interruption,
    TestRunBundle,
    TestRunFile,
    TestRunSummary,
    _copy,
    _known,
    _limit,
)
from cleanrules._rules import Aggregate
from cleanrules._statistics import Statistics, _statistics
from cleanrules._tables import TablePolicy

if TYPE_CHECKING:
    from cleanrules._bundles import BundleEngine
    from cleanrules.errors import CleanRulesError

__all__ = [
    "CaseDecision",
    "CaseOutcome",
    "ChangeKind",
    "ChangedPart",
    "ComparedItem",
    "ComparedRun",
    "ComparedRunLimits",
    "OutcomeCounts",
    "TestComparison",
    "TestComparisonSummary",
    "Unstated",
]


class ChangeKind(enum.StrEnum):
    """The kind of an item of a comparison (`spec/comparison.md`, *Changes*); an open set."""

    SAME_SELECTION_OTHER_OUTPUT = "same_selection_other_output"
    """The same rules selected, and other outputs."""
    OTHER_SELECTION_SAME_OUTPUT = "other_selection_same_output"
    """Other rules selected, and the same outputs."""
    OTHER_SELECTION_OTHER_OUTPUT = "other_selection_other_output"
    """Other rules selected, and other outputs."""
    OTHER_UNKNOWN = "other_unknown"
    """The same rules selected and outputs, and other unknown rules."""
    ERROR = "error"
    """A new error, an error that is gone, or another error; or a case file one side cannot read."""
    ADDED = "added"
    """A case only side `b` has."""
    REMOVED = "removed"
    """A case only side `a` has."""


class ChangedPart(enum.StrEnum):
    """A part of a decision that differs between the two sides, in order. New parts may appear."""

    SELECTED = "selected"
    OUTPUT = "output"
    UNKNOWN = "unknown"
    ERROR = "error"


class Unstated(enum.StrEnum):
    """Why a change is unexpected (`spec/comparison.md`, *Expected changes*); an open set.

    A part that differs and that side `b`'s expectation does not check, or
    `STATUS`: side `b` did not pass its case.
    """

    SELECTED = "selected"
    OUTPUT = "output"
    UNKNOWN = "unknown"
    ERROR = "error"
    STATUS = "status"
    """Side `b`'s result is not `passed`."""


_DecisionData = tuple[list[str], str, Any, list[dict[str, Any]], list[str]]
_OutcomeData = tuple[str, _DecisionData | None, Any, str | None]
_ItemData = tuple[str, _OutcomeData | None, _OutcomeData | None]


class CaseDecision:
    """What a decision gave, without its result trees: what an expectation checks; immutable.

    Attributes:
        selected: The effective ids of the selected rules, in selection order.
        output: The single output with all its keys (a new dict on each
            access), `ExpectedOutput.NOTHING_SELECTED` when no rule was
            selected, or `None` when the decision has no single output
            (`rule_order`, and `collect` without an aggregate).
        outputs: The outputs of the selected rules, in selection order (new
            dicts on each access).
        unknown: The effective ids of the rules whose condition is unknown,
            sorted by code point.
    """

    __slots__ = ("_output", "_outputs", "selected", "unknown")

    selected: tuple[str, ...]
    unknown: tuple[str, ...]
    _output: dict[str, Any] | ExpectedOutput | None
    _outputs: tuple[dict[str, Any], ...]

    def __init__(self, data: _DecisionData) -> None:
        """Internal: comparisons make decisions."""
        selected, kind, output, outputs, unknown = data
        set_ = object.__setattr__
        set_(self, "selected", tuple(selected))
        given: dict[str, Any] | ExpectedOutput | None = None
        if kind == "output":
            given = output
        elif kind == "nothing_selected":
            given = ExpectedOutput.NOTHING_SELECTED
        set_(self, "_output", given)
        set_(self, "_outputs", tuple(outputs))
        set_(self, "unknown", tuple(unknown))

    @property
    def output(self) -> dict[str, Any] | ExpectedOutput | None:
        """The single output, a new dict; `NOTHING_SELECTED`; or `None` without a single output."""
        return _copy(self._output)

    @property
    def outputs(self) -> tuple[dict[str, Any], ...]:
        """The outputs of the selected rules, new dicts."""
        return _copy(self._outputs)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, CaseDecision):
            return NotImplemented
        return (self.selected, self._output, self._outputs, self.unknown) == (
            other.selected,
            other._output,
            other._outputs,
            other.unknown,
        )

    __hash__: ClassVar[None] = None  # type: ignore[assignment]  # it holds dicts

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"decisions are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"decisions are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        return (
            f"CaseDecision(selected={self.selected!r}, output={self._output!r},"
            f" unknown={self.unknown!r})"
        )


class CaseOutcome:
    """What one side gave an item of a comparison; immutable.

    Attributes:
        status: The status of the side's result against its case's expectation.
        decision: The decision, when evaluation gave one; otherwise `None`.
        error: The error evaluation raised (whatever the status: a case that
            expects that error has passed), or the error of a case file that
            cannot be read, as an exception; otherwise `None`.
        explanation_text: For a change explained, the text of the decision's
            explanation; otherwise `None`.
    """

    __slots__ = ("decision", "error", "explanation_text", "status")

    status: CaseStatus
    decision: CaseDecision | None
    error: CleanRulesError | None
    explanation_text: str | None

    def __init__(self, data: _OutcomeData) -> None:
        """Internal: comparisons make outcomes."""
        status, decision, error, explanation_text = data
        set_ = object.__setattr__
        set_(self, "status", CaseStatus(status))
        set_(self, "decision", None if decision is None else CaseDecision(decision))
        set_(self, "error", error)
        set_(self, "explanation_text", explanation_text)

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"outcomes are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"outcomes are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        what = "an error" if self.decision is None else "a decision"
        return f"<CaseOutcome {self.status.value}: {what}>"


def _kind(name: str) -> ChangeKind | str:
    return _known(ChangeKind, name)


class ComparedItem:
    """One listed item of a comparison: a change, an added case or a removed case; immutable.

    Attributes:
        path: The path of the case's file, or `None`.
        id: The case's id; `None` for a case file that cannot be read.
        kind: The kind: a `ChangeKind`, or a kind a later version adds, as a
            string.
        expected: For a change, whether it is expected; `None` for an added
            or removed case (and for a later kind that is not a change).
        differences: For a change, the parts that differ, in order.
        unstated: For an unexpected change, why: `Unstated.STATUS`, or the
            parts that differ and that side `b`'s expectation does not check.
        a: What side `a` gave, when it gave the item a result.
        b: What side `b` gave, when it gave the item a result.
    """

    __slots__ = ("_json", "a", "b", "differences", "expected", "id", "kind", "path", "unstated")

    _json: str
    path: str | None
    id: str | None
    kind: ChangeKind | str
    expected: bool | None
    differences: tuple[ChangedPart | str, ...]
    unstated: tuple[Unstated | str, ...]
    a: CaseOutcome | None
    b: CaseOutcome | None

    def __init__(self, data: _ItemData) -> None:
        """Internal: comparisons make items."""
        text, a, b = data
        form: dict[str, Any] = json.loads(text)
        set_ = object.__setattr__
        set_(self, "_json", text)
        set_(self, "path", form.get("path"))
        set_(self, "id", form.get("id"))
        set_(self, "kind", _kind(form["change"]))
        set_(self, "expected", form.get("expected"))
        parts = tuple(_known(ChangedPart, part) for part in form.get("differences", []))
        set_(self, "differences", parts)
        set_(self, "unstated", tuple(_known(Unstated, why) for why in form.get("unstated", [])))
        set_(self, "a", None if a is None else CaseOutcome(a))
        set_(self, "b", None if b is None else CaseOutcome(b))

    @property
    def is_change(self) -> bool:
        """Whether it is a change of a decision (expected or not), not an added or removed case."""
        return self.expected is not None

    def to_dict(self) -> dict[str, Any]:
        """The item's JSON form, as a test comparison document writes it."""
        return json.loads(self._json)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, ComparedItem):
            return NotImplemented
        return self._json == other._json

    def __hash__(self) -> int:
        return hash(self._json)

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"items are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"items are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        where = " ".join(repr(part) for part in (self.path, self.id) if part is not None)
        expected = (
            "" if self.expected is None else (" expected" if self.expected else " unexpected")
        )
        kind = self.kind.value if isinstance(self.kind, ChangeKind) else self.kind
        return f"<ComparedItem {where or '(a case file without a path)'}: {kind}{expected}>"


@dataclass(frozen=True, slots=True)
class OutcomeCounts:
    """Counts of what a side's cases gave, among those that ran.

    Attributes:
        decisions: Cases whose evaluation gave a decision.
        nothing_selected: Cases whose decision selected no rule.
        with_unknown: Cases whose decision left some rule's condition unknown.
        error: Cases whose evaluation raised an error, expected or not.
    """

    decisions: int
    nothing_selected: int
    with_unknown: int
    error: int


@dataclass(frozen=True, slots=True)
class ComparedRunLimits:
    """The limits a side ran with (a comparison explains changes, not failures).

    Attributes:
        max_results: The most results, or `None` for no limit.
        max_steps: The most steps, one per rule for each case, or `None`.
    """

    max_results: int | None = None
    max_steps: int | None = None


class ComparedRun:
    """One side of a comparison: the header and summary of its run, without results; immutable.

    Attributes:
        source: What was run: `"ruleset"` or `"decision_table"`.
        hit_policy: The hit policy.
        aggregate: The `COLLECT` aggregate, if any.
        logic: The logic's name.
        strict: Whether evaluation is strict.
        ruleset_digest: The rule set digest of the side's rules, which the
            relation compares; always given.
        engine: The engine that ran it (this one) and the limits its case
            files were read with.
        bundle: The bundle's id and revision, for a bundle's cases.
        files: The case files given to the side, in order.
        limits: The limits it ran with.
        summary: The counts of its results, and how it stopped when partial.
        outcomes: What its cases gave.
        statistics: Its statistics, when asked for (`statistics=True`).
    """

    __slots__ = (
        "aggregate",
        "bundle",
        "engine",
        "files",
        "hit_policy",
        "limits",
        "logic",
        "outcomes",
        "ruleset_digest",
        "source",
        "statistics",
        "strict",
        "summary",
    )

    source: str
    hit_policy: TablePolicy
    aggregate: Aggregate | None
    logic: str
    strict: bool
    ruleset_digest: str
    engine: BundleEngine
    bundle: TestRunBundle | None
    files: tuple[TestRunFile, ...]
    limits: ComparedRunLimits
    summary: TestRunSummary
    outcomes: OutcomeCounts
    statistics: Statistics | None

    def __init__(self, data: dict[str, Any], statistics: Statistics | None) -> None:
        """Internal: comparisons make sides."""
        from cleanrules._bundles import BundleEngine, BundleLimits

        set_ = object.__setattr__
        set_(self, "source", data["source"])
        set_(self, "hit_policy", TablePolicy(data["hit_policy"]))
        set_(self, "aggregate", Aggregate(data["aggregate"]) if "aggregate" in data else None)
        set_(self, "logic", data["logic"])
        set_(self, "strict", bool(data.get("strict", False)))
        set_(self, "ruleset_digest", data["ruleset_digest"])
        engine = data["engine"]
        known = set(BundleLimits.__dataclass_fields__)
        limits = BundleLimits(**{k: v for k, v in engine["limits"].items() if k in known})
        # Both sides run on this engine, the one comparing them.
        set_(self, "engine", BundleEngine(engine["name"], engine["version"], limits, True))
        bundle = data.get("bundle")
        set_(
            self,
            "bundle",
            None if bundle is None else TestRunBundle(bundle["id"], bundle["revision"]),
        )
        set_(
            self, "files", tuple(TestRunFile(f.get("path"), f.get("digest")) for f in data["files"])
        )
        given = data["limits"]
        set_(self, "limits", ComparedRunLimits(given.get("max_results"), given.get("max_steps")))
        summary = data["summary"]
        interrupted = summary.get("interrupted")
        stopped = None
        if interrupted is not None:
            stopped = Interrupted(
                _known(Interruption, interrupted["reason"]), interrupted["remaining"]
            )
        set_(
            self,
            "summary",
            TestRunSummary(
                summary["total"],
                summary["passed"],
                summary["failed"],
                summary["error"],
                summary["partial"],
                stopped,
            ),
        )
        outcomes = data["outcomes"]
        set_(
            self,
            "outcomes",
            OutcomeCounts(
                outcomes["decisions"],
                outcomes["nothing_selected"],
                outcomes["with_unknown"],
                outcomes["error"],
            ),
        )
        set_(self, "statistics", statistics)

    @property
    def is_partial(self) -> bool:
        """Whether its run was interrupted."""
        return self.summary.partial

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"sides are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"sides are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        what = "rule set" if self.source == "ruleset" else self.source.replace("_", " ")
        return f"<ComparedRun of a {what}: {self.summary.total} results>"


@dataclass(frozen=True, slots=True)
class TestComparisonSummary:
    """The counts of a comparison's items, listed or not.

    Attributes:
        total: Every item of the two sides, joined.
        unchanged: Items unchanged.
        changed: The changes, `expected` plus `unexpected`.
        expected: Changes expected.
        unexpected: Changes unexpected.
        added: Cases only side `b` has.
        removed: Cases only side `a` has.
        not_compared: Items not compared (a side stopped before them, or a
            file neither side can read).
        partial: Whether either side was interrupted.
        by_change: The number of changes of each kind (a read-only mapping,
            every kind of change in order; a later kind by its name).
        compared: The items compared on both sides, unchanged or changed:
            0 when the comparison checked no decision (a gate should fail
            then, as `cleanrules diff` does).
        differs: The items listed: the changes and the cases added or
            removed; 0 when both versions decide every shared case alike and
            hold the same cases.
    """

    __test__ = False  # not a test class, for pytest
    __hash__: ClassVar[None] = None  # type: ignore[assignment]  # it holds a mapping proxy

    total: int
    unchanged: int
    changed: int
    expected: int
    unexpected: int
    added: int
    removed: int
    not_compared: int
    partial: bool
    by_change: Mapping[ChangeKind | str, int]
    compared: int
    differs: int


class TestComparison:
    """The comparison of two versions of rules on the same cases (`spec/comparison.md`); immutable.

    Made by `RuleSet.diff`, `DecisionTable.diff` and `Bundle.diff`.

    Attributes:
        relation: How the two sides relate: the same rules or not (by rule
            set digest), on the same engine or not (the limits their case
            files were read with); never `Relation.CONFLICT`.
        bundles: For two bundles, their comparison (`Bundle.compare`), whose
            relation may differ (it looks at the engines that made them).
        a: Side `a`, the version compared (`self`).
        b: Side `b`, the other version.
        max_explained: The most changes explained.
        summary: The counts of the items.
        items: The changes, added cases and removed cases, in comparison
            order; unchanged and not compared items are only counted.
    """

    __test__ = False

    __slots__ = (
        "_data",
        "_native",
        "a",
        "b",
        "bundles",
        "items",
        "max_explained",
        "relation",
        "summary",
    )

    _native: _native.TestComparison
    _data: dict[str, Any]
    relation: Relation
    bundles: BundleComparison | None
    a: ComparedRun
    b: ComparedRun
    max_explained: int
    summary: TestComparisonSummary
    items: tuple[ComparedItem, ...]

    def __init__(self, native: _native.TestComparison) -> None:
        """Internal: comparators make comparisons."""
        data: dict[str, Any] = json.loads(native.to_json())
        set_ = object.__setattr__
        set_(self, "_native", native)
        set_(self, "_data", data)
        set_(self, "relation", Relation(data["relation"]))
        bundles = data.get("bundles")
        set_(
            self,
            "bundles",
            None
            if bundles is None
            else BundleComparison(
                Relation(bundles["relation"]),
                bundles["identical"],
                tuple(BundleDifference(d) for d in bundles["differences"]),
            ),
        )
        set_(self, "a", ComparedRun(data["a"], _statistics(native.statistics(False))))
        set_(self, "b", ComparedRun(data["b"], _statistics(native.statistics(True))))
        set_(self, "max_explained", data["limits"]["max_explained"])
        summary = data["summary"]
        by_change = {_kind(kind): count for kind, count in summary["by_change"].items()}
        set_(
            self,
            "summary",
            TestComparisonSummary(
                summary["total"],
                summary["unchanged"],
                summary["changed"],
                summary["expected"],
                summary["unexpected"],
                summary["added"],
                summary["removed"],
                summary["not_compared"],
                summary["partial"],
                types.MappingProxyType(by_change),
                *native.summary_counts,
            ),
        )
        set_(self, "items", tuple(ComparedItem(item) for item in native.items()))

    @property
    def has_unexpected_changes(self) -> bool:
        """Whether some change is unexpected: what a command line fails on."""
        return self._native.has_unexpected_changes

    @property
    def is_complete(self) -> bool:
        """Whether every item was compared: no side was interrupted, none left not compared."""
        return self._native.is_complete

    @property
    def is_partial(self) -> bool:
        """Whether either side was interrupted, so some items are not compared."""
        return self.summary.partial

    def to_dict(self) -> dict[str, Any]:
        """The test comparison document of the JSON format (`spec/comparison.md`, *JSON*).

        Values are in the JSON encoding of values (a decimal is
        `{"$decimal": "0.15"}`), so the document is JSON as it is.
        """
        return {
            "version": _native.FORMAT_VERSION,
            "test_comparison": json.loads(json.dumps(self._data)),
        }

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"test comparisons are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"test comparisons are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        summary = self.summary
        partial = ", partial" if summary.partial else ""
        return (
            f"<TestComparison {self.relation.value}: {summary.changed} changed"
            f" ({summary.unexpected} unexpected), {summary.added} added,"
            f" {summary.removed} removed{partial}>"
        )

    def __str__(self) -> str:
        """The comparison as text, the same in every language (`spec/comparison.md`, *Text*)."""
        return self._native.text()


# --- Comparing ---------------------------------------------------------------------------


def _diff(  # pyright: ignore[reportUnusedFunction]  # used by RuleSet, DecisionTable and Bundle
    a: Any,
    b: Any,
    files_a: list[_native.CaseFile],
    files_b: list[_native.CaseFile],
    *,
    max_results: int | None,
    max_steps: int | None,
    max_explained: int | None,
    cancel: Callable[[], object] | None,
    statistics: bool,
    other_limits: ComparedRunLimits | None = None,
) -> TestComparison:
    """Compare side `a` running `files_a` with side `b` running `files_b`, in the core."""
    if cancel is not None and not callable(cancel):
        raise TypeError(f"cancel must be a callable, got {type(cancel).__name__}")
    if type(statistics) is not bool:
        raise TypeError(f"statistics must be a bool, got {type(statistics).__name__}")
    limits_b = None
    if other_limits is not None:
        if not isinstance(other_limits, ComparedRunLimits):
            raise TypeError(
                "other_limits is a ComparedRunLimits, such as ComparedRunLimits(max_results=10),"
                f" not {type(other_limits).__name__}"
            )
        limits_b = (
            _limit("other_limits.max_results", other_limits.max_results),
            _limit("other_limits.max_steps", other_limits.max_steps),
        )
    native = _native.compare_runs(
        a,
        b,
        files_a,
        files_b,
        max_results=_limit("max_results", max_results),
        max_steps=_limit("max_steps", max_steps),
        max_explained=_limit("max_explained", max_explained),
        statistics=statistics,
        limits_b=limits_b,
    )
    return TestComparison(native.compare(cancel))
