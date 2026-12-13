"""Rules, rule sets, decisions, explanations and summaries.

The semantics are in `spec/rules.md` and `spec/explain.md`.

    rules = RuleSet(
        [
            Rule("vip", (F.customer.years > 5) & (F.order.total > 1000), {"discount": 0.15}),
            Rule("loyal", F.customer.years > 2, {"discount": 0.05}),
        ],
        hit_policy="first",
    )
    decision = rules.evaluate({"customer": {"years": 3}, "order": {"total": 1200}})
    decision.output  # {"discount": 0.05}
    decision.explain().for_rule("vip").status  # "not_fired"

The core evaluates and explains; this module builds the objects idiomatically
and reads the results.
"""

from __future__ import annotations

import enum
import json
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import TYPE_CHECKING, Any, Literal, NoReturn, TypeAlias, overload

from cleanrules import _cleanrules as _native
from cleanrules._expr import Const, Expr, _wrap  # pyright: ignore[reportPrivateUsage]
from cleanrules.errors import (
    ActionError,
    CleanRulesError,
    EvaluationError,
    HitPolicyError,
    RuleDefinitionError,
    RuleNotFoundError,
)

if TYPE_CHECKING:
    from cleanrules._audit import Audit
    from cleanrules._cases import CaseFiles, CaseRun, TestRun
    from cleanrules._compare import ComparedRunLimits, TestComparison
    from cleanrules._tables import DecisionTable
    from cleanrules._trees import ResultTree

__all__ = [
    "Action",
    "ActionContext",
    "Aggregate",
    "Cause",
    "CauseGroup",
    "Counterfactual",
    "Decision",
    "Explanation",
    "FieldUsage",
    "HitPolicy",
    "Note",
    "Reason",
    "Rule",
    "RuleExplanation",
    "RuleResult",
    "RuleSet",
    "RuleSummary",
    "Status",
    "Summary",
    "Truth",
]

I64_MIN, I64_MAX = -(2**63), 2**63 - 1


class Aggregate(enum.StrEnum):
    """How `COLLECT` combines the outputs of the rules that fired."""

    SUM = "sum"
    """The exact sum of the non-null values, rounded once whatever the rule order.

    An int for ints, a decimal for ints and decimals, and the nearest float when a
    float is among them.
    """
    MIN = "min"
    """The smallest non-null value."""
    MAX = "max"
    """The largest non-null value."""
    COUNT = "count"
    """The number of non-null values."""


class HitPolicy(enum.StrEnum):
    """How a rule set turns the rules that fired into a decision (`spec/rules.md`)."""

    FIRST = "first"
    """The first rule that fired, in rule order."""
    PRIORITY = "priority"
    """The rule that fired with the highest priority; ties go to rule order."""
    UNIQUE = "unique"
    """The only rule that fired; more than one is a `HitPolicyError`."""
    ANY = "any"
    """The first rule that fired; the rules that fired must agree on their outputs."""
    RULE_ORDER = "rule_order"
    """Every rule that fired, in rule order."""
    COLLECT = "collect"
    """Every rule that fired, in rule order, optionally combined by an aggregate."""

    @property
    def single_hit(self) -> bool:
        """Whether at most one rule is selected."""
        return self not in (HitPolicy.RULE_ORDER, HitPolicy.COLLECT)


class Truth(enum.StrEnum):
    """A truth value of Kleene's three-valued logic."""

    TRUE = "true"
    FALSE = "false"
    UNKNOWN = "unknown"


class Status(enum.StrEnum):
    """What happened to a rule in a decision (`spec/explain.md`)."""

    SELECTED = "selected"
    """The rule fired and the hit policy selected it."""
    FIRED = "fired"
    """The rule fired but was not selected; its `note` says why."""
    NOT_FIRED = "not_fired"
    """The rule's condition was false."""
    UNKNOWN = "unknown"
    """The rule's condition was unknown: data was missing or of the wrong type."""


