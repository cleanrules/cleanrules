// Comparing two versions and the statistics of a run (task T.9b,
// spec/comparison.md, spec/tests.md *Statistics*): `diff` and
// `TestComparison` of the idiomatic API, and
// `TestRun.statistics`. The core runs, joins, classifies, explains and
// counts; the binding builds and reads.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { native, root } from './support/cr.js'

const {
  Bundle,
  Case,
  CaseFile,
  Cases,
  ComparedItem,
  DecisionTable,
  Expectation,
  F,
  Rule,
  RuleSet,
  Statistics,
  TestComparison,
  decimal,
  dumps,
  loads,
} = root

const INSPECT = Symbol.for('nodejs.util.inspect.custom')

const discount = (value, extra = false) =>
  new RuleSet(
    [new Rule('vip', F.years.gt(5), { discount: value }), ...(extra ? [new Rule('new', F.years.lt(1), { discount: 1 })] : [])],
    { hitPolicy: 'first' },
  )

const cases = () =>
  new CaseFile(
    new Cases([
      new Case('seven', { years: 7 }, { expect: new Expectation({ output: { discount: 15 } }) }),
      new Case('nine', { years: 9 }),
      new Case('one', { years: 1 }),
      new Case('zero', { years: 0 }),
      new Case('none', {}),
    ]),
    { path: 'cases/c.json' },
  )

