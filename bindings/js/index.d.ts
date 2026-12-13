// Types of the `cleanrules` package (`index.js`, `index.wasm.js`, `index.deno.js`):
// the idiomatic API (conditions, rules, rule sets, decisions, explanations,
// summaries, result trees, decision tables, bundles and documents), the errors, the
// marker values and the versions. The native
// classes are in `cleanrules/native` (`native.d.ts`, over the `binding.d.ts`
// napi-rs writes).

import type { Decision as NativeDecision, Limits } from './binding.js'

/** The version of the JSON format this build reads and writes. */
export declare const FORMAT_VERSION: number

/**
 * The version of the package, which is the version of the engine: the
 * `engine.version` of the bundles it makes.
 */
export declare const version: string

/** An exact decimal, given by its literal text, such as `"0.10"`. */
export declare class Decimal {
  constructor(text: string)
  /** The literal, as given. */
  readonly text: string
  toString(): string
}

/** A float, for a `number` that would otherwise read as an int. */
export declare class Float {
  constructor(value: number)
  /** The number. */
  readonly value: number
  valueOf(): number
  toString(): string
}

/** A day of the proleptic Gregorian calendar, years 1 to 9999. */
export declare class LocalDate {
  constructor(year: number, month: number, day: number)
  readonly year: number
  readonly month: number
  readonly day: number
  toString(): string
}

/** A date and a time of day, to the microsecond, without a time zone. */
export declare class NaiveDateTime {
  constructor(
    year: number,
    month: number,
    day: number,
    hour?: number,
    minute?: number,
    second?: number,
    microsecond?: number,
  )
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
  readonly microsecond: number
  toString(): string
}

/**
 * An aware datetime as the engine gives it back: an instant, to the
 * microsecond, with its local date and time in its IANA time zone or at a
 * fixed offset. The same in every runtime; it reads back as the same value.
 * Only the engine makes them: as input, pass a `Date` or a
 * `Temporal.ZonedDateTime`.
 */
export declare class ZonedDateTime {
  private constructor()
  readonly year: number
  /** From 1. */
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
  readonly microsecond: number
  /** The offset from UTC at this instant, in seconds. */
  readonly offsetSeconds: number
  /** The IANA time zone, such as `"Europe/Madrid"`, or `null` for a fixed offset. */
  readonly timeZone: string | null
  /** The instant, in microseconds since 1970-01-01T00:00:00Z. */
  readonly epochMicroseconds: bigint
  /** The instant as a `Date` (to the millisecond, rounded toward the past). */
  toDate(): Date
  /**
   * The same instant as a `Temporal.ZonedDateTime`, in its IANA zone or at its
   * offset; in a named zone its local fields follow the runtime's zone
   * database. A `TypeError` where the runtime has no `Temporal`, a
   * `RangeError` for an offset with seconds (Temporal's offset zones have
   * whole minutes). Typed `Temporal.ZonedDateTime` where TypeScript's
   * libraries declare Temporal, `unknown` otherwise.
   */
  toTemporal(): TemporalZonedDateTime
  /** RFC 9557, as the JSON format writes it: `2026-10-31T09:30:00+01:00[Europe/Madrid]`. */
  toString(): string
  /** `toString()`, for `JSON.stringify`. */
  toJSON(): string
}

/** `decimal("0.10")`: an exact decimal (JavaScript has none). */
export declare function decimal(text: string): Decimal
/** `float(2)`: the number as a float, not an int. */
export declare function float(value: number): Float
/** `date(2026, 11, 4)`: a date (months count from 1). */
export declare function date(year: number, month: number, day: number): LocalDate
/** `datetime(2026, 11, 4, 9, 30)`: a naive datetime (no time zone). */
export declare function datetime(
  year: number,
  month: number,
  day: number,
  hour?: number,
  minute?: number,
  second?: number,
  microsecond?: number,
): NaiveDateTime

/** The context fields of an error (`spec/errors.md`, *Codes*); each only when it applies. */
export interface ErrorContext {
  /** A JSON Pointer into the document read. */
  readonly pointer?: string
  /** The 1-based line of a syntax error. */
  readonly line?: number
  /** The 1-based column, in code points. */
  readonly column?: number
  /** The rule concerned. */
  readonly rule?: string
  /** The rules concerned, in rule order. */
  readonly rules: readonly string[]
  /** The full path of the field being read. */
  readonly path?: ReadonlyArray<string | number>
  /** The type groups involved. */
  readonly types: readonly string[]
  /** The position of the input in a batch. */
  readonly row?: number
  /** The name looked up. */
  readonly name?: string
  /** The names that exist, sorted. */
  readonly available: readonly string[]
  /** The rules whose actions had run. */
  readonly executed: readonly string[]
  /** The failing node, in its JSON form. */
  readonly node?: unknown
  /** What was not supported. */
  readonly operation?: string
  /** Why it was not supported. */
  readonly reason?: string
}

export interface CleanRulesErrorOptions {
  /** The stable error code; defaults to the class's own. */
  code?: string
  /** How to fix it. */
  hint?: string | null
  /** The context fields that apply. */
  context?: Partial<ErrorContext>
  /** The error or value that caused it. */
  cause?: unknown
  /** For an `ActionError`, the decision whose actions were running. */
  decision?: Decision | NativeDecision | null
}

/** The base class of every error raised by cleanrules. */
export declare class CleanRulesError extends Error {
  constructor(message: string, options?: CleanRulesErrorOptions)
  /** The code of the class (empty for the base class). */
  static readonly defaultCode: string
  /** The stable error code, such as `"missing_field"`. */
  readonly code: string
  /** How to fix it, or `null`. */
  readonly hint: string | null
  /** The context fields that apply. */
  readonly context: ErrorContext
  /**
   * For an `ActionError`, the decision whose actions were running: a
   * `Decision` from `RuleSet.run`, or a native one from the native layer's
   * `run`; otherwise `null`.
   */
  readonly decision: Decision | NativeDecision | null
  /**
   * The error's JSON form (`spec/errors.md`, *JSON form*), as an object for
   * `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so the
   * text reads back as the same form, except that a float zero loses its sign
   * (`JSON.stringify(-0)` is `0`); integer-like keys, such as a payload key
   * `"10"`, come first, as in any plain object, which changes nothing: members
   * have no order. Its `node`, if any, is exact
   * in `dumps` of the node.
   */
  toJSON(): Record<string, unknown>
}

/** A document is invalid (`format_error`, `unsupported_version`, `limit_exceeded`, `decision_mismatch`). */
export declare class FormatError extends CleanRulesError {}
/** A condition node breaks a construction rule (`expression_error`). */
export declare class ExpressionError extends CleanRulesError {}
/** A rule or rule set breaks a construction rule (`rule_definition_error`). */
export declare class RuleDefinitionError extends CleanRulesError {}
/** The text syntax cannot be parsed (`rule_syntax_error`). */
export declare class RuleSyntaxError extends CleanRulesError {}
/** A name is not registered (`registry_error`). */
export declare class RegistryError extends CleanRulesError {}
/** A rule set has no rule by that name (`rule_not_found`). */
export declare class RuleNotFoundError extends CleanRulesError {}
/** Strict evaluation cannot go on (`evaluation_error` and its children). */
export declare class EvaluationError extends CleanRulesError {}
/** Strict mode met a field that cannot be resolved (`missing_field`). */
export declare class MissingFieldError extends EvaluationError {}
/** Strict mode met values of incompatible types (`type_mismatch`). */
export declare class TypeMismatchError extends EvaluationError {}
/** The hit policy cannot decide (`hit_policy_error`). */
export declare class HitPolicyError extends EvaluationError {}
/** An action threw while running a decision (`action_error`). */
export declare class ActionError extends CleanRulesError {}
/** This build, logic or format version cannot do the operation (`unsupported`). */
export declare class UnsupportedError extends CleanRulesError {}

// --- Values --------------------------------------------------------------

/** `Temporal.ZonedDateTime` where the TypeScript libraries in use declare Temporal; otherwise `unknown`. */
export type TemporalZonedDateTime = typeof globalThis extends {
  Temporal: { ZonedDateTime: abstract new (...args: never[]) => infer Zoned }
}
  ? Zoned
  : unknown

/** A Temporal value (`Temporal.PlainDate`, `Temporal.ZonedDateTime`...), or a polyfill's. */
export interface TemporalValue {
  readonly [Symbol.toStringTag]: `Temporal.${string}`
}

/**
 * A constant (`spec/data-model.md`, *Constants*): JavaScript values next to a
 * node become constants by themselves (`F.x.gt(5)`).
 */
export type Constant =
  | null
  | boolean
  | number
  | bigint
  | string
  | Decimal
  | Float
  | LocalDate
  | NaiveDateTime
  | ZonedDateTime
  | Date
  | TemporalValue

/**
 * An opaque value given back: the very object the engine read from the input
 * (or `null` in a recorded decision, which keeps only its type's name).
 */
export type Opaque = object

/** A value given back (`spec/data-model.md`, *Values given back*). */
export type Value =
  | null
  | boolean
  | number
  | bigint
  | string
  | Decimal
  | LocalDate
  | NaiveDateTime
  | ZonedDateTime
  | Value[]
  | { [key: string]: Value }
  | Opaque

/** A payload or an output: keys with their values, frozen. */
export type Output = Readonly<Record<string, Value>>

/** A field path: keys (strings) and indices (numbers), outermost first. */
export type FieldPath = ReadonlyArray<string | number>

// --- Names ---------------------------------------------------------------

/** How a rule set turns the rules that fired into a decision (`spec/rules.md`). */
export type HitPolicy = 'first' | 'priority' | 'unique' | 'any' | 'rule_order' | 'collect'
/** How `collect` combines the outputs of the rules that fired. */
export type Aggregate = 'sum' | 'min' | 'max' | 'count'
/** A truth value of Kleene's three-valued logic. */
export type Truth = 'true' | 'false' | 'unknown'
/** What happened to a rule in a decision (`spec/explain.md`). */
export type Status = 'selected' | 'fired' | 'not_fired' | 'unknown'
/** Where a node may appear: as a condition, as a value, or as either. */
export type Kind = 'condition' | 'value' | 'any'
/** Which ends of `between` are included. */
export type Closed = 'both' | 'left' | 'right' | 'none'
/** How `round` drops digits, as Java's `RoundingMode` (`spec/ast.md`, *Rounding*). */
export type RoundingMode = 'half_even' | 'half_up' | 'half_down' | 'up' | 'down' | 'ceiling' | 'floor'
/** A comparison's tag. */
export type CompareOp = 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge'
/** Why a rule that fired was not selected. */
export type NoteKind = 'lower_priority' | 'same_priority' | 'any_agrees' | 'earlier_rule'
/** Whether each item of a group matters (`all`), or one is enough (`any`). */
export type GroupKind = 'all' | 'any'
/** A node's tag (`spec/ast.md`, *Catalogue*). */
export type Tag =
  | 'field'
  | 'const'
  | CompareOp
  | 'and'
  | 'or'
  | 'not'
  | 'in'
  | 'between'
  | 'is_null'
  | 'matches'
  | 'starts_with'
  | 'ends_with'
  | 'contains'
  | 'add'
  | 'sub'
  | 'mul'
  | 'div'
  | 'abs'
  | 'neg'
  | 'round'
