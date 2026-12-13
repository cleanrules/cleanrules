// A typed use of the package, checked by `npm test` (tsc --noEmit).

import {
  ActionContext,
  ActionError,
  Audit,
  type AuditCheck,
  type AuditOptions,
  type CheckStatus,
  type DiagnosticCode,
  type Severity,
  type Aggregate as RootAggregate,
  Cause,
  CauseGroup,
  CleanRulesError,
  Const,
  type Constant,
  Counterfactual,
  Decimal,
  Decision as RootDecision,
  Explanation,
  Expr,
  F,
  FORMAT_VERSION,
  Field,
  type FieldRef,
  type Fields,
  type Gap,
  type Tag,
  FieldUsage,
  type HitPolicy as RootHitPolicy,
  type Kind,
  MissingFieldError,
  NaiveDateTime,
  Note,
  type Output,
  type RoundingMode,
  Reason,
  Rule,
  RuleExplanation,
  RuleNotFoundError,
  RuleResult,
  RuleSet as RootRuleSet,
  RuleSummary,
  type Status,
  Summary,
  type Truth as RootTruth,
  type Value,
  ZonedDateTime,
  and,
  constant,
  date,
  datetime,
  decimal,
  field,
  float,
  not,
  or,
  version,
} from 'cleanrules'
import {
  type ActionCall,
  type Aggregate,
  Decision,
  Document,
  type DocumentKind,
  type Format,
  type HitPolicy,
  type Limits,
  Node,
  RuleSet,
  type Truth,
} from 'cleanrules/native'

const limits: Limits = { maxSize: 1_000_000, maxDepth: 64, maxPathSegments: 32 }
const format: Format = 'text'
const ruleset: RuleSet = RuleSet.read('RULE vip\nIF customer.years > 5\nTHEN discount = 0.15\nDO notify', { format, limits })
const names: string[] = ruleset.ruleNames()
const paths: Array<Array<string | number>> = ruleset.fieldPaths()
const policy: HitPolicy = ruleset.hitPolicy
const aggregate: Aggregate | null = ruleset.aggregate

const seen: NaiveDateTime = datetime(2026, 11, 4, 9, 30)
const decision: Decision = ruleset.evaluate({
  customer: { years: 6, since: date(2020, 1, 1), seen },
  price: decimal('10.50'),
  weight: float(2),
})
const selected: number[] = decision.selected()
const fired: boolean = decision.firedAt(0)
const truth: Truth = decision.truth(0)
const output: string | null = decision.outputJson()
const ruleOutput: string | null = decision.ruleOutputJson(0)
const explained: string = decision.explain()

const fromJson: Decision = ruleset.evaluateJson('{"customer": {"years": 6}}')
const batch: Decision[] = ruleset.evaluateMany([{ customer: { years: 1 } }, { customer: { years: 9 } }])
const recorded: Decision = ruleset.readDecision(decision.write('yaml'), { format: 'yaml' })

const ran: Decision = ruleset.run(
  { customer: { years: 6 } },
  {
    notify: (call: ActionCall) => {
      const rule: string = call.ruleName
      const position: number = call.position
      const condition: Truth = call.truth
      const payload: string = call.outputJson
      const same: Decision = call.decision
      void [rule, position, condition, payload, same]
    },
  },
)

const document: Document = Document.read(new Uint8Array([123, 125]), { format: 'json' })
const kind: DocumentKind = document.kind
const documentBytes: Uint8Array = document.canonicalBytes()
const documentDigest: string = document.digest()
const rulesetDigest: string = RuleSet.fromDocument(document).digest()
const rulesetBytes: Uint8Array = RuleSet.fromDocument(document).canonicalBytes()
void [documentBytes, documentDigest, rulesetDigest, rulesetBytes]
const node: Node = Node.read('x > 1', { format: 'text' })
const tree: string = node.evaluateTree({ x: 2 }, { logic: 'boolean', strict: true })
const valueTree: string = node.evaluateValueTreeJson('{"x": 2}', { strict: false, limits })

try {
  ruleset.evaluate({})
} catch (error) {
  if (error instanceof MissingFieldError) {
    const path: ReadonlyArray<string | number> | undefined = error.context.path
    const code: string = error.code
    const hint: string | null = error.hint
    void [path, code, hint]
  } else if (error instanceof ActionError) {
    const decided: Decision | RootDecision | null = error.decision
    const executed: readonly string[] = error.context.executed
    void [decided, executed]
  } else if (error instanceof CleanRulesError) {
    const form: Record<string, unknown> = error.toJSON()
    void form
  }
}

