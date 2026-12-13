# Conformance vectors

The vectors in this directory are the executable form of the specification
(`spec/`). The Rust core and every binding run all of them, and must produce
exactly the expected output (`CLAUDE.md`, invariant 5). When a vector and an
implementation disagree, the spec decides which one is wrong.

```text
conformance/
  vectors/<area>/<topic>.json   the vectors, grouped by spec area
  tools/check.py                the vector checker
  tools/decimal_vectors.py      the decimal oracle: writes and checks vectors
  tools/canonical_vectors.py    the canonical-bytes oracle: writes and checks vectors
  tools/test_run_vectors.py     writes and checks the case runner's vectors (tests/)
  tools/statistics_vectors.py   writes and checks the statistics vectors (tests/statistics.json)
  tools/comparison_vectors.py   writes and checks the comparator's vectors (comparison/)
  tools/report_vectors.py       writes and checks the report vectors (report/), from those of tests/, comparison/ and audit/
```

## Vector files

A vector file is a JSON document:

```json
{
  "version": 1,
  "area": "ast",
  "vectors": [
    {
      "id": "ast/truth/and-false-unknown",
      "spec": ["ast.md#truth-values"],
      "description": "FALSE and UNKNOWN is FALSE, without a reason",
      "given": { "kind": "condition", "condition": { "...": "..." }, "input": { "a": false } },
      "expect": { "result": { "...": "..." } }
    }
  ]
}
```

- `version`: the version of this vector format, `1`. It is independent of the
  JSON format version, which appears in the documents inside the vectors.
- `id`: unique across all files, `<area>/<topic>/<name>`, lowercase with
  hyphens. An id never changes meaning; a vector that becomes wrong is fixed or
  removed, and its id is not reused.
