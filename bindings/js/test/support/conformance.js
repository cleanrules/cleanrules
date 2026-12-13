// The JavaScript conformance runner (conformance/README.md, *Runners*): every
// vector of conformance/vectors runs twice, as in each binding.
//
// - `json:<id>`: documents, inputs and results cross as JSON text through the
//   native layer (`cleanrules/native`): `Document`, `RuleSet`, `Node` and
//   `Decision`, with `read`, `write`, `readDecision`, `evaluateJson`,
//   `evaluateManyJson`, `evaluateTreeJson`, `explain`, `summary`,
//   `canonicalBytes` and `digest`; decisions are also checked with the native
//   layer's readers (`ruleName`, `firedAt`, `truth`, `selected`,
//   `ruleOutputJson`, `outputsJson`, `outputJson`).
// - `native:<id>`: the idiomatic API of the root entry (`cleanrules`).
//   Conditions, rules and rule sets are built in code (`field`, `constant`,
//   `and`, `or`, `not`, the methods of `Expr`, `Rule`, `RuleSet`), checked
//   against the core's reading of the same JSON (`dumps`), and inputs are
//   native JavaScript data converted from the vector (`bigint` beyond 2⁵³,
//   `float(x)` for floats holding integers, `decimal`, `date`, `datetime`,
//   `Date`, `Temporal` and maps as `Map` where a plain object would lose
//   their order or keys). What comes back is compared as the values given
//   back to JavaScript (`spec/data-model.md`, *Values given back*): decisions
//   through `results`, `selected`, `outputs`, `output` and `aggregated`,
//   result trees, explanations and summaries through their classes. The same
//   native data also goes through the native layer (`RuleSet.evaluate`,
//   `Node.evaluateTree`), whose JSON is compared exactly, so the reading of
//   native data is checked to the last digit. `read` vectors go through
//   `loads`, `dumps`, `ruleFromText`, `DecisionTable` (grids) and
//   `RuleSet.readDecision`; `canonical` vectors through `canonicalBytes` and
//   `digest`, of what `loads` reads and of the same document built in code.
//
// Bundles (spec/bundles.md): `read` vectors with `current_engine` get this
// engine's version (`version`) in `engine.version` of the given and the
// expected document, and so does the expected document of a `bundle` vector.
// `bundle` vectors make a bundle with `Document.makeBundle` (json) and
// `new Bundle` of a rule set built in code or a table read (native), write it
// and read it back; their errors are compared by code only. `bundle_compare`
// vectors compare two bundles read with `Document.read` and `compareBundle`
// (json) or `loads` and `Bundle.compare` (native), both ways round.
//
// Audits (spec/audit.md): `audit` vectors audit the document with
// `Document.audit`, the core's `audit_document` (json), or `RuleSet.audit`
// of a rule set built in code and `DecisionTable.audit` of a table read
// (native, which skips the documents that hold other rules). The `message` and `witness`
// of each diagnostic are not compared: each witness is evaluated instead, by
// `RuleSet.fromDocument(document).evaluateJson` (json) or the rule set's
// `evaluate` (native), and must show its finding: an `overlap` of severity
// `error` throws a `HitPolicyError` naming both rules, any other `overlap`
// fires both, a `gap` fires none, and only those two codes have one.
//
// Case files (spec/tests.md, `format/cases/*`) run on both routes: through
// `Document.read` (json) and through `loads`, `dumps`, `canonicalBytes` and
// `digest`, each file read also rebuilt with `Expectation`, `Case` and `Cases`
// (native). Test runs (`tests/*`) run through `Document.test` of the native
// layer, which reads the vector's documents (json), and through
// `RuleSet.iterTest`, `DecisionTable.iterTest` or `Bundle.iterTest` with case
// files built in code (native); both compare the test run with each error
// reduced to its compared fields and `engine.version` set to this engine's,
// as the core's runner does, and the native route checks the `TestRun`'s
// members against its JSON form and the text against the native layer's.
//
// The runner only drives the library and compares: results are parsed with
// ./json.js and compared with the vectors as trees, never with the library's
// own JSON parser or equality.

import { Num, Obj, byCodePoint, parse, same, tree, write } from './json.js'

/** Vectors are only ever added: the count when this runner was last changed. */
export const MINIMUM_VECTORS = 3066

/** Why a vector does not run one way: each is counted and listed. */
export const SKIPS = {
  agents: 'the tools for agents (spec/agents.md) are not in the JavaScript binding yet (docs/PLAN.md, O.1), so tool vectors run in the core and Python runners',
  grid: 'grids are native data: cleanrules/native reads documents only, so table_grid vectors run in the native route (DecisionTable)',
  native: 'max_values bounds what is read from native data only, so evaluate vectors with limits run in the native route',
  diagram:
    "diagrams (spec/visual.md) are drawn by the core and checked through the C ABI's runner; the JavaScript API draws them from phase V.2",
  graded: 'conditions under a graded logic: the binding evaluates one node under boolean only until task J.1b',
  audit_document:
    'the idiomatic API audits rule sets and decision tables (RuleSet.audit, DecisionTable.audit), so audit vectors of other documents (a bundle, a rule, a condition, a case file) run in the json route, through Document.audit and the core\'s audit_document',
  report: 'reports (spec/presentation.md) are made by the core and checked by its runner; the JavaScript API makes reports from task T.9c',
}

/**
 * Whether the native route skips `vector`: an `audit` vector whose document
 * holds neither a rule set nor a decision table, which only the core's
 * `audit_document` audits (`Document.audit`, the json route).
 */
export function auditsDocument(vector) {
  const given = vector.get('given')
  if (given.get('kind') !== 'audit') return false
  const document = given.get('document')
  return !document.has('ruleset') && !document.has('decision_table')
}

/** The class of each error code (`spec/errors.md`, *Codes*). */
const CLASSES = {
  format_error: 'FormatError',
  unsupported_version: 'FormatError',
  limit_exceeded: 'FormatError',
  decision_mismatch: 'FormatError',
  expression_error: 'ExpressionError',
  rule_definition_error: 'RuleDefinitionError',
  rule_syntax_error: 'RuleSyntaxError',
  registry_error: 'RegistryError',
  rule_not_found: 'RuleNotFoundError',
  evaluation_error: 'EvaluationError',
  missing_field: 'MissingFieldError',
  type_mismatch: 'TypeMismatchError',
  hit_policy_error: 'HitPolicyError',
  action_error: 'ActionError',
  unsupported: 'UnsupportedError',
}

/** The fields of an evaluation error that are compared (`spec/errors.md`, *Comparing errors*). */
const EVALUATION = ['code', 'rule', 'path', 'types', 'rules', 'row', 'name']
/** The context fields an error may carry, as `toJSON()` names them. */
const CONTEXT = ['pointer', 'line', 'column', 'name', 'rule', 'path', 'types', 'rules', 'row']
/** The vector's limits, by the names of the native layer. */
const LIMITS = {
  max_size: 'maxSize',
  max_nesting: 'maxNesting',
  max_depth: 'maxDepth',
  max_table_size: 'maxTableSize',
  max_values: 'maxValues',
  max_path_segments: 'maxPathSegments',
}

/** The vector's audit limits, by the names of the API. */
const AUDIT_LIMITS = { max_terms: 'maxTerms', max_steps: 'maxSteps' }

const MAX_SAFE = 2n ** 53n - 1n

/** A vector the runner cannot run as written, or an answer that breaks the API's promises. */
class VectorError extends Error {}

/**
 * Canonical bytes as text: strict UTF-8, a byte order mark kept (canonical
 * bytes have none, so one fails the comparison).
 */
function utf8(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) {
    throw new VectorError(`canonical bytes must be a Uint8Array, not ${bytes?.constructor?.name ?? bytes}`)
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}

/** A step's outcome: `{ result }`, or `{ error }` for a `CleanRulesError`. */
function attempt(R, step) {
  try {
    return { result: step() }
  } catch (error) {
    if (error instanceof R.CleanRulesError) return { error }
    throw error
  }
}

/** Members of `o` named in `keys`, in `o`'s order. */
const only = (o, keys) => new Obj(o.entries.filter(([k]) => keys.includes(k)))

function sameMembers(actual, wanted) {
  return (
    actual.entries.length === wanted.entries.length &&
    wanted.entries.every(([k, v]) => actual.has(k) && same(actual.get(k), v))
  )
}

const need = (o, key) => {
  if (!(o instanceof Obj) || !o.has(key)) throw new VectorError(`no \`${key}\` in ${write(o)}`)
  return o.get(key)
}

/** The content of a document the library wrote, such as its `decision`. */
const content = (text, key) => need(parse(text), key)

/** An int of the format (`Num` or `{"$int": ...}`) as a `number` or a `bigint`. */
function intOf(text) {
  const n = BigInt(text)
  return n >= -MAX_SAFE && n <= MAX_SAFE ? Number(n) : n
}

/** Days from 1970-01-01 to a day of the proleptic Gregorian calendar (Hinnant's days_from_civil). */
function daysFromCivil(y, m, d) {
  const year = m <= 2 ? y - 1 : y
  const era = Math.floor(year / 400)
  const yoe = year - era * 400
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

const DATETIME = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d(?::\d\d)?)?(?:\[([^\]]+)\])?$/

/** A `$datetime` text in parts: local fields, microseconds, offset in seconds (or `null`), zone. */
function datetimeParts(text) {
  const m = DATETIME.exec(text)
  if (m === null) throw new VectorError(`the datetime ${text} cannot be read`)
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number)
  const microsecond = Number((m[7] ?? '').padEnd(6, '0'))
  let offset = null
  if (m[8] === 'Z') offset = 0
  else if (m[8] !== undefined) {
    const [h, mi, s = '0'] = m[8].slice(1).split(':')
    offset = (m[8][0] === '-' ? -1 : 1) * (Number(h) * 3600 + Number(mi) * 60 + Number(s))
  }
  return { year, month, day, hour, minute, second, microsecond, offset, zone: m[9] ?? null, mark: m[8] }
}

/** The instant of an aware datetime, in microseconds since the epoch. */
function epochMicros(p) {
  const seconds = BigInt(daysFromCivil(p.year, p.month, p.day)) * 86400n + BigInt(p.hour * 3600 + p.minute * 60 + p.second - p.offset)
  return seconds * 1000000n + BigInt(p.microsecond)
}

const pad = (n, width) => String(n).padStart(width, '0')