const made = new CleanRulesError('custom', { code: 'format_error', context: { pointer: '/a' } })
const versions: [number, string] = [FORMAT_VERSION, version]

// @ts-expect-error: formats are a closed set.
Document.read('{}', { format: 'xml' })

// @ts-expect-error: rule sets come from RuleSet.read, not `new`.
new RuleSet()

void [names, paths, policy, aggregate, selected, fired, truth, output, ruleOutput, explained, fromJson, batch, recorded, ran, kind, tree, valueTree, made, versions]

// --- The idiomatic API ---

const adult: Expr = F.customer.age.ge(18).and(F.country.isIn(['ES', 'PT']), not(F.blocked.eq(true)))
const age: FieldRef = F.customer.age
const deeper: FieldRef = F.customer.address.city
const indexed: Field = field('items', 0, 'price')
const clash: FieldRef = F.x.at('and')
const segments: ReadonlyArray<string | number> = indexed.path
const one: Const = constant(decimal('0.10'))
const value: Value = one.value
const total: Expr = F.price.mul(F.quantity).sub(5).add(constant(1)).div(2).neg().abs()
const cents: Expr = total.round(2, { mode: 'half_up' }).round(0)
const mode: RoundingMode = 'ceiling'
void cents
void mode
const tests: Expr[] = [
  F.name.matches('^A'),
  F.name.startsWith('A'),
  F.name.endsWith('z'),
  F.name.contains('m'),
  F.note.isNull(),
  F.age.between(18, 65, { closed: 'left' }),
  F.day.lt(date(2026, 1, 1)),
  F.at.le(new Date(0)),
  or(F.a.ne(1), F.b.gt(2n)).not(),
  and(F.a.eq('x'), F.b.lt(float(2))),
]
const constants: Constant[] = [null, true, 1, 2n, 'x', decimal('1'), float(1), date(2026, 1, 1), new Date()]
const tag: string = adult.tag
const nodeKind: Kind = adult.kind
const children: readonly Expr[] = adult.children()
const same: boolean = adult.sameAs(adult)
const text: string = adult.toString()
const json: Record<string, unknown> = adult.toJSON()