- `spec`: the spec sections the vector checks, as `<file>#<heading anchor>`
  (GitHub's anchors: lowercase, spaces as hyphens, punctuation dropped).
- `description`: one sentence saying what the vector shows.
- `given` and `expect`: below. All values inside them use the JSON format's
  encoding (`spec/json-format.md`, *Values*).

## What is given

`given.kind` says what the runner does:

| Kind | Given | Runner calls | Expected |
|---|---|---|---|
| `read` | `text` (a JSON text, for lexical cases), `yaml` (a YAML text, `json-format.md`, *YAML*), `bytes` with `syntax` (a text's bytes as an array of ints from 0 to 255, for bytes that are not UTF-8, read in that syntax: `json`, `yaml`, `text` or `csv`) or `document`; `ruleset` when reading a decision; optional `limits` (`max_size` in bytes, `max_nesting`, `max_depth`, `max_table_size`, `max_path_segments`); optional `current_engine` (below) | the document reader | `document`: the canonical form that is read back, or `error` |
| `condition` | `condition` (a condition node), `input` (a data value), optional `logic` and `strict` | `evaluate_tree` (`spec/ast.md`, *Evaluating one node*) | `result`: its result tree, or `error` |
| `value` | `value` (a value node), `input`, optional `strict` | `evaluate_value_tree` | `result`: its result tree, or `error` |
| `evaluate` | `ruleset` (a rule set document's content), and `input` or `inputs` (a batch); optional `limits` (`max_values`, `spec/data-model.md`, *Reading native data*, *Limits*) | `evaluate`, or its batch form | `decision`, or `decisions` for a batch, or `error` |
| `explain` | `ruleset`, `input` | `evaluate`, then `explain` | `decision` (which `at` pointers refer to) and `explanation`, optionally `text` (the exact text of `explain()`), or `error` |
| `summary` | `ruleset` | `summary` | `summary`, and optionally `text` |
| `tool` | `rulesets` (an object: each name with a rule set document's content; none for an empty catalog), `tool`, and `arguments` (JSON) or `arguments_text` (JSON text, for texts a vector cannot hold, such as repeated keys) | the tool call on a catalog of those rule sets (`spec/agents.md`) | `output`: the result, or `error`: the tool error |
| `canonical` | `document` (a condition, rule, rule set or decision table document), or `text` (its JSON text, for lexical cases) | the reader, then the document's canonical bytes and digest, and the digest of the rule set it gives (`spec/json-format.md`, *Canonical bytes*, *Digests*) | `canonical`: the exact canonical bytes as UTF-8 text, compared as a string; `digest`; `ruleset_digest`, absent for a condition |
| `bundle` | `document` (a rule set or decision table document: the rules), `id`, `revision`; optional `cases` (an array of `{"path", "text"}`: each case file's path and content as UTF-8 text) and `limits` (any of the six that a bundle records, `spec/bundles.md`, *Engine*) | make a bundle of the rules with this engine (`spec/bundles.md`, *Making a bundle*), write it, and read it back | `document`: the bundle, whose `engine.version` the runner first sets to its own engine's; or `error` (its `code` only) |
| `bundle_compare` | `a`, `b`: two bundle documents | read both, then compare `a` with `b` (`spec/bundles.md`, *Comparing bundles*) | `comparison`: `relation`, `identical` and `differences` |
| `audit` | `document` (a rule set, decision table, bundle or rule document, or one without rules); optional `limits` (`max_terms`, `max_steps`, `spec/audit.md`, *Limits*) and `ruleset_digest` (`true`: ask for the digest in the report) | `audit_document` (`spec/audit.md`, *Documents*) | `audit`: the report without the `message` and `witness` of each diagnostic (below); or `error` |
| `test_run` | `document` (a rule set, decision table or bundle document: the rules); `cases` (a case file document, run without a path) or `files` (an array of `{"path", "text"}`: case files with their paths and contents as UTF-8 text, in order; for a bundle, the files it names, looked up by path); optional `limits` (`max_results`, `max_steps`, `max_explained`), `cancel_after` (an int: the run is given a cancel callback that says so when it is asked after that many results) and `ruleset_digest` (`true`) | run the cases against the rules (`spec/tests.md`, *Running cases*): from a bundle, its case files checked against their digests | `test_run`: the test run, with each error (a result's `error`, and the `actual` of an `error` mismatch) written with its code and compared fields only, and `engine.version`, which the runner first sets to its own engine's |
| `statistics` | as `test_run`, without `cancel_after` and `ruleset_digest` | run the cases against the rules gathering statistics (`spec/tests.md`, *Statistics*) | `statistics`: the run's statistics, compared as they are |
| `test_comparison` | `a`, `b`: two sides, each with `document` (a rule set, decision table or bundle document), `cases` or `files` as in `test_run`, and optional `limits` (`max_results`, `max_steps`); optional `max_explained` (5 when absent) and `cancel_after` (an int: the comparison is given a cancel callback that says so when it is asked after that many items, side `a`'s first) | compare side `a` with side `b` (`spec/comparison.md`): two bundles with `Comparator::for_bundles` and each bundle's case files, checked against their digests | `test_comparison`: the comparison, with the `error` of each side of an item written with its code and compared fields only, and each side's `engine.version`, which the runner first sets to its own engine's; or `error`, for two bundles in conflict |
| `report` | `document` (a rule set, decision table or bundle document: the rules reported on); optional `test_run` (as a `test_run` vector's `given`, without `kind`, plus `statistics`: `true`; its `document` is the report's unless it gives one), `test_comparison` (as a `test_comparison` vector's `given`, without `kind`), `audit` (an object with an `audit` vector's optional `limits` and `ruleset_digest`), `limits` (`max_details`, `max_listed`) and `title` | make each part as the vectors of its kind do (the audit with `audit_document`), then a report of the rules of `document` holding them (`spec/presentation.md`) | `report`: the report, with the errors of its parts written with their codes and compared fields only, each part's `engine.version` set to the runner's engine, and its audit's diagnostics without `message` and `witness`, as for the vectors of each kind; or `error`, for a part that is not of the rules (`decision_mismatch`) |
| `draw` | `format` (`dot`, `mermaid`, `html` or `html_fragment`), `document` (a condition, rule, rule set or decision table document); optional `input`, with a rule set or a table; optional `limits` (`max_diagram_size`) | `draw_document` (`spec/visual.md`); with an `input`, the rule set (or the table's rule set) evaluates it, and the runner draws the decision's explanation for a rule set (`draw_explanation`), and the table with the decision for a table (`draw_document` with the decision) | `diagram`: the exact text, compared as a string, or `error` (`code` and `name`) |

Optional flags such as `strict` are omitted when false. A bundle's `engine.version`
says which engine made it, and a reader verifies the contract of a bundle of
its own engine only (`spec/bundles.md`, *Contract*), so the vectors never name
a real version: the bundles of other engines name pre-release versions such as
`1.0.0-conformance.1`, which no build has, and a `read` vector with
`"current_engine": true` holds a bundle of the engine that runs it: the runner
sets `engine.version` of `given.document` and of `expect.document` to its
engine's version (`cr_version()`, `cleanrules.__version__`, ...) before
running it. A `bundle` vector does the same with `expect.document`. A `condition` vector's
`logic` is a logic in its JSON form (`spec/json-format.md`, *Logics*): a name,
or an object with the name, a parameter and a complement. Until the bindings
evaluate one node under a graded logic (task J.1b), only the core runs the
vectors whose `logic` is not `"boolean"` (`ast/logics.json`); every binding's
runner, the C ABI's and the C++ one skip them on every route, counting and
listing them. An `evaluate` vector
with `limits` checks `max_values`, which bounds what is read from native data
only: runners run it with the language's native data (`native:<id>`) and skip
it in their JSON runs, and the core, C ABI and C++ runners, which have no
native data, skip it and count the skips. An `error` holds the
error's `code` and the compared context fields that apply, such as
`{"code": "missing_field", "rule": "vip", "path": ["customer", "age"]}`;
runners compare errors as `spec/errors.md` (*Comparing errors*) says.

## Comparing

Runners compare the actual output with `expect` as parsed JSON trees, as
`spec/json-format.md` (*Comparing documents*) defines: objects by their
members whatever their order (*Objects*), arrays item by item in order, numbers
by lexical class and exact value, and the sign of a float zero
(use `copysign` or its equivalent: `-0.0 == 0.0` in most languages). Some parts are not compared,
because the spec says that they are informative:

- `detail` in reasons is removed from both sides before comparing;
- any two opaque values (`{"$opaque": ...}`) are equal, whatever their type
  name;
- errors are compared by code and compared fields only (`spec/errors.md`).
- in `audit` vectors, the `message` and the `witness` of each diagnostic are
  removed from the actual report before comparing. The runner checks each
  witness instead, with the rule set's own evaluation, as `spec/audit.md`
  (*Witnesses*) says: an `overlap` of severity `error` raises
  `hit_policy_error` naming both its rules; any other `overlap` gives a
  decision in which both fire; a `gap` gives a decision in which no rule
  fires; and those two codes, and only those, have one;
- in `test_run` vectors, the runner sets `engine.version` of the expected
  test run to its engine's version (`cr_version()`,
  `cleanrules.__version__`, ...), as for bundles of the current engine; each
  error of the actual test run (a result's
  `error`, and the `actual` of a mismatch of the key `error`) keeps only its
  code and the compared fields of `spec/errors.md` (*Comparing errors*);
  explanations are compared exactly, as `explain` vectors compare their
  `text`;
- in `tool` vectors, an agent error (a tool error, or the `error` of a
  `validate` result) must have a non-empty `hint`, and is compared on every
  member of its JSON form except `message`, `hint`, `cause`, `node`,
  `operation` and `reason`, which are dropped from the actual error: so
  `pointer`, `name` and `available` are compared too.

Runners must parse the vectors without losing what is compared. A generic
parser that turns `1.0` into `1` or reads integers through floats cannot be
used as is: JavaScript needs a lossless parser (or `JSON.parse` with access to
the source text), and Go a decoder with `UseNumber`. Member order is never
compared, so a parser may reorder object members (plain JavaScript objects
move integer-like keys such as `"10"` first, and Go's `map[string]any` has no
order).

A runner reports every failing vector with its id, the expected and the actual
output, never stopping at the first one.

## Runners

- **Core**: `cargo test -p cleanrules --test conformance` reads the documents
  and data with the core's own JSON reader, and runs the `draw` vectors.
- **Python**: `cd bindings/python && uv run pytest tests/test_conformance.py`
  runs every vector through the binding's JSON entry points (`json:<id>`) and,
  except the `read` vectors other than those of bundles, with native Python data and the Python API
  (`native:<id>`).
- **C ABI**: `cargo test -p cleanrules-ffi --test conformance` runs every
  vector through the C functions, from JSON and from native `cr_value`s;
  `draw` vectors through `cr_document_draw` and the function of the
  document's content (`cr_node_draw`, `cr_rule_draw`, `cr_ruleset_draw`,
  `cr_decision_draw`).
- **Canonical bytes**: every runner (core, C ABI, Python, C++, JavaScript in
  Node, wasm and Deno, Java, Scala and Go) runs the `canonical` vectors: the
  bytes are compared exactly, as a string, after a strict UTF-8 decoding. The
  JSON route reads the document with the language's reader; where a binding
  builds documents in code, its native route also builds the condition, rule
  or rule set from the vector's document (a decision table is read). Erlang
  has no conformance runner yet (task N.4).
- **Bundles** (`spec/bundles.md`): the `read` and `canonical` vectors of
  bundles go through each runner's document reader like the others, and the
  core, C ABI, Python and JavaScript runners also make bundles (`bundle`) and
  compare them (`bundle_compare`). The C++, Java, Scala and Go APIs have no
  bundles of their own yet (they are beta, `docs/PLAN.md`, R.5): their
  `Loads`/`loads` refuse a bundle with `unsupported` once the core has read
  it, so the vectors that read a bundle with an error still run there. C++
  reads bundles as `cr::document` and Java's native layer as
  `ffi.Document`, so they also run the `read` vectors of bundles (C++ with
  `current_engine` too) and Java and Scala every `canonical` vector of a
  bundle through `ffi.Document`. What they cannot run (making and comparing
  bundles; the vectors with `current_engine` in Go, Java and Scala; reading a
  bundle without an error in Go and in the idiomatic Java and Scala routes) is
  counted and skipped with the reason `bundle`.
- **Audits** (`spec/audit.md`): the core's runner runs the `audit` vectors,
  and so do the command line's tests (`crates/cli/tests/conformance.rs`),
  through `cleanrules audit --format json`, with the `draw` vectors that draw
  a document. The Python and JavaScript runners (Node, wasm and Deno) run
  them on both routes: `json` audits the document with the core's
  `audit_document` (`_audit` in Python, `Document.audit` in JavaScript) and
  evaluates each witness from its JSON with the rule set the document gives
  (a table's compiled one); `native` audits a rule set built in code, or a
  table read, with `RuleSet.audit` or `DecisionTable.audit`, evaluates each
  witness as native data, and checks the report's attributes against its
  JSON form. Both check each witness as *Comparing* says, an `error` overlap
  by a `hit_policy_error` that names both rules. The idiomatic APIs audit
  rule sets and decision tables only, so the native route skips the vectors
  whose document holds anything else (a bundle, a rule, a condition or a
  case file; `audit_document` in the JavaScript report), which the `json`
  route runs. Java, Scala, Go and C++ are beta and do not audit yet: the C
  ABI, C++, Java, Scala and Go runners skip them in every route, count them
  and say why (`audit` in the Go and JVM reports).
- **Test runs** (`spec/tests.md`, *Running cases*): the core's runner runs
  the `test_run` vectors, and so do the Python and JavaScript runners (Node,
  wasm and Deno) on both routes: `json` runs the vector's documents through
  the core (`_test_run` in Python, `Document.test` of the native layer in
  JavaScript), `native` runs case files built in code (`Expectation`, `Case`,
  `Cases`, `CaseFile`) with `iter_test`/`iterTest` of a rule set built in
  code, a table or a bundle read, and checks the `TestRun`'s members against
  its JSON form. Both reduce each error to
  its compared fields, as the core's runner does. Java, Scala, Go and C++ are
  beta and do not run cases yet: the C ABI, C++, Java, Scala and Go runners
  skip them in every route, count them and say why (`test_run` in the Go and
  JVM reports). The
  vectors are written by `tools/test_run_vectors.py` (`--write`; `--check` in
  CI), whose expected results are written by hand from the spec; it computes
  only the digests of case files and bundles, with the canonical-bytes
  oracle.
- **Statistics** (`spec/tests.md`, *Statistics*): the core's runner runs the
  `statistics` vectors, and so do Python and JavaScript (Node, wasm, Deno) on
  both routes: `json` through the core's document path (`_test_run` with
  `statistics`, `Document.test` with `statistics`), `native` through
  `iter_test`/`iterTest` with `statistics` of rules and case files built in
  code, checking each member of the `Statistics` objects against their JSON
  form. The C ABI, C++, Java, Scala and Go runners skip them in every route,
  count them and say why (`statistics` in the Go and JVM reports). They are
  written by `tools/statistics_vectors.py` (`--write`; `--check` in CI):
  every count is written by hand from the spec, and the script derives only
  the coverage from the counts, with the table of measures.
- **Test comparisons** (`spec/comparison.md`): the core's runner runs the
  `test_comparison` vectors, and so do the command line's tests
  (`crates/cli/tests/conformance.rs`) through `cleanrules diff --format
  json`, but those `diff` cannot give, which they count and skip: a cancel
  callback, limits on one side only, or two sides that are not both bundles
  running different case files. Python and JavaScript (Node, wasm, Deno) run
  them on both routes. Python's `json` route reads both sides' documents in
  the core (`_test_comparison`); JavaScript's reads them with `loads` and
  `CaseFile.read` and compares with `diff` (the native layer has no
  `Document.diff`). The `native` routes build the rules and case files in
  code and compare with `diff`, side `b`'s limits as
  `other_limits`/`otherLimits` when they differ, checking each member of the
  `TestComparison` objects against their JSON form. Both reduce each side's
  error to its compared fields. Java, Scala, Go and C++ are beta: the C ABI,
  C++, Java, Scala and Go runners skip them in every route, count them and
  say why (`test_comparison` in the Go and JVM reports). The vectors are
  written by `tools/comparison_vectors.py` (`--write`; `--check` in CI),
  whose expected comparisons are written by hand from the spec; it computes
  only the digests of case files and the rule set digests, with the
  canonical-bytes oracle.
- **Reports** (`spec/presentation.md`): the core's runner runs the
  `report` vectors; the C ABI, Python, C++, JavaScript (Node, wasm, Deno),
  Java, Scala and Go runners, and the command line's, skip them in every route, count them and
  say why (`report` in the JavaScript, Go and JVM reports), until a binding
  makes reports (task T.9c). They are written by `tools/report_vectors.py`
  (`--write`; `--check` in CI), which takes the `given` of `test_run`,
  `test_comparison`, `statistics` and `audit` vectors and makes each
  expected report from their expected parts by the selection and status
  rules of the spec, implemented in the script on their own: the results
  that did not pass, and the items with the unexpected changes first, cut
  into the detailed, the listed and the omitted; and the status of each part
  and of the report.
- **Diagrams in the bindings**: until each binding draws diagrams (phase V.2),
  the Python, C++, JavaScript, Java, Scala and Go runners skip the `draw`
  vectors, count them and state the reason (`diagram` in the JavaScript, Go
  and JVM reports); the text they would give is the core's, which the core and
  C ABI runners check.
- **C++**: `ctest --test-dir build/cpp -R conformance`, after configuring
  `bindings/cpp` with CMake, runs every vector through `cleanrules.hpp` with
  the JSON entry points and the overloads that throw (`json:<id>`; `read`
  vectors also with `error_info`) and, except the `read` vectors, with input
  built by the value constructors and the `error_info` overloads
  (`native:<id>`). Rule sets and nodes are read from their JSON in both runs:
  the C++ API builds them from documents and text only. It compares with a
  lossless JSON parser of its own (`bindings/cpp/tests/json.hpp`).
- **JavaScript**: `npm --prefix bindings/js test` (the Node addon),
  `run test:wasm` and `run test:deno` (the WebAssembly module, in Node and
  Deno) run every vector through the native layer's JSON entry points
  (`json:<id>`; decisions also through its readers) and through the idiomatic
  API with native JavaScript data (`native:<id>`): conditions, rules and rule
  sets are built in code and checked against the core's reading of the same
  JSON, results are compared as the values given back to JavaScript
  (`spec/data-model.md`, which lets a float holding an integer come back as an
  int, and a map's integer-like keys come first), and the same native data
  also goes through the native layer, whose JSON is compared exactly. `read`
  vectors go through `loads`, `dumps`, `ruleFromText`, `DecisionTable` and
  `readDecision`. `JSON.stringify` of what `toJSON()` gives is checked too,
  and read back with `loads` and `readDecision`. Grids are native data, so
  `table_grid` vectors have no JSON run; skips and inexact native inputs are counted and listed. It compares
  with a lossless JSON reader of its own (`bindings/js/test/support/json.js`).
- **Java**: `cd bindings/jvm && ./gradlew test` (alone:
  `--tests '*ConformanceTest'`) runs every vector through the native layer
  (`io.github.cleanrules.ffi`) with JSON text (`json:<id>`; decisions also
  through its readers) and through the idiomatic API with Java data
  (`native:<id>`): conditions, rules and rule sets are built in code and
  checked against the core's reading of the same JSON, inputs are Java values
  (`Long`, `Integer`, `Short` or `BigInteger` in turn, `Double`, `BigDecimal`,
  `LocalDate`, `LocalDateTime`, `Instant`, `OffsetDateTime` or `ZonedDateTime`
  in turn for `Z`, `ZonedDateTime` in a zone, lists, `LinkedHashMap`), results
  are compared as the values given back to Java (`spec/data-model.md`, which
  gives a decimal infinity back as a `Double` infinity and a datetime in a
  zone Java does not know at its offset) and as their `toJson()`, and the same
  Java data also goes through the native layer, whose JSON is compared
  exactly. `read` vectors go through `Documents.loads`, `dumps`,
  `ruleFromText`, `DecisionTable` and `RuleSet.readDecision`. Grids are Java
  data, so `table_grid` vectors have no JSON run; skips are counted and listed
  in `java/build/reports/conformance/conformance.txt`. It compares with a
  lossless JSON reader of its own (`bindings/jvm/java/src/testFixtures/java/io/github/cleanrules/tests/TestJson.java`).
- **Scala**: `cd bindings/jvm && ./gradlew test` also runs every vector
  through the Scala layer (`scala:<id>`; alone:
  `./gradlew :scala:test --tests '*ScalaConformanceSuite'`), with the Java
  runner's engine (the Java project's test fixtures): conditions, rules and
  rule sets built with `F`, the operators, `Rule(...)` and `RuleSet(...)` and
  checked against the core's reading of the same JSON; inputs as Scala data
  (`Long`, `Int` or `BigInt` in turn, `Double`, `BigDecimal`, `java.time`,
  `None` for null, `Some`, `Vector`, `List`, `Array`, `VectorMap`, `ListMap`,
  `SeqMap`, a plain `Map` when the keys are sorted, case classes); results
  compared as the Scala values given back (`spec/data-model.md`) through the
  layer's case classes and as their `toJson`. `read` vectors go through
  `loads`, `dumps`, `ruleFromText`, `DecisionTable(...)` with Scala cells
  (grids included) and `readDecision`. Skips are counted and listed in
  `scala/build/reports/conformance/conformance.txt`.
- **Go**: `cd bindings/go && go test -count=1 ./...` (alone:
  `go test -count=1 -run '^TestConformance' .`) runs every vector with JSON
  text (`json:<id>`: `Loads`, `Dumps`, `ReadDecision`, and the package's
  unexported JSON entry points for inputs, as Python's private ones; decisions
  also through their methods) and with Go data (`native:<id>`): conditions,
  rules and rule sets are built in code and checked against the core's
  reading of the same JSON; inputs are Go values (every integer type,
  `big.Int`, `float32` and `float64`, `Decimal`, `Date`, `DateTime`,
  `time.Time`, slices, arrays, maps and structs, named types and pointers, in
  turn); results are compared as the Go values given back
  (`spec/data-model.md`, which gives a map back as a `map[string]any`, the zone `UTC`
  as `time.UTC` and a zone Go does not know at its offset) and as their JSON
  forms. `read` vectors go through `Loads`, `Dumps`, `RuleFromText`,
  `NewDecisionTable` and `ReadDecision`. Grids are Go data, so `table_grid`
  vectors have no JSON run, and the vector with a limit of 0 has no Go run (0
  keeps the default in Go); skips are counted and listed in
  `bindings/go/build/reports/conformance.txt`. It compares with a lossless
  JSON reader of its own (`bindings/go/conformance_json_test.go`).
- **`tool` vectors** (the tools for agents, `spec/agents.md`) run in the core
  and in Python (`cleanrules.Catalog`, with rule sets read from JSON and
  arguments as JSON text in `json:<id>`, and with rule sets built with the
  Python API and arguments as Python data in `native:<id>`). The C ABI, C++,
  JavaScript, Java, Scala and Go runners do not have the tools yet: they skip
  these vectors in every route, count them and say why (`docs/PLAN.md`, O.1).
- **Each binding** runs every vector twice: once through its JSON entry points,
  and once converting `input` into the language's native data (with the
  conversions of `spec/data-model.md`: floats as floats, with `cr.float` in
  JavaScript, decimals as the language's decimal, maps as the language's map)
  and calling the idiomatic API. The second run tests the binding's own code,
  its data conversion. Maps, like every object, are compared without regard to
  member order.

## Coverage

Every section of a normative spec document is cited by at least one vector,
directly or through one of its subsections. Exempt are the sections whose first
line is marked *Informative* or *Not checked by vectors* with the reason
(binding tests, the core's snapshot tests, a later phase); the exemption covers
their subsections. `check.py` checks this, and CI runs it.

## Tools

```bash
uv run --no-project --with jsonschema python conformance/tools/check.py
```

`check.py` validates every vector file against `vectors.schema.json` and the
spec's JSON Schemas, checks that ids are unique, that every cited spec section
exists and that every normative section is cited, sanity-checks the error
locations of `read` vectors, and validates the expected result of each `tool`
vector without an agent error against `spec/schemas/v1/agents.schema.json`.

## Where the vectors come from

The vectors in `vectors/generated/` (one vector per line) come from
hand-picked cases and cases generated with hypothesis; the others were written
from the spec. `vectors/ast/logics.json` is generated by `tools/fuzzy_vectors.py`
from fuzzytool, the reference of the fuzzy norms, with the rules the spec adds
(exact boundary conditions and intervals): `uv run --no-project --with
fuzzytool==0.7.0 python conformance/tools/fuzzy_vectors.py >
conformance/vectors/ast/logics.json`. `vectors/ast/decimals.json` and `vectors/ast/rounding.json` are generated by
`tools/decimal_vectors.py`, whose oracle follows `spec/ast.md` (*Decimal
arithmetic*, *Rounding*) and `spec/rules.md` (*`COLLECT` aggregates*) with
Python's exact rationals, independently of the core: `python3
conformance/tools/decimal_vectors.py --write`. With `--check`, which CI runs
next to `check.py`, it also recomputes every arithmetic node of every result
tree (`round` from its result's scale) and every aggregate of every decision
in all the vectors, so a hand-written or generated vector cannot disagree with
the arithmetic of the spec. `vectors/format/canonical.json`,
`vectors/format/digests.json` and `vectors/format/bundles.json` are generated by `tools/canonical_vectors.py`,
whose oracle lays out the canonical bytes of `spec/json-format.md`
(*Canonical bytes*) with Python's own JSON parser, float `repr` and
`decimal`, and hashes them with `hashlib`, independently of the core: `python3
conformance/tools/canonical_vectors.py --write`. With `--check`, which CI runs
too, it regenerates both files and recomputes every canonical text and digest
they hold. Vectors are added by hand, from the spec, and from the core's
property tests: a counterexample that `proptest` finds becomes a new vector.