/** Why a result is unknown or null (`spec/ast.md`, *Results and reasons*). */
export type ReasonCode =
  | 'missing_field'
  | 'null'
  | 'type_mismatch'
  | 'unorderable'
  | 'division_by_zero'
  | 'int_overflow'
  | 'decimal_overflow'
  | 'nan_result'
  | 'read_error'

// --- Conditions ----------------------------------------------------------

/** An operand of a comparison or of arithmetic: a node or a constant. */
export type Operand = Expr | Constant

/**
 * A node of a condition tree, immutable (`spec/ast.md`). Build nodes with
 * `F`, `field`, `constant`, `and`, `or`, `not` and these methods; the core
 * checks each one as it is built (`ExpressionError`).
 */
export declare class Expr {
  protected constructor()
  /** The node's tag, such as `"gt"` or `"and"` (`spec/ast.md`, *Catalogue*). */
  readonly tag: Tag
  /** Whether the node is a condition, a value, or either. */
  readonly kind: Kind
  /** The direct child nodes, in order. */
  children(): readonly Expr[]
  /** This node and all its descendants, in pre-order (parents first). */
  walk(): Generator<Expr, void, undefined>
  /** The paths of every field the node reads, in order of first appearance (frozen). */
  fieldPaths(): readonly FieldPath[]
  /** Whether `other` is a node with the same structure, operators and constants. */
  sameAs(other: unknown): boolean
  /** The canonical text: `customer.age >= 18 AND NOT blocked`. */
  toString(): string
  /**
   * The node in the JSON format (`spec/json-format.md`, *Conditions*), as an
   * object for `JSON.stringify`: a float that holds an integer is `{"$float":
   * n}`, so the text reads back as the same node, except that a float zero
   * loses its sign (`JSON.stringify(-0)` is `0`); integer-like keys, such as a
   * payload key `"10"`, come first, as in any plain object, which changes
   * nothing: members have no order. `dumps(node)`
   * writes it exactly.
   */
  toJSON(): Record<string, unknown>
  /** `this = other`; comparing with `null` is refused (use `isNull()`). */
  eq(other: Operand): Expr
  /** `this != other`. */
  ne(other: Operand): Expr
  /** `this < other`. */
  lt(other: Operand): Expr
  /** `this <= other`. */
  le(other: Operand): Expr
  /** `this > other`. */
  gt(other: Operand): Expr
  /** `this >= other`. */
  ge(other: Operand): Expr
  /** `this AND others...` (fuzzytool's `&`). */
  and(...others: Expr[]): Expr
  /** `this OR others...` (fuzzytool's `|`). */
  or(...others: Expr[]): Expr
  /** `NOT this` (fuzzytool's `~`). */
  not(): Expr
  /** `this + other`. */
  add(other: Operand): Expr
  /** `this - other`. */
  sub(other: Operand): Expr
  /** `this * other`. */
  mul(other: Operand): Expr
  /** `this / other`; a division by zero is unknown. */
  div(other: Operand): Expr
  /** `-this`. */
  neg(): Expr
  /** The absolute value. */
  abs(): Expr
  /**
   * An int or a decimal rounded to `scale` digits after the point (0 to 38), as a
   * decimal: `F.price.mul(decimal('0.85')).round(2)`; `mode` is `'half_even'` by
   * default. A float operand is unknown with a type mismatch.
   */
  round(scale: number, options?: { mode?: RoundingMode }): Expr
  /** Membership in constants of one type group: `F.country.isIn(['ES', 'PT'])` (an iterable object, never a string). */
  isIn(values: Iterable<Constant> & object): Expr
  /** A range test, both ends included unless `closed` says otherwise. */
  between(low: Operand, high: Operand, options?: { closed?: Closed }): Expr
  /** Whether the value is missing or null; never unknown. */
  isNull(): Expr
  /** A regular expression search (the Rust `regex` syntax). */
  matches(pattern: string): Expr
  startsWith(prefix: string): Expr
  endsWith(suffix: string): Expr
  /** Whether a string contains the literal `part`. */
  contains(part: string): Expr
}

/** A value looked up in the input by path. */
export declare class Field extends Expr {
  /** The keys and indices of the path, outermost first. */
  readonly path: FieldPath
  /** The field one or more segments further: `.at(0)` for an index, `.at('and')` for a key named like a method. */
  at(...segments: Array<string | number>): FieldRef
}

/** A constant. */
export declare class Const extends Expr {
  /** The constant, as a value given back. */
  readonly value: Value
}

/**
 * A field whose properties are fields one key further (`F.customer.age`),
 * except its own members; `then` is never a field, and an index is refused
 * (use `.at(i)`).
 */
export type FieldRef = Field &
  { readonly then: undefined } & { readonly [index: number]: never } & { readonly [name: string]: FieldRef }

/** The type of `F`: every property is a field, `then` excepted; an index is refused. */
export type FieldRoot = { readonly then: undefined } & { readonly [index: number]: never } & {
  readonly [name: string]: FieldRef
}

/**
 * The start of every field path. A property is a key; use `field(...)` or
 * `.at(...)` for indices and for keys named like a method. Under
 * `noUncheckedIndexedAccess`, TypeScript makes every key of an index
 * signature possibly `undefined`: type `F` after the input (`Fields<T>`) or
 * use `field(...)`.
 *
 * @example
 * F.customer.age.ge(18).and(F.country.isIn(['ES', 'PT']))
 * F.items.at(0).price.gt(10)
 */
export declare const F: FieldRoot

/** What a typed field path stops at: a value with no fields of its own. */
type FieldLeaf =
  | string
  | number
  | bigint
  | boolean
  | symbol
  | Date
  | Decimal
  | Float
  | LocalDate
  | NaiveDateTime
  | ZonedDateTime
  | TemporalValue

/** A field of a typed path: its members, and only its typed keys (`Fields<T>`). */
export type TypedField<T> = FieldsOf<NonNullable<T>> &
  Field & { readonly then: undefined } & { readonly [index: number]: never }

/** The fields of a value of type `T`: its keys, or for an array, its elements through `.at(i)`. */
export type FieldsOf<T> = T extends FieldLeaf
  ? unknown
  : T extends readonly (infer Element)[]
    ? { at(index: number): TypedField<Element> }
    : { readonly [K in keyof T & string]-?: TypedField<T[K]> }

/**
 * `F` typed after the shape of the input, for completion and checked keys,
 * with nothing possibly `undefined` (types only: at run time it is `F`).
 * Keys below the first are checked; an index goes through `.at(i)`.
 *
 * @example
 * interface Order { customer: { years: number }; items: { price: number }[] }
 * const O = F as Fields<Order>
 * O.customer.years.gt(5).and(O.items.at(0).price.gt(10))
 */
export type Fields<T> = FieldsOf<T> & FieldRoot

/**
 * A field by its path: `field('items', 0, 'price')`. A path of more than 256
 * segments, the default `limits.maxPathSegments`, throws a `FormatError` with
 * code `limit_exceeded`; read a longer one from a document with the limit raised.
 */
export declare function field(...path: Array<string | number>): FieldRef
/** A constant, where no node is involved: `constant(true)`. */
export declare function constant(value: Constant): Const
/** `a AND b AND ...`: at least two conditions. */
export declare function and(...operands: Expr[]): Expr
/** `a OR b OR ...`: at least two conditions. */
export declare function or(...operands: Expr[]): Expr
/** `NOT x`. */
export declare function not(operand: Expr): Expr

// --- Rules ---------------------------------------------------------------

/** An action: called by `RuleSet.run` when its rule is selected; synchronous, its result ignored. */
export type Action = (context: ActionContext) => void

/** A rule's payload: keys with nodes or constants, in any order (the core sorts them by code point). */
export type Payload = Readonly<Record<string, Operand>> | ReadonlyMap<string, Operand>

/** Data for a rule's metadata: null, booleans, numbers, strings, dates, arrays and objects. */
export type Metadata = Readonly<Record<string, unknown>> | ReadonlyMap<string, unknown>

export interface RuleOptions {
  /**
   * Identifies the rule across versions of its rule set (`spec/rules.md`,
   * *Identity*); without one, its name does. A non-empty string, taken
   * literally. A renamed rule keeps its identity only with an id.
   */
  id?: string | null
  /** Used by the `priority` hit policy; higher wins. 0 by default. */
  priority?: number | bigint
  /** Labels; kept sorted and without repeats. */
  tags?: Iterable<string>
  description?: string | null
  /** Free-form data (owner, ticket...). */
  metadata?: Metadata | null
  /** The action: a function, or the name of one that `RuleSet.bind` resolves. */
  do?: Action | string | null
}

/**
 * A named condition and its payload; immutable. The third argument is the
 * payload: options such as `priority` go in the fourth.
 *
 * @example
 * new Rule('vip', F.customer.years.gt(5), { discount: decimal('0.15') }, { priority: 10, do: 'notify' })
 */
export declare class Rule {
  constructor(name: string, when: Expr, then?: Payload | null, options?: RuleOptions)
  /** The rule's name, unique within a rule set; decisions and errors name the rule by it. */
  readonly name: string
  /** The id given to the rule, or `null` for none. */
  readonly id: string | null
  /** The id, or the name when the rule has no id; unique within a rule set. */
  readonly effectiveId: string
  readonly when: Expr
  /**
   * The payload: each key with its node, added by Unicode code point (a plain
   * object still lists integer-like keys first; a payload has no order).
   */
  readonly then: Readonly<Record<string, Expr>>
  readonly priority: number | bigint
  /** Sorted, without repeats. */
  readonly tags: readonly string[]
  readonly description: string | null
  /** As the core keeps it. */
  readonly metadata: Output
  /** The action's code: given, or bound to its name; `null` if none. */
  readonly do: Action | null
  /** The name of the rule's action, if it names one; otherwise `null`. */
  readonly actionName: string | null
  /**
   * The rule document of the JSON format (`{ version, rule }`), as an object
   * for `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so
   * the text reads back as the same rule, except that a float zero loses its
   * sign (`JSON.stringify(-0)` is `0`); integer-like keys, such as a payload
   * key `"10"`, come first, as in any plain object, which changes nothing:
   * members have no order. `dumps(rule)`
   * writes it exactly. An `UnsupportedError` for an action that is code
   * without a name.
   */
  toJSON(): Record<string, unknown>
}

export interface RuleSetOptions {
  /** `'first'` by default; names in any case. */
  hitPolicy?: HitPolicy | Uppercase<HitPolicy>
  /** With `'collect'`. */
  aggregate?: Aggregate | Uppercase<Aggregate> | null
  /** `'boolean'` (Kleene's three-valued logic) by default. */
  logic?: string
  /** Throw instead of giving unknown for missing fields and type mismatches. */
  strict?: boolean
}