const notify = (context: ActionContext): void => {
  const rule: Rule = context.rule
  const result: RuleResult = context.result
  const payload: Output = context.output
  const decision: RootDecision = context.decision
  void [rule, result, payload, decision, context.data]
}
const vip = new Rule('vip', F.customer.years.gt(5), { discount: decimal('0.15'), base: F.price }, {
  id: 'PRICING-12',
  priority: 10,
  tags: ['loyalty'],
  description: 'long-standing customers',
  metadata: { owner: 'sales', since: date(2020, 1, 1) },
  do: notify,
})
const loyal = new Rule('loyal', F.customer.years.gt(2), new Map([['discount', 0.05]]), { do: 'notify', priority: 5n })
const rules = new RootRuleSet([vip, loyal], { hitPolicy: 'priority', strict: false, logic: 'boolean' })
const collect = new RootRuleSet([vip, loyal], { hitPolicy: 'collect', aggregate: 'sum' })
const bound: RootRuleSet = rules.bind({ notify })
const rulePolicy: RootHitPolicy = rules.hitPolicy
const ruleAggregate: RootAggregate | null = collect.aggregate
const first: Rule = rules.rule('vip')
const maybe: Rule | undefined = rules.get('vip')
const has: boolean = rules.has('vip')
const count: number = rules.length
for (const rule of rules) void rule.name
const ruleThen: Readonly<Record<string, Expr>> = vip.then
const priority: number | bigint = loyal.priority
const action: string | null = loyal.actionName
const ruleId: string | null = vip.id
const effectiveId: string = loyal.effectiveId
const noId: Rule = new Rule('plain', F.x, null, { id: null })
// @ts-expect-error: an id is a string.
void new Rule('numbered', F.x, null, { id: 12 })
const decided: RootDecision = bound.run({ customer: { years: 6 }, price: 10 })
const many: RootDecision[] = rules.evaluateMany([{ customer: { years: 1 } }])
const replay: RootDecision = rules.readDecision(JSON.stringify(decided.toJSON()), { format: 'json' })
const out: Output | null = decided.output
const outs: readonly Output[] = decided.outputs
const firedNames: readonly string[] = decided.fired
const results: readonly RuleResult[] = decided.results
const truthOf: RootTruth = results[0].truth
const aggregated: Output | null = collect.evaluate({ customer: { years: 9 } }).aggregated
const explanation: Explanation = decided.explain()
const why: RuleExplanation = decided.whyNot('loyal')
const status: Status = why.status
const requirement: Cause | CauseGroup = why.requirement
if (requirement instanceof Cause) {
  const node: Expr = requirement.node
  const read: ReadonlyArray<readonly [ReadonlyArray<string | number>, Value]> = requirement.values
  const reason: Reason | null = requirement.reason
  const counterfactual: Counterfactual | null = requirement.counterfactual
  void [node, read, reason, counterfactual, counterfactual?.gap]
}
const note: Note | null = explanation.forRule('vip').note
const summary: Summary = rules.summary()
const ruleSummaries: readonly RuleSummary[] = summary.rules
const usage: readonly FieldUsage[] = summary.fields
const tags: Readonly<Record<string, readonly string[]>> = summary.tags
const auditOptions: AuditOptions = { limits: { maxSteps: 10_000 }, rulesetDigest: true }
const report: Audit = rules.audit(auditOptions)
const worst: Severity | null = report.maxSeverity
const overlapStatus: CheckStatus = report.status('overlap')
const failing: boolean = report.atLeast('warning')
const roundTrip: Audit = rules.audit({ limits: report.limits })
void [failing, roundTrip]
for (const d of report.diagnostics) {
  const code: DiagnosticCode = d.code
  // A code of a later version is a string too.
  const later: DiagnosticCode = 'redundant_condition'
  const witness: Readonly<Record<string, Value>> | null = d.witness
  const where: string | null = d.pointer
  void [code, later, witness, where, d.path, d.groups, d.severity === 'error']
}
const checked: AuditCheck[] = report.checks.map((c) => c.check)
const reportJson: Record<string, unknown> = report.toJSON()
void [worst, overlapStatus, checked, reportJson, String(report), report.notModelled[0]?.limit, report.undecided[0]?.remaining]
// @ts-expect-error severities are a closed set
void report.atLeast('fatal')
// @ts-expect-error severities are a closed set
const notASeverity: Severity = 'fatal'
void notASeverity
const when: unknown = out?.when
if (when instanceof ZonedDateTime) {
  const instant: bigint = when.epochMicroseconds
  const zone: string | null = when.timeZone
  const asDate: Date = when.toDate()
  void [instant, zone, asDate]
}
if (out?.discount instanceof Decimal) void out.discount.text
try {
  rules.get('nope')
} catch (error) {
  if (error instanceof RuleNotFoundError) void error.context.available
}

// @ts-expect-error: nodes are built with F and the functions, never `new`.
new Expr()
// @ts-expect-error: `closed` is a closed set.
F.age.between(1, 2, { closed: 'open' })
// @ts-expect-error: decisions come from rule sets.
new RootDecision()
// @ts-expect-error: hit policies are a closed set.
new RootRuleSet([], { hitPolicy: 'last' })

void [adult, age, deeper, clash, segments, value, total, tests, constants, tag, nodeKind, children, same, text, json]
void [maybe, first, has, count, ruleThen, priority, action, ruleId, effectiveId, noId, many, replay, outs, firedNames, truthOf, aggregated, status, note]
void [ruleSummaries, usage, tags, rulePolicy, ruleAggregate]

// --- After the API review ---

const nodeTag: Tag = adult.tag
const walked: Expr[] = [...adult.walk()]
const paths2: ReadonlyArray<ReadonlyArray<string | number>> = adult.fieldPaths()
const setPaths: ReadonlyArray<ReadonlyArray<string | number>> = rules.fieldPaths()
const thenOfField: undefined = F.customer.then
interface Shop {
  customer: { years: number; tags: string[] }
}
const S = F as Fields<Shop>
const typedYears: Field = S.customer.years
const typedTag: Field = S.customer.tags.at(0)
const gapOf: Gap | null | undefined = why.causes[0]?.counterfactual?.gap
// @ts-expect-error: a string is not a collection of constants.
F.country.isIn('ES')
// @ts-expect-error: typed keys below the first are checked.
void S.customer.age
// Rules and rule sets are written as their JSON documents.
const written: Record<string, unknown> = rules.toJSON()
const writtenRule: Record<string, unknown> = vip.toJSON()
void [nodeTag, walked, paths2, setPaths, thenOfField, typedYears, typedTag, gapOf, written, writtenRule]