class Rule:
    """A named condition and its payload.

    Rules are immutable and compare by identity (their conditions are nodes, whose
    `==` builds conditions).

    Args:
        name: Unique within a rule set; appears in decisions and errors.
        when: The condition; the rule fires when it is true.
        then: The payload: string keys whose values are constants or value
            expressions such as `F.total * 0.1`. A payload is an association:
            its keys are kept, evaluated and given back sorted by Unicode code
            point, whatever their order here.
        id: What identifies the rule across versions of its rule set: a
            non-empty string, taken literally. Without one, the name does
            (`effective_id`). Effective ids are unique within a rule set. A
            rule renamed without an id becomes another rule when two versions
            are compared, so give it its old name as id
            (`Rule("gold_customer", F.vip, id="vip")`). Evaluation never reads
            the id: decisions, explanations and summaries name rules by name.
        priority: Used by the `PRIORITY` hit policy; higher wins.
        tags: Labels for grouping and filtering.
        description: A human-readable description.
        metadata: Free-form data (owner, ticket, version, ...), of at most
            1,000,000 values (`max_values`; a `FormatError` beyond it).
        do: An action: a callable that `RuleSet.run` calls with an
            `ActionContext` when the rule is selected (never `evaluate`), or
            the name of one, which `RuleSet.bind` (or `load` and `loads` with
            `actions=`) resolves in a registry the program supplies. A named
            action is data: it is written with the rule (`"do"` in JSON, `DO`
            in text), where a callable cannot be.

    Rules pickle and copy when their action does.

    Raises:
        RuleDefinitionError: If an argument is invalid.
        ExpressionError: If a payload value is not a value (a condition, NaN, ...).
    """

    __slots__ = ("_description", "_do", "_native", "_priority", "_then", "_when", "name")

    name: str
    _when: Expr
    _then: dict[str, Expr]
    _priority: int
    _description: str | None
    _native: _native.Rule
    _do: Action | None

    def __init__(
        self,
        name: str,
        when: Expr,
        then: Mapping[str, object] | None = None,
        *,
        id: str | None = None,
        priority: int = 0,
        tags: Iterable[str] = (),
        description: str | None = None,
        metadata: Mapping[str, object] | None = None,
        do: Action | str | None = None,
    ) -> None:
        if not isinstance(name, str) or not name:  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError(f"a rule name must be a non-empty string, got {name!r}")
        if not isinstance(when, Expr):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError(
                f"when must be a condition node, got {type(when).__name__} {when!r}",
                rule=name,
                hint="build conditions with F, e.g. F.total > 100",
            )
        if id is not None and not isinstance(id, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError(
                f"id must be a string, got {type(id).__name__} {id!r}",
                rule=name,
                hint="leave the id out to identify the rule by its name",
            )
        if type(priority) is not int:
            raise RuleDefinitionError(
                f"priority must be an int, got {type(priority).__name__} {priority!r}", rule=name
            )
        if not I64_MIN <= priority <= I64_MAX:
            raise RuleDefinitionError(f"priority {priority} does not fit in 64 bits", rule=name)
        if isinstance(tags, str):
            raise RuleDefinitionError(
                f"tags must be a collection of strings, not the string {tags!r}",
                rule=name,
                hint=f"use tags=[{tags!r}]",
            )
        tag_list = list(tags)
        if not all(isinstance(tag, str) for tag in tag_list):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError("tags must be strings", rule=name)
        if description is not None and not isinstance(description, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError(
                f"description must be a string, got {type(description).__name__}", rule=name
            )
        action: str | None = None
        if isinstance(do, str):
            action, do = do, None
        elif do is not None and not callable(do):
            raise RuleDefinitionError(
                f"do must be a callable or an action's name, got {type(do).__name__} {do!r}",
                rule=name,
                hint="pass a function that takes an ActionContext, or a registered name",
            )
        payload = _payload(name, then)
        frozen_metadata = _mapping(name, "metadata", metadata)
        # The core refuses an empty id (`spec/rules.md`, *Identity*).
        native = _native.rule(
            name,
            when._node,  # pyright: ignore[reportPrivateUsage]
            [(key, node._node) for key, node in payload.items()],  # pyright: ignore[reportPrivateUsage]
            priority,
            tag_list,
            description,
            frozen_metadata,
            action,
            id,
        )
        object.__setattr__(self, "name", name)
        object.__setattr__(self, "_when", when)
        object.__setattr__(self, "_then", payload)
        object.__setattr__(self, "_priority", priority)
        object.__setattr__(self, "_description", description)
        object.__setattr__(self, "_native", native)
        object.__setattr__(self, "_do", do)

    def __setattr__(self, name: str, value: object) -> None:
        raise AttributeError(f"rules are immutable: cannot set {name!r}")

    @property
    def id(self) -> str | None:
        """The id the rule was given, if any (`spec/rules.md`, *Identity*)."""
        return self._native.id

    @property
    def effective_id(self) -> str:
        """What identifies the rule across versions: its id, or its name when it has none."""
        return self._native.effective_id

    @property
    def when(self) -> Expr:
        """The condition."""
        return self._when

    @property
    def then(self) -> Mapping[str, Expr]:
        """The payload, keys sorted by Unicode code point; empty when the rule has none."""
        return dict(self._then)

    @property
    def priority(self) -> int:
        """The priority, for the `PRIORITY` hit policy."""
        return self._priority

    @property
    def tags(self) -> tuple[str, ...]:
        """The tags, sorted and without repeats."""
        return tuple(self._native.tags)

    @property
    def description(self) -> str | None:
        """The description, if any."""
        return self._description

    @property
    def metadata(self) -> Mapping[str, object]:
        """The metadata, as the core holds it (read-only)."""
        return MappingProxyType(self._native.metadata)

    @property
    def do(self) -> Action | None:
        """The action's code: given directly, or bound to the action's name; `None` if none."""
        return self._do

    @property
    def action_name(self) -> str | None:
        """The name of the rule's action, if it names one (bound or not)."""
        return self._native.action_name

    def _bound(self, do: Action) -> Rule:
        """This rule with `do` as the code of its named action."""
        rule = object.__new__(Rule)
        for slot in Rule.__slots__:
            object.__setattr__(rule, slot, getattr(self, slot))
        object.__setattr__(rule, "_do", do)
        return rule

    def __reduce__(self) -> tuple[Any, tuple[Any, ...]]:
        return (
            _make_rule,
            (
                self.name,
                self._when,
                dict(self._then),
                self._priority,
                self.tags,
                self._description,
                dict(self.metadata),
                self._do,
                self.action_name,
                self.id,
            ),
        )

    def __repr__(self) -> str:
        then = "" if not self._then else f", {dict(self._then)!r}"
        identity = "" if self.id is None else f", id={self.id!r}"
        do = "" if self.action_name is None else f", do={self.action_name!r}"
        return f"Rule({self.name!r}, {self._when!r}{then}{identity}{do})"


# Pickles store these functions by name: keep the names.
def _make_rule(
    name: str,
    when: Expr,
    then: dict[str, Expr],
    priority: int,
    tags: tuple[str, ...],
    description: str | None,
    metadata: dict[str, object],
    do: Action | None,
    action: str | None = None,
    id: str | None = None,
) -> Rule:
    # `action` and `id` come last, with defaults: older pickles lack them.
    rule = Rule(
        name,
        when,
        then,
        id=id,
        priority=priority,
        tags=tags,
        description=description,
        metadata=metadata,
        do=do if action is None else action,
    )
    return rule if action is None or do is None else rule._bound(do)  # pyright: ignore[reportPrivateUsage]


def _make_ruleset(
    rules: tuple[Rule, ...],
    hit_policy: str,
    aggregate: str | None,
    logic: str,
    strict: bool,
) -> RuleSet:
    return RuleSet(rules, hit_policy=hit_policy, aggregate=aggregate, logic=logic, strict=strict)


@dataclass(frozen=True, slots=True, eq=False)
class ActionContext:
    """What an action receives (`spec/rules.md`, *Actions*).

    Attributes:
        rule: The rule whose action runs.
        data: The input, as given to `RuleSet.run`.
        result: The rule's result in the decision: its truth and its output.
        tree: The result tree of the rule's condition: each node's truth or
            value, and why it is unknown.
        output: The rule's evaluated payload (empty when it has none).
        decision: The whole decision.
    """

    rule: Rule
    data: object
    result: RuleResult
    tree: ResultTree
    output: Mapping[str, object]
    decision: Decision


Action: TypeAlias = Callable[[ActionContext], object]
"""A callable that `RuleSet.run` calls when its rule is selected; its result is ignored."""


def _payload(rule: str, then: Mapping[str, object] | None) -> dict[str, Expr]:
    if then is None:
        return {}
    if not isinstance(then, Mapping):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise RuleDefinitionError(
            f"then must be a mapping, got {type(then).__name__} {then!r}",
            rule=rule,
            hint='e.g. then={"discount": 0.1}',
        )
    items = list(then.items())
    for key, _ in items:
        if not isinstance(key, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise RuleDefinitionError(f"payload keys must be strings, got {key!r}", rule=rule)
    payload: dict[str, Expr] = {}
    # A payload is an association: keys by code point, as the core keeps them,
    # so the first error is that of the first key (`spec/rules.md`, *Rules*).
    for key, value in sorted(items, key=lambda item: item[0]):
        if isinstance(value, Expr):
            payload[key] = value
            continue
        try:
            payload[key] = Const(value)
        except CleanRulesError as error:
            raise type(error)(
                f"then[{key!r}]: {error.message}", hint=error.hint, rule=rule
            ) from error
    return payload


def _mapping(rule: str, what: str, value: Mapping[str, object] | None) -> dict[str, object]:
    if value is None:
        return {}
    if not isinstance(value, Mapping):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise RuleDefinitionError(
            f"{what} must be a mapping, got {type(value).__name__}", rule=rule
        )
    items = dict(value)
    if not all(isinstance(key, str) for key in items):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise RuleDefinitionError(f"{what} keys must be strings", rule=rule)
    return items


class RuleSet(Sequence[Rule]):
    """Rules evaluated together under a hit policy.

    A rule set is an immutable sequence of rules, indexed by position or by name.

    Args:
        rules: The rules, in order; names must be unique, and so must effective
            ids (`Rule.effective_id`).
        hit_policy: How the rules that fired become a decision (`HitPolicy` or its
            name).
        aggregate: With `COLLECT`, combine the outputs: `"sum"`, `"min"`, `"max"`
            or `"count"`.
        logic: The logic, by name; `"boolean"` is Kleene's three-valued logic.
        strict: Raise an `EvaluationError` instead of returning unknown for
            missing fields and type mismatches.

    Raises:
        RuleDefinitionError: For repeated names, then repeated effective ids
            (naming the second rule), an aggregate without `COLLECT`, or an
            unknown hit policy or aggregate.
        RegistryError: For an unknown logic.
    """

    __slots__ = ("_aggregate", "_by_name", "_hit_policy", "_logic", "_native", "_rules", "_strict")

    def __init__(
        self,
        rules: Iterable[Rule],
        *,
        hit_policy: HitPolicy | str = HitPolicy.FIRST,
        aggregate: Aggregate | str | None = None,
        logic: str = "boolean",
        strict: bool = False,
    ) -> None:
        try:
            items = tuple(rules)
        except TypeError:
            raise RuleDefinitionError(
                f"RuleSet takes an iterable of rules, got {type(rules).__name__} {rules!r}"
            ) from None
        for rule in items:
            if not isinstance(rule, Rule):  # pyright: ignore[reportUnnecessaryIsInstance]
                raise RuleDefinitionError(
                    f"RuleSet takes Rule objects, got {type(rule).__name__} {rule!r}"
                )
        try:
            policy = HitPolicy(str(hit_policy).lower())
        except ValueError:
            raise RuleDefinitionError(
                f"unknown hit policy {hit_policy!r}",
                hint=f"use one of: {', '.join(p.value for p in HitPolicy)}",
            ) from None
        chosen: Aggregate | None = None
        if aggregate is not None:
            try:
                chosen = Aggregate(str(aggregate).lower())
            except ValueError:
                raise RuleDefinitionError(
                    f"unknown aggregate {aggregate!r}", hint="use one of: count, max, min, sum"
                ) from None
        if type(strict) is not bool:
            raise RuleDefinitionError(f"strict must be a bool, got {strict!r}")
        self._native = _native.ruleset(
            [rule._native for rule in items],  # pyright: ignore[reportPrivateUsage]
            policy.value,
            None if chosen is None else chosen.value,
            logic,
            strict,
        )
        self._rules = items
        self._by_name = {rule.name: rule for rule in items}
        self._hit_policy = policy
        self._aggregate = chosen
        self._logic = logic
        self._strict = strict

    @property
    def rules(self) -> tuple[Rule, ...]:
        """The rules, in order."""
        return self._rules

    @property
    def hit_policy(self) -> HitPolicy:
        """The hit policy."""
        return self._hit_policy

    @property
    def aggregate(self) -> Aggregate | None:
        """The `COLLECT` aggregate, if any."""
        return self._aggregate

    @property
    def logic(self) -> str:
        """The logic's name."""
        return self._logic

    @property
    def strict(self) -> bool:
        """Whether evaluation raises instead of returning unknown."""
        return self._strict

    def evaluate(self, data: object, *, max_values: int | None = None) -> Decision:
        """Evaluate the rule set on one input.

        Args:
            data: The input: dicts, lists and scalars (other objects arrive with a
                later version of the binding).
            max_values: The most values read from the input's native data
                (1,000,000): an object referenced from several places counts
                each time it is converted, and a list along the paths counts
                its length. An input beyond it is refused, not evaluated
                (`spec/data-model.md`, *Reading native data*, *Limits*).

        Returns:
            The `Decision`.

        Raises:
            EvaluationError: In strict mode, for a missing field or a type
                mismatch; or a `HitPolicyError` when the policy cannot decide.
            FormatError: For an input beyond `max_values`, in every mode, with
                the code `limit_exceeded` and `name == "max_values"`.
        """
        return Decision(self, self._native.evaluate(data, max_values))

    def read_decision(
        self,
        text: str | bytes,
        *,
        format: Literal["json", "yaml"] = "json",
        max_size: int | None = None,
        max_nesting: int | None = None,
        max_depth: int | None = None,
    ) -> Decision:
        """Read a decision this rule set made, recorded as JSON or YAML.

            decision = rules.read_decision(path.read_text())
            print(decision.explain())

        The decision is checked against the rule set node by node, so one that
        belongs to another rule set, or that the rule set could not have made,
        is refused (`spec/json-format.md`, *Reading a decision*). It explains
        and writes like an evaluated one. Opaque values come back as `None`: a
        recorded decision keeps their type's name, not the object.

        Args:
            text: The document, as `dumps(decision)` or `decision.to_dict()`
                wrote it; `bytes` are UTF-8.
            format: `"json"` or `"yaml"`.
            max_size: The largest text, in bytes.
            max_nesting: The deepest nesting of objects and arrays.
            max_depth: The deepest result tree, in nodes.

        Raises:
            FormatError: For invalid JSON or YAML, with its line and column; a
                document that is not a decision; one beyond the limits; and,
                with the code `decision_mismatch`, a decision that does not
                belong to the rule set.
            UnsupportedError: For a format other than JSON or YAML.
        """
        limits = (("max_size", max_size), ("max_nesting", max_nesting), ("max_depth", max_depth))
        for name, limit in limits:
            if limit is not None and limit < 1:
                raise ValueError(f"{name} must be at least 1, got {limit}")
        data = text.encode("utf-8") if isinstance(text, str) else text
        native = self._native.read_decision(data, format, max_size, max_nesting, max_depth)
        return Decision(self, native)

    def bind(self, actions: Mapping[str, Action]) -> RuleSet:
        """This rule set with its named actions resolved in a registry (`spec/rules.md`, *Actions*).

            rules = cleanrules.load("pricing.json").bind({"notify": notify})

        The registry is the only place names are looked up: never as import
        paths or code, so a rule file can only call what the program registers.
        Every named action is checked, in rule order, whether or not its rule
        would fire. Rules whose action is a callable keep it. To bind a single
        rule, put it in a rule set, or pass `actions=` when reading it.

        Args:
            actions: Each action's name and its callable, which takes an
                `ActionContext`.

        Returns:
            A new rule set; this one is unchanged.

        Raises:
            RegistryError: For a named action the registry lacks, with the
                rule, the name and the registered names.
            TypeError: For a registry that is not a mapping of names to
                callables.
        """
        if not isinstance(actions, Mapping):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError(
                f"actions are a mapping of names to callables, got {type(actions).__name__}"
            )
        for name, action in actions.items():
            if not isinstance(name, str):  # pyright: ignore[reportUnnecessaryIsInstance]
                raise TypeError(f"action names are str, got {type(name).__name__} {name!r}")
            if not callable(action):
                raise TypeError(f"the action {name!r} is not callable: {action!r}")
        self._native.check_action_names(list(actions))
        rules = [
            rule if rule.action_name is None else rule._bound(actions[rule.action_name])  # pyright: ignore[reportPrivateUsage]
            for rule in self._rules
        ]
        return RuleSet(
            rules,
            hit_policy=self._hit_policy,
            aggregate=self._aggregate,
            logic=self._logic,
            strict=self._strict,
        )

    def run(self, data: object, *, max_values: int | None = None) -> Decision:
        """Evaluate like `evaluate`, then run the actions of the selected rules.

        Actions run in rule order, each with an `ActionContext`. `evaluate` never
        runs them, so a decision can be computed any number of times.
        `max_values` is as in `evaluate`.

        Returns:
            The `Decision`.

        Raises:
            ActionError: If an action raised; the original exception is its
                `__cause__`, and it carries the `decision` and the rules whose
                actions had already run (`executed`). Later actions do not run.
            RegistryError: If a rule names an action that is not bound
                (`bind`); checked before evaluating, so nothing runs.
            EvaluationError: As `evaluate`.
            FormatError: As `evaluate`, for an input beyond `max_values`.
        """
        from cleanrules._trees import _tree  # pyright: ignore[reportPrivateUsage]

        # Named actions must be bound: the core reports the first that is not.
        bound = [r.action_name for r in self._rules if r.action_name and r.do is not None]
        self._native.check_action_names(bound)
        decision = self.evaluate(data, max_values=max_values)
        executed: list[str] = []
        for result in decision.selected:
            action = result.rule.do
            if action is None:
                continue
            position = decision.results.index(result)
            data_tree, encoded = decision._native.rule_tree(position)  # pyright: ignore[reportPrivateUsage]
            context = ActionContext(
                rule=result.rule,
                data=data,
                result=result,
                tree=_tree(data_tree, json.loads(encoded)),
                output=result.output or MappingProxyType({}),
                decision=decision,
            )
            try:
                action(context)
            except Exception as error:
                raise ActionError(
                    f"the action raised {type(error).__name__}: {error}",
                    rule=result.rule.name,
                    executed=executed,
                    decision=decision,
                    hint="later actions did not run; the decision is in error.decision",
                ) from error
            executed.append(result.rule.name)
        return decision

    def evaluate_many(
        self, rows: Iterable[object], *, max_values: int | None = None
    ) -> list[Decision]:
        """Evaluate the rule set on each input of a batch, in order.

        `max_values` applies to each input on its own, as in `evaluate`.

        Raises:
            EvaluationError: As `evaluate`; the error's `row` is the input's position.
            FormatError: For the first input beyond `max_values`, with its `row`,
                before anything is evaluated.
        """
        _check_rows(rows)
        natives = self._native.evaluate_many(list(rows), max_values)
        return [Decision(self, native) for native in natives]

    def input_schema(self) -> dict[str, Any]:
        """The JSON Schema of the input it reads, for agents (`spec/agents.md`, *Input schemas*).

        Built from the summary: the fields it reads, each with the types its
        conditions expect, in the JSON format's encoding (a decimal is
        `{"$decimal": "0.15"}`). It is advisory: inputs are never checked against it.
        """
        return json.loads(self._native.input_schema_json())

    def summary(self) -> Summary:
        """Describe the rule set without evaluating it: rules, fields read, outputs, tags."""
        actions = [rule.do is not None for rule in self._rules]
        return Summary(json.loads(self._native.summary_json(actions)), self._native, actions)

    def audit(
        self,
        *,
        max_terms: int | None = None,
        max_steps: int | None = None,
        ruleset_digest: bool = False,
    ) -> Audit:
        """Audit the rule set without any input (`spec/audit.md`).

            report = rules.audit()
            for d in report.diagnostics:
                print(d.severity, d.code, d.rules, d.message, d.witness)

        The audit reports tests whose types never match, conditions that are
        never true, rules never selected, rules that fire together and inputs
        for which no rule fires, with an input that shows each of the last two
        (`Diagnostic.witness`), which this rule set has evaluated. Every
        finding is true; what the audit could not decide is listed in
        `Audit.undecided`. The GIL is released while the core audits.

        Args:
            max_terms: The most boxes in the true or false description of one
                node (256); a node that needs more is read as not modelled.
            max_steps: The work of the whole audit, in steps (1,000,000); when
                it runs out, each check stops and says how much it left.
            ruleset_digest: Carry the rule set digest in the report and its
                document (`Audit.ruleset_digest`), as a decision can.

        Raises:
            UnsupportedError: For a logic other than `"boolean"` (no rule set
                takes one yet: the audit of graded logics comes with them).
            TypeError: For a limit that is not an int, or a `ruleset_digest`
                that is not a bool.
            ValueError: For a negative limit.
        """
        from cleanrules._audit import Audit, _check_options  # pyright: ignore[reportPrivateUsage]

        max_terms, max_steps = _check_options(max_terms, max_steps, ruleset_digest)
        return Audit(_native.audit_ruleset(self._native, max_terms, max_steps, ruleset_digest))

    def test(
        self,
        files: CaseFiles,
        *,
        max_results: int | None = None,
        max_steps: int | None = None,
        max_explained: int | None = None,
        cancel: Callable[[], object] | None = None,
        ruleset_digest: bool = False,
        statistics: bool = False,
    ) -> TestRun:
        """Run test cases against the rule set (`spec/tests.md`, *Running cases*).

            run = rules.test(["cases/discounts.json"])
            assert run.all_passed, str(run)

        Each case's input is evaluated (`evaluate`, never `run`: a test calls
        no action) and matched against its expectation; the result is
        `passed`, `failed` with the keys that do not match, or `error`. A case
        never stops the run, and a case file that cannot be read is one
        `error` result. The GIL is released while each case is evaluated.

        Args:
            files: The case files, in run order: `CaseFile`s, `Cases` (a file
                without a path) or paths, read from disk with
                `CaseFile.load`; one of them alone, or an iterable.
            max_results: Stop, partial, once that many results are given.
            max_steps: Stop, partial, before the case that would take the
                steps past it: a case costs one step per rule.
            max_explained: Explain the first that many failures (the core's
                default, 5, when left out): their results hold the text of the
                decision's explanation.
            cancel: A callable asked before each case, never while one is
                evaluated: the run stops, partial, when it returns a true
                value (such as `event.is_set`, or a deadline check). One
                that raises stops the run, and its exception propagates.
            ruleset_digest: Carry the rule set digest in the test run.
            statistics: Count what the cases made each rule and condition do,
                and the coverage, in `TestRun.statistics`.

        Raises:
            OSError: If a path cannot be read: the caller's error, not a result.
            TypeError: For an option of the wrong type, or a file that is not
                a `CaseFile`, `Cases` or path.
            ValueError: For a negative limit.
        """
        from cleanrules._cases import _files, _test  # pyright: ignore[reportPrivateUsage]

        return _test(
            "ruleset",
            self._native,
            _files(files),
            max_results=max_results,
            max_steps=max_steps,
            max_explained=max_explained,
            cancel=cancel,
            ruleset_digest=ruleset_digest,
            statistics=statistics,
        )

    def iter_test(
        self,
        files: CaseFiles,
        *,
        max_results: int | None = None,
        max_steps: int | None = None,
        max_explained: int | None = None,
        cancel: Callable[[], object] | None = None,
        ruleset_digest: bool = False,
        statistics: bool = False,
    ) -> CaseRun:
        """Run test cases one at a time: a `CaseRun`, an iterator of results.

            run = rules.iter_test(files, max_results=1000)
            for result in run:
                show(result)
            report = run.test_run()

        The same run as `test`, with the same arguments, given incrementally:
        each result before the next case is evaluated. Leaving the loop with
        `break` leaves the run where it is (it can go on); asking for
        `run.test_run()` then gives a partial run (`cancelled`).
        """
        from cleanrules._cases import _files, _iter_test  # pyright: ignore[reportPrivateUsage]

        return _iter_test(
            "ruleset",
            self._native,
            _files(files),
            max_results=max_results,
            max_steps=max_steps,
            max_explained=max_explained,
            cancel=cancel,
            ruleset_digest=ruleset_digest,
            statistics=statistics,
        )

    def diff(
        self,
        other: RuleSet | DecisionTable,
        files: CaseFiles,
        *,
        other_files: CaseFiles | None = None,
        max_results: int | None = None,
        max_steps: int | None = None,
        max_explained: int | None = None,
        cancel: Callable[[], object] | None = None,
        statistics: bool = False,
        other_limits: ComparedRunLimits | None = None,
    ) -> TestComparison:
        """Compare this version (side `a`) with `other` (side `b`) on cases (`spec/comparison.md`).

            comparison = old.diff(new, ["cases/discounts.json"])
            if comparison.has_unexpected_changes or not comparison.is_complete:
                print(comparison)

        Both sides run the case files, side `a` and then side `b`; their
        results are joined by path and id. A case whose decision differs is a
        change, expected when side `b`'s case states it (its expectation
        checks every part that differs and `b` passes it), so expected
        changes are written as the new version's expectations; a case only
        one side has is added or removed. Each side carries its rule set
        digest. The GIL is released while the core runs.

        Args:
            other: The other version: a rule set or a decision table.
            files: The case files of side `a`, as `test` takes them, and of
                side `b` unless `other_files` says.
            other_files: Side `b`'s case files, when they differ.
            max_results: Stop each side, partial, once it gave that many
                results; what a side did not reach is not compared.
            max_steps: Stop each side, partial, before the case that would
                take its steps past it.
            max_explained: Explain that many changes (the core's default,
                5, when left out), unexpected ones first: each side's
                `explanation_text`.
            cancel: A callable asked before each item of either side, side
                `a`'s first: both sides stop, partial, when it returns a true
                value. One that raises stops them, and its exception
                propagates; so does Ctrl-C.
            statistics: Gather each side's statistics (`ComparedRun.statistics`).
            other_limits: Side `b`'s run limits, when they differ from side
                `a`'s: they replace `max_results` and `max_steps` for side `b`
                (`ComparedRunLimits()` runs it without limits).

        Raises:
            OSError: If a path cannot be read.
            TypeError: For an option of the wrong type, or a version or file
                of the wrong type.
            ValueError: For a negative limit.
        """
        from cleanrules._cases import _files  # pyright: ignore[reportPrivateUsage]
        from cleanrules._compare import _diff  # pyright: ignore[reportPrivateUsage]

        # Each iterable of files is read once: a generator gives its files once.
        files_a = _files(files)
        files_b = files_a if other_files is None else _files(other_files)
        return _diff(
            self._native,
            _rules_native(other),
            files_a,
            files_b,
            max_results=max_results,
            max_steps=max_steps,
            max_explained=max_explained,
            cancel=cancel,
            statistics=statistics,
            other_limits=other_limits,
        )

    def __len__(self) -> int:
        return len(self._rules)

    @overload
    def __getitem__(self, key: int) -> Rule: ...
    @overload
    def __getitem__(self, key: slice) -> Sequence[Rule]: ...
    @overload
    def __getitem__(self, key: str) -> Rule: ...
    def __getitem__(self, key: int | slice | str) -> Rule | Sequence[Rule]:
        if isinstance(key, str):
            try:
                return self._by_name[key]
            except KeyError:
                raise _not_found(key, self._by_name) from None
        return self._rules[key]

    def get(self, name: str, default: Rule | None = None) -> Rule | None:
        """Return the rule with that name, or `default`."""
        return self._by_name.get(name, default)

    def __contains__(self, item: object) -> bool:
        if isinstance(item, str):
            return item in self._by_name
        return any(rule is item for rule in self._rules)

    def __iter__(self) -> Iterator[Rule]:
        return iter(self._rules)

    def __reduce__(self) -> tuple[Any, tuple[Any, ...]]:
        aggregate = None if self._aggregate is None else self._aggregate.value
        return (
            _make_ruleset,
            (self._rules, self._hit_policy.value, aggregate, self._logic, self._strict),
        )

    def __repr__(self) -> str:
        names = ", ".join(rule.name for rule in self._rules)
        return f"RuleSet([{names}], hit_policy={self._hit_policy.value!r})"


def _not_found(name: str, names: Iterable[str]) -> RuleNotFoundError:
    available = sorted(names)
    return RuleNotFoundError(
        f"no rule named {name!r}",
        name=name,
        available=available,
        hint=f"the rules are: {', '.join(available)}" if available else None,
    )


def _check_rows(rows: object) -> None:
    """Reject what is not a collection of inputs (`spec/rules.md`, *Strict mode*)."""
    cls = type(rows)
    if cls.__module__.split(".")[0] in ("pandas", "polars", "pyarrow") and hasattr(rows, "columns"):
        raise EvaluationError(
            f"cannot evaluate a {cls.__name__} row by row: iterating it yields column labels",
            hint="pass df.to_dict('records') (pandas) or df.iter_rows(named=True) (polars);"
            " vectorized validation comes with phase I",
        )
    if isinstance(rows, str | bytes | Mapping):
        raise EvaluationError(
            f"evaluate_many takes an iterable of inputs, got {cls.__name__}",
            hint="for a single input use evaluate(data); for several pass a list of them",
        )


def _frozen(output: Mapping[str, object] | None) -> Mapping[str, object] | None:
    return None if output is None else MappingProxyType(dict(output))


@dataclass(frozen=True, slots=True, eq=False)
class RuleResult:
    """One rule's result in a decision.

    Attributes:
        rule: The rule.
        fired: Whether its condition was true.
        truth: Its condition's truth value.
        output: Its evaluated payload (read-only), when the hit policy needed it;
            else `None`.
    """

    rule: Rule
    fired: bool
    truth: Truth
    output: Mapping[str, object] | None


class Decision:
    """The outcome of evaluating a rule set on one input. Immutable.

    Attributes:
        ruleset: The rule set that decided.
        results: Every rule's result, in rule order.
        selected: The results the hit policy selected, in rule order.
    """

    __slots__ = ("_native", "_output", "results", "ruleset", "selected")

    ruleset: RuleSet
    results: tuple[RuleResult, ...]
    selected: tuple[RuleResult, ...]
    _native: _native.Decision
    _output: Mapping[str, object] | HitPolicyError | None

    def __init__(self, ruleset: RuleSet, native: _native.Decision) -> None:
        results = tuple(
            RuleResult(rule, fired, Truth(truth), _frozen(output))
            for rule, (fired, truth, output) in zip(ruleset.rules, native.results(), strict=True)
        )
        try:
            output: Mapping[str, object] | HitPolicyError | None = _frozen(native.output())
        except HitPolicyError as error:
            output = error
        set_ = object.__setattr__
        set_(self, "ruleset", ruleset)
        set_(self, "_native", native)
        set_(self, "results", results)
        set_(self, "selected", tuple(results[i] for i in native.selected()))
        set_(self, "_output", output)

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"decisions are immutable: cannot set {name!r}")

    @property
    def hit_policy(self) -> HitPolicy:
        """The hit policy that decided."""
        return self.ruleset.hit_policy

    @property
    def fired(self) -> tuple[str, ...]:
        """The names of the rules that fired, in rule order (selected or not)."""
        return tuple(result.rule.name for result in self.results if result.fired)

    @property
    def outputs(self) -> tuple[Mapping[str, object], ...]:
        """The payloads of the selected rules, in rule order (read-only)."""
        return tuple(result.output or MappingProxyType({}) for result in self.selected)

    @property
    def output(self) -> Mapping[str, object] | None:
        """The single output: the winner's payload or the aggregate; `None` if none.

        Raises:
            HitPolicyError: For `RULE_ORDER`, and `COLLECT` without an aggregate,
                which have several outputs (read `outputs`).
        """
        if isinstance(self._output, HitPolicyError):
            error = self._output
            raise type(error)(error.message, hint=error.hint, code=error.code)
        return self._output

    @property
    def aggregated(self) -> Mapping[str, object] | None:
        """With `COLLECT` and an aggregate, its values; `None` when nothing was selected."""
        if self.ruleset.aggregate is None:
            return None
        return self.output

    def explain(self) -> Explanation:
        """Explain every rule: selected, fired but not selected, not fired, or unknown.

        Returns:
            An `Explanation`: each rule's status, and its requirement, whose causes
            hold the conditions, the values read and counterfactuals.
        """
        return Explanation(self._native)

    def why_not(self, name: str) -> RuleExplanation:
        """Explain one rule, typically one that did not fire or was not selected.

        Raises:
            RuleNotFoundError: If the rule set has no rule with that name.
        """
        return self.explain().for_rule(name)

    def to_dict(self, *, ruleset_digest: bool = False) -> dict[str, Any]:
        """The decision document of the JSON format (`spec/json-format.md`, *Decisions*).

            record = decision.to_dict(ruleset_digest=True)
            record["decision"]["ruleset_digest"]  # "sha256:…", digest(decision.ruleset)

        The `at` pointers of the explanation's JSON form point into this document.

        Args:
            ruleset_digest: Write the rule set digest of the rule set that
                made the decision (`digest(decision.ruleset, omit_actions=True)`),
                which ties the record to the exact rules, such as those of a
                bundle: `RuleSet.read_decision` refuses it with another rule
                set. A decision read with a digest is written with it either way.
        """
        native = self._native.to_json(ruleset_digest)
        return _document("decision", json.loads(native))

    def __repr__(self) -> str:
        names = ", ".join(result.rule.name for result in self.selected)
        return f"<Decision {self.hit_policy.value}: selected [{names}]>"


# --- Explanations ---------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Reason:
    """Why a result is unknown or null (`spec/ast.md`, *Results and reasons*).

    Attributes:
        code: The reason, such as `"missing_field"` or `"type_mismatch"`.
        paths: The field paths involved.
        types: The type groups involved, for type mismatches.
        detail: Informative text, if any.
    """

    code: str
    paths: tuple[tuple[str | int, ...], ...]
    types: tuple[str, ...]
    detail: str | None


@dataclass(frozen=True, slots=True)
class Counterfactual:
    """What a comparison needed: `path op target`, and how far the value was.

    Attributes:
        path: The field compared.
        op: The comparison it needed, such as `"gt"`.
        target: The value it was compared with.
        gap: How far the value was from the target: a number, a `timedelta` for
            dates and datetimes, or `None` when there is no exact gap.
    """

    path: tuple[str | int, ...]
    op: str
    target: object
    gap: object | None


@dataclass(frozen=True, slots=True, eq=False)
class Cause:
    """A condition in a rule's requirement, with what was read (`spec/explain.md`).

    Attributes:
        node: The condition.
        truth: Its truth value.
        negated: Whether it appears under a negation, so it had to be false.
        holds: Whether it went the way the rule needed.
        values: The fields it read and their values, in order.
        reason: Why it is unknown, if it is.
        counterfactual: For a comparison that did not hold, what it needed.
    """

    node: Expr
    truth: Truth
    negated: bool
    holds: bool
    values: tuple[tuple[tuple[str | int, ...], object], ...]
    reason: Reason | None
    counterfactual: Counterfactual | None
    _text: _Text | None = field(default=None, init=False, repr=False, compare=False)

    def __repr__(self) -> str:
        return f"<Cause {self.node!r}: {self.truth.value}>"

    def __str__(self) -> str:
        """The cause's line in the explanation: `x > 10 is false (x = 8); short by 2`.

        A cause built or changed by hand has no text, and gives its `repr`.
        """
        return self._text.get() if self._text is not None else repr(self)


@dataclass(frozen=True, slots=True, eq=False)
class CauseGroup:
    """Requirements that must all hold (`kind == "all"`) or any of which suffices."""

    kind: str
    items: tuple[Cause | CauseGroup, ...]


@dataclass(frozen=True, slots=True)
class Note:
    """Why a rule that fired was not selected.

    Attributes:
        kind: `"lower_priority"`, `"same_priority"`, `"any_agrees"` or
            `"earlier_rule"`.
        winner: The rule selected instead.
        priority: This rule's priority, under `PRIORITY`.
        winner_priority: The winner's priority, under `PRIORITY`.
    """

    kind: str
    winner: str
    priority: int | None
    winner_priority: int | None


@dataclass(frozen=True, slots=True, eq=False)
class RuleExplanation:
    """The explanation of one rule.

    Attributes:
        rule: The rule's name.
        status: What happened to it.
        requirement: What it needed: a cause, or a group of them.
        note: Why it was not selected, when it fired.
        achievable: When it did not fire, whether some option could make it fire.
    """

    rule: str
    status: Status
    requirement: Cause | CauseGroup
    note: Note | None
    achievable: bool | None
    _text: _Text | None = field(default=None, init=False, repr=False, compare=False)

    def __str__(self) -> str:
        """The rule's part of the explanation's text (`spec/explain.md`, *Text*).

        A rule explanation built or changed by hand has no text, and gives its
        `repr`.
        """
        return self._text.get() if self._text is not None else repr(self)

    @property
    def causes(self) -> tuple[Cause, ...]:
        """The causes of the requirement, in order, without their grouping."""
        found: list[Cause] = []
        stack: list[Cause | CauseGroup] = [self.requirement]
        while stack:
            item = stack.pop()
            if isinstance(item, Cause):
                found.append(item)
            else:
                stack.extend(reversed(item.items))
        return tuple(found)


def _requirement(data: dict[str, Any]) -> Cause | CauseGroup:
    if data["kind"] != "cause":
        return CauseGroup(data["kind"], tuple(_requirement(item) for item in data["items"]))
    reason = data["reason"]
    counterfactual = data["counterfactual"]
    return Cause(
        node=_wrap(data["node"]),
        truth=Truth(data["truth"]),
        negated=data["negated"],
        holds=data["holds"],
        values=tuple((tuple(path), value) for path, value in data["values"]),
        reason=None
        if reason is None
        else Reason(reason[0], reason[1], tuple(reason[2]), reason[3]),
        counterfactual=None if counterfactual is None else Counterfactual(*counterfactual),
    )


class _Texts:
    """The texts of an explanation, made by the core on first use and shared."""

    __slots__ = ("_native", "_value")

    def __init__(self, native: _native.Decision) -> None:
        self._native = native
        self._value: tuple[str, list[tuple[str, list[str]]]] | None = None

    def get(self) -> tuple[str, list[tuple[str, list[str]]]]:
        if self._value is None:
            self._value = self._native.explanation_texts()
        return self._value


class _Text:
    """The text of one rule of an explanation, or of one of its causes."""

    __slots__ = ("_cause", "_rule", "_texts")

    def __init__(self, texts: _Texts, rule: int, cause: int | None = None) -> None:
        self._texts, self._rule, self._cause = texts, rule, cause

    def get(self) -> str:
        rule, causes = self._texts.get()[1][self._rule]
        return rule if self._cause is None else causes[self._cause]


DEFAULT_BUDGET: int = _native.DEFAULT_BUDGET
"""The default budget of a compact explanation, in Unicode code points."""
MIN_BUDGET: int = _native.MIN_BUDGET
"""The smallest budget of a compact explanation."""
MAX_BUDGET: int = _native.MAX_BUDGET
"""The largest budget of a compact explanation."""


@dataclass(frozen=True)
class CompactExplanation:
    """An explanation's text cut to a budget (`spec/agents.md`, *Compact explanations*).

    Attributes:
        text: The text, at most the budget in Unicode code points.
        complete: Whether it is the explanation's whole text.
    """

    text: str
    complete: bool

    def __str__(self) -> str:
        return self.text


class Explanation:
    """The explanation of a decision (`spec/explain.md`).

    Attributes:
        rules: Each rule's explanation, in rule order.
        selected: The names of the selected rules.
    """

    __slots__ = ("_native", "_texts", "rules", "selected")

    rules: tuple[RuleExplanation, ...]
    selected: tuple[str, ...]

    def __init__(self, native: _native.Decision) -> None:
        self._native = native
        self.rules = tuple(
            RuleExplanation(
                rule=entry["rule"],
                status=Status(entry["status"]),
                requirement=_requirement(entry["requirement"]),
                note=None if entry["note"] is None else Note(*entry["note"]),
                achievable=entry["achievable"],
            )
            for entry in native.explanation()
        )
        self._texts = _Texts(native)
        for position, entry in enumerate(self.rules):
            object.__setattr__(entry, "_text", _Text(self._texts, position))
            for index, cause in enumerate(entry.causes):
                object.__setattr__(cause, "_text", _Text(self._texts, position, index))
        self.selected = tuple(e.rule for e in self.rules if e.status is Status.SELECTED)

    def for_rule(self, name: str) -> RuleExplanation:
        """Return one rule's explanation.

        Raises:
            RuleNotFoundError: If there is no rule with that name.
        """
        for entry in self.rules:
            if entry.rule == name:
                return entry
        raise _not_found(name, (entry.rule for entry in self.rules))

    def to_dict(self) -> dict[str, Any]:
        """The explanation document of the JSON format (`spec/json-format.md`)."""
        return _document("explanation", json.loads(self._native.explanation_json()))

    def compact(self, budget: int = DEFAULT_BUDGET) -> CompactExplanation:
        """The explanation's text cut to fit a model's context (`spec/agents.md`).

        Args:
            budget: The most Unicode code points of the text, line breaks
                included, from 256 to 1048576. Selected rules are kept first,
                then unknown ones, then those that fired, then those that could.

        Raises:
            TypeError: If the budget is not an int (a bool is not one).
            FormatError: If it is out of that range, with the code
                `format_error` and the pointer `/budget`, as the tool reports it.
        """
        if isinstance(budget, bool) or not isinstance(budget, int):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError(f"budget must be an int, not {type(budget).__name__}")
        # Any int outside the range is the core's error, whatever its size.
        budget = min(max(budget, 0), MAX_BUDGET + 1)
        text, complete = self._native.compact_explanation(budget)
        return CompactExplanation(text=text, complete=complete)

    def __repr__(self) -> str:
        statuses = ", ".join(f"{entry.rule}: {entry.status.value}" for entry in self.rules)
        return f"<Explanation: {statuses}>"

    def __str__(self) -> str:
        """The explanation as text, the same in every language (`spec/explain.md`, *Text*).

        A header names the policy and the selected rules; then each rule has a
        line with its mark (`[x]` fired, `[ ]` not fired, `[?]` unknown), status
        and condition, followed by its causes, such as
        `- customer.years > 5 is false (customer.years = 3); short by 2`.
        """
        return self._texts.get()[0]


# --- Summaries ------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class FieldUsage:
    """A field a rule set reads, and where.

    Attributes:
        path: The field's path.
        conditions: The rules whose conditions read it, in rule order.
        payloads: The `(rule, key)` payload values that read it, in order.
    """

    path: tuple[str | int, ...]
    conditions: tuple[str, ...]
    payloads: tuple[tuple[str, str], ...]


@dataclass(frozen=True, slots=True)
class RuleSummary:
    """A rule in a summary: name, priority, payload keys, and whether and how it acts."""

    name: str
    priority: int
    outputs: tuple[str, ...]
    action: bool = False
    action_name: str | None = None


class Summary:
    """What a rule set reads and produces, without evaluating it (`spec/explain.md`).

    Attributes:
        hit_policy: The hit policy.
        aggregate: The `COLLECT` aggregate, if any.
        logic: The logic's name.
        strict: Whether evaluation is strict.
        rules: Each rule's name, priority, payload keys and whether it has an
            action, in rule order.
        fields: Every field read, in first-appearance order, with where it is read.
        outputs: The payload keys, in first-appearance order.
        tags: Each tag with the names of its rules.
    """

    __slots__ = (
        "_actions",
        "_data",
        "_native",
        "aggregate",
        "fields",
        "hit_policy",
        "logic",
        "outputs",
        "rules",
        "strict",
        "tags",
    )

    _data: dict[str, Any]
    _native: _native.RuleSet
    _actions: list[bool]
    hit_policy: HitPolicy
    aggregate: Aggregate | None
    logic: str
    strict: bool
    rules: tuple[RuleSummary, ...]
    fields: tuple[FieldUsage, ...]
    outputs: tuple[str, ...]
    tags: Mapping[str, tuple[str, ...]]

    def __init__(self, data: dict[str, Any], native: _native.RuleSet, actions: list[bool]) -> None:
        """Internal: `RuleSet.summary()` builds summaries."""
        set_ = object.__setattr__
        set_(self, "_data", data)
        set_(self, "_native", native)
        set_(self, "_actions", actions)
        set_(self, "hit_policy", HitPolicy(data["hit_policy"]))
        set_(self, "aggregate", Aggregate(data["aggregate"]) if "aggregate" in data else None)
        set_(self, "logic", data["logic"])
        set_(self, "strict", bool(data.get("strict", False)))
        set_(
            self,
            "rules",
            tuple(
                RuleSummary(
                    rule["name"],
                    _int(rule["priority"]),
                    tuple(rule["outputs"]),
                    rule.get("action", False),
                    rule.get("do"),
                )
                for rule in data["rules"]
            ),
        )
        set_(
            self,
            "fields",
            tuple(
                FieldUsage(
                    tuple(usage["path"]),
                    tuple(usage["conditions"]),
                    tuple((use["rule"], use["key"]) for use in usage["payloads"]),
                )
                for usage in data["fields"]
            ),
        )
        set_(self, "outputs", tuple(data["outputs"]))
        set_(self, "tags", MappingProxyType({e["tag"]: tuple(e["rules"]) for e in data["tags"]}))

    def to_dict(self) -> dict[str, Any]:
        """The summary document of the JSON format (`spec/json-format.md`)."""
        return _document("summary", json.loads(json.dumps(self._data)))

    def __setattr__(self, name: str, value: object) -> NoReturn:
        raise AttributeError(f"summaries are immutable: cannot set {name!r}")

    def __delattr__(self, name: str) -> NoReturn:
        raise AttributeError(f"summaries are immutable: cannot delete {name!r}")

    def __repr__(self) -> str:
        return f"<Summary: {len(self.rules)} rules, {len(self.fields)} fields>"

    def __str__(self) -> str:
        """The summary as text, the same in every language (`spec/explain.md`, *Summaries*)."""
        return self._native.summary_text(self._actions)


def _document(key: str, content: dict[str, Any]) -> dict[str, Any]:
    return {"version": _native.FORMAT_VERSION, key: content}


def _int(value: int | dict[str, str]) -> int:
    """An integer of the JSON format: beyond 2**53 it is written `{"$int": "..."}`."""
    return int(value["$int"]) if isinstance(value, dict) else value


def _rules_native(other: object) -> Any:
    """The native rules of the other version of `diff`: a `RuleSet` or a `DecisionTable`."""
    from cleanrules._bundles import Bundle
    from cleanrules._tables import DecisionTable

    if isinstance(other, RuleSet | DecisionTable):
        return other._native  # pyright: ignore[reportPrivateUsage]
    if isinstance(other, Bundle):
        raise TypeError(
            "rules are compared with rules, a RuleSet or a DecisionTable: compare two bundles"
            " with Bundle.diff, or these rules with bundle.rules (which keeps a table a"
            " table); rules taken out of bundles skip the bundles' conflict check, so check"
            " a.compare(b).relation first"
        )
    raise TypeError(
        f"the other version is a RuleSet or a DecisionTable, not {type(other).__name__}"
    )