/**
 * How native data is evaluated: `limits.maxValues` is the most values read
 * from one input (1,000,000 by default; `spec/data-model.md`, *Reading native
 * data*, *Limits*). An input beyond it is refused in every mode with a
 * `FormatError` (`limit_exceeded`, `context.name` `'max_values'`, and
 * `context.row` in a batch). The other limits apply to documents and JSON
 * inputs.
 */
export interface EvaluateOptions {
  limits?: Limits | null
}

/** How a recorded decision is read. */
export interface ReadDecisionOptions {
  format?: 'json' | 'yaml' | null
  limits?: Limits | null
}

/**
 * Rules evaluated together under a hit policy; immutable, iterable and indexed by name.
 *
 * @example
 * const rules = new RuleSet([vip, loyal], { hitPolicy: 'priority' })
 * rules.evaluate({ customer: { years: 7 } }).output
 */
export declare class RuleSet implements Iterable<Rule> {
  /**
   * A `RuleDefinitionError` naming the second rule when two rules share a
   * name, then when two share an effective id (`Rule.effectiveId`).
   */
  constructor(rules: Iterable<Rule>, options?: RuleSetOptions)
  readonly rules: readonly Rule[]
  /** How many rules there are (a rule set is a sequence, as in Python). */
  readonly length: number
  [Symbol.iterator](): Iterator<Rule>
  /** The rule named `name`, or `undefined` (like `Map.prototype.get`). */
  get(name: string): Rule | undefined
  /** The rule named `name`; a `RuleNotFoundError` listing the rules when there is none. */
  rule(name: string): Rule
  has(name: string): boolean
  readonly hitPolicy: HitPolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  readonly strict: boolean
  /** The field paths the rules read, frozen; native data is read along these only. */
  fieldPaths(): readonly FieldPath[]
  /**
   * Evaluate the rule set on native data (`spec/data-model.md`, *JavaScript
   * and TypeScript*), read along `fieldPaths()` only. In strict mode, an
   * `EvaluationError` for a missing field or a type mismatch, and a
   * `FormatError` (`limit_exceeded`) for an input beyond `limits.maxValues`.
   */
  evaluate(data: unknown, options?: EvaluateOptions | null): Decision
  /** Evaluate each input in order; `limits.maxValues` applies to each one. */
  evaluateMany(rows: Iterable<unknown>, options?: EvaluateOptions | null): Decision[]
  /** A decision this rule set made, recorded as JSON or YAML. */
  readDecision(text: string | Uint8Array, options?: ReadDecisionOptions | null): Decision
  /** This rule set with its named actions resolved in `actions`. */
  bind(actions: Readonly<Record<string, Action>> | ReadonlyMap<string, Action>): RuleSet
  /** Evaluate, then call the selected rules' actions in rule order. */
  run(data: unknown, options?: EvaluateOptions | null): Decision
  summary(): Summary
  /**
   * Audit the rule set without any input (`spec/audit.md`): tests whose types
   * never match, conditions never true, rules never selected, rules that fire
   * together and inputs for which no rule fires, the last two with a witness
   * this rule set has evaluated. A `RangeError` for a limit that is negative
   * or not a whole number; a `TypeError` for an unknown option.
   *
   * @example
   * const report = rules.audit({ limits: { maxSteps: 100_000 } })
   * if (report.atLeast('warning')) console.log(String(report))
   */
  audit(options?: AuditOptions | null): Audit
  /**
   * Run test cases against the rule set (`spec/tests.md`, *Running cases*):
   * each case's input is evaluated (never `run`: a test calls no action) and
   * matched against its expectation, giving `passed`, `failed` with the keys
   * that do not match, or `error`. A case never stops the run; a case file
   * that cannot be read is one `error` result. What `cancel` throws is
   * thrown; a `RangeError` for a limit that is negative or not a whole
   * number; a `TypeError` for an unknown option or a file that is not a
   * `CaseFile` or `Cases`.
   *
   * @example
   * const run = rules.test([await CaseFile.load('cases/discounts.json')])
   * if (!run.allPassed) console.log(String(run))
   */
  test(files: CaseFiles, options?: TestOptions | null): TestRun
  /**
   * Run test cases one at a time: a `CaseRun`, an iterator of results, with
   * the arguments of `test`. Leaving the loop early stops the run, and
   * `run.testRun()` then gives a partial run (`cancelled`).
   *
   * @example
   * const deadline = performance.now() + 5000
   * const run = rules.iterTest(files, { cancel: () => performance.now() > deadline })
   * for (const result of run) show(result)
   * const report = run.testRun()
   */
  iterTest(files: CaseFiles, options?: TestOptions | null): CaseRun
  /**
   * Compare this version (side `a`) with `other` (side `b`) on test cases
   * (`spec/comparison.md`): both run the case files, and each case whose
   * decision differs is a change, expected when side `b`'s case states it.
   *
   * @example
   * const comparison = old.diff(next, files)
   * if (comparison.hasUnexpectedChanges || !comparison.isComplete) console.log(String(comparison))
   */
  diff(other: RuleSet | DecisionTable, files: CaseFiles, options?: RulesDiffOptions | null): TestComparison
  /**
   * The rule set document of the JSON format (`{ version, ruleset }`), as an
   * object for `JSON.stringify`: a float that holds an integer is `{"$float":
   * n}`, so the text reads back as the same rule set, except that a float zero
   * loses its sign (`JSON.stringify(-0)` is `0`); integer-like keys, such as a
   * payload key `"10"`, come first, as in any plain object, which changes
   * nothing: members have no order.
   * `dumps(ruleset)` writes it exactly. An `UnsupportedError` for an action
   * that is code without a name.
   */
  toJSON(): Record<string, unknown>
}

/** One rule's result in a decision. */
export declare class RuleResult {
  private constructor()
  readonly rule: Rule
  readonly fired: boolean
  readonly truth: Truth
  /** Its evaluated payload, when the hit policy needed it; otherwise `null`. */
  readonly output: Output | null
}

/** What an action receives (`spec/rules.md`, *Actions*). */
export declare class ActionContext {
  private constructor()
  readonly rule: Rule
  /** The input, as given to `run`. */
  readonly data: unknown
  readonly result: RuleResult
  /** The result tree of the rule's condition: each node's truth or value, and why it is unknown. */
  readonly tree: ResultTree
  /** The rule's evaluated payload (empty when it has none). */
  readonly output: Output
  readonly decision: Decision
}

/**
 * The outcome of evaluating a rule set on one input; immutable.
 *
 * @example
 * const decision = rules.evaluate(order)
 * decision.output?.discount
 * decision.whyNot('vip').causes
 */
export declare class Decision {
  private constructor()
  readonly ruleset: RuleSet
  /** Every rule's result, in rule order. */
  readonly results: readonly RuleResult[]
  /** The results the hit policy selected, in rule order. */
  readonly selected: readonly RuleResult[]
  readonly hitPolicy: HitPolicy
  /** The names of the rules that fired, in rule order. */
  readonly fired: readonly string[]
  /** The payloads of the selected rules, in rule order. */
  readonly outputs: readonly Output[]
  /**
   * The winner's payload or the aggregate; `null` when nothing was selected.
   * Reading it throws a `HitPolicyError` for `rule_order`, and `collect`
   * without an aggregate.
   */
  readonly output: Output | null
  /** With `collect` and an aggregate, its values; otherwise `null`. */
  readonly aggregated: Output | null
  explain(): Explanation
  /** One rule's explanation; a `RuleNotFoundError` for an unknown name. */
  whyNot(name: string): RuleExplanation
  /**
   * The decision document of the JSON format, as an object for
   * `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so the
   * text reads back as the same decision (`RuleSet.readDecision` reads it),
   * except that a float zero loses its sign (`JSON.stringify(-0)` is `0`);
   * integer-like keys, such as a payload key `"10"`, come first, as in any
   * plain object, which changes nothing: members have no order. `dumps(decision)`
   * writes it exactly, and `dumps(decision, { rulesetDigest: true })` with
   * the digest of its rule set; a decision read with one keeps it here too.
   */
  toJSON(): Record<string, unknown>
}

// --- Explanations and summaries ------------------------------------------

/** Why a result is unknown or null. */
export declare class Reason {
  private constructor()
  readonly code: ReasonCode
  readonly paths: readonly FieldPath[]
  readonly types: readonly string[]
  readonly detail: string | null
}

/**
 * A counterfactual's gap: a number, bigint or `Decimal` between numbers, a
 * frozen `{ days }` between dates and `{ microseconds }` between datetimes.
 */
export type Gap =
  | number
  | bigint
  | Decimal
  | { readonly days: number | bigint }
  | { readonly microseconds: number | bigint }

/** What a comparison needed: `path op target`, and how far the value was. */
export declare class Counterfactual {
  private constructor()
  readonly path: FieldPath
  readonly op: CompareOp
  readonly target: Value
  readonly gap: Gap | null
}

/** A condition in a rule's requirement, with what was read. */
export declare class Cause {
  private constructor()
  readonly node: Expr
  readonly truth: Truth
  /** Whether the rule needs it false. */
  readonly negated: boolean
  /** Whether it went the way the rule needed. */
  readonly holds: boolean
  /** The fields it read, with their values, in order. */
  readonly values: ReadonlyArray<readonly [FieldPath, Value]>
  readonly reason: Reason | null
  readonly counterfactual: Counterfactual | null
  /** Its line in the explanation. */
  toString(): string
}

/** Requirements that must all hold, or any of which suffices. */
export declare class CauseGroup {
  private constructor()
  readonly kind: GroupKind
  readonly items: ReadonlyArray<Cause | CauseGroup>
}

/** Why a rule that fired was not selected. */
export declare class Note {
  private constructor()
  readonly kind: NoteKind
  readonly winner: string
  readonly priority: number | bigint | null
  readonly winnerPriority: number | bigint | null
}

/** The explanation of one rule. */
export declare class RuleExplanation {
  private constructor()
  readonly rule: string
  readonly status: Status
  readonly requirement: Cause | CauseGroup
  readonly note: Note | null
  readonly achievable: boolean | null
  /** The causes of the requirement, in order, without their grouping. */
  readonly causes: readonly Cause[]
  /** The rule's part of the explanation's text. */
  toString(): string
}

/** The explanation of a decision (`spec/explain.md`). */
export declare class Explanation {
  private constructor()
  readonly rules: readonly RuleExplanation[]
  /** The names of the selected rules. */
  readonly selected: readonly string[]
  /** One rule's explanation; a `RuleNotFoundError` for an unknown name. */
  forRule(name: string): RuleExplanation
  /**
   * The explanation document of the JSON format, as an object for
   * `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so the
   * text reads back as the same explanation, except that a float zero loses
   * its sign (`JSON.stringify(-0)` is `0`); integer-like keys, such as a
   * payload key `"10"`, come first, as in any plain object, which changes
   * nothing: members have no order. The native layer's
   * `Decision.explain('json')` writes it exactly.
   */
  toJSON(): Record<string, unknown>
  /** The explanation as text, the same in every language. */
  toString(): string
}