// --- Documents, result trees and decision tables (F.2b) ---

import {
  DecisionTable,
  type Format as RootFormat,
  type HeaderItem,
  type Loaded,
  ResultTree,
  TableOutput,
  type TablePolicy,
  TableRow,
  canonicalBytes,
  digest,
  dump,
  dumps,
  evaluateTree,
  evaluateValueTree,
  load,
  loads,
  ruleFromText,
} from 'cleanrules'
import * as manual from 'cleanrules/wasm'

const rootFormat: RootFormat = 'csv'
const loaded: Loaded = loads('{}', { format: 'yaml', limits: { maxSize: 1000 }, actions: { notify: () => {} } })
const loadedBytes: Loaded = loads(new Uint8Array(), { actions: new Map([['notify', (context: ActionContext) => void context.tree.truth]]) })
if (loaded instanceof RootRuleSet) void loaded.rules
const dumped: string = dumps(rules, { format: 'yaml', omitActions: true })
const canonical: Uint8Array = canonicalBytes(rules, { omitActions: true })
const ruleDigest: string = digest(F.x.gt(1), { omitActions: null })
// @ts-expect-error: canonical bytes have no format.
canonicalBytes(rules, { format: 'yaml' })
void [canonical, ruleDigest]
const loadedFile: Promise<Loaded> = load('rules.yaml', { actions: {} })
const dumpedFile: Promise<void> = dump(rules, 'rules.json', { format: 'json' })
const parsed: Rule = ruleFromText('RULE vip IF x > 1', { do: (context) => void context.rule.name, limits: { maxDepth: 10 } })
const resultTree: ResultTree = evaluateTree(F.age.ge(18), { age: 20 }, { logic: 'boolean', strict: false })
const treeTruth: RootTruth | null = resultTree.truth
const treeChildren: readonly ResultTree[] = resultTree.children
const treeReason: Reason | null = resultTree.children[0]?.reason ?? null
const treeNode: Expr = resultTree.node
const resultValueTree: ResultTree = evaluateValueTree(F.price.mul(2), { price: 2 }, { strict: true })
const header: HeaderItem[] = ['RULE', F.age, new TableOutput('band', ['minor', 'adult']), 'THEN note']
const table = new DecisionTable(header, [['minor', F.age.lt(18), "'minor'", null], ['adult', 18, "'adult'", undefined]], {
  hitPolicy: 'output_order',
  aggregate: null,
  strict: false,
  limits: { maxTableSize: 100 },
})
const tablePolicy: TablePolicy = table.hitPolicy
const rows: readonly TableRow[] = table.rows
const firstInput: Expr | null = rows[0]?.inputs[0] ?? null
const tableSet: RootRuleSet = table.ruleset
const tableOut: RootDecision = table.evaluate({ age: 20 })
// max_values bounds what is read from native data.
const bounded: RootDecision = rules.evaluate({ x: 1 }, { limits: { maxValues: 10_000 } })
const boundedMany: RootDecision[] = rules.evaluateMany([{ x: 1 }], { limits: { maxValues: 10_000 } })
const boundedRun: RootDecision = rules.run({ x: 1 }, { limits: { maxValues: 10_000 } })
const boundedTable: RootDecision = table.evaluate({ age: 20 }, { limits: { maxValues: 10_000 } })
const boundedTree: ResultTree = evaluateTree(F.x.eq(1), { x: 1 }, { limits: { maxValues: 10 } })
const boundedValue: ResultTree = evaluateValueTree(F.x, { x: 1 }, { strict: true, limits: { maxValues: 10 } })
const nativeBounded: Decision = ruleset.evaluate({}, { maxValues: 10 })
// @ts-expect-error: limits go under `limits`.
rules.evaluate({}, { maxValues: 10 })
const outputs: readonly TableOutput[] = table.outputs
const contextTree = (context: ActionContext): ResultTree => context.tree
// @ts-expect-error: a table policy is a closed set.
new DecisionTable([], [], { hitPolicy: 'last' })
// @ts-expect-error: dumps takes no format such as xml.
dumps(rules, { format: 'xml' })
// @ts-expect-error: TableRow has no public constructor.
new TableRow()
// @ts-expect-error: ResultTree has no public constructor.
new ResultTree()