/** A datetime's text as the JSON format writes it (`spec/json-format.md`, *Dates and datetimes*). */
function datetimeText({ year, month, day, hour, minute, second, microsecond }, offset, zone) {
  let text = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}`
  if (microsecond !== 0) text += `.${pad(microsecond, 6)}`
  if (offset === null) return text
  if (offset === 0 && zone === null) return `${text}Z`
  const size = Math.abs(offset)
  text += `${offset < 0 ? '-' : '+'}${pad(Math.floor(size / 3600), 2)}:${pad(Math.floor((size % 3600) / 60), 2)}`
  if (size % 60 !== 0) text += `:${pad(size % 60, 2)}`
  return zone === null ? text : `${text}[${zone}]`
}

/** The text of a finite float, with a fraction or an exponent. */
function floatText(x) {
  if (Object.is(x, -0)) return '-0.0'
  const text = String(x)
  return /[.e]/.test(text) ? text : `${text}.0`
}

/**
 * What `JSON.stringify` writes of a `toJSON()` object for a tree of the
 * format (`spec/json-format.md`, *Values*: a writer that cannot write `1.0`
 * uses `{"$float": 1}`): each float that holds an integer as `{"$float": n}`,
 * `n` as JavaScript writes the number (so a zero loses its sign).
 */
function stringified(tree) {
  if (Array.isArray(tree)) return tree.map(stringified)
  if (tree instanceof Obj) return new Obj(tree.entries.map(([k, v]) => [k, stringified(v)]))
  if (!(tree instanceof Num) || tree.isInteger) return tree
  const x = Number(tree.text)
  return Number.isInteger(x) || Object.is(x, -0) ? new Obj([['$float', new Num(String(x))]]) : tree
}

/** A tree with each float zero made positive: what `JSON.stringify` keeps of a `-0.0`. */
function unsignedZeros(tree) {
  if (Array.isArray(tree)) return tree.map(unsignedZeros)
  if (tree instanceof Obj) return new Obj(tree.entries.map(([k, v]) => [k, unsignedZeros(v)]))
  return tree instanceof Num && !tree.isInteger && Object.is(Number(tree.text), -0) ? new Num('0.0') : tree
}

/**
 * The runner over one build: `R` is its root entry (`cleanrules`) and `N` its
 * native layer (`cleanrules/native`).
 */
export function conformance(R, N) {
  const Temporal = globalThis.Temporal
  /** The vectors whose native input could not be represented exactly, by why. */
  const fallbacks = new Map()

  /** The vectors whose native data used each JavaScript form that has no JSON equivalent. */
  const forms = new Map()
  let current = ''

  function fallback(reason) {
    const ids = fallbacks.get(reason) ?? new Set()
    ids.add(current)
    fallbacks.set(reason, ids)
  }

  /** Count the form of a native value made from the vector. */
  function noteForm(value) {
    let form = null
    if (typeof value === 'bigint') form = 'bigint'
    else if (value instanceof Map) form = 'Map'
    else if (value instanceof Date) form = 'Date'
    else if (value instanceof R.ZonedDateTime) form = 'ZonedDateTime'
    else if (value instanceof R.Float) form = 'float(x)'
    else if (value instanceof R.Decimal) form = 'decimal(text)'
    else if (value instanceof R.LocalDate) form = 'date(...)'
    else if (value instanceof R.NaiveDateTime) form = 'datetime(...)'
    else if (value !== null && typeof value === 'object' && String(value[Symbol.toStringTag]).startsWith('Temporal.')) {
      form = value[Symbol.toStringTag]
    }
    if (form !== null) {
      const ids = forms.get(form) ?? new Set()
      ids.add(current)
      forms.set(form, ids)
    }
    return value
  }

  // --- Errors ----------------------------------------------------------------

  function checkClass(error) {
    const name = CLASSES[error.code]
    if (name !== undefined && !(error instanceof R[name])) {
      throw new VectorError(`the error ${error.code} is a ${error.constructor.name}, not a ${name}`)
    }
    if (error.code === 'missing_field' || error.code === 'type_mismatch' || error.code === 'hit_policy_error') {
      if (!(error instanceof R.EvaluationError)) throw new VectorError(`${error.code} is not an EvaluationError`)
    }
  }

  /** An error's JSON form, as the core writes it (`toJSON()`). */
  function jsonForm(error) {
    checkClass(error)
    const form = error.toJSON()
    return tree(Object.fromEntries(['code', ...CONTEXT].filter((key) => key in form).map((key) => [key, form[key]])))
  }

  /** An error's code and context fields, as the idiomatic API gives them (`code`, `context`). */
  function contextForm(error) {
    checkClass(error)
    const entries = [['code', error.code]]
    for (const key of CONTEXT) {
      const value = error.context[key]
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue
      entries.push([key, tree(value)])
    }
    return new Obj(entries)
  }

  function compareError(actual, wanted, read) {
    const keys = read ? wanted.entries.map(([k]) => k) : EVALUATION
    const got = only(actual, keys)
    const want = only(wanted, keys)
    return sameMembers(got, want) ? '' : `error ${write(got)}, expected ${write(want)}`
  }

  /**
   * Compare what a step gave with the vector's `key`, or with its error.
   * `form` makes the error's tree; `mode` is the comparison's (`json.js`).
   */
  function compare(outcome, expect, key, { read = false, form = jsonForm, mode = {}, view = (x) => x } = {}) {
    const error = expect.get('error')
    if (outcome.error === undefined && error === undefined) {
      const want = view(need(expect, key))
      if (same(outcome.result, want, mode)) return ''
      return `\n  got  ${write(outcome.result)}\n  want ${write(want)}`
    }
    if (outcome.error === undefined) return `got ${write(outcome.result)}, expected the error ${write(error)}`
    if (error === undefined) return `unexpected error ${write(form(outcome.error))}: ${outcome.error.message}`
    return compareError(form(outcome.error), error, read)
  }

  const compareText = (what, got, want) => (got === want ? '' : `${what} ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`)

  function limitsOf(given) {
    const limits = given.get('limits')
    if (limits === undefined) return undefined
    const out = {}
    for (const [k, v] of limits.entries) {
      if (LIMITS[k] === undefined) throw new VectorError(`unknown limit ${k}`)
      out[LIMITS[k]] = Number(v.text)
    }
    return out
  }

  const rulesetDocument = (given) => `{"version":1,"ruleset":${write(need(given, 'ruleset'))}}`

  // --- Bundles ---------------------------------------------------------------

  /** `o` with its member `key` replaced by `change(value)`. */
  const swap = (o, key, change) => new Obj(o.entries.map(([k, v]) => [k, k === key ? change(v) : v]))

  /** A bundle document that names this engine: `engine.version` is this build's `version`. */
  const withThisEngine = (document) =>
    swap(document, 'bundle', (bundle) => swap(bundle, 'engine', (engine) => swap(engine, 'version', () => R.version)))

  /**
   * A `read` vector's given and expected outputs, with `current_engine`
   * honoured (`conformance/README.md`): both documents name this engine.
   */
  function currentEngine(given, expect) {
    if (given.get('current_engine') !== true) return [given, expect]
    const fixed = expect.has('document') ? swap(expect, 'document', withThisEngine) : expect
    return [swap(given, 'document', withThisEngine), fixed]
  }

  /** The error of a `bundle` vector: its code only. */
  function codeForm(error) {
    checkClass(error)
    return new Obj([['code', error.code]])
  }

  /** The case files of a `bundle` vector, as `{ path, content }`: every other content as UTF-8 bytes. */
  function casesOf(given, bytesToo) {
    return (given.get('cases') ?? []).map((item, i) => {
      const text = need(item, 'text')
      return { path: need(item, 'path'), content: bytesToo && i % 2 === 1 ? new TextEncoder().encode(text) : text }
    })
  }

  /**
   * A `Bundle` of the idiomatic API against the bundle document that the
   * core reads or writes for it: what each getter gives, and its cases.
   */
  function checkBundle(bundle, document) {
    const want = need(document, 'bundle')
    const engine = need(want, 'engine')
    const limits = need(engine, 'limits')
    const got = new Obj([
      ['id', bundle.id],
      ['revision', bundle.revision],
      ['ruleset_digest', bundle.rulesetDigest],
      [
        'engine',
        new Obj([
          ['name', bundle.engine.name],
          ['version', bundle.engine.version],
          ['limits', new Obj(Object.entries(LIMITS).map(([key, name]) => [key, tree(bundle.engine.limits[name] ?? null)]))],
        ]),
      ],
      ['contract', tree(bundle.contract)],
      ['cases', bundle.cases.map((c) => new Obj([['path', c.path], ['digest', c.digest]]))],
    ])
    const expected = new Obj([
      ['id', need(want, 'id')],
      ['revision', need(want, 'revision')],
      ['ruleset_digest', need(want, 'ruleset_digest')],
      ['engine', new Obj([['name', need(engine, 'name')], ['version', need(engine, 'version')], ['limits', limits]])],
      ['contract', need(want, 'contract')],
      ['cases', want.get('cases') ?? []],
    ])
    if (!same(got, expected)) return `the Bundle's getters give
  ${write(got)}