/** A rule in a summary. */
export declare class RuleSummary {
  private constructor()
  readonly name: string
  readonly priority: number | bigint
  /** The payload keys, sorted by Unicode code point. */
  readonly outputs: readonly string[]
  /** Whether the rule has an action (code, or a name). */
  readonly action: boolean
  readonly actionName: string | null
}

/** A field a rule set reads, and where. */
export declare class FieldUsage {
  private constructor()
  readonly path: FieldPath
  readonly conditions: readonly string[]
  /** The `[rule, key]` payload values that read it. */
  readonly payloads: ReadonlyArray<readonly [string, string]>
}

/** What a rule set reads and produces, without evaluating it. */
export declare class Summary {
  private constructor()
  readonly hitPolicy: HitPolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  readonly strict: boolean
  readonly rules: readonly RuleSummary[]
  readonly fields: readonly FieldUsage[]
  readonly outputs: readonly string[]
  /** Each tag with the names of its rules. */
  readonly tags: Readonly<Record<string, readonly string[]>>
  /**
   * The summary document of the JSON format, as an object for
   * `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so the
   * text reads back as the same summary, except that a float zero loses its
   * sign (`JSON.stringify(-0)` is `0`); integer-like keys, such as a payload
   * key `"10"`, come first, as in any plain object, which changes nothing:
   * members have no order. Summaries hold no
   * floats.
   */
  toJSON(): Record<string, unknown>
  /** The summary as text, the same in every language. */
  toString(): string
}

// --- Audits --------------------------------------------------------------

/**
 * How serious a finding is; a closed set (`spec/audit.md`). The core orders
 * them `info` < `warning` < `error`; as strings they compare otherwise, so
 * ask a report with `Audit.atLeast(severity)`.
 */
export type Severity = 'info' | 'warning' | 'error'

/**
 * What a diagnostic found (`spec/audit.md`, *Checks*). Within format version
 * 1 new codes may appear, so any other string is possible too: handle the
 * ones you know and keep the others.
 */
export type DiagnosticCode =
  | 'incompatible_types'
  | 'mixed_types'
  | 'unlisted_field'
  | 'unsatisfiable'
  | 'shadowed'
  | 'overlap'
  | 'gap'
  | (string & {})

/** A check of the audit, in the order it runs; new checks may appear. */
export type AuditCheck = 'types' | 'fields' | 'unsatisfiable' | 'shadowed' | 'overlap' | 'gap' | (string & {})

/** Whether a check decided everything it looked at. */
export type CheckStatus = 'complete' | 'partial' | 'not_applicable'

/** Why an item was left undecided; new reasons may appear. */
export type UndecidedReason = 'not_modelled' | 'no_witness' | 'limit' | (string & {})

/** A limit of the audit (`spec/audit.md`, *Limits*); new limits may appear. */
export type AuditLimit = 'max_terms' | 'max_steps' | (string & {})

/**
 * The options of `RuleSet.audit` and `DecisionTable.audit`. A limit is a
 * whole number from 0 (a `RangeError` otherwise); each one left out keeps
 * its default.
 */
export interface AuditOptions {
  /** The limits, as `Audit.limits` gives them back. */
  limits?: Partial<AuditLimits> | null
  /** Carry the rule set digest of what was audited in the report (`Audit.rulesetDigest`). */
  rulesetDigest?: boolean | null
}

/**
 * The limits of an audit (`spec/audit.md`, *Limits*). A limit a later
 * version adds appears in `Audit.toJSON()` until this type gains it.
 */
export interface AuditLimits {
  /** The most boxes in the true or false description of one node (256); a node that needs more is read as not modelled. */
  readonly maxTerms: number
  /** The work of the whole audit, in steps (1,000,000); when it runs out, each check stops and says how much it left. */
  readonly maxSteps: number
}

/** A rule of what was audited: diagnostics name rules by `name`. */
export declare class AuditedRule {
  private constructor()
  readonly name: string
  /** Its own id (`Rule.id`), or `null`. */
  readonly id: string | null
  /** Its row's position in a decision table, from 0; `null` for a rule set. */
  readonly row: number | null
}

/** A check of an audit and its status. */
export declare class CheckResult {
  private constructor()
  readonly check: AuditCheck
  readonly status: CheckStatus
}

/** A test the audit does not model, or a node read as one because of a limit. */
export declare class NotModelled {
  private constructor()
  /** The rule, by name. */
  readonly rule: string
  /** The node's tag, such as `"matches"`. */
  readonly op: string
  /** Where it is, as a JSON Pointer into the audited document. */
  readonly pointer: string
  /** The limit that made it one, or `null`. */
  readonly limit: AuditLimit | null
}

/** An item a check left undecided, or the items it did not reach. */
export declare class Undecided {
  private constructor()
  readonly check: AuditCheck
  /** The rules involved, by name; none for the gap check and for the items `maxSteps` did not reach. */
  readonly rules: readonly string[]
  readonly reason: UndecidedReason
  /** The limit, when `reason` is `"limit"`; otherwise `null`. */
  readonly limit: AuditLimit | null
  /** How many items `maxSteps` left unreached, for that entry; otherwise `null`. */
  readonly remaining: number | null
}

/** One finding of an audit (`spec/audit.md`, *Checks*). */
export declare class Diagnostic {
  private constructor()
  readonly code: DiagnosticCode
  readonly severity: Severity
  /** The rules involved, by name: names in `Audit.rules`. */
  readonly rules: readonly string[]
  /** What was found and how to fix it, in words. */
  readonly message: string
  /** The test or cell, as a JSON Pointer into the audited document, for `incompatible_types` and `unlisted_field`; otherwise `null`. */
  readonly pointer: string | null
  /** The field, for `mixed_types` and `unlisted_field`; otherwise `null`. */
  readonly path: FieldPath | null
  /** The type groups a field is used with, for `mixed_types`. */
  readonly groups: readonly string[]
  /**
   * The input that shows it, for `overlap` and `gap`: native data (frozen)
   * that the audited rules evaluate to show the finding, and that can be kept
   * as a test case's input; otherwise `null`.
   */
  readonly witness: Readonly<Record<string, Value>> | null
  /** The diagnostic as the audit's text writes it (the core's): its line, then its indented lines. */
  toString(): string
}

/**
 * The report of an audit (`spec/audit.md`), from `RuleSet.audit()` or
 * `DecisionTable.audit()`. It is sound but incomplete: every diagnostic is
 * true, and what it could not decide is in `undecided` and `notModelled`.
 */
export declare class Audit {
  private constructor()
  /** The kind of rules audited; a later version may add sources. */
  readonly source: 'ruleset' | 'decision_table' | (string & {})
  /**
   * `'bundle'` or `'rule'` when the core audited the rules as that document
   * holds them (the native layer's `Document.audit`, the command line);
   * `null` for a rule set or a table audited directly, as here.
   */
  readonly document: 'bundle' | 'rule' | (string & {}) | null
  /** The hit policy: a rule set's, as the table policy of the same name. */
  readonly hitPolicy: TablePolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  /** Whether evaluation is strict; witnesses are evaluated so. */
  readonly strict: boolean
  /** The rule set digest of what was audited, with `rulesetDigest: true`; otherwise `null`. */
  readonly rulesetDigest: string | null
  readonly limits: AuditLimits
  /** The rules, in rule order. */
  readonly rules: readonly AuditedRule[]
  /** Each check's status, in check order. */
  readonly checks: readonly CheckResult[]
  /** The tests not modelled, in rule order and depth-first pre-order. */
  readonly notModelled: readonly NotModelled[]
  /** The items left undecided, in check order. */
  readonly undecided: readonly Undecided[]
  /** The findings, by code and then in their check's order. */
  readonly diagnostics: readonly Diagnostic[]
  /** The most serious severity among the diagnostics, or `null` without findings. */
  readonly maxSeverity: Severity | null
  /** Whether some diagnostic is at least as serious as `severity`, as the core orders them; a `RangeError` for another name. */
  atLeast(severity: Severity): boolean
  /** The status of a check; `"not_applicable"` for one the report does not list. */
  status(check: AuditCheck): CheckStatus
  /**
   * The audit document of the JSON format (`{ version, audit }`), as an
   * object for `JSON.stringify`: witnesses are in the JSON encoding of
   * values, and a float that holds an integer is `{"$float": n}`; a copy.
   */
  toJSON(): Record<string, unknown>
  /** The audit as text, the same in every language (`spec/audit.md`, *Text*). */
  toString(): string
}

// --- Result trees --------------------------------------------------------

/**
 * The result of evaluating a node and each of its children (`spec/ast.md`,
 * *Evaluating one node*).
 */
export declare class ResultTree {
  private constructor()
  /** The node evaluated (a `between` has its two half comparisons as children). */
  readonly node: Expr
  /** Its truth value, for a condition; `null` for a value. */
  readonly truth: Truth | null
  /** Its value, for a value node (`null` when it is null); `null` for a condition. */
  readonly value: Value
  /** Why it is unknown or null, if it is. */
  readonly reason: Reason | null
  /** The children's results, in order. */
  readonly children: readonly ResultTree[]
  /**
   * The result tree in the JSON format (`spec/json-format.md`, *Result
   * trees*), as an object for `JSON.stringify`: a float that holds an integer
   * is `{"$float": n}`, so the text reads back as the same tree, except that a
   * float zero loses its sign (`JSON.stringify(-0)` is `0`); integer-like keys,
   * such as a payload key `"10"`, come first, as in any plain object, which
   * changes nothing: members have no order.
   * The native layer's `Node.evaluateTree` writes it exactly.
   */
  toJSON(): Record<string, unknown>
}

export interface EvaluateTreeOptions {
  /** The logic, by name: `'boolean'` (the default). */
  logic?: string | null
  /** Throw an `EvaluationError` instead of giving unknown. */
  strict?: boolean | null
  /** `maxValues`, the most values read from the data (`EvaluateOptions`). */
  limits?: Limits | null
}

export interface EvaluateValueTreeOptions {
  /** Throw an `EvaluationError` instead of giving null. */
  strict?: boolean | null
  /** `maxValues`, the most values read from the data (`EvaluateOptions`). */
  limits?: Limits | null
}

/**
 * Evaluate a condition (or a field or boolean constant used as one) on
 * native data and return its result tree. An `ExpressionError` for a value
 * node; in strict mode, an `EvaluationError` for a missing field or a type
 * mismatch.
 *
 * @example
 * const tree = evaluateTree(F.age.ge(18).and(F.country.isIn(['ES'])), { age: 20 })
 * tree.truth                    // 'unknown'
 * tree.children[1]?.reason?.code // 'missing_field'
 */
export declare function evaluateTree(condition: Expr, data: unknown, options?: EvaluateTreeOptions | null): ResultTree