// `cleanrules/wasm`: the same API, the native classes and init.
const ready: Promise<void> = manual.init(new Uint8Array())
const manualVersion: string | undefined = manual.version
const manualFormat: number | undefined = manual.FORMAT_VERSION
// @ts-expect-error: undefined until init resolves.
const manualVersionString: string = manual.version
const notInitialised = (error: manual.NotInitialisedError): 'ERR_CLEANRULES_NOT_INITIALISED' => error.code
const csvTable: DecisionTable = loads('x\n> 1\n', { format: 'csv' })
const textDocument: Expr | Rule | RootRuleSet = loads('IF x', { format: 'text', limits: { maxSize: 10 } })
// @ts-expect-error: a text document is never a table.
const textTable: DecisionTable = loads('IF x', { format: 'text' })
const fileTable: Promise<DecisionTable> = load('risk.csv', { format: 'csv' })
const anyFormat: Loaded = loads('{}', { format: rootFormat })
const omitted: string = dumps(rules, { omitActions: null })
const outputValues: ReadonlyArray<Value | Constant> = new TableOutput('y', [decimal('0.1')]).values
void [manualVersion, manualFormat, manualVersionString, notInitialised, csvTable, textDocument, textTable, fileTable, anyFormat, omitted, outputValues]
void manual.init()
void manual.init('https://example.com/cleanrules_bg.wasm')
void manual.init(new ArrayBuffer(8))
const manualSet: manual.RuleSet = new manual.RuleSet([new manual.Rule('a', manual.F.x.gt(1))])
const nativeSet = manual.native.RuleSet.read('RULE a IF x > 1', { format: 'text' })
// @ts-expect-error: init takes no number.
void manual.init(42)

void [rootFormat, loadedBytes, dumped, loadedFile, dumpedFile, parsed, treeTruth, treeChildren, treeReason, treeNode, resultValueTree]
void [tablePolicy, firstInput, tableSet, tableOut, outputs, contextTree, ready, manualSet, nativeSet]

// --- Bundles (R.5) and decisions with their rule set digest ---

import {
  Bundle,
  CaseFileRef,
  type BundleComparison,
  type BundleDifference,
  type BundleDocument,
  type BundleLimitName,
  type Relation,
  type DecisionDumpOptions,
} from 'cleanrules'
import { type AuditWriteOptions, type BundleCaseInput, type DecisionWriteOptions } from 'cleanrules/native'