not
  ${write(expected)}`
    const isCurrent = need(engine, 'name') === 'cleanrules' && need(engine, 'version') === R.version
    if (bundle.engine.isCurrent !== isCurrent) return `engine.isCurrent is ${bundle.engine.isCurrent}`
    const held = want.has('decision_table') ? R.DecisionTable : R.RuleSet
    if (!(bundle.rules instanceof held)) return `rules is a ${bundle.rules.constructor.name}, not a ${held.name}`
    if (R.digest(bundle.ruleset) !== bundle.rulesetDigest) return 'digest(bundle.ruleset) is not bundle.rulesetDigest'
    if (!Object.isFrozen(bundle.engine) || !Object.isFrozen(bundle.contract) || !Object.isFrozen(bundle.cases)) {
      return "a Bundle's engine, contract and cases are frozen"
    }
    return ''
  }

  /** A `bundle` vector through the native layer: `Document.makeBundle`, written and read back. */
  function makeJson(given, expect) {
    const want = expect.has('document') ? swap(expect, 'document', withThisEngine) : expect
    const rules = N.Document.read(write(need(given, 'document')))
    const outcome = attempt(R, () =>
      N.Document.makeBundle(rules, need(given, 'id'), need(given, 'revision'), casesOf(given, false), limitsOf(given)),
    )
    if (outcome.error !== undefined || want.has('error')) return compare(outcome, want, 'document', { form: codeForm })
    const made = outcome.result
    const text = made.write()
    const issues = [compare({ result: parse(text) }, want, 'document')]
    // This engine reads what it made, verifying its digest and contract.
    const again = attempt(R, () => N.Document.read(text))
    if (again.error !== undefined) return `read back: ${again.error.code}: ${again.error.message}`
    issues.push(compareText('read back', again.result.write(), text))
    issues.push(compareText('read back, digest()', again.result.digest(), made.digest()))
    return issues.filter(Boolean).join('; ')
  }

  /** A `bundle` vector through the idiomatic API: `new Bundle`, `dumps` and `loads`. */
  function makeNative(given, expect) {
    const want = expect.has('document') ? swap(expect, 'document', withThisEngine) : expect
    const document = need(given, 'document')
    const rules = document.has('ruleset') ? buildRuleSet(document.get('ruleset')) : R.loads(write(document))
    const cases = casesOf(given, true)
    const limits = limitsOf(given)
    const outcome = attempt(R, () => new R.Bundle(rules, { id: need(given, 'id'), revision: need(given, 'revision'), cases, limits }))
    if (outcome.error !== undefined || want.has('error')) return compare(outcome, want, 'document', { form: codeForm })
    const bundle = outcome.result
    const text = R.dumps(bundle)
    const issues = [compare({ result: parse(text) }, want, 'document'), checkBundle(bundle, need(want, 'document'))]
    for (const { path, content } of cases) {
      if (!bundle.caseDigestMatches(path, content)) issues.push(`caseDigestMatches(${JSON.stringify(path)}) is false for its own content`)
      if (bundle.caseDigestMatches(path, 'another content')) issues.push(`caseDigestMatches(${JSON.stringify(path)}) is true for another content`)
    }
    const again = attempt(R, () => R.loads(text))
    if (again.error !== undefined) return `loads(dumps(bundle)): ${again.error.code}: ${again.error.message}`
    issues.push(compareText('loads(dumps(bundle)), digest', R.digest(again.result), R.digest(bundle)))
    const comparison = again.result.compare(bundle)
    if (!comparison.identical || comparison.relation !== 'same_rules_same_engine') {
      issues.push(`a bundle read back compares ${JSON.stringify(comparison)} with itself`)
    }
    return issues.filter(Boolean).join('; ')
  }

  /** A `bundle_compare` vector through the native layer, both ways round. */
  function compareJson(given, expect) {
    const a = N.Document.read(write(need(given, 'a')))
    const b = N.Document.read(write(need(given, 'b')))
    const forth = parse(a.compareBundle(b))
    const back = parse(b.compareBundle(a))
    if (!same(back, forth)) return `not symmetric: a with b ${write(forth)}, b with a ${write(back)}`
    return compare({ result: forth }, expect, 'comparison')
  }

  /** A `bundle_compare` vector through the idiomatic API, both ways round. */
  function compareNative(given, expect) {
    const a = R.loads(write(need(given, 'a')))
    const b = R.loads(write(need(given, 'b')))
    if (!(a instanceof R.Bundle) || !(b instanceof R.Bundle)) return 'loads of a bundle document gives no Bundle'
    const forth = a.compare(b)
    if (!Object.isFrozen(forth) || !Object.isFrozen(forth.differences)) return 'a comparison is frozen'
    const back = b.compare(a)
    if (!same(tree(back), tree(forth))) return `not symmetric: a with b ${JSON.stringify(forth)}, b with a ${JSON.stringify(back)}`
    return compare({ result: tree(forth) }, expect, 'comparison')
  }

  // --- Audits ----------------------------------------------------------------

  /** The vector's audit options, by the names of the API. */
  function auditOptionsOf(given) {
    const out = {}
    const limits = given.get('limits')
    if (limits !== undefined) {
      out.limits = {}
      for (const [k, v] of limits.entries) {
        if (AUDIT_LIMITS[k] === undefined) throw new VectorError(`unknown audit limit ${k}`)
        out.limits[AUDIT_LIMITS[k]] = Number(v.text)
      }
    }
    if (given.get('ruleset_digest') === true) out.rulesetDigest = true
    return out
  }

  /** An audit's content without the `message` and `witness` of its diagnostics. */
  const withoutFreeText = (audit) =>
    swap(audit, 'diagnostics', (items) => items.map((d) => new Obj(d.entries.filter(([k]) => k !== 'message' && k !== 'witness'))))

  /**
   * Whether a diagnostic's witness shows it (`spec/audit.md`, *Witnesses*):
   * `''`, or what is wrong. `evaluate` evaluates the witness with the audited
   * rule set and gives the names of the rules that fired.
   */
  function shows(code, severity, rules, witness, evaluate) {
    const has = witness !== null && witness !== undefined
    if (code !== 'overlap' && code !== 'gap') return has ? `a ${code} has a witness` : ''
    if (!has) return `the ${code} has no witness`
    const outcome = attempt(R, evaluate)
    if (outcome.error !== undefined) {
      const { code: raised, context } = outcome.error
      const named = rules.every((rule) => (context.rules ?? []).includes(rule))
      if (code === 'overlap' && severity === 'error' && raised === 'hit_policy_error' && named) return ''
      return `its witness raises ${raised}: ${outcome.error.message}`
    }
    const fired = outcome.result
    if (code === 'gap') return fired.length === 0 ? '' : `rules ${fired.join(', ')} fire for the gap's witness`
    if (severity === 'error') return 'the witness of an error overlap raises no hit_policy_error'
    return rules.every((rule) => fired.includes(rule)) ? '' : `only ${fired.join(', ') || 'no rule'} fire for the witness`
  }

  /** An `audit` vector through the native layer: `Document.audit`, witnesses by `evaluateJson`. */
  function auditJson(given, expect) {
    const source = write(need(given, 'document'))
    const document = N.Document.read(source)
    const options = auditOptionsOf(given)
    const outcome = attempt(R, () => content(document.audit({ ...options, format: 'json' }), 'audit'))
    if (outcome.error !== undefined) return compare(outcome, expect, 'audit')
    const rules = N.RuleSet.fromDocument(document)
    for (const d of outcome.result.get('diagnostics')) {
      const issue = shows(d.get('code'), d.get('severity'), d.get('rules'), d.get('witness'), () =>
        content(rules.evaluateJson(write(d.get('witness'))).write(), 'decision')
          .get('results')
          .filter((r) => r.get('fired') === true)
          .map((r) => r.get('rule')),
      )
      if (issue !== '') return `${write(d)}: ${issue}`
    }
    const issues = [compare({ result: withoutFreeText(outcome.result) }, expect, 'audit')]
    // A rule set document: the rule set read from it audits the same.
    if (document.kind === 'ruleset') {
      const again = content(rules.audit({ ...options, format: 'json' }), 'audit')
      if (!same(again, outcome.result)) issues.push(`RuleSet.audit gives ${write(again)}`)
    }
    // The text and YAML of the same audit; the rule set the document gives
    // audits the same rules, with its own pointers.
    const text = document.audit(options)
    const what = { ruleset: 'a rule set', decision_table: 'a decision table', bundle: 'a ', rule: 'a rule' }[document.kind]
    if (!text.startsWith(`Audit of ${what}`)) issues.push(`the text starts ${JSON.stringify(text.slice(0, 40))}`)
    const audited = outcome.result.get('document')
    if ((document.kind === 'bundle' || document.kind === 'rule') && audited !== document.kind) issues.push(`a ${document.kind} audit has "document": ${audited}`)
    if (!document.audit({ ...options, format: 'yaml' }).startsWith('version: 1\n')) issues.push('the YAML is not an audit document')
    return issues.filter(Boolean).join('; ')
  }

  /** The attributes of an `Audit` against its JSON form: `''`, or what differs. */
  function checkAudit(report, json) {
    const present = (entries) => Object.fromEntries(entries.filter(([, v]) => v !== null))
    const attributes = present([
      ['source', report.source],
      ['document', report.document],
      ['hit_policy', report.hitPolicy],
      ['aggregate', report.aggregate],
      ['logic', report.logic],
      ['strict', report.strict ? true : null],
      ['ruleset_digest', report.rulesetDigest],
      ['limits', { max_terms: report.limits.maxTerms, max_steps: report.limits.maxSteps }],
      ['rules', report.rules.map((r) => present([['name', r.name], ['id', r.id], ['row', r.row]]))],
      ['checks', report.checks.map((c) => ({ check: c.check, status: c.status }))],
      ['not_modelled', report.notModelled.map((n) => present([['rule', n.rule], ['op', n.op], ['pointer', n.pointer], ['limit', n.limit]]))],
      [
        'undecided',
        report.undecided.map((u) =>
          present([['check', u.check], ['rules', [...u.rules]], ['reason', u.reason], ['limit', u.limit], ['remaining', u.remaining]]),
        ),
      ],
      [
        'diagnostics',
        report.diagnostics.map((d) =>
          present([
            ['code', d.code],
            ['severity', d.severity],
            ['rules', [...d.rules]],
            ['message', d.message],
            ['pointer', d.pointer],
            ['path', d.path === null ? null : [...d.path]],
            ['groups', d.groups.length > 0 ? [...d.groups] : null],
          ]),
        ),
      ],
    ])
    const written = swap(json, 'diagnostics', (items) => items.map((d) => new Obj(d.entries.filter(([k]) => k !== 'witness'))))
    if (!same(tree(attributes), written)) return `the attributes give ${write(tree(attributes))}, the JSON ${write(written)}`
    const witnesses = report.diagnostics.map((d) => d.witness !== null)
    const inJson = json.get('diagnostics').map((d) => d.has('witness'))
    if (witnesses.join() !== inJson.join()) return `witnesses ${witnesses}, in the JSON ${inJson}`
    // Severities by seriousness (spec/audit.md, JSON, Extensions).
    const rank = { info: 0, warning: 1, error: 2 }
    const worst = report.diagnostics.map((d) => d.severity).sort((a, b) => rank[b] - rank[a])[0] ?? null
    if (report.maxSeverity !== worst) return `maxSeverity is ${report.maxSeverity}, expected ${worst}`
    for (const severity of Object.keys(rank)) {
      const want = worst !== null && rank[worst] >= rank[severity]
      if (report.atLeast(severity) !== want) return `atLeast(${severity}) is ${!want}`
    }
    const text = String(report)
    if (!report.diagnostics.every((d) => text.includes(String(d)) && String(d).startsWith(`${d.severity.padEnd(8)} ${d.code}  `))) {
      return "a diagnostic's text is not the audit's"
    }
    for (const c of report.checks) {
      if (report.status(c.check) !== c.status) return `status(${c.check}) is ${report.status(c.check)}`
    }
    if (report.status('a check of a later version') !== 'not_applicable') return 'status of an unknown check'
    const frozenAll = [report, report.rules, report.checks, report.diagnostics, ...report.diagnostics]
    if (!frozenAll.every((o) => Object.isFrozen(o))) return 'an audit or one of its parts is not frozen'
    if (report.diagnostics.some((d) => d.witness !== null && !Object.isFrozen(d.witness))) return 'a witness is not frozen'
    return ''
  }

  /** An `audit` vector through the idiomatic API: `RuleSet.audit` or `DecisionTable.audit`, witnesses by `evaluate`. */
  function auditNative(given, expect) {
    const document = need(given, 'document')
    const rules = document.has('ruleset') ? buildRuleSet(document.get('ruleset')) : R.loads(write(document))
    if (!(rules instanceof R.RuleSet) && !(rules instanceof R.DecisionTable)) return `loads gives a ${rules?.constructor?.name}`
    const options = auditOptionsOf(given)
    const outcome = attempt(R, () => rules.audit(options))
    if (outcome.error !== undefined) return compare(outcome, expect, 'audit', idiomatic)
    const report = outcome.result
    if (!(report instanceof R.Audit)) return 'audit() gives no Audit'
    const ruleset = rules instanceof R.RuleSet ? rules : rules.ruleset
    for (const d of report.diagnostics) {
      const issue = shows(d.code, d.severity, d.rules, d.witness, () =>
        ruleset
          .evaluate(d.witness)
          .results.filter((r) => r.fired)
          .map((r) => r.rule.name),
      )
      if (issue !== '') return `${d}: ${issue}`
    }
    const json = need(parse(JSON.stringify(report)), 'audit')
    const issues = [checkAudit(report, json), compare({ result: withoutFreeText(json) }, expect, 'audit')]
    // The native layer audits the same rules with the same text.
    const layer = document.has('ruleset') ? N.RuleSet.read(write(document)) : N.Document.read(write(document))
    issues.push(compareText('the text', String(report), layer.audit(options)))
    return issues.filter(Boolean).join('; ')
  }

  // --- Test runs -----------------------------------------------------------------

  /** The fields of an error compared in a test run (`spec/errors.md`, *Comparing errors*). */
  const RUN_ERROR = ['code', 'pointer', 'line', 'column', 'rule', 'rules', 'path', 'types', 'row', 'name', 'executed']

  /** A test run's content with each error reduced to its compared fields. */
  function comparedErrors(run) {
    const reduce = (error) => (error instanceof Obj ? new Obj(error.entries.filter(([k]) => RUN_ERROR.includes(k))) : error)
    return swap(run, 'results', (results) =>
      results.map((result) => {
        let fixed = result.has('error') ? swap(result, 'error', reduce) : result
        if (fixed.has('mismatches')) {
          fixed = swap(fixed, 'mismatches', (items) =>
            items.map((m) => (m.get('key') === 'error' && m.has('actual') ? swap(m, 'actual', reduce) : m)),
          )
        }
        return fixed
      }),
    )
  }

  /** A `test_run` vector's expected test run, with this engine's version (`conformance/README.md`). */
  function expectedRun(expect) {
    return swap(need(expect, 'test_run'), 'engine', (engine) => swap(engine, 'version', () => R.version))
  }

  /** A `test_run` vector's options: `limits`, `rulesetDigest`, and a `cancel` that counts what it is asked. */
  function testRunOptions(given) {
    const limits = {}
    const names = { max_results: 'maxResults', max_steps: 'maxSteps', max_explained: 'maxExplained' }
    for (const [k, v] of given.get('limits')?.entries ?? []) {
      if (names[k] === undefined) throw new VectorError(`unknown limit ${k}`)
      limits[names[k]] = Number(v.text)
    }
    const options = { limits }
    if (given.get('ruleset_digest') === true) options.rulesetDigest = true
    const after = given.get('cancel_after')
    if (after !== undefined) {
      let asked = 0
      options.cancel = () => {
        asked += 1
        return asked > Number(after.text)
      }
    }
    return options
  }

  /** The `{ path, text }` files of a `test_run` vector. */
  const runFiles = (given) => (given.get('files') ?? []).map((f) => [need(f, 'path'), need(f, 'text')])

  /** A `test_run` vector through the native layer: `Document.test`, written as JSON. */
  function testRunJson(vector) {
    const given = need(vector, 'given')
    const document = N.Document.read(write(need(given, 'document')))
    const files = given.has('cases')
      ? [{ cases: N.Document.read(write(given.get('cases'))) }]
      : runFiles(given).map(([path, text], i) => ({ path, content: i % 2 === 1 ? new TextEncoder().encode(text) : text }))
    const outcome = attempt(R, () => comparedErrors(content(document.test(files, { ...testRunOptions(given), format: 'json' }), 'test_run')))
    if (outcome.error !== undefined) return `unexpected error ${write(jsonForm(outcome.error))}: ${outcome.error.message}`
    const want = expectedRun(need(vector, 'expect'))
    return same(outcome.result, want) ? '' : `\n  got  ${write(outcome.result)}\n  want ${write(want)}`
  }

  /** A case file document's content built in code: `Cases` of `Case`s and `Expectation`s. */
  function casesOfDocument(document) {
    const content = need(document, 'cases')
    const items = need(content, 'items').map((item) => {
      const expect = item.get('expect') ?? new Obj([])
      const parts = {}
      for (const key of ['selected', 'unknown']) if (expect.has(key)) parts[key] = expect.get(key)
      if (expect.has('output')) parts.output = expect.get('output') === null ? null : nativeOf(expect.get('output'))
      if (expect.has('outputs')) parts.outputs = expect.get('outputs').map(nativeOf)
      if (expect.has('error')) parts.error = need(expect.get('error'), 'code')
      const options = { expect: new R.Expectation(parts) }
      if (item.has('description')) options.description = item.get('description')
      return new R.Case(need(item, 'id'), nativeOf(need(item, 'input')), options)
    })
    const options = {}
    if (content.has('description')) options.description = content.get('description')
    if (content.has('metadata')) options.metadata = nativeOf(content.get('metadata'))
    return new R.Cases(items, options)
  }

  /** A case file read, rebuilt from its members with the constructors: the same document. */
  function checkCases(cases) {
    const rebuilt = attempt(R, () =>
      new R.Cases(
        cases.items.map(
          (item) =>
            new R.Case(item.id, item.input, {
              description: item.description,
              expect: new R.Expectation({
                selected: item.expect.selected,
                output: item.expect.output,
                outputs: item.expect.outputs,
                unknown: item.expect.unknown,
                error: item.expect.error,
              }),
            }),
        ),
        { description: cases.description, metadata: cases.metadata },
      ),
    )
    if (rebuilt.error !== undefined) return `rebuilding the case file: ${rebuilt.error.message}`
    const issues = [compareText('rebuilt', R.dumps(rebuilt.result), R.dumps(cases))]
    issues.push(compareText('rebuilt, digest', R.digest(rebuilt.result), R.digest(cases)))
    if (cases.length !== cases.items.length || [...cases].length !== cases.length) issues.push('length and iteration disagree')
    if (cases.items.some((item) => cases.get(item.id) !== item)) issues.push('get(id) does not find each case')
    const frozenAll = [cases, cases.items, cases.metadata, ...cases.items, ...cases.items.map((item) => item.expect)]
    if (!frozenAll.every((o) => Object.isFrozen(o))) issues.push('a case file or one of its parts is not frozen')
    return issues.filter(Boolean).join('; ')
  }

  /** A `TestRun`'s members against its JSON form (`toJSON()`), and the run's own summary. */
  function checkTestRun(run, report, results, json) {
    const present = (entries) => Object.fromEntries(entries.filter(([, v]) => v !== null))
    const summary = report.summary
    const attributes = present([
      ['source', report.source],
      ['hit_policy', report.hitPolicy],
      ['aggregate', report.aggregate],
      ['logic', report.logic],
      ['strict', report.strict ? true : null],
      ['ruleset_digest', report.rulesetDigest],
      ['bundle', report.bundle === null ? null : { id: report.bundle.id, revision: report.bundle.revision }],
      ['files', report.files.map((f) => present([['path', f.path], ['digest', f.digest]]))],
      ['limits', present([['max_explained', report.limits.maxExplained], ['max_results', report.limits.maxResults], ['max_steps', report.limits.maxSteps]])],
      [
        'summary',
        present([
          ['total', summary.total],
          ['passed', summary.passed],
          ['failed', summary.failed],
          ['error', summary.error],
          ['partial', summary.partial],
          ['interrupted', summary.interrupted === null ? null : { ...summary.interrupted }],
        ]),
      ],
      [
        'results',
        report.results.map((r) =>
          present([
            ['path', r.path],
            ['id', r.id],
            ['status', r.status],
            ['mismatches', r.mismatches.length === 0 ? null : r.mismatches.map((m) => m.key)],
            ['error', r.error === null ? null : r.error.code],
            ['explanation_text', r.explanationText],
          ]),
        ),
      ],
    ])
    const view = new Obj(
      json.entries
        .filter(([k]) => k !== 'engine')
        .map(([k, v]) =>
          k !== 'results'
            ? [k, v]
            : [
                k,
                v.map((r) =>
                  new Obj(
                    r.entries.map(([key, value]) => {
                      if (key === 'mismatches') return [key, value.map((m) => m.get('key'))]
                      if (key === 'error') return [key, value.get('code')]
                      return [key, value]
                    }),
                  ),
                ),
              ],
        ),
    )
    if (!same(tree(attributes), view)) return `the members give ${write(tree(attributes))}, the JSON ${write(view)}`
    if (report.engine.name !== 'cleanrules' || report.engine.version !== R.version || !report.engine.isCurrent) return `the engine is ${write(tree(report.engine))}`
    if (results.length !== report.results.length) return `the run gave ${results.length} results, its test run holds ${report.results.length}`
    for (const [i, result] of results.entries()) {
      if (JSON.stringify(result) !== JSON.stringify(report.results[i])) return `result ${i} differs between the run and its test run`
    }
    if (!same(tree({ ...run.summary, interrupted: run.summary.interrupted === null ? null : { ...run.summary.interrupted } }), tree({ ...summary, interrupted: summary.interrupted === null ? null : { ...summary.interrupted } }))) {
      return "the run's summary is not its test run's"
    }
    if (!run.isFinished || run.remaining !== 0) return 'the run is not finished after its test run'
    if (run.testRun() !== report) return 'testRun() makes a new test run'
    const passed = summary.failed === 0 && summary.error === 0 && !summary.partial
    if (report.allPassed !== passed) return `allPassed is ${report.allPassed}`
    const frozenAll = [report, report.results, report.files, report.summary, report.limits, report.engine, ...report.results]
    if (!frozenAll.every((o) => Object.isFrozen(o))) return 'a test run or one of its parts is not frozen'
    return ''
  }

  /**
   * A run of a `test_run` vector's cases through the idiomatic API (`iterTest`
   * of rules and case files built in code, or a bundle read), and what the
   * native layer runs the same cases with: `{ run, layer }`.
   */
  function nativeRun(given, options) {
    const document = need(given, 'document')
    const files = runFiles(given)
    let run
    let layer
    if (document.has('bundle')) {
      const bundle = R.loads(write(document))
      const texts = new Map(files)
      run = bundle.iterTest((ref) => texts.get(ref.path), options)
      layer = { files: files.map(([path, text]) => ({ path, content: text })), rules: N.Document.read(write(document)) }
    } else {
      const rules = document.has('ruleset') ? buildRuleSet(document.get('ruleset')) : R.loads(write(document))
      const cases = given.has('cases')
        ? [casesOfDocument(given.get('cases'))]
        : files.map(([path, text], i) => R.CaseFile.read(i % 2 === 1 ? new TextEncoder().encode(text) : text, { path }))
      run = rules.iterTest(cases, options)
      layer = {
        files: given.has('cases') ? [{ cases: N.Document.read(write(given.get('cases'))) }] : files.map(([path, text]) => ({ path, content: text })),
        rules: N.Document.read(write(document)),
      }
    }
    return { run, layer }
  }

  /** A `test_run` vector through the idiomatic API: `iterTest` of rules and case files built in code. */
  function testRunNative(vector) {
    const given = need(vector, 'given')
    const { run, layer } = nativeRun(given, testRunOptions(given))
    const results = [...run]
    const report = run.testRun()
    if (!(report instanceof R.TestRun)) return 'testRun() gives no TestRun'
    const json = need(parse(JSON.stringify(report)), 'test_run')
    const issues = [checkTestRun(run, report, results, json)]
    const got = comparedErrors(json)
    const want = stringified(expectedRun(need(vector, 'expect')))
    if (!same(got, want)) issues.push(`\n  got  ${write(got)}\n  want ${write(want)}`)
    // The native layer runs the same cases to the same text.
    issues.push(compareText('the text', String(report), layer.rules.test(layer.files, testRunOptions(given))))
    if (report.statistics !== null) issues.push('a run gathered statistics it was not asked for')
    return issues.filter(Boolean).join('; ')
  }

  // --- Statistics ------------------------------------------------------------------

  /** A `statistics` vector through the native layer: `Document.test` with `statistics`, written as JSON. */
  function statisticsJson(vector) {
    const given = need(vector, 'given')
    const document = N.Document.read(write(need(given, 'document')))
    const files = given.has('cases')
      ? [{ cases: N.Document.read(write(given.get('cases'))) }]
      : runFiles(given).map(([path, text]) => ({ path, content: text }))
    const options = { ...testRunOptions(given), statistics: true, format: 'json' }
    const outcome = attempt(R, () => need(content(document.test(files, options), 'test_run'), 'statistics'))
    if (outcome.error !== undefined) return `unexpected error ${write(jsonForm(outcome.error))}: ${outcome.error.message}`
    const want = need(need(vector, 'expect'), 'statistics')
    return same(outcome.result, want) ? '' : `\n  got  ${write(outcome.result)}\n  want ${write(want)}`
  }

  /** A tree of the format from plain values, trees (`Obj`, `Num`) kept; members `undefined` left out. */
  function treeOf(value) {
    if (value instanceof Obj || value instanceof Num) return value
    if (Array.isArray(value)) return value.map(treeOf)
    if (value !== null && typeof value === 'object') {
      return new Obj(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, treeOf(v)]))
    }
    return tree(value)
  }

  /** The members of a `Statistics` against its JSON form (`toJSON()`), values as given back. */
  function checkStatistics(statistics, json) {
    const orNot = (value) => (value === null ? undefined : value)
    const view = treeOf({
      cases: statistics.cases,
      decisions: statistics.decisions,
      rules: statistics.rules.map((rule) => ({
        name: rule.name,
        id: orNot(rule.id),
        row: orNot(rule.row),
        pointer: rule.pointer,
        selected: rule.selected,
        fired: rule.fired,
        not_fired: rule.notFired,
        unknown: rule.unknown,
        conditions: rule.conditions.map((c) => ({ pointer: c.pointer, op: c.op, true: c.trueCount, false: c.falseCount, unknown: c.unknownCount })),
      })),
      outputs: statistics.outputs?.map((output) => ({
        output: output.output,
        values: output.values.map((item) => ({ value: given(item.value), selected: item.selected })),
      })),
      coverage: statistics.coverage.map((measure) => ({
        measure: measure.measure,
        covered: measure.covered,
        total: measure.total,
        unreachable: measure.unreachable === 0 ? undefined : measure.unreachable,
        missed: measure.missed.map((item) => ({ rule: item.rule, output: item.output, value: 'value' in item ? given(item.value) : undefined, pointer: item.pointer })),
      })),
    })
    if (!same(view, json, { given: true })) return `the members give ${write(view)}, the JSON ${write(json)}`
    const truths = [null, 'true', 'false', 'unknown']
    for (const rule of statistics.rules) {
      if (!truths.includes(rule.constant) || rule.conditions.some((c) => !truths.includes(c.constant))) return `a constant of ${rule.name} is not a truth value or null`
    }
    if (statistics.outputs !== null && statistics.outputs.some((o) => o.values.some((v) => !v.pointer.includes('/decision_table/outputs/')))) return 'an output value has no pointer into the table'
    for (const measure of statistics.coverage) if (statistics.measure(measure.measure) !== measure) return `measure(${measure.measure}) is not its entry`
    if (statistics.measure('later_measure') !== null) return 'measure() finds a measure that is not given'
    if (!String(statistics).startsWith('Statistics of ')) return `the text is ${String(statistics)}`
    const parts = [statistics, statistics.rules, statistics.coverage, ...statistics.rules, ...statistics.coverage, ...statistics.rules.flatMap((r) => [r.conditions, ...r.conditions])]
    if (!parts.every((o) => Object.isFrozen(o))) return 'the statistics or one of their parts is not frozen'
    return ''
  }

  /** A `statistics` vector through the idiomatic API: `iterTest` with `statistics: true`. */
  function statisticsNative(vector) {
    const given = need(vector, 'given')
    const options = { ...testRunOptions(given), statistics: true }
    const { run, layer } = nativeRun(given, options)
    const results = [...run]
    const report = run.testRun()
    if (!(report.statistics instanceof R.Statistics)) return 'the test run holds no Statistics'
    const json = need(need(parse(JSON.stringify(report)), 'test_run'), 'statistics')
    const issues = [checkStatistics(report.statistics, json)]
    if (!same(parse(JSON.stringify(report.statistics)), json)) issues.push("toJSON() of the statistics is not the test run's member")
    if (results.length !== report.results.length) issues.push('the run and its test run disagree')
    const want = stringified(need(need(vector, 'expect'), 'statistics'))
    if (!same(json, want)) issues.push(`\n  got  ${write(json)}\n  want ${write(want)}`)
    issues.push(compareText('the text', String(report), layer.rules.test(layer.files, options)))
    if (!String(report).endsWith(String(report.statistics))) issues.push('the text of the run does not end with that of its statistics')
    return issues.filter(Boolean).join('; ')
  }

  // --- Test comparisons ------------------------------------------------------------

  /** A `test_comparison` vector's options: each side's limits, `maxExplained` and a counting `cancel`. */
  function comparisonOptions(given) {
    const names = { max_results: 'maxResults', max_steps: 'maxSteps' }
    const sideLimits = (side) => {
      const limits = {}
      for (const [k, v] of side.get('limits')?.entries ?? []) {
        if (names[k] === undefined) throw new VectorError(`unknown limit ${k}`)
        limits[names[k]] = Number(v.text)
      }
      return limits
    }
    const a = sideLimits(need(given, 'a'))
    const b = sideLimits(need(given, 'b'))
    const options = { limits: { ...a } }
    if (given.has('max_explained')) options.limits.maxExplained = Number(given.get('max_explained').text)
    if (JSON.stringify(a) !== JSON.stringify(b)) options.otherLimits = b
    const after = given.get('cancel_after')
    if (after !== undefined) {
      let asked = 0
      options.cancel = () => {
        asked += 1
        return asked > Number(after.text)
      }
    }
    return options
  }

  /**
   * One side of a `test_comparison` vector: its rules and its case files,
   * built in code (`built`: `buildRuleSet`, `Cases`, `Case`, `Expectation`)
   * or read by the core (`loads`, `CaseFile.read`); a bundle is read, with a
   * reader of its files.
   */
  function comparisonSide(side, built) {
    const document = need(side, 'document')
    const files = runFiles(side)
    if (document.has('bundle')) {
      const texts = new Map(files)
      return { rules: R.loads(write(document)), files: (ref) => texts.get(ref.path) }
    }
    const rules = built && document.has('ruleset') ? buildRuleSet(document.get('ruleset')) : R.loads(write(document))
    let cases
    if (side.has('cases')) cases = [built ? casesOfDocument(side.get('cases')) : R.loads(write(side.get('cases')))]
    else cases = files.map(([path, text]) => R.CaseFile.read(text, { path }))
    return { rules, files: cases }
  }

  /** A comparison's content with each side's error reduced to its compared fields. */
  function comparedComparison(json) {
    const reduce = (error) => (error instanceof Obj ? new Obj(error.entries.filter(([k]) => RUN_ERROR.includes(k))) : error)
    return swap(json, 'items', (items) =>
      items.map((item) => {
        let fixed = item
        for (const side of ['a', 'b']) {
          if (fixed.has(side) && fixed.get(side).has('error')) fixed = swap(fixed, side, (outcome) => swap(outcome, 'error', reduce))
        }
        return fixed
      }),
    )
  }

  /** A `test_comparison` vector's expected comparison, each side with this engine's version. */
  function expectedComparison(want) {
    let fixed = want
    for (const side of ['a', 'b']) fixed = swap(fixed, side, (s) => swap(s, 'engine', (engine) => swap(engine, 'version', () => R.version)))
    return stringified(fixed)
  }

  /** What a side gave an item, by its members, as the JSON writes it (the error by its code). */
  function outcomeView(outcome) {
    const { decision } = outcome
    return treeOf({
      status: outcome.status,
      selected: decision === null ? undefined : [...decision.selected],
      output: decision === null || decision.output === undefined ? undefined : decision.output === null ? null : given(decision.output),
      outputs: decision === null ? undefined : decision.outputs.map(given),
      unknown: decision === null ? undefined : [...decision.unknown],
      error: outcome.error === null ? undefined : outcome.error.code,
      explanation_text: outcome.explanationText === null ? undefined : outcome.explanationText,
    })
  }

  /** A `TestComparison`'s members against its JSON form (`toJSON()`). */
  function checkTestComparison(comparison, json) {
    const present = (entries) => Object.fromEntries(entries.filter(([, v]) => v !== null && v !== undefined))
    const side = (s) =>
      present([
        ['source', s.source],
        ['hit_policy', s.hitPolicy],
        ['aggregate', s.aggregate],
        ['logic', s.logic],
        ['strict', s.strict ? true : null],
        ['ruleset_digest', s.rulesetDigest],
        ['bundle', s.bundle === null ? null : { ...s.bundle }],
        ['files', s.files.map((f) => present([['path', f.path], ['digest', f.digest]]))],
        ['limits', present([['max_results', s.limits.maxResults], ['max_steps', s.limits.maxSteps]])],
        ['summary', present([...Object.entries(s.summary).filter(([k]) => k !== 'interrupted'), ['interrupted', s.summary.interrupted === null ? null : { ...s.summary.interrupted }]])],
        ['outcomes', { decisions: s.outcomes.decisions, nothing_selected: s.outcomes.nothingSelected, with_unknown: s.outcomes.withUnknown, error: s.outcomes.error }],
      ])
    const { summary } = comparison
    const view = tree(
      present([
        ['relation', comparison.relation],
        ['bundles', comparison.bundles === null ? null : { ...comparison.bundles, differences: [...comparison.bundles.differences] }],
        ['a', side(comparison.a)],
        ['b', side(comparison.b)],
        ['limits', { max_explained: comparison.maxExplained }],
        [
          'summary',
          {
            total: summary.total,
            unchanged: summary.unchanged,
            changed: summary.changed,
            expected: summary.expected,
            unexpected: summary.unexpected,
            added: summary.added,
            removed: summary.removed,
            not_compared: summary.notCompared,
            partial: summary.partial,
            by_change: { ...summary.byChange },
          },
        ],
      ]),
    )
    const header = new Obj(
      json.entries
        .filter(([k]) => k !== 'items')
        .map(([k, v]) => [k, k === 'a' || k === 'b' ? new Obj(v.entries.filter(([key]) => key !== 'engine' && key !== 'statistics')) : v]),
    )
    if (!same(view, header)) return `the members give ${write(view)}, the JSON ${write(header)}`
    for (const s of [comparison.a, comparison.b]) {
      if (s.engine.name !== 'cleanrules' || s.engine.version !== R.version || !s.engine.isCurrent) return `a side's engine is ${write(tree(s.engine))}`
    }
    const listed = json.get('items')
    if (listed.length !== comparison.items.length) return `${comparison.items.length} items, the JSON lists ${listed.length}`
    for (const [i, item] of comparison.items.entries()) {
      const written = listed[i]
      const entries = [['path', item.path], ['id', item.id], ['change', item.kind]]
      if (item.expected !== null) entries.push(['expected', item.expected], ['differences', [...item.differences]])
      if (item.unstated.length > 0) entries.push(['unstated', [...item.unstated]])
      const head = new Obj(entries.filter(([, v]) => v !== null).map(([k, v]) => [k, tree(v)]))
      const writtenHead = new Obj(written.entries.filter(([k]) => k !== 'a' && k !== 'b'))
      if (!same(head, writtenHead)) return `item ${i}: the members give ${write(head)}, the JSON ${write(writtenHead)}`
      for (const key of ['a', 'b']) {
        const outcome = item[key]
        if ((outcome === null) !== !written.has(key)) return `item ${i}: side ${key} is ${outcome === null ? 'missing' : 'given'}`
        if (outcome === null) continue
        const form = written.get(key)
        const writtenView = form.has('error') ? swap(form, 'error', (error) => error.get('code')) : form
        if (!same(outcomeView(outcome), writtenView, { given: true })) return `item ${i}, side ${key}: the members give ${write(outcomeView(outcome))}, the JSON ${write(writtenView)}`
      }
      if (item.isChange !== written.has('expected')) return `item ${i}: isChange is ${item.isChange}`
      if (!same(parse(JSON.stringify(item)), written)) return `item ${i}: its toJSON() is not the comparison's`
    }
    if (comparison.isComplete !== (!summary.partial && summary.notCompared === 0)) return `isComplete is ${comparison.isComplete}`
    if (comparison.hasUnexpectedChanges !== summary.unexpected > 0) return `hasUnexpectedChanges is ${comparison.hasUnexpectedChanges}`
    if (comparison.isPartial !== summary.partial) return `isPartial is ${comparison.isPartial}`
    // The core's counts, not written in the JSON form.
    if (summary.compared !== summary.unchanged + summary.changed) return `compared is ${summary.compared}`
    if (summary.differs !== summary.changed + summary.added + summary.removed) return `differs is ${summary.differs}`
    for (const s of [comparison.a, comparison.b]) if (s.isPartial !== s.summary.partial) return `a side's isPartial is ${s.isPartial}`
    if (!String(comparison).startsWith('Comparison of two test runs: ')) return `the text is ${String(comparison)}`
    const parts = [comparison, comparison.items, comparison.a, comparison.b, comparison.summary, comparison.summary.byChange, ...comparison.items, ...comparison.items.flatMap((i) => [i.a, i.b].filter((o) => o !== null))]
    if (!parts.every((o) => Object.isFrozen(o))) return 'a comparison or one of its parts is not frozen'
    return ''
  }

  /**
   * A `test_comparison` vector: through `diff` of what the core reads
   * (`json`: `loads` and `CaseFile.read`), or of rules and case files built
   * in code (`native`), its members checked against its JSON form.
   */
  function testComparison(vector, route) {
    const given = need(vector, 'given')
    const built = route === 'native'
    const a = comparisonSide(need(given, 'a'), built)
    const b = comparisonSide(need(given, 'b'), built)
    const options = comparisonOptions(given)
    const other = a.rules instanceof R.Bundle ? { otherRead: b.files } : { otherFiles: b.files }
    const issues = []
    const outcome = attempt(R, () => {
      if (!built) return comparedComparison(need(parse(JSON.stringify(a.rules.diff(b.rules, a.files, { ...options, ...other }))), 'test_comparison'))
      const comparison = a.rules.diff(b.rules, a.files, { ...options, ...other })
      if (!(comparison instanceof R.TestComparison)) throw new VectorError('diff() gives no TestComparison')
      const json = need(parse(JSON.stringify(comparison)), 'test_comparison')
      issues.push(checkTestComparison(comparison, json))
      return comparedComparison(json)
    })
    issues.push(compare(outcome, need(vector, 'expect'), 'test_comparison', { view: expectedComparison }))
    return issues.filter(Boolean).join('; ')
  }

  /** The text a `read` vector reads, and its format. */
  function sourceOf(given) {
    if (given.has('text')) return [given.get('text'), 'json']
    if (given.has('document')) return [write(given.get('document')), 'json']
    if (given.has('yaml')) return [given.get('yaml'), 'yaml']
    if (given.has('rules_text')) return [given.get('rules_text'), 'text']
    if (given.has('table_csv')) return [given.get('table_csv'), 'csv']
    // Bytes that may not be UTF-8, read in their syntax.
    if (given.has('bytes')) return [Uint8Array.from(given.get('bytes'), (b) => Number(b.text)), given.get('syntax')]
    if (given.has('table_grid')) return [null, null]
    throw new VectorError('nothing to read')
  }

  // --- The JSON route: the native layer ------------------------------------------

  /** A decision of the native layer read with its readers, against the expected decision (C++'s `check_readers`). */
  function checkNativeReaders(d, expected) {
    const results = need(expected, 'results')
    if (d.length !== results.length) return `length ${d.length}, expected ${results.length}`
    const outputs = []
    for (const [i, result] of results.entries()) {
      const at = `rule ${i}: `
      if (d.ruleName(i) !== need(result, 'rule')) return `${at}ruleName() ${d.ruleName(i)}`
      if (d.firedAt(i) !== need(result, 'fired')) return `${at}firedAt() differs`
      const truth = need(need(result, 'when'), 'truth')
      const want = truth === null ? 'unknown' : String(truth)
      if (d.truth(i) !== want) return `${at}truth() ${d.truth(i)}, expected ${want}`
      const then = result.get('then')
      const output = then === undefined ? null : new Obj(then.entries.map(([k, t]) => [k, need(t, 'value')]))
      outputs.push(output)
      const got = d.ruleOutputJson(i)
      if (output === null ? got !== null : got === null || !same(parse(got), output)) {
        return `${at}ruleOutputJson() ${got}, expected ${output === null ? 'null' : write(output)}`
      }
    }
    const positions = d.selected()
    const names = positions.map((p) => need(results[p], 'rule'))
    if (!same(names, need(expected, 'selected'))) return `selected() ${JSON.stringify(names)}`
    const wantOutputs = positions.map((p) => outputs[p] ?? new Obj([]))
    if (!same(parse(d.outputsJson()), wantOutputs)) return `outputsJson() ${d.outputsJson()}, expected ${write(wantOutputs)}`
    const policy = need(expected, 'hit_policy')
    let want
    if (expected.has('aggregated')) want = expected.get('aggregated')
    else if (['first', 'priority', 'unique', 'any'].includes(policy)) want = wantOutputs[0] ?? null
    else {
      const outcome = attempt(R, () => d.outputJson())
      if (outcome.error?.code !== 'hit_policy_error') return `outputJson() under ${policy}: expected a hit_policy_error`
      return ''
    }
    const got = d.outputJson()
    if (want === null ? got !== null : got === null || !same(parse(got), want)) {
      return `outputJson() ${got}, expected ${want === null ? 'null' : write(want)}`
    }
    return ''
  }

  function readJson(vectorGiven, vectorExpect) {
    if (vectorGiven.has('table_grid')) return { skip: 'grid' }
    const [given, expect] = currentEngine(vectorGiven, vectorExpect)
    const [source, format] = sourceOf(given)
    const limits = limitsOf(given)
    const read = { read: true }
    if (given.has('ruleset')) {
      const rules = N.RuleSet.read(rulesetDocument(given))
      return compare(
        attempt(R, () => parse(rules.readDecision(source, { format, limits }).write())),
        expect,
        'document',
        read,
      )
    }
    const outcome = attempt(R, () => N.Document.read(source, { format, limits }))
    if (outcome.error !== undefined) return compare(outcome, expect, 'document', read)
    const document = outcome.result
    if (expect.has('error')) {
      // Read, but not writable in the form the vector names.
      const target = given.get('write')
      if (target === undefined) return `read a document, expected the error ${write(expect.get('error'))}`
      return compare(attempt(R, () => document.write(target)), expect, 'document', read)
    }
    const issues = []
    if (expect.has('document')) issues.push(compare(attempt(R, () => parse(document.write())), expect, 'document', read))
    if (document.kind === 'bundle') {
      // Written in YAML, the same bundle reads back.
      const yaml = attempt(R, () => N.Document.read(document.write('yaml'), { format: 'yaml' }).write())
      issues.push(yaml.error === undefined ? compareText('read back from YAML', yaml.result, document.write()) : `YAML: ${yaml.error.message}`)
    }
    if (expect.has('printed')) issues.push(compareText('printed', document.write('text'), expect.get('printed')))
    if (expect.has('csv')) issues.push(compareText('wrote the CSV', document.write('csv'), expect.get('csv')))
    if (expect.has('compiled')) {
      issues.push(
        compare(attempt(R, () => content(N.RuleSet.fromDocument(document).write(), 'ruleset')), expect, 'compiled', read),
      )
    }
    return issues.filter(Boolean).join('; ')
  }

  /**
   * A `canonical` vector through the native layer: the document's canonical
   * bytes and digest, the same bytes when they are read back, and the digest
   * of the rule set the document gives (`RuleSet.fromDocument`), which a
   * condition does not give.
   */
  function canonicalJson(given, expect) {
    const [source] = sourceOf(given)
    const document = N.Document.read(source)
    const canonical = need(expect, 'canonical')
    const issues = [
      compareText('canonicalBytes()', utf8(document.canonicalBytes()), canonical),
      compareText('digest()', document.digest(), need(expect, 'digest')),
    ]
    const again = N.Document.read(document.canonicalBytes())
    issues.push(compareText('read back, canonicalBytes()', utf8(again.canonicalBytes()), canonical))
    const ruleset = attempt(R, () => N.RuleSet.fromDocument(document))
    if (expect.has('ruleset_digest')) {
      if (ruleset.error !== undefined) return `RuleSet.fromDocument: ${ruleset.error.code}: ${ruleset.error.message}`
      issues.push(compareText('the rule set digest', ruleset.result.digest(), expect.get('ruleset_digest')))
      const read = N.Document.read(ruleset.result.canonicalBytes())
      issues.push(compareText("the rule set's document digest", read.digest(), expect.get('ruleset_digest')))
    } else if (ruleset.error?.code !== 'format_error') {
      issues.push(`a ${document.kind} document gives no rule set: expected a format_error from RuleSet.fromDocument`)
    }
    return issues.filter(Boolean).join('; ')
  }

  function runJson(vector) {
    const given = need(vector, 'given')
    const expect = need(vector, 'expect')
    const kind = need(given, 'kind')
    switch (kind) {
      case 'draw':
        return { skip: 'diagram' }
      case 'read':
        return readJson(given, expect)
      case 'canonical':
        return canonicalJson(given, expect)
      case 'bundle':
        return makeJson(given, expect)
      case 'bundle_compare':
        return compareJson(given, expect)
      case 'audit':
        return auditJson(given, expect)
      case 'condition':
      case 'value': {
        const node = N.Node.read(write(need(given, kind)))
        const strict = given.get('strict') === true
        const input = write(need(given, 'input'))
        return compare(
          attempt(R, () =>
            parse(
              kind === 'value'
                ? node.evaluateValueTreeJson(input, { strict })
                : node.evaluateTreeJson(input, { logic: given.get('logic'), strict }),
            ),
          ),
          expect,
          'result',
        )
      }
      case 'evaluate':
      case 'explain': {
        if (given.has('limits')) return { skip: 'native' }
        const rules = N.RuleSet.read(rulesetDocument(given))
        if (given.has('inputs')) {
          let batch
          const issue = compare(
            attempt(R, () => {
              batch = rules.evaluateManyJson(write(given.get('inputs')))
              return batch.map((d) => content(d.write(), 'decision'))
            }),
            expect,
            'decisions',
          )
          if (issue !== '' || batch === undefined) return issue
          for (const [i, wanted] of need(expect, 'decisions').entries()) {
            const found = checkNativeReaders(batch[i], wanted)
            if (found !== '') return `decision ${i}: ${found}`
          }
          return ''
        }
        let decision
        const issue = compare(
          attempt(R, () => {
            decision = rules.evaluateJson(write(need(given, 'input')))
            return content(decision.write(), 'decision')
          }),
          expect,
          'decision',
        )
        if (issue !== '' || decision === undefined) return issue
        const readers = checkNativeReaders(decision, need(expect, 'decision'))
        if (readers !== '' || kind === 'evaluate') return readers
        const explained = compare(attempt(R, () => content(decision.explain('json'), 'explanation')), expect, 'explanation')
        if (explained !== '' || !expect.has('text')) return explained
        return compareText('explained', decision.explain(), expect.get('text'))
      }
      case 'summary': {
        const rules = N.RuleSet.read(rulesetDocument(given))
        const issue = compare(attempt(R, () => content(rules.summary('json'), 'summary')), expect, 'summary')
        if (issue !== '' || !expect.has('text')) return issue
        return compareText('summarised', rules.summary('text'), expect.get('text'))
      }
      default:
        throw new VectorError(`unknown kind ${kind}`)
    }
  }

  // --- Native values ------------------------------------------------------------

  /** An aware datetime made by the engine from its text: a `ZonedDateTime`, which reads back as the same value. */
  function engineDatetime(text) {
    const condition = `{"version":1,"condition":{"op":"eq","left":{"op":"field","path":["x"]},"right":{"op":"const","value":{"$datetime":${JSON.stringify(text)}}}}}`
    const value = R.loads(condition).children()[1].value
    if (!(value instanceof R.ZonedDateTime)) throw new VectorError(`the engine gave back ${value} for ${text}`)
    return value
  }

  /**
   * A `$datetime` as native data: `datetime(...)` when naive; when aware, a
   * `Date` in `Z` to the millisecond, else `Temporal.Instant`,
   * `Temporal.ZonedDateTime` in its zone or at its offset, and where neither
   * represents it exactly (no Temporal, an offset with seconds, a zone the
   * runtime does not know or places elsewhere), the `ZonedDateTime` the
   * engine gives back for it, counted as a fallback.
   */
  function datetimeOf(text) {
    const p = datetimeParts(text)
    if (p.offset === null) return R.datetime(p.year, p.month, p.day, p.hour, p.minute, p.second, p.microsecond)
    const utc = p.zone === null && p.offset === 0
    if (utc && p.microsecond % 1000 === 0) {
      const date = new Date(0)
      date.setUTCFullYear(p.year, p.month - 1, p.day)
      date.setUTCHours(p.hour, p.minute, p.second, p.microsecond / 1000)
      return date
    }
    if (Temporal === undefined) {
      fallback(
        p.zone === null
          ? 'an aware datetime with microseconds or an offset, without Temporal (a Date holds milliseconds, in Z)'
          : 'a datetime in a named zone, without Temporal',
      )
      return engineDatetime(text)
    }
    if (utc) return Temporal.Instant.from(text)
    if (p.zone === null && p.offset % 60 !== 0) {
      fallback('an offset with seconds, which Temporal zones cannot hold')
      return engineDatetime(text)
    }
    try {
      return Temporal.ZonedDateTime.from(p.zone === null ? `${text}[${p.mark}]` : text)
    } catch {
      fallback("a zone the runtime's Temporal does not know or places elsewhere")
      return engineDatetime(text)
    }
  }

  /**
   * A map: a plain object, or a `Map` where a plain object would lose a key
   * or list integer-like keys first (which changes nothing, since a map has
   * no order, but keeps `Map`s in the native route).
   */
  function mapOf(o) {
    const entries = o.entries.map(([k, v]) => [k, nativeOf(v)])
    if (entries.some(([k]) => /^(?:0|[1-9]\d*)$/.test(k) || k === '__proto__' || k === 'constructor')) return new Map(entries)
    return Object.fromEntries(entries)
  }

  /** A value of the JSON format (`spec/json-format.md`, *Values*) as native JavaScript data (`spec/data-model.md`). */
  function nativeOf(v) {
    return noteForm(convert(v))
  }

  function convert(v) {
    if (v instanceof Num) {
      if (v.isInteger) return intOf(v.text)
      const x = Number(v.text)
      // A float holding an integer would read as an int.
      return Number.isInteger(x) ? R.float(x) : x
    }
    if (Array.isArray(v)) return v.map(nativeOf)
    if (!(v instanceof Obj)) return v
    if (!v.entries.some(([k]) => k.startsWith('$'))) return mapOf(v)
    if (v.entries.length !== 1) throw new VectorError(`a typed value with other members: ${write(v)}`)
    const [[tag, inner]] = v.entries
    const text = inner instanceof Num ? inner.text : inner
    switch (tag) {
      case '$int':
        return intOf(text)
      case '$float':
        return R.float(text === 'inf' ? Infinity : text === '-inf' ? -Infinity : Number(text))
      case '$decimal':
        return R.decimal(text)
      case '$date': {
        const [year, month, day] = text.split('-').map(Number)
        return R.date(year, month, day)
      }
      case '$datetime':
        return datetimeOf(text)
      case '$map':
        return mapOf(inner)
      default:
        throw new VectorError(`no native form for ${write(v)}`)
    }
  }

  // --- Values given back ----------------------------------------------------------

  /**
   * A value given back to JavaScript (`spec/data-model.md`, *Values given
   * back*) as a value of the JSON format, by the table read backwards; every
   * class is checked, and an aware datetime's fields against its instant.
   */
  function given(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        if (Number.isNaN(value)) throw new VectorError('NaN given back')
        return new Obj([['$float', value > 0 ? 'inf' : '-inf']])
      }
      if (Number.isInteger(value) && !Object.is(value, -0)) return new Num(BigInt(value).toString(), true)
      return new Num(floatText(value))
    }
    if (typeof value === 'bigint') {
      if (value >= -MAX_SAFE && value <= MAX_SAFE) throw new VectorError(`the safe int ${value} given back as a bigint`)
      // The canonical form of an int beyond 2⁵³ (`spec/json-format.md`, *Values*).
      return new Obj([['$int', value.toString()]])
    }
    if (value instanceof R.Decimal) return new Obj([['$decimal', value.text]])
    if (value instanceof R.LocalDate) return new Obj([['$date', `${pad(value.year, 4)}-${pad(value.month, 2)}-${pad(value.day, 2)}`]])
    if (value instanceof R.NaiveDateTime) return new Obj([['$datetime', datetimeText(value, null, null)]])
    if (value instanceof R.ZonedDateTime) {
      const text = datetimeText(value, value.offsetSeconds, value.timeZone)
      const instant = epochMicros({ ...value, offset: value.offsetSeconds })
      if (instant !== value.epochMicroseconds) {
        throw new VectorError(`the ZonedDateTime ${text} has the instant ${value.epochMicroseconds}, not ${instant}`)
      }
      if (String(value) !== text) throw new VectorError(`the ZonedDateTime ${text} writes itself ${value}`)
      return new Obj([['$datetime', text]])
    }
    if (Array.isArray(value)) return value.map(given)
    const proto = Object.getPrototypeOf(value)
    if (proto === Object.prototype || proto === null) {
      const object = new Obj(Object.keys(value).map((k) => [k, given(value[k])]))
      return object.entries.some(([k]) => k.startsWith('$')) ? new Obj([['$map', object]]) : object
    }
    return new Obj([['$opaque', value?.constructor?.name ?? typeof value]])
  }

  const truthOf = (truth) => ({ true: true, false: false, unknown: null })[truth]
  const pathOf = (path) => path.map((segment) => (typeof segment === 'number' ? new Num(String(segment)) : segment))

  function reasonOf(reason) {
    const entries = [['code', reason.code]]
    if (reason.paths.length > 0) entries.push(['paths', reason.paths.map(pathOf)])
    if (reason.types.length > 0) entries.push(['types', [...reason.types]])
    return new Obj(entries)
  }

  /** A `ResultTree` in the JSON format (`spec/json-format.md`, *Result trees*). */
  function resultTree(t) {
    const entries = [['op', t.node.tag]]
    if (t.node.tag === 'field') entries.push(['path', pathOf(t.node.path)])
    if (t.truth !== null) entries.push(['truth', truthOf(t.truth)])
    else entries.push(['value', given(t.value)])
    if (t.reason !== null) entries.push(['reason', reasonOf(t.reason)])
    if (t.children.length > 0) entries.push(['children', t.children.map(resultTree)])
    return new Obj(entries)
  }

  /** The condition of a node, as the core writes it (`dumps`). */
  const conditionOf = (node) => content(R.dumps(node), 'condition')

  function gapOf(gap) {
    if (gap !== null && typeof gap === 'object' && !(gap instanceof R.Decimal)) {
      const [[key, n]] = Object.entries(gap)
      return new Obj([[key, given(n)]])
    }
    return given(gap)
  }

  function requirementOf(item) {
    if (item instanceof R.CauseGroup) return new Obj([[item.kind, item.items.map(requirementOf)]])
    const holds = item.truth === 'true' ? !item.negated : item.truth === 'false' ? item.negated : false
    if (item.holds !== holds) throw new VectorError(`a cause with ${item.truth}, negated ${item.negated} says holds ${item.holds}`)
    const entries = [
      ['condition', conditionOf(item.node)],
      ['truth', truthOf(item.truth)],
      ['negated', item.negated],
      ['values', item.values.map(([path, value]) => new Obj([['path', pathOf(path)], ['value', given(value)]]))],
    ]
    if (item.reason !== null) entries.push(['reason', reasonOf(item.reason)])
    const c = item.counterfactual
    if (c !== null) {
      const parts = [['path', pathOf(c.path)], ['op', c.op], ['target', given(c.target)]]
      if (c.gap !== null) parts.push(['gap', gapOf(c.gap)])
      entries.push(['counterfactual', new Obj(parts)])
    }
    return new Obj(entries)
  }

  /** An `Explanation` in the JSON format, without the causes' `at` (the idiomatic API has no decision document to point into). */
  function explanationOf(decision, explanation) {
    const rules = explanation.rules.map((rule) => {
      const entries = [['rule', rule.rule], ['status', rule.status]]
      if (rule.note !== null) {
        const note = [['kind', rule.note.kind], ['winner', rule.note.winner]]
        if (rule.note.priority !== null) note.push(['priority', given(rule.note.priority)], ['winner_priority', given(rule.note.winnerPriority)])
        entries.push(['note', new Obj(note)])
      }
      if (rule.achievable !== null) entries.push(['achievable', rule.achievable])
      entries.push(['requirement', requirementOf(rule.requirement)])
      if (rule.causes.length === 0) throw new VectorError(`the rule ${rule.rule} has no causes`)
      return new Obj(entries)
    })
    return new Obj([
      ['hit_policy', decision.hitPolicy],
      ['logic', decision.ruleset.logic],
      ['selected', [...explanation.selected]],
      ['rules', rules],
    ])
  }

  /** The expected explanation without the causes' `at`. */
  function withoutAt(o) {
    if (Array.isArray(o)) return o.map(withoutAt)
    if (!(o instanceof Obj)) return o
    if (o.has('condition') && o.has('at')) return o.without('at')
    return new Obj(o.entries.map(([k, v]) => [k, k === 'values' || k === 'counterfactual' ? v : withoutAt(v)]))
  }

  /** A `Summary` in the JSON format (`spec/json-format.md`, *Summaries*). */
  function summaryOf(s) {
    const entries = [['hit_policy', s.hitPolicy]]
    if (s.aggregate !== null) entries.push(['aggregate', s.aggregate])
    entries.push(['logic', s.logic])
    if (s.strict) entries.push(['strict', true])
    entries.push([
      'rules',
      s.rules.map((r) => {
        const rule = [['name', r.name], ['priority', given(r.priority)], ['outputs', [...r.outputs]]]
        if (r.action) rule.push(['action', true])
        if (r.actionName !== null) rule.push(['do', r.actionName])
        return new Obj(rule)
      }),
    ])
    entries.push([
      'fields',
      s.fields.map(
        (f) =>
          new Obj([
            ['path', pathOf(f.path)],
            ['conditions', [...f.conditions]],
            ['payloads', f.payloads.map(([rule, key]) => new Obj([['rule', rule], ['key', key]]))],
          ]),
      ),
    ])
    entries.push(['outputs', [...s.outputs]])
    // A plain object of tags: in the spec's order, sorted by code point.
    const tags = Object.keys(s.tags).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    entries.push(['tags', tags.map((tag) => new Obj([['tag', tag], ['rules', [...s.tags[tag]]]]))])
    return new Obj(entries)
  }

  /** Whether a value given back matches the expected value of the format. */
  const sameGiven = (value, expected, recorded = false) => same(given(value), expected, { given: true, recorded })

  /** A `Decision` of the idiomatic API against the expected decision: its results, selection and outputs. */
  /**
   * Where a plain object given back lists its keys out of the order the core
   * gives them in (`spec/data-model.md`, *Lists and maps*): integer-like keys
   * first, ascending, as JavaScript lists them, then the others by code point.
   * Empty when every plain object in `value` is in that order.
   */
  function outOfOrder(value, where) {
    if (Array.isArray(value)) {
      for (const [i, item] of value.entries()) {
        const found = outOfOrder(item, `${where}[${i}]`)
        if (found !== '') return found
      }
      return ''
    }
    if (value === null || typeof value !== 'object') return ''
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return ''
    const keys = Object.keys(value)
    const index = (k) => /^(?:0|[1-9]\d*)$/.test(k) && Number(k) < 2 ** 32 - 1
    const wanted = [
      ...keys.filter(index).sort((a, b) => Number(a) - Number(b)),
      ...keys.filter((k) => !index(k)).sort(byCodePoint),
    ]
    if (keys.some((k, i) => k !== wanted[i])) return `${where}: keys ${JSON.stringify(keys)}, expected ${JSON.stringify(wanted)}`
    for (const key of keys) {
      const found = outOfOrder(value[key], `${where}.${key}`)
      if (found !== '') return found
    }
    return ''
  }

  /** The maps a decision and its rules give back, in the core's order. */
  function givenByKey(d) {
    const found = [
      outOfOrder([...d.outputs], 'outputs'),
      outOfOrder(d.aggregated, 'aggregated'),
      ...d.ruleset.rules.flatMap((r) => [outOfOrder(r.then, `${r.name}.then`), outOfOrder(r.metadata, `${r.name}.metadata`)]),
    ]
    return found.find((f) => f !== '') ?? ''
  }

  function checkDecision(ruleset, d, expected, recorded = false) {
    const ordered = givenByKey(d)
    if (ordered !== '') return ordered
    const results = need(expected, 'results')
    if (d.ruleset !== ruleset) return 'decision.ruleset is another rule set'
    if (d.hitPolicy !== need(expected, 'hit_policy')) return `hitPolicy ${d.hitPolicy}`
    if (d.results.length !== results.length) return `${d.results.length} results, expected ${results.length}`
    const outputs = []
    for (const [i, result] of results.entries()) {
      const got = d.results[i]
      const at = `results[${i}]: `
      if (got.rule !== ruleset.rules[i] || got.rule.name !== need(result, 'rule')) return `${at}rule ${got.rule.name}`
      if (got.fired !== need(result, 'fired')) return `${at}fired ${got.fired}`
      const truth = need(need(result, 'when'), 'truth')
      if (truthOf(got.truth) !== truth) return `${at}truth ${got.truth}, expected ${truth}`
      const then = result.get('then')
      const output = then === undefined ? null : new Obj(then.entries.map(([k, t]) => [k, need(t, 'value')]))
      outputs.push(output)
      if (output === null ? got.output !== null : got.output === null || !sameGiven(got.output, output, recorded)) {
        return `${at}output ${got.output === null ? 'null' : write(given(got.output))}, expected ${output === null ? 'null' : write(output)}`
      }
    }
    const selected = need(expected, 'selected')
    const names = d.selected.map((r) => r.rule.name)
    if (!same(names, selected)) return `selected ${JSON.stringify(names)}`
    if (d.selected.some((r) => !d.results.includes(r))) return 'selected holds results that are not in results'
    const fired = results.filter((r) => need(r, 'fired')).map((r) => need(r, 'rule'))
    if (!same([...d.fired], fired)) return `fired ${JSON.stringify(d.fired)}`
    const positions = d.selected.map((r) => d.results.indexOf(r))
    const wantOutputs = positions.map((p) => outputs[p] ?? new Obj([]))
    if (d.outputs.length !== wantOutputs.length || !d.outputs.every((o, k) => sameGiven(o, wantOutputs[k], recorded))) {
      return `outputs ${write(d.outputs.map(given))}, expected ${write(wantOutputs)}`
    }
    const policy = need(expected, 'hit_policy')
    let want
    if (expected.has('aggregated')) want = expected.get('aggregated')
    else if (['first', 'priority', 'unique', 'any'].includes(policy)) want = wantOutputs[0] ?? null
    else {
      const outcome = attempt(R, () => d.output)
      if (!(outcome.error instanceof R.HitPolicyError)) return `output under ${policy}: expected a HitPolicyError`
      return d.aggregated === null ? '' : 'aggregated is not null without an aggregate'
    }
    const output = d.output
    if (want === null ? output !== null : output === null || !sameGiven(output, want, recorded)) {
      return `output ${output === null ? 'null' : write(given(output))}, expected ${want === null ? 'null' : write(want)}`
    }
    const aggregated = expected.has('aggregated') ? output : null
    if (d.aggregated !== aggregated) return 'aggregated differs from output'
    return ''
  }

  // --- Building in code -----------------------------------------------------------

  const ARITHMETIC = ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'add', 'sub', 'mul', 'div']
  const STRING_TESTS = { starts_with: 'startsWith', ends_with: 'endsWith', contains: 'contains' }

  /** A condition or value node of the format, built with the idiomatic API. */
  function build(node) {
    const op = need(node, 'op')
    if (op === 'field') return R.field(...need(node, 'path').map((s) => (s instanceof Num ? Number(s.text) : s)))
    if (op === 'const') return R.constant(nativeOf(need(node, 'value')))
    if (ARITHMETIC.includes(op)) return build(need(node, 'left'))[op](build(need(node, 'right')))
    if (op === 'and' || op === 'or') return R[op](...need(node, 'operands').map(build))
    const operand = build(need(node, 'operand'))
    switch (op) {
      case 'not':
        return R.not(operand)
      case 'in':
        return operand.isIn(need(node, 'values').map(nativeOf))
      case 'between': {
        const closed = node.get('closed')
        return operand.between(build(need(node, 'low')), build(need(node, 'high')), closed === undefined ? undefined : { closed })
      }
      case 'is_null':
        return operand.isNull()
      case 'matches':
        return operand.matches(need(node, 'pattern'))
      case 'abs':
        return operand.abs()
      case 'neg':
        return operand.neg()
      case 'round': {
        const mode = node.get('mode')
        const scale = Number(nativeOf(need(node, 'scale')))
        return mode === undefined ? operand.round(scale) : operand.round(scale, { mode })
      }
      default:
        if (STRING_TESTS[op] !== undefined) return operand[STRING_TESTS[op]](need(node, 'text'))
        throw new VectorError(`unknown op ${op}`)
    }
  }

  /** A rule of the format, built with `Rule`. */
  function buildRule(rule) {
    const then = rule.get('then')
    const options = {}
    if (rule.has('id')) options.id = rule.get('id')
    if (rule.has('priority')) options.priority = nativeOf(rule.get('priority'))
    if (rule.has('tags')) options.tags = rule.get('tags')
    if (rule.has('description')) options.description = rule.get('description')
    if (rule.has('metadata')) options.metadata = nativeOf(rule.get('metadata'))
    if (rule.has('do')) options.do = rule.get('do')
    return new R.Rule(
      need(rule, 'name'),
      build(need(rule, 'when')),
      then === undefined ? undefined : new Map(then.entries.map(([k, n]) => [k, build(n)])),
      options,
    )
  }

  /** A rule set of the format, built with `Rule` and `RuleSet`. */
  function buildRuleSet(content) {
    const rules = need(content, 'rules').map(buildRule)
    const options = {}
    for (const [key, name] of [
      ['hit_policy', 'hitPolicy'],
      ['aggregate', 'aggregate'],
      ['logic', 'logic'],
      ['strict', 'strict'],
    ]) {
      if (content.has(key)) options[name] = content.get(key)
    }
    return new R.RuleSet(rules, options)
  }

  /** The rule set built in code must be the one the core reads from the vector: same document. */
  function checkBuilt(ruleset, given) {
    const built = content(R.dumps(ruleset), 'ruleset')
    const read = content(N.RuleSet.read(rulesetDocument(given)).write(), 'ruleset')
    if (!same(built, read)) return `the rule set built in code writes\n  ${write(built)}\nthe core reads\n  ${write(read)}`
    return checkReload(ruleset)
  }

  function checkBuiltNode(node, json) {
    if (node.kind === 'value') return ''
    const built = conditionOf(node)
    const read = content(N.Document.read(`{"version":1,"condition":${write(json)}}`).write(), 'condition')
    if (!same(built, read)) return `the condition built in code writes\n  ${write(built)}\nthe core reads\n  ${write(read)}`
    return checkReload(node)
  }

  /**
   * `toJSON()` for `JSON.stringify`: what it writes of `object` is the
   * expected tree, each float that holds an integer typed (`stringified`).
   * `key` picks the content of a document.
   */
  function checkStringify(what, object, expected, key) {
    let got = parse(JSON.stringify(object))
    if (key !== undefined) got = need(got, key)
    const want = stringified(expected)
    return same(got, want) ? '' : `JSON.stringify of the ${what}\n  got  ${write(got)}\n  want ${write(want)}`
  }

  /**
   * `loads(JSON.stringify(value))` is `value`, but for what plain objects
   * cannot hold: the sign of a float zero (`JSON.stringify(-0)` is `0`).
   * Plain objects list integer-like keys first, which changes nothing.
   */
  function checkReload(value) {
    const text = JSON.stringify(value)
    const again = R.loads(value instanceof R.Expr ? `{"version":1,"condition":${text}}` : text)
    const got = parse(R.dumps(again))
    const want = unsignedZeros(parse(R.dumps(value)))
    return same(got, want) ? '' : `loads(JSON.stringify(x)) writes\n  ${write(got)}\nnot\n  ${write(want)}`
  }

  /**
   * A decision through `JSON.stringify`: the expected decision, and read back
   * with `readDecision`, the same decision.
   */
  function checkDecisionText(ruleset, decision, expected) {
    const written = checkStringify('Decision', decision, expected, 'decision')
    if (written !== '') return written
    // Plain objects list integer-like keys first; a payload's keys have no
    // order (`spec/json-format.md`, *Objects*), so the decision still reads.
    const read = attempt(R, () => ruleset.readDecision(JSON.stringify(decision)))
    if (read.error !== undefined) return `readDecision(JSON.stringify(decision)): ${read.error.code}: ${read.error.message}`
    const issue = checkDecision(ruleset, read.result, expected, true)
    if (issue !== '') return `readDecision(JSON.stringify(decision)): ${issue}`
    // Written with the digest of its rule set, it reads back the same decision.
    const logged = R.dumps(decision, { rulesetDigest: true })
    const carried = content(logged, 'decision').get('ruleset_digest')
    if (carried !== R.digest(ruleset)) return `dumps(decision, { rulesetDigest: true }) carries ${carried}, not the rule set digest`
    const back = attempt(R, () => ruleset.readDecision(logged))
    if (back.error !== undefined) return `readDecision of a decision with its digest: ${back.error.code}: ${back.error.message}`
    if (content(R.dumps(back.result), 'decision').get('ruleset_digest') !== carried) return 'a decision read with its digest drops it'
    const again = checkDecision(ruleset, back.result, expected, true)
    return again === '' ? '' : `readDecision of a decision with its digest: ${again}`
  }

  // --- The native route: the idiomatic API --------------------------------------------

  const idiomatic = { form: contextForm }
  const givenMode = { form: contextForm, mode: { given: true } }

  function readNative(vectorGiven, vectorExpect) {
    const [given, expect] = currentEngine(vectorGiven, vectorExpect)
    const [source, format] = sourceOf(given)
    const limits = limitsOf(given)
    const read = { read: true, form: contextForm }
    if (given.has('ruleset')) {
      const ruleset = buildRuleSet(need(given, 'ruleset'))
      const built = checkBuilt(ruleset, given)
      if (built !== '') return built
      const outcome = attempt(R, () => ruleset.readDecision(source, { format, limits }))
      if (outcome.error !== undefined || expect.has('error')) return compare(outcome, expect, 'document', read)
      const expected = need(need(expect, 'document'), 'decision')
      return checkDecision(ruleset, outcome.result, expected, true) || checkDecisionText(ruleset, outcome.result, expected)
    }
    let outcome
    if (given.has('table_grid')) {
      const grid = need(given, 'table_grid')
      const options = { limits }
      for (const [key, name] of [
        ['hit_policy', 'hitPolicy'],
        ['aggregate', 'aggregate'],
        ['logic', 'logic'],
        ['strict', 'strict'],
      ]) {
        if (grid.has(key)) options[name] = grid.get(key)
      }
      const cell = (c) => (typeof c === 'string' ? c : nativeOf(c))
      outcome = attempt(R, () => new R.DecisionTable(need(grid, 'header').map(cell), need(grid, 'rows').map((row) => row.map(cell)), options))
    } else {
      outcome = attempt(R, () => R.loads(source, { format, limits }))
    }
    const issues = []
    if (given.has('rules_text')) issues.push(fromText(source, limits, expect))
    if (outcome.error !== undefined) {
      issues.push(compare(outcome, expect, 'document', read))
      return issues.filter(Boolean).join('; ')
    }
    const loaded = outcome.result
    if (expect.has('error')) {
      const target = given.get('write')
      if (target === undefined) return `read a ${loaded.constructor.name}, expected the error ${write(expect.get('error'))}`
      issues.push(compare(attempt(R, () => R.dumps(loaded, { format: target })), expect, 'document', read))
      return issues.filter(Boolean).join('; ')
    }
    if (expect.has('document')) {
      issues.push(compare(attempt(R, () => parse(R.dumps(loaded))), expect, 'document', read))
      issues.push(checkReload(loaded))
    }
    if (loaded instanceof R.Cases) issues.push(checkCases(loaded))
    if (expect.get('document')?.has('bundle')) {
      if (!(loaded instanceof R.Bundle)) return `read a ${loaded.constructor.name}, expected a Bundle`
      issues.push(checkBundle(loaded, expect.get('document')))
      const yaml = attempt(R, () => R.dumps(R.loads(R.dumps(loaded, { format: 'yaml' }), { format: 'yaml' })))
      issues.push(yaml.error === undefined ? compareText('read back from YAML', yaml.result, R.dumps(loaded)) : `YAML: ${yaml.error.message}`)
    }
    if (expect.has('printed')) issues.push(compareText('printed', R.dumps(loaded, { format: 'text' }), expect.get('printed')))
    if (expect.has('csv')) issues.push(compareText('wrote the CSV', R.dumps(loaded, { format: 'csv' }), expect.get('csv')))
    if (expect.has('compiled')) {
      if (!(loaded instanceof R.DecisionTable)) return `read a ${loaded.constructor.name}, expected a DecisionTable`
      issues.push(compare(attempt(R, () => content(R.dumps(loaded.ruleset), 'ruleset')), expect, 'compiled', read))
    }
    return issues.filter(Boolean).join('; ')
  }

  /**
   * `ruleFromText` on a rule text: the rule `loads` reads, a
   * `rule_syntax_error` for a condition or a rule set (`spec/text.md`), and
   * an error where `loads` fails.
   */
  function fromText(text, limits, expect) {
    const outcome = attempt(R, () => R.ruleFromText(text, { limits }))
    const document = expect.get('document')
    if (expect.has('error') || document === undefined) {
      if (expect.has('error') && outcome.error === undefined) return `ruleFromText read a rule, expected the error ${write(expect.get('error'))}`
      return ''
    }
    if (document.has('rule')) {
      if (outcome.error !== undefined) return `ruleFromText: unexpected error ${write(contextForm(outcome.error))}`
      const written = parse(R.dumps(outcome.result))
      return same(written, document) ? '' : `ruleFromText wrote ${write(written)}`
    }
    if (outcome.error?.code !== 'rule_syntax_error') {
      return `ruleFromText of a ${document.has('condition') ? 'condition' : 'rule set'}: expected a rule_syntax_error`
    }
    return ''
  }

  /**
   * A `canonical` vector through the idiomatic API: `canonicalBytes` and
   * `digest` of what `loads` reads, and of the same condition, rule or rule
   * set built in code (a table is read only); the rule set digest is that of
   * the rule set the document gives: a rule set, a rule set of the one rule,
   * or the table's `ruleset`.
   */
  function canonicalNative(given, expect) {
    const [source] = sourceOf(given)
    const loaded = R.loads(source)
    const subjects = [['loads', loaded]]
    const document = given.get('document')
    if (document !== undefined) {
      if (document.has('condition')) subjects.push(['built in code', build(document.get('condition'))])
      if (document.has('rule')) subjects.push(['built in code', buildRule(document.get('rule'))])
      if (document.has('ruleset')) subjects.push(['built in code', buildRuleSet(document.get('ruleset'))])
    }
    const issues = []
    for (const [how, value] of subjects) {
      issues.push(compareText(`${how}, canonicalBytes`, utf8(R.canonicalBytes(value)), need(expect, 'canonical')))
      issues.push(compareText(`${how}, digest`, R.digest(value), need(expect, 'digest')))
      let ruleset = null
      if (value instanceof R.RuleSet) ruleset = value
      else if (value instanceof R.Rule) ruleset = new R.RuleSet([value])
      else if (value instanceof R.DecisionTable) ruleset = value.ruleset
      else if (value instanceof R.Bundle) {
        ruleset = value.ruleset
        if (expect.has('ruleset_digest')) issues.push(compareText(`${how}, rulesetDigest`, value.rulesetDigest, expect.get('ruleset_digest')))
      }
      if (expect.has('ruleset_digest')) {
        if (ruleset === null) return `${how}: a ${value.constructor.name} gives no rule set, expected the rule set digest`
        issues.push(compareText(`${how}, the rule set digest`, R.digest(ruleset), expect.get('ruleset_digest')))
      } else if (ruleset !== null) {
        issues.push(`${how}: a ${value.constructor.name} gives a rule set, but the vector expects none`)
      }
    }
    return issues.filter(Boolean).join('; ')
  }

  function inputOf(given) {
    return given.has('inputs') ? need(given, 'inputs').map(nativeOf) : nativeOf(need(given, 'input'))
  }

  function runNative(vector) {
    const given = need(vector, 'given')
    const expect = need(vector, 'expect')
    const kind = need(given, 'kind')
    if (kind === 'draw') return { skip: 'diagram' }
    if (kind === 'read') return readNative(given, expect)
    if (kind === 'canonical') return canonicalNative(given, expect)
    if (kind === 'bundle') return makeNative(given, expect)
    if (kind === 'bundle_compare') return compareNative(given, expect)
    if (kind === 'audit') return auditsDocument(vector) ? { skip: 'audit_document' } : auditNative(given, expect)
    if (kind === 'summary') {
      const ruleset = buildRuleSet(need(given, 'ruleset'))
      const built = checkBuilt(ruleset, given)
      if (built !== '') return built
      const issue =
        compare(attempt(R, () => summaryOf(ruleset.summary())), expect, 'summary', idiomatic) ||
        checkStringify('Summary', ruleset.summary(), need(expect, 'summary'), 'summary')
      if (issue !== '' || !expect.has('text')) return issue
      return compareText('summarised', String(ruleset.summary()), expect.get('text'))
    }
    if (kind === 'condition' || kind === 'value') {
      const json = need(given, kind)
      const strict = given.get('strict') === true
      const logic = given.get('logic')
      const node = build(json)
      const built = checkBuiltNode(node, json)
      if (built !== '') return built
      const input = inputOf(given)
      let tree
      const evaluated = compare(
        attempt(R, () => {
          tree = kind === 'value' ? R.evaluateValueTree(node, input, { strict }) : R.evaluateTree(node, input, { logic, strict })
          return resultTree(tree)
        }),
        expect,
        'result',
        givenMode,
      )
      if (evaluated !== '') return evaluated
      if (tree !== undefined) {
        const text = checkStringify('ResultTree', tree, need(expect, 'result'))
        if (text !== '') return text
      }
      // The same native data through the native layer, compared exactly.
      const layer = N.Node.read(write(json))
      const exact = compare(
        attempt(R, () =>
          parse(kind === 'value' ? layer.evaluateValueTree(input, { strict }) : layer.evaluateTree(input, { logic, strict })),
        ),
        expect,
        'result',
      )
      return exact === '' ? '' : `cleanrules/native: ${exact}`
    }
    if (kind !== 'evaluate' && kind !== 'explain') throw new VectorError(`unknown kind ${kind}`)
    const ruleset = buildRuleSet(need(given, 'ruleset'))
    const built = checkBuilt(ruleset, given)
    if (built !== '') return built
    const input = inputOf(given)
    const layer = N.RuleSet.read(rulesetDocument(given))
    const failing = expect.has('error')
    // `max_values`, for the idiomatic API and the native layer.
    const limits = limitsOf(given)
    const options = limits === undefined ? undefined : { limits }
    if (given.has('inputs')) {
      const outcome = attempt(R, () => ruleset.evaluateMany(input, options))
      if (outcome.error !== undefined || failing) {
        const issue = compare(outcome, expect, 'decisions', idiomatic)
        if (issue !== '') return issue
      } else {
        const decisions = need(expect, 'decisions')
        if (outcome.result.length !== decisions.length) return `${outcome.result.length} decisions, expected ${decisions.length}`
        for (const [i, d] of outcome.result.entries()) {
          const issue = checkDecision(ruleset, d, decisions[i]) || checkDecisionText(ruleset, d, decisions[i])
          if (issue !== '') return `decision ${i}: ${issue}`
        }
      }
      // The same native data through the native layer, compared exactly.
      const exact = compare(
        attempt(R, () => layer.evaluateMany(input, limits).map((d) => content(d.write(), 'decision'))),
        expect,
        'decisions',
      )
      return exact === '' ? '' : `cleanrules/native: ${exact}`
    }
    const outcome = attempt(R, () => ruleset.evaluate(input, options))
    if (outcome.error !== undefined || failing) {
      const issue = compare(outcome, expect, 'decision', idiomatic)
      if (issue !== '') return issue
    } else {
      const decision = outcome.result
      const issue = checkDecision(ruleset, decision, need(expect, 'decision')) || checkDecisionText(ruleset, decision, need(expect, 'decision'))
      if (issue !== '') return issue
      if (kind === 'explain') {
        const explanation = decision.explain()
        const text = checkStringify('Explanation', explanation, need(expect, 'explanation'), 'explanation')
        if (text !== '') return text
        const explained = compare(attempt(R, () => explanationOf(decision, explanation)), expect, 'explanation', {
          ...givenMode,
          view: withoutAt,
        })
        if (explained !== '') return explained
        if (expect.has('text')) {
          const text = compareText('explained', String(explanation), expect.get('text'))
          if (text !== '') return text
        }
      }
    }
    // The same native data through the native layer, compared exactly.
    let exact
    const written = compare(
      attempt(R, () => {
        exact = layer.evaluate(input, limits)
        return content(exact.write(), 'decision')
      }),
      expect,
      'decision',
    )
    if (written !== '' || kind === 'evaluate' || failing) return written === '' ? '' : `cleanrules/native: ${written}`
    const explained = compare(attempt(R, () => content(exact.explain('json'), 'explanation')), expect, 'explanation')
    return explained === '' ? '' : `cleanrules/native: ${explained}`
  }

  /**
   * Run `vector` one way (`'json'` or `'native'`): `''` when it passes, a
   * message when it fails, or `{ skip }` with a key of `SKIPS`.
   */
  function run(vector, route) {
    current = `${route}:${vector.get('id')}`
    if (vector.get('given').get('kind') === 'tool') return { skip: 'agents' }
    if (vector.get('given').get('kind') === 'test_run') return route === 'json' ? testRunJson(vector) : testRunNative(vector)
    if (vector.get('given').get('kind') === 'statistics') return route === 'json' ? statisticsJson(vector) : statisticsNative(vector)
    if (vector.get('given').get('kind') === 'test_comparison') return testComparison(vector, route)
    if (vector.get('given').get('kind') === 'report') return { skip: 'report' }
    const logic = vector.get('given').get('logic')
    if (logic !== undefined && logic !== 'boolean') return { skip: 'graded' }
    try {
      return route === 'json' ? runJson(vector) : runNative(vector)
    } catch (error) {
      if (error instanceof R.CleanRulesError) return `uncaught ${error.constructor.name} (${error.code}): ${error.message}`
      return `${error instanceof VectorError ? '' : `${error?.constructor?.name}: `}${error?.message ?? error}`
    }
  }

  return { run, fallbacks, forms }
}