/**
 * Evaluate a value node on native data and return its result tree.
 *
 * @example
 * evaluateValueTree(F.price.mul(F.quantity), { price: 2.5, quantity: 4 }).value  // 10
 */
export declare function evaluateValueTree(value: Expr, data: unknown, options?: EvaluateValueTreeOptions | null): ResultTree

// --- Decision tables -----------------------------------------------------

/** A decision table's hit policy: a rule set's, or `output_order` (DMN's O). */
export type TablePolicy = HitPolicy | 'output_order'

/**
 * An output column: its payload key and its output values, highest priority
 * first. In a header, `new TableOutput('risk', ['high', 'low'])` is the column
 * `THEN risk IN ('high', 'low')`: the values are constants, not text.
 */
export declare class TableOutput {
  constructor(name: string, values?: Iterable<Constant>)
  readonly name: string
  /**
   * The output values, highest priority first: as given to the constructor
   * (constants), or as the engine gives them back for a table's `outputs`.
   */
  readonly values: ReadonlyArray<Value | Constant>
}

/** A row of a table: one rule. */
export declare class TableRow {
  private constructor()
  /** The rule's name, or `null` for `row_<n>`. */
  readonly name: string | null
  /** The rule's own priority, or `null`. */
  readonly priority: number | bigint | null
  readonly description: string | null
  /** One condition per input, testing that input; `null` for any value. */
  readonly inputs: ReadonlyArray<Expr | null>
  /** One value per output; `null` for no value. */
  readonly outputs: ReadonlyArray<Expr | null>
}

/** A column of a table's header: its CSV text, an input `Expr`, or a `TableOutput`. */
export type HeaderItem = string | Expr | TableOutput

/**
 * A cell of a row: text read as in the table's CSV (`'> 5'`, `'-'`,
 * `"'VIP'"` for a string), an input's condition or an output's value as an
 * `Expr`, `null` or `undefined` for an empty cell, or a constant.
 */
export type Cell = string | Expr | Constant | undefined

export interface DecisionTableOptions {
  /** `'first'` by default; names in any case. */
  hitPolicy?: TablePolicy | Uppercase<TablePolicy> | null
  /** With `'collect'`. */
  aggregate?: Aggregate | Uppercase<Aggregate> | null
  /** `'boolean'` by default. */
  logic?: string | null
  strict?: boolean | null
  /** `maxSize` (the longest text of a header or cell), `maxDepth` and `maxTableSize`. */
  limits?: Limits | null
}

/**
 * A decision table and the rule set it compiles into (`spec/tables.md`);
 * immutable. Read one with `load('table.csv')` or `loads(text, { format:
 * 'csv' })`, or build one from a header and rows, as a spreadsheet holds it.
 * Errors point into the grid: `/header/<c>` or `/rows/<r>/<c>`, from 0.
 *
 * @example
 * const table = new DecisionTable(
 *   ['RULE', 'customer.years', 'order.total', 'THEN discount'],
 *   [['vip', '> 5', '> 1000', decimal('0.15')], ['loyal', '> 2', '-', decimal('0.05')]],
 * )
 * table.evaluate({ customer: { years: 9 }, order: { total: 1500 } }).output
 */
export declare class DecisionTable {
  constructor(header: Iterable<HeaderItem>, rows: Iterable<Iterable<Cell>>, options?: DecisionTableOptions | null)
  readonly hitPolicy: TablePolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  readonly strict: boolean
  /** The input expressions, in column order. */
  readonly inputs: readonly Expr[]
  /** The output columns. */
  readonly outputs: readonly TableOutput[]
  /** The rows, in order. */
  readonly rows: readonly TableRow[]
  /** The rule set the table compiles into: one rule per row. */
  readonly ruleset: RuleSet
  evaluate(data: unknown, options?: EvaluateOptions | null): Decision
  evaluateMany(rows: Iterable<unknown>, options?: EvaluateOptions | null): Decision[]
  summary(): Summary
  /**
   * Audit the table without any input, as `RuleSet.audit` does: pointers name
   * cells (`/decision_table/rows/1/inputs/0`), each rule has its `row`, and
   * cells that read a field no input reads are reported (`unlisted_field`).
   */
  audit(options?: AuditOptions | null): Audit
  /**
   * Run test cases against the table, as `RuleSet.test` does: the cases are
   * evaluated by the compiled rule set (`ruleset`), and the test run names
   * the table's hit policy (`output_order` included).
   */
  test(files: CaseFiles, options?: TestOptions | null): TestRun
  /** Run test cases against the table one at a time, as `RuleSet.iterTest` does. */
  iterTest(files: CaseFiles, options?: TestOptions | null): CaseRun
  /** Compare this table (side `a`) with `other` (side `b`), as `RuleSet.diff` does. */
  diff(other: DecisionTable | RuleSet, files: CaseFiles, options?: RulesDiffOptions | null): TestComparison
  /**
   * The decision table document of the JSON format, as an object for
   * `JSON.stringify`: a float that holds an integer is `{"$float": n}`, so the
   * text reads back as the same table, except that a float zero loses its sign
   * (`JSON.stringify(-0)` is `0`); integer-like keys, such as a payload key
   * `"10"`, come first, as in any plain object, which changes nothing: members
   * have no order. `dumps(table)` writes it
   * exactly.
   */
  toJSON(): Record<string, unknown>
}

// --- Bundles -------------------------------------------------------------

/** A file of test cases given to `Bundle`: its path and its content. */
export interface BundleCaseInput {
  /**
   * The path, relative to the bundle's directory, such as
   * `'cases/basic.json'`: lowercase ASCII letters, digits, `.`, `_` and `-`,
   * in segments separated by `/`, none `.` or `..` and none ending with `.`,
   * at most 1024 characters.
   */
  path: string
  /** The file's content: its bytes, or a string as its UTF-8 bytes. */
  content: string | Uint8Array
}

/**
 * The limits a bundle records: those that can change a result, by the
 * binding's names (`maxDepth` for the format's `max_depth`). Each is a whole
 * number from 1 to 2^53 − 1 (`Number.MAX_SAFE_INTEGER`): a limit of 0 or
 * above is an `UnsupportedError`, which a bundle cannot record, and a
 * negative or fractional one a `RangeError`. `maxYamlSize` and `maxTextSize`
 * bound the reading of texts, not decisions: giving one is a `TypeError`.
 */
export interface BundleLimits {
  maxSize?: number | null
  maxNesting?: number | null
  maxDepth?: number | null
  maxPathSegments?: number | null
  maxTableSize?: number | null
  maxValues?: number | null
}

export interface BundleOptions {
  /** The stable identifier of the rules, such as `'acme/discounts'`. */
  id: string
  /** One immutable revision of them, such as `'2026-11-16.1'` or `'v1.2.0'`. */
  revision: string
  /** The files of test cases, in the order they are run; none by default. */
  cases?: Iterable<BundleCaseInput> | null
  /** Make a bundle of rules whose actions are code, without them, instead of refusing; `null` is `false`. */
  omitActions?: boolean | null
  /** The limits the rules run with, which the bundle records; the defaults for those left out. */
  limits?: BundleLimits | null
}

/** The names of the limits a bundle records, as the format spells them. */
export type BundleLimitName = 'max_size' | 'max_nesting' | 'max_depth' | 'max_path_segments' | 'max_table_size' | 'max_values'

/** The engine and configuration that made a bundle. */
export interface BundleEngine {
  /** `'cleanrules'` for this engine. */
  readonly name: string
  /** Its exact version, a Semantic Versioning version. */
  readonly version: string
  /** The six limits it ran with, by the names of the `limits` option. */
  readonly limits: Readonly<Required<{ [K in keyof BundleLimits]: number }>>
  /** Whether it is this engine: the same name and version, whatever the limits. */
  readonly isCurrent: boolean
}

/** The contract of a bundle's rules, in its JSON form. */
export interface BundleContract {
  /** A JSON Schema (draft 2020-12) of the input the rules read. */
  readonly input: Readonly<Record<string, unknown>>
  readonly output: {
    /** The payload keys any rule may output, sorted by Unicode code point. */
    readonly keys: readonly string[]
  }
}

/**
 * A bundle's reference to a case file (`spec/bundles.md`, *Cases*): its path
 * and digest; immutable. The case file itself is a document of test cases
 * (`spec/tests.md`).
 * `bundle.cases` gives them. Made by hand, the path and the digest are
 * checked: a `FormatError` for one without its form, a `TypeError` for one
 * that is not a string.
 */
export declare class CaseFileRef {
  /**
   * @param path The path, as in `BundleCaseInput`.
   * @param digest `'sha256:'` and the 64 lowercase hexadecimal digits of the
   *   SHA-256 hash of the file's bytes.
   */
  constructor(path: string, digest: string)
  /** The path, relative to the bundle's directory. */
  readonly path: string
  /** `sha256:` and the 64 lowercase hexadecimal digits of the SHA-256 hash of its bytes. */
  readonly digest: string
  /** Whether `content` has the digest the bundle recorded: whether its SHA-256 digest is `digest`. */
  digestMatches(content: string | Uint8Array): boolean
}

/**
 * How two versions relate: their rules and their engine. The relation of
 * two bundles (`BundleComparison.relation`, `spec/bundles.md`) and of the
 * two sides of a test comparison (`TestComparison.relation`,
 * `spec/comparison.md`), which is never `'conflict'`. Formerly
 * `BundleRelation`.
 */
export type Relation =
  | 'conflict'
  | 'same_rules_same_engine'
  | 'same_rules_other_engine'
  | 'other_rules_same_engine'
  | 'other_rules_other_engine'

/**
 * A part that differs between two bundles (`spec/bundles.md`, *Comparing
 * bundles*). Difference names are data, like relation names: they keep the
 * format's spelling in every language. So the difference
 * `'engine.limits.max_depth'` is about the limit that the `limits` option and
 * `bundle.engine.limits` call `maxDepth`.
 */
export type BundleDifference =
  | 'id'
  | 'revision'
  | 'rules'
  | 'source'
  | 'engine.name'
  | 'engine.version'
  | `engine.limits.${BundleLimitName}`
  | 'contract.input'
  | 'contract.output'
  | 'cases'

/** The comparison of two bundles. */
export interface BundleComparison {
  readonly relation: Relation
  /** Whether the two bundles have the same digest: no difference. */
  readonly identical: boolean
  /**
   * What differs, in this order: `id`, `revision`, `rules`, `source`,
   * `engine.name`, `engine.version`, `engine.limits.<key>`,
   * `contract.input`, `contract.output`, `cases`.
   */
  readonly differences: readonly BundleDifference[]
}

/** The bundle document of the JSON format (`spec/bundles.md`), as `Bundle.toJSON()` gives it. */
export interface BundleDocument {
  version: 1
  bundle: {
    id: string
    revision: string
    /** The rule set's document, for a bundle of a rule set. */
    ruleset?: Record<string, unknown>
    /** The table's document, for a bundle of a decision table. */
    decision_table?: Record<string, unknown>
    ruleset_digest: string
    engine: { name: string; version: string; limits: Record<BundleLimitName, number> }
    contract: { input: Record<string, unknown>; output: { keys: string[] } }
    /** Left out when the bundle has no case files. */
    cases?: { path: string; digest: string }[]
  }
}