const bundle = new Bundle(rules, {
  id: 'acme/discounts',
  revision: '1',
  cases: [{ path: 'cases/a.json', content: new Uint8Array() }, { path: 'cases/b.json', content: '[]' }],
  omitActions: true,
  limits: { maxDepth: 64, maxValues: null },
})
const bundleRules: RootRuleSet | DecisionTable = bundle.rules
const bundleSet: RootRuleSet = bundle.ruleset
const maxDepth: number = bundle.engine.limits.maxDepth
const current: boolean = bundle.engine.isCurrent
const outputKeys: readonly string[] = bundle.contract.output.keys
const caseDigest: string | undefined = bundle.cases[0]?.digest
const matches: boolean = bundle.caseDigestMatches('cases/a.json', '[]')
const comparison: BundleComparison = bundle.compare(bundle)
const relation: Relation = comparison.relation
const bundled: Loaded = bundle
const bundleText: string = dumps(bundle, { format: 'yaml' })
const bundleDigest: string = digest(bundle)
const loggedDecision: string = dumps(rules.evaluate({ x: 1 }), { rulesetDigest: true })
const nativeCase: BundleCaseInput = { path: 'cases/a.json', content: 'x' }
const nativeBundle: Document = Document.makeBundle(document, 'acme/a', '1', [nativeCase], { maxDepth: 64 })
const nativeComparison: string = nativeBundle.compareBundle(nativeBundle)
const writeOptions: DecisionWriteOptions = { rulesetDigest: true }
const nativeAuditOptions: AuditWriteOptions = { format: 'json', limits: { maxTerms: 64 } }
const nativeAudit: string = document.audit(nativeAuditOptions) + nativeSet.audit()
void nativeAudit
const nativeDecision: string = decision.write('json', writeOptions)
// @ts-expect-error: the native layer takes the digest as an option, not a positional boolean.
void decision.write('json', true)
const firstCase: CaseFileRef | undefined = bundle.cases[0]
const caseFile = new CaseFileRef('cases/a.json', 'sha256:' + '0'.repeat(64))
const caseDigestMatches: boolean = caseFile.digestMatches(new Uint8Array())
const differences: readonly BundleDifference[] = comparison.differences
const limitDifference: BundleDifference = 'engine.limits.max_depth'
const limitName: BundleLimitName = 'max_path_segments'
// @ts-expect-error: difference names keep the format's snake_case spelling.
const camelDifference: BundleDifference = 'engine.limits.maxDepth'
const bundleDocument: BundleDocument = bundle.toJSON()
const recordedDepth: number = bundleDocument.bundle.engine.limits.max_depth
const decisionOptions: DecisionDumpOptions = { format: 'yaml', rulesetDigest: true }
const decisionYaml: string = dumps(rules.evaluate({ x: 1 }), decisionOptions)
// @ts-expect-error: rulesetDigest is an option of decisions only.
void dumps(rules, { rulesetDigest: true })
// @ts-expect-error: rulesetDigest is an option of decisions only.
void dump(rules, 'rules.json', { rulesetDigest: true })
// @ts-expect-error: a decision has no text form.
void dumps(rules.evaluate({ x: 1 }), { format: 'text' })
void dump(rules.evaluate({ x: 1 }), 'decision.json', { rulesetDigest: true })
void [firstCase, caseDigestMatches, differences, limitDifference, limitName, camelDifference, recordedDepth, decisionYaml]
// @ts-expect-error: a bundle needs an id and a revision.
void new Bundle(rules, { id: 'acme/a' })
// @ts-expect-error: a bundle holds a rule set or a table, not a rule.
void new Bundle(new Rule('a', F.x.gt(1)), { id: 'a', revision: '1' })
void [bundleRules, bundleSet, maxDepth, current, outputKeys, caseDigest, matches, relation, bundled, bundleText, bundleDigest]
void [loggedDecision, nativeComparison, nativeDecision]

// Test cases and the case runner (spec/tests.md).
import {
  Case,
  CaseFile,
  type CaseFiles,
  CaseResult,
  CaseRun,
  type CaseStatus,
  Cases,
  Expectation,
  type ExpectationKey,
  type Interruption,
  Mismatch,
  TestRun,
  type TestOptions,
  type TestRunSummary,
} from 'cleanrules'
import { type CaseFileInput, type TestWriteOptions } from 'cleanrules/native'

const expectation = new Expectation({ selected: ['vip'], output: { discount: decimal('0.15'), rate: float(1) }, unknown: [] })
const nothing = new Expectation({ output: null })
const testCase = new Case('vip', { customer: { years: 7 } }, { expect: expectation, description: 'a vip' })
const caseSet = new Cases([testCase], { description: 'discounts', metadata: { owner: 'risk' } })
const fileOfCases = new CaseFile(caseSet, { path: 'cases/discounts.json' })
const readFile: CaseFile = CaseFile.read('version: 1', { path: 'cases/b.yaml', format: 'yaml' })
const loadedCaseFile: Promise<CaseFile> = CaseFile.load('cases/discounts.json')
const testFiles: CaseFiles = [fileOfCases, caseSet]
const testOptions: TestOptions = { limits: { maxResults: 100, maxExplained: 0 }, cancel: () => false, signal: { aborted: false }, rulesetDigest: true }
const testRun: TestRun = rules.test(testFiles, testOptions)
const caseRun: CaseRun = rules.iterTest(caseSet)
for (const result of caseRun) {
  const status: CaseStatus = result.status
  const keys: ExpectationKey[] = result.mismatches.map((m: Mismatch) => m.key)
  void [status, keys, result.error?.code, result.explanationText, result.toJSON()]
}
const runSummary: TestRunSummary = caseRun.testRun().summary
const stoppedBy: Interruption | undefined = runSummary.interrupted?.reason
const laterReason: Interruption = 'deadline'
const firstResult: CaseResult | undefined = testRun.results[0]
const tableRun: TestRun = rules.test(caseSet)
const bundleRun: TestRun = bundle.test((ref) => ref.path)
const bundleIter: CaseRun = bundle.iterTest(() => new Uint8Array())
const loadedCases: Loaded = caseSet
const caseText: string = dumps(caseSet, { format: 'yaml' })
const caseDigestText: string = digest(caseSet)
const nativeFiles: CaseFileInput[] = [{ path: 'cases/a.json', content: '{}' }, { cases: document }]
const nativeTestOptions: TestWriteOptions = { format: 'json', limits: { maxResults: 1 }, rulesetDigest: true, cancel: () => false }
const nativeTest: string = document.test(nativeFiles, nativeTestOptions)
// @ts-expect-error: a status is a closed set.
const notAStatus: CaseStatus = 'skipped'
// @ts-expect-error: an expected error is one of three codes.
void new Expectation({ error: 'evaluation_error' })
void [nothing, readFile, loadedCaseFile, stoppedBy, laterReason, firstResult, tableRun, bundleRun, bundleIter, loadedCases, caseText, caseDigestText]
void [nativeTest, notAStatus, testRun.allPassed, String(testRun), caseRun.remaining, caseRun.isFinished, caseSet.get('vip')?.expect.isEmpty]