describe('diff', () => {
  test('lists the changes, expected or not, with what each side gave', () => {
    const comparison = discount(10).diff(discount(15, true), cases())
    assert.ok(comparison instanceof TestComparison)
    assert.equal(comparison.relation, 'other_rules_same_engine')
    assert.equal(comparison.bundles, null)
    assert.deepEqual(
      comparison.items.map((i) => [i.id, i.kind, i.expected]),
      [
        ['seven', 'same_selection_other_output', true],
        ['nine', 'same_selection_other_output', false],
        ['zero', 'other_selection_other_output', false],
        ['none', 'other_unknown', false],
      ],
    )
    const nine = comparison.items[1]
    assert.ok(nine instanceof ComparedItem)
    assert.deepEqual([...nine.differences], ['output'])
    assert.deepEqual([...nine.unstated], ['output'])
    assert.ok(nine.isChange)
    assert.equal(nine.path, 'cases/c.json')
    assert.equal(nine.a.status, 'passed')
    assert.deepEqual(nine.a.decision.output, { discount: 10 })
    assert.deepEqual(nine.b.decision.outputs, [{ discount: 15 }])
    assert.match(nine.a.explanationText, /vip/)
    const zero = comparison.items[2]
    assert.equal(zero.a.decision.output, null)
    assert.deepEqual([...zero.a.decision.selected], [])
    const { summary } = comparison
    assert.deepEqual([summary.total, summary.unchanged, summary.expected, summary.unexpected], [5, 1, 1, 3])
    assert.deepEqual([summary.compared, summary.differs], [5, 4])
    assert.deepEqual(Object.keys(summary.byChange), [
      'same_selection_other_output',
      'other_selection_same_output',
      'other_selection_other_output',
      'other_unknown',
      'error',
    ])
    assert.equal(summary.byChange.same_selection_other_output, 2)
    assert.ok(comparison.hasUnexpectedChanges && comparison.isComplete && !comparison.isPartial)
    assert.deepEqual({ ...comparison.a.outcomes }, { decisions: 5, nothingSelected: 3, withUnknown: 1, error: 0 })
    assert.deepEqual({ ...comparison.a.limits }, { maxResults: null, maxSteps: null })
    assert.ok(comparison.a.engine.isCurrent && comparison.a.statistics === null)
    assert.match(String(comparison), /^Comparison of two test runs: other rules, same engine/)
    assert.match(comparison[INSPECT](), /^TestComparison\(other_rules_same_engine: 4 changed/)
    const document = JSON.parse(JSON.stringify(comparison))
    assert.equal(document.version, 1)
    assert.deepEqual(document.test_comparison.items[0], JSON.parse(JSON.stringify(comparison.items[0])))
    assert.throws(() => loads(JSON.stringify(document)), { code: 'unsupported' })
  })

  test('everything is frozen; a decision without a single output has none', () => {
    const multi = (v) => new RuleSet([new Rule('a', F.x.gt(0), { v }), new Rule('b', F.x.gt(1), { w: v })], { hitPolicy: 'rule_order' })
    const comparison = multi(1).diff(multi(2), new Cases([new Case('x', { x: 2 })]))
    const [item] = comparison.items
    assert.equal(item.a.decision.output, undefined)
    assert.deepEqual(item.b.decision.outputs, [{ v: 2 }, { w: 2 }])
    for (const part of [comparison, comparison.items, comparison.summary, comparison.summary.byChange, comparison.a, item, item.a, item.a.decision]) {
      assert.ok(Object.isFrozen(part))
    }
    assert.throws(() => new ComparedItem(), TypeError)
    assert.throws(() => new TestComparison(), TypeError)
    assert.match(item[INSPECT](), /^ComparedItem\("x": same_selection_other_output unexpected\)$/)
  })

  test('other files, added and removed cases, and a table against its rule set', () => {
    const before = new Cases([new Case('a', { years: 7 }), new Case('b', { years: 1 })])
    const after = new Cases([new Case('b', { years: 1 }), new Case('c', { years: 9 })])
    const table = loads(
      JSON.stringify({
        version: 1,
        decision_table: { hit_policy: 'first', inputs: ['years'], outputs: [{ name: 'discount' }], rows: [{ name: 'vip', inputs: ['> 5'], outputs: ['10'] }] },
      }),
    )
    assert.ok(table instanceof DecisionTable)
    const comparison = table.diff(discount(10), before, { otherFiles: after })
    assert.deepEqual(
      comparison.items.map((i) => [i.id, i.kind, i.expected, i.isChange]),
      [
        ['a', 'removed', null, false],
        ['c', 'added', null, false],
      ],
    )
    assert.equal(comparison.items[0].b, null)
    assert.deepEqual([comparison.summary.compared, comparison.summary.differs], [1, 2])
    assert.equal(comparison.relation, 'same_rules_same_engine')
    assert.equal(comparison.a.source, 'decision_table')
    // A one-shot iterable of files is read once and given to both sides.
    const once = discount(10).diff(discount(15, true), (function* files() {
      yield cases()
    })())
    assert.equal(once.summary.unexpected, 3)
    assert.ok(once.hasUnexpectedChanges)
    assert.equal(once.summary.removed, 0)
    assert.equal(once.b.summary.total, 5)
  })

  test('limits for each side, and cancel', () => {
    const comparison = discount(10).diff(discount(15), cases(), { limits: { maxResults: 5 }, otherLimits: { maxResults: 2 } })
    assert.deepEqual({ ...comparison.a.limits }, { maxResults: 5, maxSteps: null })
    assert.deepEqual({ ...comparison.b.summary.interrupted }, { reason: 'max_results', remaining: 3 })
    assert.ok(comparison.isPartial && !comparison.isComplete)
    assert.equal(comparison.summary.notCompared, 3)
    let asked = 0
    const stopped = discount(10).diff(discount(15), cases(), {
      cancel: () => {
        asked += 1
        return asked > 7
      },
    })
    assert.equal(asked, 8)
    assert.deepEqual({ ...stopped.b.summary.interrupted }, { reason: 'cancelled', remaining: 3 })
    assert.ok(stopped.isPartial && stopped.b.isPartial && !stopped.a.isPartial)
    // One synchronous call never sees a later abort: give cancel a deadline instead.
    assert.throws(() => discount(10).diff(discount(15), cases(), { signal: new AbortController().signal }), TypeError)
    const unlimited = discount(10).diff(discount(15), cases(), { limits: { maxSteps: 1 }, otherLimits: {} })
    assert.deepEqual({ ...unlimited.b.limits }, { maxResults: null, maxSteps: null })
  })

  test('a cancel that throws stops both sides, and its error is thrown', () => {
    let asked = 0
    assert.throws(
      () =>
        discount(10).diff(discount(15), cases(), {
          cancel: () => {
            asked += 1
            throw new RangeError('the deadline service is down')
          },
        }),
      RangeError,
    )
    assert.equal(asked, 1, 'both sides stop at the first answer')
  })

  test('arguments are checked', () => {
    const bundle = new Bundle(discount(10), { id: 'acme/d', revision: '1' })
    assert.throws(() => discount(10).diff(bundle, cases()), { name: 'TypeError', message: /Bundle\.diff.*bundle\.rules .*a\.compare\(b\)\.relation/ })
    assert.throws(() => discount(10).diff('rules', cases()), { name: 'TypeError', message: /RuleSet or a DecisionTable/ })
    assert.throws(() => bundle.diff(discount(10), () => ''), { name: 'TypeError', message: /compared with a Bundle.*bundle\.rules\.diff/ })
    assert.throws(() => discount(10).diff(discount(15), cases(), { cancel: 1 }), TypeError)
    assert.throws(() => discount(10).diff(discount(15), cases(), { statistics: 1 }), TypeError)
    assert.throws(() => discount(10).diff(discount(15), cases(), { rulesetDigest: true }), TypeError)
    assert.throws(() => discount(10).diff(discount(15), cases(), { limits: { maxResults: -1 } }), RangeError)
    assert.throws(() => discount(10).diff(discount(15), cases(), { otherLimits: { maxSteps: 1.5 } }), { name: 'RangeError', message: /otherLimits\.maxSteps/ })
    assert.throws(() => discount(10).diff(discount(15), cases(), { otherLimits: { maxExplained: 1 } }), TypeError)
  })

  test('two bundles carry their comparison; a conflict throws before anything runs', () => {
    const content = dumps(cases().cases)
    const old = new Bundle(discount(10), { id: 'acme/d', revision: '1', cases: [{ path: 'cases/c.json', content }] })
    const next = new Bundle(discount(15), { id: 'acme/d', revision: '2', cases: [{ path: 'cases/c.json', content }] })
    const comparison = old.diff(next, () => content)
    assert.deepEqual({ ...comparison.bundles, differences: [...comparison.bundles.differences] }, { ...old.compare(next), differences: [...old.compare(next).differences] })
    assert.equal(comparison.a.bundle.revision, '1')
    assert.equal(comparison.summary.changed, 2)
    assert.deepEqual(
      old.diff(next, () => content, { otherRead: () => new TextEncoder().encode(content) }).items.map((i) => i.id),
      ['seven', 'nine'],
    )
    const conflict = new Bundle(discount(15), { id: 'acme/d', revision: '1', cases: [{ path: 'cases/c.json', content }] })
    assert.throws(() => old.diff(conflict, () => content), { code: 'decision_mismatch' })
    assert.equal(old.compare(conflict).relation, 'conflict')
  })

  test('decimal outputs come back as decimals', () => {
    const old = new RuleSet([new Rule('vip', F.years.gt(5), { rate: decimal('0.10') })])
    const next = new RuleSet([new Rule('vip', F.years.gt(5), { rate: decimal('0.15') })])
    const [item] = old.diff(next, new Cases([new Case('x', { years: 7 })])).items
    assert.equal(String(item.b.decision.output.rate), '0.15')
    assert.deepEqual(item.toJSON().b.output, { rate: { $decimal: '0.15' } })
  })
})

describe('statistics', () => {
  test('of a run, of each side, and through the native layer', () => {
    const run = discount(10).test(cases(), { statistics: true })
    const { statistics } = run
    assert.ok(statistics instanceof Statistics)
    assert.deepEqual([statistics.cases, statistics.decisions], [5, 5])
    const [vip] = statistics.rules
    assert.deepEqual([vip.name, vip.selected, vip.fired, vip.notFired, vip.unknown, vip.constant], ['vip', 2, 2, 2, 1, null])
    const [condition] = vip.conditions
    assert.deepEqual([condition.trueCount, condition.falseCount, condition.unknownCount, condition.constant], [2, 2, 1, null])
    assert.deepEqual([condition.count('true'), condition.count('unknown')], [2, 1])
    assert.throws(() => condition.count('maybe'), RangeError)
    assert.equal(statistics.outputs, null)
    const selected = statistics.measure('rule_selected')
    assert.deepEqual([selected.covered, selected.total], [1, 1])
    assert.equal(statistics.measure('later_measure'), null)
    assert.ok(String(run).endsWith(String(statistics)))
    assert.deepEqual(statistics.toJSON(), run.toJSON().test_run.statistics)
    assert.match(statistics[INSPECT](), /^Statistics\(5 cases, 1 rule\)$/)
    assert.equal(discount(10).test(cases()).statistics, null)
    const comparison = discount(10).diff(discount(15), cases(), { statistics: true })
    assert.deepEqual(comparison.a.statistics.toJSON(), statistics.toJSON())
    assert.ok(comparison.b.statistics instanceof Statistics)
    const iterated = discount(10).iterTest(cases(), { statistics: true })
    assert.equal([...iterated].length, 5)
    assert.deepEqual(iterated.testRun().statistics.toJSON(), statistics.toJSON())
    const document = native.Document.read(dumps(discount(10)))
    const json = JSON.parse(document.test([{ cases: native.Document.read(dumps(cases().cases)) }], { statistics: true, format: 'json' }))
    assert.equal(json.test_run.statistics.cases, 5)
    assert.throws(() => discount(10).test(cases(), { statistics: 'yes' }), TypeError)
    assert.throws(() => document.test([], { statistics: 'yes' }), TypeError)
  })

  test('of a table with output values and a constant row', () => {
    const table = new DecisionTable(['years', "THEN band IN ('gold', 'silver', 'none')"], [['> 5', "'gold'"], ['> 2', "'silver'"], ['-', "'none'"]], { hitPolicy: 'FIRST' })
    const run = table.test(new Cases([new Case('a', { years: 7 }), new Case('b', { years: 0 })]), { statistics: true })
    const [band] = run.statistics.outputs
    assert.equal(band.output, 'band')
    assert.deepEqual(
      band.values.map((v) => [v.value, v.selected]),
      [
        ['gold', 1],
        ['silver', 0],
        ['none', 1],
      ],
    )
    assert.equal(band.values[1].pointer, '/decision_table/outputs/0/values/1')
    const last = run.statistics.rules[2]
    assert.deepEqual([last.row, last.constant, last.conditions.length], [2, 'true', 0])
    assert.deepEqual([...run.statistics.measure('output_value').missed].map((m) => ({ ...m })), [
      { pointer: '/decision_table/outputs/0/values/1', output: 'band', value: 'silver' },
    ])
    assert.equal(run.statistics.measure('rule_not_fired').unreachable, 1)
  })
})