/**
 * A reproducible package of rules (`spec/bundles.md`); immutable: the rules,
 * their identifier and revision, their rule set digest, the engine and limits
 * that made it, the contract of their input and output, and the digests of
 * their files of test cases. Made from a rule set or a decision table with
 * this engine, or read with `loads` and `load` (JSON or YAML); written with
 * `dumps` and `dump`; its digest is `digest(bundle)`, and two bundles are the
 * same exactly when `digest(a) === digest(b)`.
 *
 * Errors: a `FormatError` for an `id`, `revision` or case path that does not
 * have its form, or a path given twice; an `UnsupportedError` for an action
 * given as code (unless `omitActions`), or a limit of 0 or above 2^53 − 1
 * (`Number.MAX_SAFE_INTEGER`), which a bundle cannot record; a `RangeError`
 * for a limit that is negative or not a whole number; a `TypeError` for
 * arguments of the wrong type, and for `maxYamlSize` or `maxTextSize`, which
 * a bundle does not record.
 *
 * @example
 * const bundle = new Bundle(rules, {
 *   id: 'acme/discounts',
 *   revision: '2026-11-16.1',
 *   cases: [{ path: 'cases/vip.json', content: await readFile('cases/vip.json') }],
 * })
 * await dump(bundle, 'discounts.bundle.json')
 * (await load('discounts.bundle.json')).compare(bundle).relation  // 'same_rules_same_engine'
 */
export declare class Bundle {
  constructor(rules: RuleSet | DecisionTable, options: BundleOptions)
  readonly id: string
  readonly revision: string
  /** The rules it holds, as its document holds them: actions are names, unbound (`RuleSet.bind`). */
  readonly rules: RuleSet | DecisionTable
  /** The rule set it gives: the one it holds, or the one its table compiles to. */
  readonly ruleset: RuleSet
  /** The rule set digest of its rules: `digest(bundle.ruleset)`. */
  readonly rulesetDigest: string
  readonly engine: BundleEngine
  readonly contract: BundleContract
  /** Its case files, in order. */
  readonly cases: readonly CaseFileRef[]
  /**
   * Whether `content` has the digest the bundle recorded for the case file at
   * `path` (its SHA-256 digest is the one recorded); a `RangeError` for a path the
   * bundle does not refer to.
   */
  caseDigestMatches(path: string, content: string | Uint8Array): boolean
  /**
   * Run the bundle's case files against its rules (`spec/tests.md`, *Case
   * files of a bundle*), in its order: `read` gives the bytes of each one,
   * synchronously (a file the caller cannot open is the caller's error: what
   * `read` throws is thrown). A file whose bytes are not the ones the bundle
   * records is one `decision_mismatch` result; files are read under the
   * limits the bundle records. The options are `RuleSet.test`'s.
   */
  test(read: (ref: CaseFileRef) => string | Uint8Array, options?: TestOptions | null): TestRun
  /** Run the bundle's case files one at a time, as `RuleSet.iterTest` does. */
  iterTest(read: (ref: CaseFileRef) => string | Uint8Array, options?: TestOptions | null): CaseRun
  /** Compare this bundle (side `a`) with `other` (side `b`) on their case files; a conflict throws. */
  diff(other: Bundle, read: (ref: CaseFileRef) => string | Uint8Array, options?: BundleDiffOptions | null): TestComparison
  /** Compare with another bundle; symmetric: `b.compare(a)` gives the same result. */
  compare(other: Bundle): BundleComparison
  /**
   * The bundle document of the JSON format, as an object for
   * `JSON.stringify`; `dumps(bundle)` writes it exactly.
   */
  toJSON(): BundleDocument
}

// --- Test cases ----------------------------------------------------------

/** The error codes a case may expect: those evaluating an input given as JSON raises. */
export type ExpectedErrorCode = 'missing_field' | 'type_mismatch' | 'hit_policy_error'

/**
 * The parts of an expectation (`spec/tests.md`, *Expectations*). Leave out a
 * part that is not checked; only `output` takes `null` (nothing selected).
 */
export interface ExpectationParts {
  /** The effective ids of the rules expected to be selected, in selection order. */
  selected?: Iterable<string>
  /**
   * The expected single output: an object whose keys the output has, with
   * equal values (its other keys are not checked), or `null`: nothing is
   * selected. Floats that hold integers are given as `float(x)`.
   */
  output?: Metadata | null
  /** The expected outputs of the selected rules, in selection order, each as `output`. */
  outputs?: Iterable<Metadata>
  /** The ids of the rules expected to be unknown, in any order. */
  unknown?: Iterable<string>
  /** The code of the error evaluation must raise, alone. */
  error?: ExpectedErrorCode
}

/** An expectation as a case file writes it (`spec/tests.md`, *Expectations*). */
export interface ExpectationDocument {
  selected?: string[]
  output?: Record<string, unknown> | null
  outputs?: Array<Record<string, unknown>>
  unknown?: string[]
  error?: { code: ExpectedErrorCode }
}

/** A case as a case file writes it (`spec/tests.md`, *Cases*). */
export interface CaseDocument {
  id: string
  description?: string
  input: unknown
  expect?: ExpectationDocument
}

/** A case file document (`spec/tests.md`, *Case files*). */
export interface CasesDocument {
  version: 1
  cases: { description?: string; metadata?: Record<string, unknown>; items: CaseDocument[] }
}

/**
 * What evaluating a case's input must give; frozen. Built through the core,
 * which refuses what a case file's reader refuses (`FormatError`). A part
 * that is not checked is `undefined`.
 */
export declare class Expectation {
  constructor(parts?: ExpectationParts | null)
  /** The rules expected to be selected. */
  readonly selected?: readonly string[]
  /** The expected single output, or `null` for nothing selected. */
  readonly output?: Readonly<Record<string, Value>> | null
  /** The expected outputs. */
  readonly outputs?: ReadonlyArray<Readonly<Record<string, Value>>>
  /** The rules expected to be unknown, sorted by code point. */
  readonly unknown?: readonly string[]
  /** The code of the error expected. */
  readonly error?: ExpectedErrorCode
  /** Whether nothing is checked but that evaluation does not fail. */
  readonly isEmpty: boolean
  /** The expectation as a case file writes it, floats that hold integers as `{"$float": n}`. */
  toJSON(): ExpectationDocument
}

export interface CaseOptions {
  /** What evaluating the input must give; by default, only that evaluation does not fail. */
  expect?: Expectation | null
  /** What the case shows. */
  description?: string | null
}

/** One test case (`spec/tests.md`, *Cases*): an id, an input and an expectation; frozen. */
export declare class Case {
  /**
   * @param id Names the case, unique in its file: a non-empty string, compared exactly.
   * @param input The data the rules evaluate, as native data.
   */
  constructor(id: string, input: unknown, options?: CaseOptions | null)
  readonly id: string
  /** The input as the core holds it, as native data (frozen); a float that holds an integer is a `Float`. */
  readonly input: Value
  readonly expect: Expectation
  readonly description: string | null
  /** The case as a case file writes it, floats that hold integers as `{"$float": n}`. */
  toJSON(): CaseDocument
}

export interface CasesOptions {
  /** What the file holds. */
  description?: string | null
  /** Data about the file, as a rule's metadata. */
  metadata?: Metadata | null
}

/**
 * The content of a case file document (`spec/tests.md`, *Case files*): its
 * cases, in the order they run, ids unique; frozen. `loads`, `load`,
 * `dumps`, `dump`, `canonicalBytes` and `digest` take it.
 */
export declare class Cases implements Iterable<Case> {
  constructor(items?: Iterable<Case> | null, options?: CasesOptions | null)
  readonly items: readonly Case[]
  readonly description: string | null
  readonly metadata: Readonly<Record<string, Value>>
  readonly length: number
  /** The case with the id `id`, compared exactly. */
  get(id: string): Case | undefined
  [Symbol.iterator](): Iterator<Case>
  /** The case file document, for `JSON.stringify`: floats that hold integers as `{"$float": n}`. */
  toJSON(): CasesDocument
}

export interface CaseFileOptions {
  /** The file's path, with `/` between segments: a case is its path and its id. */
  path?: string | null
}

/**
 * One case file given to a run (`spec/tests.md`, *Running cases*): its path,
 * the digest of the bytes it was read from, and its cases or the error of
 * reading it, which running it gives as its one result; frozen.
 */
export declare class CaseFile {
  constructor(cases: Cases, options?: CaseFileOptions | null)
  /**
   * The case file whose bytes are `content`, read under the default limits:
   * as YAML when `path` ends in `.yaml` or `.yml`, as JSON otherwise, unless
   * `format` says. An error reading it is kept in `error`, not thrown.
   */
  static read(content: string | Uint8Array, options?: { path?: string | null; format?: 'json' | 'yaml' | null } | null): CaseFile
  /** The case file at `path`, read from disk as `read` reads it. In Node and Deno. */
  static load(path: string | URLLike): Promise<CaseFile>
  readonly path: string | null
  /** The SHA-256 digest of the bytes it was read from, or `null`. */
  readonly digest: string | null
  /** The cases, or `null` for a file that cannot be read. */
  readonly cases: Cases | null
  /** The error of reading it, or `null`. */
  readonly error: CleanRulesError | null
  /** The case with the id `id`, when the file was read and has it. */
  case(id: string): Case | undefined
}

/** The case files of a run: `CaseFile`s and `Cases` (a file without a path), one or an iterable. */
export type CaseFiles = CaseFile | Cases | Iterable<CaseFile | Cases>

/** The limits of a test run (`spec/tests.md`, *Batches and interruption*). */
export interface TestRunLimits {
  /** The most results given, files that cannot be read included; `null` for no limit. */
  readonly maxResults: number | null
  /** The most steps, one per rule for each case; `null` for no limit. */
  readonly maxSteps: number | null
  /** The most failed cases explained, the first ones in run order (5). */
  readonly maxExplained: number
}

export interface TestOptions {
  /** Each a whole number from 0; left out, no limit (and 5 for `maxExplained`). */
  limits?: { maxResults?: number | null; maxSteps?: number | null; maxExplained?: number | null } | null
  /** Asked before each case, never while one is evaluated: the run stops, partial, when it returns true. */
  cancel?: (() => unknown) | null
  /**
   * Asked as `cancel` is, through `aborted`: seen only when the caller
   * awaits between results (`iterTest` in an async loop), since a
   * synchronous run never lets it be aborted. For a deadline in a
   * synchronous run, give `cancel: () => performance.now() > deadline`.
   */
  signal?: { readonly aborted: boolean } | null
  /** Carry the rule set digest of the rules tested in the test run. */
  rulesetDigest?: boolean | null
  /** Gather the run's statistics and coverage (`TestRun.statistics`). */
  statistics?: boolean | null
}