// From the API review: precise types of test runs and case files.
import type {
  BundleEngine,
  CasesDocument,
  ExpectedErrorCode,
  Interrupted,
  TestRunBundle,
  TestRunDocument,
  TestRunFile,
} from 'cleanrules'
const expectedCode: ExpectedErrorCode = 'missing_field'
const runPolicy: TablePolicy = testRun.hitPolicy
const runEngine: BundleEngine = testRun.engine
const runBundle: TestRunBundle | null = testRun.bundle
const runFile: TestRunFile | undefined = testRun.files[0]
const runInterrupted: Interrupted | null = testRun.summary.interrupted
const runDocument: TestRunDocument = testRun.toJSON()
const casesDocument: CasesDocument = caseSet.toJSON()
const caseFragment = testCase.toJSON().expect?.error?.code
const selectedIds: readonly string[] | undefined = expectation.selected
// @ts-expect-error: a part not checked is left out, not null.
void new Expectation({ selected: null })
void [expectedCode, runPolicy, runEngine, runBundle, runFile, runInterrupted, runDocument.test_run.summary.total, casesDocument, caseFragment, selectedIds]

// Comparing two versions, and the statistics of a run (task T.9b).
import {
  ComparedItem,
  Statistics,
  TestComparison,
  type CaseDecision,
  type ChangeKind,
  type ComparedRun,
  type CoverageMeasure,
  type Relation as SidesRelation,
  type RuleStatistics,
  type RulesDiffOptions,
} from 'cleanrules'
const diffOptions: RulesDiffOptions = { otherFiles: caseSet, limits: { maxResults: 10, maxExplained: 2 }, otherLimits: {}, statistics: true }
const testComparison: TestComparison = rules.diff(rules, caseSet, diffOptions)
const comparedItem: ComparedItem | undefined = rules.diff(rules, caseSet, { cancel: () => false }).items[0]
const changeKind: ChangeKind | undefined = comparedItem?.kind
const sideA: ComparedRun = testComparison.a
const sidesRelation: SidesRelation = testComparison.relation
const decisionA: CaseDecision | null | undefined = comparedItem?.a?.decision
const singleOutput = decisionA?.output
const sideStatistics: Statistics | null = sideA.statistics
const runStatistics: Statistics | null = rules.test(caseSet, { statistics: true }).statistics
const firstRule: RuleStatistics | undefined = runStatistics?.rules[0]
const measure: CoverageMeasure = 'rule_selected'
const covered: number | undefined = runStatistics?.measure(measure)?.covered
const complete: boolean = testComparison.isComplete && !testComparison.hasUnexpectedChanges
const byChange: number | undefined = testComparison.summary.byChange.error
// @ts-expect-error: a comparison always carries each side's digest.
void rules.diff(rules, caseSet, { rulesetDigest: true })
// @ts-expect-error: one synchronous call never sees a later abort: give cancel a deadline.
void rules.diff(rules, caseSet, { signal: new AbortController().signal })
// @ts-expect-error: a comparison's relation is never a conflict.
const conflictRelation: 'conflict' = testComparison.relation
const trueCount: number | undefined = firstRule?.conditions[0]?.count('true')
void [conflictRelation, trueCount]
void [changeKind, sidesRelation, singleOutput, sideStatistics, firstRule, covered, complete, byChange, String(testComparison), testComparison.a.isPartial]