/**
 * The comparison itself, on cases the vectors may not reach (as the C++
 * runner checks its own): the cases it gets wrong.
 */
export function checkComparison() {
  const cases = [
    ['18446744073709551617', '18446744073709551617', true], // beyond 64 bits
    ['18446744073709551617', '18446744073709551616', false],
    ['9007199254740993', '9007199254740992', false], // beyond 2^53, one apart
    ['-0', '0', true], // the int 0
    ['1', '1.0', false],
    ['100.0', '1e2', true],
    ['0.1', '0.10000000000000001', true], // the same double
    ['-0.0', '0.0', false],
    ['[1,2]', '[2,1]', false],
    ['{"a":1,"b":2}', '{"b":2,"a":1}', true], // members have no order
    ['{"a":1,"b":2}', '{"a":1,"c":2}', false],
    ['{"a":1}', '{"a":1,"b":2}', false],
    ['{"$opaque":"socket"}', '{"$opaque":"bytes"}', true],
    ['{"$opaque":"socket"}', 'null', false],
    ['"é😀"', '"\\u00e9\\ud83d\\ude00"', true],
    ['true', '1', false],
    ['null', 'false', false],
    ['{"code":"null","detail":"a"}', '{"code":"null"}', false], // detail only inside a reason
    ['{"reason":{"code":"null","detail":"a"}}', '{"reason":{"code":"null"}}', true],
  ]
  return cases
    .filter(([a, e, want]) => same(parse(a), parse(e)) !== want)
    .map(([a, e, want]) => `comparison: ${a} ${want ? '==' : '!='} ${e} does not hold`)
}