/** The run limits of one side of a comparison, which explains changes rather than failures. */
export interface ComparedRunLimits {
  /** The most results; `null` for no limit. */
  readonly maxResults: number | null
  /** The most steps, one per rule for each case; `null` for no limit. */
  readonly maxSteps: number | null
}

/** The options of `diff` (`spec/comparison.md`). */
export interface DiffOptions {
  /**
   * Each a whole number from 0: `maxResults` and `maxSteps` for each side
   * (left out, no limit), and `maxExplained`, the changes explained,
   * unexpected ones first (5).
   */
  limits?: { maxResults?: number | null; maxSteps?: number | null; maxExplained?: number | null } | null
  /** Side `b`'s `maxResults` and `maxSteps`, when they differ from side `a`'s; `{}` runs it without limits. */
  otherLimits?: { maxResults?: number | null; maxSteps?: number | null } | null
  /**
   * Asked before each item of either side, side `a`'s first: both sides
   * stop, partial, when it returns true; what it throws is thrown. A
   * deadline is `() => performance.now() > deadline`. There is no `signal`:
   * the comparison is one synchronous call, which never sees a later abort.
   */
  cancel?: (() => unknown) | null
  /** Gather each side's statistics and coverage (`ComparedRun.statistics`). */
  statistics?: boolean | null
}

/** The options of `RuleSet.diff` and `DecisionTable.diff`. */
export interface RulesDiffOptions extends DiffOptions {
  /** Side `b`'s case files, when they differ from side `a`'s. */
  otherFiles?: CaseFiles | null
}

/** The options of `Bundle.diff`. */
export interface BundleDiffOptions extends DiffOptions {
  /** Where side `b`'s case files come from, when it differs from `read`. */
  otherRead?: ((ref: CaseFileRef) => string | Uint8Array) | null
}

/** A truth value's name, of an item that reads no field. */
export type ConstantTruth = 'true' | 'false' | 'unknown'

/** The counts of one condition: a test of a rule set's condition, or a table's input cell. */
export interface ConditionStatistics {
  /** A JSON Pointer into the document of the rules tested. */
  readonly pointer: string
  /** The `op` of the test's node. */
  readonly op: string
  readonly trueCount: number
  readonly falseCount: number
  readonly unknownCount: number
  /** Its truth value when it reads no field, the same for every input; otherwise `null`. */
  readonly constant: ConstantTruth | null
  /** The decisions in which it had the truth value `truth`; a `RangeError` for another name. */
  count(truth: ConstantTruth): number
}

/** The counts of one rule (`spec/tests.md`, *Rules*). */
export interface RuleStatistics {
  readonly name: string
  readonly id: string | null
  /** For a decision table, the row's position, from 0. */
  readonly row: number | null
  readonly pointer: string
  readonly selected: number
  /** Its condition true, selected or not: not the status `fired` of an explanation (that is `fired - selected`). */
  readonly fired: number
  readonly notFired: number
  readonly unknown: number
  readonly conditions: readonly ConditionStatistics[]
  /** The truth value of its condition when it reads no field; otherwise `null`. */
  readonly constant: ConstantTruth | null
}

/** An output value of a decision table and how many times it was given. */
export interface OutputValueStatistics {
  readonly value: Value
  readonly selected: number
  /** A JSON Pointer to the value in its output's `values`. */
  readonly pointer: string
}

/** An output column of a decision table with output values. */
export interface OutputStatistics {
  readonly output: string
  readonly values: readonly OutputValueStatistics[]
}

/** A measure of coverage; a later version may add measures. */
export type CoverageMeasure =
  | 'rule_selected'
  | 'rule_fired'
  | 'rule_not_fired'
  | 'rule_unknown'
  | 'condition_true'
  | 'condition_false'
  | 'condition_unknown'
  | 'output_value'
  | (string & {})

/** An item of a measure never reached, with its place: a rule or condition (`rule`), or an output value (`output`, `value`). */
export interface Missed {
  readonly pointer: string
  readonly rule?: string
  readonly output?: string
  readonly value?: Value
}

/** One measure of coverage (`spec/tests.md`, *Coverage*). */
export interface Coverage {
  readonly measure: CoverageMeasure
  readonly covered: number
  readonly total: number
  /** The items that read no field, left out of `total` and `missed`; 0 when none. */
  readonly unreachable: number
  readonly missed: readonly Missed[]
}

/** What a run's cases made the rules do (`spec/tests.md`, *Statistics*); frozen. */
export declare class Statistics {
  private constructor()
  readonly cases: number
  readonly decisions: number
  readonly rules: readonly RuleStatistics[]
  /** For a decision table, each output column with output values; `null` for a rule set. */
  readonly outputs: readonly OutputStatistics[] | null
  readonly coverage: readonly Coverage[]
  /** The coverage of `measure`, or `null` when it is not given. */
  measure(measure: CoverageMeasure): Coverage | null
  /** The statistics' JSON form, the `statistics` member of a test run. */
  toJSON(): Record<string, unknown>
  /** The statistics as text, the same in every language. */
  toString(): string
}

/** A result's status: a closed set. */
export type CaseStatus = 'passed' | 'failed' | 'error'

/** A key of an expectation; a later version may add keys. */
export type ExpectationKey = 'selected' | 'output' | 'outputs' | 'unknown' | 'error' | (string & {})

/** Why a run stopped before its last result; a later version may add reasons. */
export type Interruption = 'max_results' | 'max_steps' | 'cancelled' | (string & {})

/** A key of an expectation that does not match (`spec/tests.md`, *Test runs*). */
export declare class Mismatch {
  private constructor()
  readonly key: ExpectationKey
  /** What the case expects: rule ids, an output (or `null`), outputs, or an error code. */
  readonly expected: unknown
  /** What was given, in the same form (for `error`, the error raised or `null`); `undefined` when nothing was. */
  readonly actual: unknown
  /** Why nothing was given to compare, or `null`. */
  readonly reason: string | null
}

/** The result of one case, or of a case file that cannot be run. */
export declare class CaseResult {
  private constructor()
  readonly path: string | null
  /** The case's id; `null` for a case file that cannot be run. */
  readonly id: string | null
  readonly status: CaseStatus
  readonly mismatches: readonly Mismatch[]
  readonly error: CleanRulesError | null
  /** For a failed case explained, the text of its decision's explanation. */
  readonly explanationText: string | null
  /** The result's JSON form, as a test run document writes it. */
  toJSON(): Record<string, unknown>
}

/** How a partial run stopped. */
export interface Interrupted {
  readonly reason: Interruption
  /** The results it did not give, among the case files given to it. */
  readonly remaining: number
}

/** The counts of a run's results, and how a partial run stopped. */
export interface TestRunSummary {
  readonly total: number
  readonly passed: number
  readonly failed: number
  readonly error: number
  readonly partial: boolean
  readonly interrupted: Interrupted | null
}

/** A case file given to a run, as the test run lists it. */
export interface TestRunFile {
  readonly path: string | null
  /** The digest of its bytes, when it was read from bytes. */
  readonly digest: string | null
}

/** The bundle whose case files a run ran. */
export interface TestRunBundle {
  readonly id: string
  readonly revision: string
}

/** A test run document (`spec/tests.md`, *Test runs*); its members as the format names them. */
export interface TestRunDocument {
  version: 1
  test_run: {
    source: string
    hit_policy: TablePolicy
    aggregate?: Aggregate
    logic: string
    strict?: true
    ruleset_digest?: string
    engine: { name: string; version: string; limits: Record<BundleLimitName, number> }
    bundle?: { id: string; revision: string }
    files: Array<{ path?: string; digest?: string }>
    limits: { max_explained: number; max_results?: number; max_steps?: number }
    summary: {
      total: number
      passed: number
      failed: number
      error: number
      partial: boolean
      interrupted?: { reason: Interruption; remaining: number }
    }
    results: Array<Record<string, unknown>>
    [key: string]: unknown
  }
}

/** The results of a run and their summary (`spec/tests.md`, *Test runs*); frozen. */
export declare class TestRun {
  private constructor()
  /** What was tested: `'ruleset'` or `'decision_table'` (a later version may add sources). */
  readonly source: 'ruleset' | 'decision_table' | (string & {})
  readonly hitPolicy: TablePolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  readonly strict: boolean
  /** The rule set digest of the rules tested, when asked for; otherwise `null`. */
  readonly rulesetDigest: string | null
  /** The engine that ran the cases, and the limits its case files were read with (a bundle's, for its cases). */
  readonly engine: BundleEngine
  /** The bundle's id and revision, for a bundle's cases. */
  readonly bundle: TestRunBundle | null
  /** The case files given to the run, in order. */
  readonly files: readonly TestRunFile[]
  readonly limits: TestRunLimits
  readonly summary: TestRunSummary
  readonly results: readonly CaseResult[]
  /** Whether every case ran and passed: no failure, no error, and not partial. */
  readonly allPassed: boolean
  /** Its statistics and coverage, when asked for (`statistics: true`); otherwise `null`. */
  readonly statistics: Statistics | null
  /** The test run document of the JSON format, for `JSON.stringify`. */
  toJSON(): TestRunDocument
  /** The test run as text, the same in every language. */
  toString(): string
}

/**
 * A run in progress: an iterator of its results, one at a time, in run
 * order, with the iterator helpers where the runtime has them. Leaving a
 * `for...of` loop early stops it (in Python, a `break` leaves the run where
 * it is); `testRun()` gives its test run, partial when it stopped early. Its
 * `cancel` callback must not read it: there, its members throw a
 * `TypeError`, and `cancel()` asks it to stop.
 */
export declare class CaseRun implements IterableIterator<CaseResult> {
  private constructor()
  next(): IteratorResult<CaseResult, undefined>
  return(): IteratorResult<CaseResult, undefined>
  [Symbol.iterator](): CaseRun
  /** Stop the run now: it gives no more results, and is partial when a result remained. */
  cancel(): void
  /** The summary of the results given so far. */
  readonly summary: TestRunSummary
  /** The results not given yet. */
  readonly remaining: number
  /** Whether the run gives no more results. */
  readonly isFinished: boolean
  /** The test run, the same object each time; a run that is not finished is stopped first. */
  testRun(): TestRun
}

// --- Test comparisons ----------------------------------------------------

/** The kind of an item of a comparison; a later version may add kinds. */
export type ChangeKind =
  | 'same_selection_other_output'
  | 'other_selection_same_output'
  | 'other_selection_other_output'
  | 'other_unknown'
  | 'error'
  | 'added'
  | 'removed'
  | (string & {})

/** A part of a decision that differs; a later version may add parts. */
export type ChangedPart = 'selected' | 'output' | 'unknown' | 'error' | (string & {})

/** Why a change is unexpected: a part its expectation does not check, or `'status'`. */
export type Unstated = 'selected' | 'output' | 'unknown' | 'error' | 'status' | (string & {})

/** What a decision gave, without its result trees. */
export interface CaseDecision {
  readonly selected: readonly string[]
  /** The single output; `null` when no rule was selected; `undefined` when the decision has no single output. */
  readonly output: Output | null | undefined
  readonly outputs: readonly Output[]
  readonly unknown: readonly string[]
}

/** What one side gave an item of a comparison. */
export interface CaseOutcome {
  readonly status: CaseStatus
  /** The decision, when evaluation gave one. */
  readonly decision: CaseDecision | null
  /** The error evaluation raised (whatever the status), or the error of a case file that cannot be read. */
  readonly error: CleanRulesError | null
  /** For a change explained, the text of the decision's explanation. */
  readonly explanationText: string | null
}

/** One listed item of a comparison: a change, an added case or a removed case; frozen. */
export declare class ComparedItem {
  private constructor()
  readonly path: string | null
  /** The case's id; `null` for a case file that cannot be read. */
  readonly id: string | null
  readonly kind: ChangeKind
  /** For a change, whether it is expected; `null` for an added or removed case. */
  readonly expected: boolean | null
  readonly differences: readonly ChangedPart[]
  readonly unstated: readonly Unstated[]
  readonly a: CaseOutcome | null
  readonly b: CaseOutcome | null
  /** Whether it is a change of a decision, not an added or removed case. */
  readonly isChange: boolean
  /** The item's JSON form, as a test comparison document writes it. */
  toJSON(): Record<string, unknown>
}

/** Counts of what a side's cases gave. */
export interface OutcomeCounts {
  readonly decisions: number
  readonly nothingSelected: number
  readonly withUnknown: number
  readonly error: number
}

/** One side of a comparison: the header and summary of its run, without results. */
export interface ComparedRun {
  readonly source: 'ruleset' | 'decision_table' | (string & {})
  readonly hitPolicy: TablePolicy
  readonly aggregate: Aggregate | null
  readonly logic: string
  readonly strict: boolean
  /** Always given: the relation compares it. */
  readonly rulesetDigest: string
  readonly engine: BundleEngine
  readonly bundle: TestRunBundle | null
  readonly files: readonly TestRunFile[]
  readonly limits: ComparedRunLimits
  readonly summary: TestRunSummary
  readonly outcomes: OutcomeCounts
  /** Whether its run was interrupted. */
  readonly isPartial: boolean
  readonly statistics: Statistics | null
}

/** The counts of a comparison's items, listed or not. */
export interface TestComparisonSummary {
  readonly total: number
  readonly unchanged: number
  readonly changed: number
  readonly expected: number
  readonly unexpected: number
  readonly added: number
  readonly removed: number
  readonly notCompared: number
  readonly partial: boolean
  /** The number of changes of each kind, by its name (every kind of change; a later kind by its name). */
  readonly byChange: Readonly<Partial<Record<ChangeKind, number>>>
  /** The items compared on both sides, unchanged or changed: 0 when no decision was checked (a gate fails then). */
  readonly compared: number
  /** The items listed: the changes and the cases added or removed. */
  readonly differs: number
}

/** A test comparison document (`spec/comparison.md`, *JSON*). */
export interface TestComparisonDocument {
  version: 1
  test_comparison: Record<string, unknown>
}

/** The comparison of two versions of rules on the same cases (`spec/comparison.md`); frozen. */
export declare class TestComparison {
  private constructor()
  /** Never `'conflict'`: comparing two bundles in conflict throws. */
  readonly relation: Exclude<Relation, 'conflict'>
  readonly bundles: BundleComparison | null
  readonly a: ComparedRun
  readonly b: ComparedRun
  readonly maxExplained: number
  readonly summary: TestComparisonSummary
  readonly items: readonly ComparedItem[]
  readonly hasUnexpectedChanges: boolean
  readonly isComplete: boolean
  readonly isPartial: boolean
  toJSON(): TestComparisonDocument
  toString(): string
}

// --- Documents -----------------------------------------------------------

/** A document format: JSON, YAML, the text syntax of rules, or CSV for decision tables. */
export type Format = 'json' | 'yaml' | 'text' | 'csv'

/** What a document holds. */
export type Loaded = Expr | Rule | RuleSet | DecisionTable | Bundle | Cases

/** An action registry: each name with its function. */
export type Actions = Readonly<Record<string, Action>> | ReadonlyMap<string, Action>

export interface LoadOptions {
  /** `'json'` by default for `loads`; the file's extension for `load`. */
  format?: Format | null
  /** The limits; each one left out keeps the core's default. */
  limits?: Limits | null
  /** Bind a rule or rule set read to these actions (`RuleSet.bind`). */
  actions?: Actions | null
}

export interface DumpOptions {
  /** `'json'` by default for `dumps`; the file's extension for `dump`. */
  format?: Format | null
  /** Write rules without their actions given as code, instead of refusing; `null` is `false`. */
  omitActions?: boolean | null
}

/** How `dumps` and `dump` write a decision. */
export interface DecisionDumpOptions {
  /** `'json'` by default for `dumps`; the file's extension for `dump`. A decision has no text or CSV form. */
  format?: 'json' | 'yaml' | null
  /**
   * Write the digest of the rule set that made the decision as its
   * `ruleset_digest`, which `RuleSet.readDecision` verifies. A decision read
   * with one keeps it either way; `null` is `false`.
   */
  rulesetDigest?: boolean | null
}

export interface RuleFromTextOptions {
  /** The rule's action, a function; bound to the name the text gives (`DO notify`), if any. */
  do?: Action | null
  /** An action registry, as `loads` takes; not with `do`. */
  actions?: Actions | null
  limits?: Limits | null
}

/**
 * Read a condition, rule, rule set, decision table or bundle document
 * (`string` or UTF-8 bytes). A rule's action is the name the document gives
 * it, unbound unless `actions` is given. CSV holds a decision table; the text
 * syntax a condition, a rule or a rule set; JSON and YAML any of them. A
 * case file (`spec/tests.md`) is an `UnsupportedError`: this API does not
 * load test cases yet (`Document.read` of `cleanrules/native` reads one as a
 * document).
 *
 * @example
 * const rules = loads(text, { format: 'yaml' })
 */
export declare function loads(text: string | Uint8Array, options: LoadOptions & { format: 'csv' }): DecisionTable
export declare function loads(text: string | Uint8Array, options: LoadOptions & { format: 'text' }): Expr | Rule | RuleSet
export declare function loads(text: string | Uint8Array, options?: LoadOptions | null): Loaded

/**
 * Write a condition, rule, rule set, decision table, bundle or decision in
 * its canonical form. A decision is written as `toJSON()` gives it, and with
 * `{ rulesetDigest: true }` it carries the digest of its rule set;
 * `RuleSet.readDecision` reads it back.
 *
 * An `UnsupportedError` for an action given as code (unless `omitActions`),
 * for CSV of anything but a table, for text of a decision, and for what the
 * text syntax cannot hold; a `TypeError` for `rulesetDigest` with anything
 * but a decision.
 *
 * @example
 * const yaml = dumps(rules, { format: 'yaml' })
 * const logged = dumps(decision, { rulesetDigest: true })
 */
export declare function dumps(value: Decision, options?: DecisionDumpOptions | null): string
export declare function dumps(value: Loaded, options?: DumpOptions | null): string

/**
 * Read a document from a file (Node and Deno), its format from the extension
 * (`.json`, `.yaml`, `.yml`, `.rules`, `.csv`) unless given. Rejects with an
 * `UnsupportedError` in browsers (use `loads`).
 *
 * @example
 * const rules = await load('pricing.yaml', { actions: { notify } })
 */
export declare function load(path: string | URLLike, options: LoadOptions & { format: 'csv' }): Promise<DecisionTable>
export declare function load(path: string | URLLike, options: LoadOptions & { format: 'text' }): Promise<Expr | Rule | RuleSet>
export declare function load(path: string | URLLike, options?: LoadOptions | null): Promise<Loaded>

/**
 * Write a document to a file (Node and Deno), as `dumps` does; a rule text
 * ends with a line break. Rejects with an `UnsupportedError` in browsers (use
 * `dumps`).
 *
 * @example
 * await dump(rules, 'pricing.rules')
 */
export declare function dump(value: Decision, path: string | URLLike, options?: DecisionDumpOptions | null): Promise<void>
export declare function dump(value: Loaded, path: string | URLLike, options?: DumpOptions | null): Promise<void>

export interface DigestOptions {
  /** Give those of rules written without their actions given as code, instead of refusing; `null` is `false`. */
  omitActions?: boolean | null
}

/**
 * The canonical bytes of the document of a condition, rule, rule set,
 * decision table or bundle (`spec/json-format.md`, *Canonical bytes*): the UTF-8 JSON
 * text of its canonical form, every object's members sorted by key, by
 * Unicode code point, with no whitespace. The same in every language, and
 * what `digest` hashes. The same errors as `dumps`: an `ExpressionError` for
 * a value, which is not a document, and an `UnsupportedError` for an action
 * given as code (unless `omitActions`).
 *
 * @example
 * new TextDecoder().decode(canonicalBytes(F.x.gt(5)))
 * // '{"condition":{"left":{"op":"field","path":["x"]},"op":"gt","right":{"op":"const","value":5}},"version":1}'
 */
export declare function canonicalBytes(value: Loaded, options?: DigestOptions | null): Uint8Array

/**
 * The digest of the document of a condition, rule, rule set, decision table
 * or bundle (`spec/json-format.md`, *Digests*): `sha256:` and the 64 lowercase
 * hexadecimal digits of the SHA-256 hash of its canonical bytes, the same
 * string in every language. The same errors as `dumps`.
 *
 * A digest identifies one concrete canonical artifact; it does not say that
 * two rule sets decide alike, nor that they differ. Layout, member order,
 * number layout and format change nothing, but any difference in the
 * canonical form does: `x > 5` and `5 < x` have different digests, and so do
 * the decimals `1.0` and `1.00`, or a rule with another description.
 *
 * The rule set digest, which a decision's `ruleset_digest` holds, is the
 * digest of a rule set: `digest(ruleset)`. That of a rule is
 * `digest(new RuleSet([rule]))`, and that of a decision table
 * `digest(table.ruleset)`, the rule set it compiles to; `digest(table)` is
 * that of the table's own document.
 *
 * @example
 * digest(rules)  // 'sha256:5a0e590c…'
 */
export declare function digest(value: Loaded, options?: DigestOptions | null): string

/** A `file:` URL (`URL` where the TypeScript libraries in use declare it). */
export type URLLike = typeof globalThis extends { URL: abstract new (...args: never[]) => infer Url } ? Url : never

/**
 * Read one rule written in the text syntax (`spec/text.md`); without a
 * `RULE` line it is named `rule_1`. fuzzytool's verb.
 *
 * @example
 * const vip = ruleFromText('RULE vip IF customer.years > 5 THEN discount = 0.15')
 */
export declare function ruleFromText(text: string | Uint8Array, options?: RuleFromTextOptions | null): Rule
