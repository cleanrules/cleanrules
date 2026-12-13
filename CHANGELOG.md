# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Case files and the case runner in Python and JavaScript (task T.9b, first
  part; [`spec/tests.md`](spec/tests.md)). Case files load as `Cases`
  (`load`/`loads`; `dump`/`dumps`, `canonical_bytes`/`canonicalBytes` and
  `digest` take them) with `Case` and `Expectation`, built through the core's
  constructors; `CaseFile` is one file given to a run (`CaseFile(cases,
  path=...)`, `CaseFile.read(content, path=..., format=...)` /
  `CaseFile.read(content, { path, format })`, `CaseFile.load(path)`), with
  its `path`, `digest`, and `cases` or `error`. JavaScript writes floats that
  hold integers as `{"$float": n}` in `toJSON()` (of `Cases`, `Case` and
  `Expectation`) and gives them back as `float(x)` in case files, so they
  stay floats; a part of a JavaScript expectation that is not checked is
  `undefined`, and only `output` takes `null` (nothing selected); Python
  gives `ExpectedOutput.NOTHING_SELECTED`, in expectations and in output
  mismatches, and fresh copies of every value on each access.
  `RuleSet.test`, `DecisionTable.test` and `Bundle.test` (a reader or, in
  Python, a directory; the core picks how many bytes to load, checks
  digests and reads under the bundle's limits) give an immutable `TestRun`
  (`summary`, `results` of `CaseResult` with `Mismatch`es, the header,
  `all_passed`/`allPassed`, `to_dict()`/`toJSON()`, the core's text through
  `str()`/`String()`; counts, `all_passed` and `is_current` are the core's),
  with `max_results`, `max_steps` and `max_explained` (JavaScript: `limits:
  { maxResults, maxSteps, maxExplained }`), a `cancel` callable asked
  between results (JavaScript also takes an `AbortSignal` as `signal`, seen
  when the caller awaits between results) and
  `ruleset_digest`/`rulesetDigest`. `iter_test`/`iterTest` give a `CaseRun`,
  an iterator over the core's owned cursor (`TestRunState`) with `cancel()`,
  `summary`, `remaining`, `is_finished`/`isFinished` and
  `test_run()`/`testRun()`; leaving a JavaScript `for...of` loop stops the
  run, a Python `break` leaves it where it is, and `test_run()` of a run not
  finished gives a partial, `cancelled` run. A `cancel` callback cannot read
  its own run (`TypeError`), and `cancel()` there stops it. Python releases
  the GIL while each case is evaluated and stops a `test()` on Ctrl-C.
  JavaScript's native layer gains `Document.test(files, options)`
  (`CaseFileInput`, `TestWriteOptions`), which writes the test run as text,
  JSON or YAML. The Python and JavaScript (Node, wasm, Deno) conformance
  runners run the `test_run` vectors and every `format/cases` vector on both
  routes. In the core, `CaseFile` is `Clone`, its cases shared (`Arc`).
- Comparing two versions and the statistics of a run in Python and
  JavaScript (task T.9b, comparator step; [`spec/comparison.md`](spec/comparison.md),
  [`spec/tests.md`](spec/tests.md), *Statistics*):
  - `diff(other, files, ...)` on `RuleSet`, `DecisionTable` and `Bundle`
    (`Bundle.diff(other, read, ...)`) compares side `a` (`self`) with side
    `b` over case files with the core's comparator and gives an immutable
    (frozen in JavaScript) `TestComparison`: `relation`, `bundles` for two
    bundles, the sides `a` and `b` (`ComparedRun`, with `ruleset_digest`,
    `outcomes` and `statistics`), `summary` (`TestComparisonSummary`, with
    `by_change`/`byChange` and the core's `compared` and `differs`, so that
    a gate can fail when no decision was checked, as `cleanrules diff`
    does), `items` (`ComparedItem` with `kind`, `expected`,
    `differences`, `unstated`, and each side's `CaseOutcome` and
    `CaseDecision`), `is_complete`/`isComplete`,
    `has_unexpected_changes`/`hasUnexpectedChanges`, `to_dict()`/`toJSON()`
    (the test comparison document) and the core's text through
    `str()`/`String()`. Options as for `test`, plus `other_files`/`otherFiles`
    (`other_read`/`otherRead` for bundles) and
    `other_limits`/`otherLimits` for side `b`; no `ruleset_digest`, since a
    comparison always carries both digests. Two bundles in conflict raise
    `decision_mismatch` before anything runs.
  - `cancel` (a callable) is asked before each item of either side, side
    `a`'s first: once it says so, or raises (its exception propagates), both
    sides stop and the comparison is partial. Each iterable of case files is
    read once and given to both sides (a generator works). There is no
    `iter_diff`/`iterDiff` (the core lists items only once both sides have
    run) and no JavaScript `signal` (one synchronous call never sees a later
    abort). Python releases the GIL while the core compares and stops both
    sides on Ctrl-C, which propagates.
  - Python: `ChangeKind`, `ChangedPart` and `Unstated` (`StrEnum`s, open
    sets), `ComparedRunLimits`, `OutcomeCounts`; JavaScript: their types in
    `index.d.ts` (`TestComparison.relation` excludes `'conflict'`), the
    classes `TestComparison` and `ComparedItem`, and `isPartial` on each side.
  - Statistics: the option `statistics` on `test`, `iter_test`/`iterTest` and
    `diff` (and `Document.test` of JavaScript's native layer) gives
    `TestRun.statistics` (and each side's `statistics`), an immutable
    `Statistics` (frozen in JavaScript) with `cases`, `decisions`, `rules`
    (`selected`, `fired`, `not_fired`/`notFired`, `unknown`, `constant`, and
    `conditions` with `true_count`/`trueCount`, `false_count`/`falseCount`,
    `unknown_count`/`unknownCount` and `count(truth)`), `outputs` and
    `coverage` (`measure`,
    `covered`, `total`, `unreachable`, `missed`), `measure(name)`, the core's
    text and `to_dict()`/`toJSON()`; Python adds `ConditionStatistics`,
    `RuleStatistics`, `OutputStatistics`, `OutputValueStatistics`,
    `Coverage`, `CoverageMeasure` and `Missed`.
  - The Python and JavaScript (Node, wasm, Deno) conformance runners run the
    `statistics` and `test_comparison` vectors on both routes.
- Reports (task T.5; [`spec/presentation.md`](spec/presentation.md)): in the
  Rust core, `report::Report` puts together a test run (with its
  statistics), a test comparison (the reported rules as side `b`) and an
  audit of one version of the rules, any of them, after checking that each
  is of those rules (`decision_mismatch` otherwise: rule set digest, source,
  bundle). `Report::new`, `for_table` and `for_bundle`, `with_test_run`,
  `with_test_comparison`, `with_audit`, `with_title`, `with_limits`
  (`ReportLimits`: `max_details`, 5, and `max_listed`, 100) and
  `with_fail_on` (the audit's threshold, `error` by default; `None` shows
  the audit for information); `test_run_problems()` and
  `test_comparison_problems()` give the problems of each part (`Problems`:
  the results that did not pass in run order, and the items with the
  unexpected changes first) cut into the detailed, the listed and the
  number omitted; `test_run_status()`, `test_comparison_status()`,
  `audit_status()` (`PartStatus`: `passed`, `failed`, or `informational`
  for an audit without threshold) and `passes()` (no part failed). It
  makes nothing itself: no case runs again. Written as the new output-only
  document `{"version": 1, "report": {...}}` (`format::write_report`,
  `format::write_report_as`; content key `report`, which readers reject
  with `unsupported`; JSON Schema `spec/schemas/v1/report.schema.json`),
  with the threshold (`fail_on`) and the verdict (`status`) and the parts in
  the order test run, test comparison, audit: the `test_run`,
  `test_comparison` and `audit` documents with their results or items cut
  to the detailed ones and the rest in `more_results` and `more_items`; as
  text (its `Display`, fixed by snapshots); and as one self-contained HTML
  file (`Report::to_html`): no script and no external resource (and a
  content security policy that forbids them), every text escaped,
  headings, tables with captions and scopes, statuses and coverage in
  words as well as colour, a dark palette for `prefers-color-scheme: dark`
  (diagram classes included), and the diagrams of the rules (the rule set's
  diagram and each rule's tree, or a table's grid) marked with the counts
  and coverage of the run (`covered`, `partly covered`, `not covered`;
  under a cell's `NOT`, the counts name the test they are of), found by
  their pointers under one base per report and bounded by
  `max_diagram_size` over all of them. 22 conformance vectors of the new
  kind `report` (`conformance/vectors/report/`), made by
  `conformance/tools/report_vectors.py` from the expected parts of the
  `test_run`, `test_comparison`, `statistics` and `audit` vectors, run by
  the core; the C ABI, Python, C++, JavaScript, Java, Scala and Go runners
  skip and count them until T.9c. Example: `docs/examples/report.rs`.
- `cases::TestRun::passes()` (complete, with a result, every result passed)
  and `cases::TestComparison::passes()` (no unexpected change, complete, and
  at least one item compared): the rules a command line exits on, in the
  core, which `cleanrules test`, `diff` and `report` and reports use.
- `cleanrules report` (task T.8b, the `report` part; [`spec/cli.md`](spec/cli.md),
  *`report`*): `cleanrules report [--compare <old>] [--audit] [--format
  text|json|html] [--output <path>] <rules> [<cases>...]` runs the cases as
  `test` does (with statistics), compares with `--compare`, audits with
  `--audit` (`--audit-max-terms`, `--audit-max-steps`), and writes the
  core's report; `--max-details` (also the runs' `max_explained`),
  `--max-listed`, `--max-results`, `--max-steps`, `--max-diagram-size` and
  `--title`. `--fail-on` is the audit's threshold, which the report shows
  (`never`: informational). Exit code `1` when a part fails (its cases as
  `test`, the comparison as `diff` (with the note `nothing_compared`), the audit at or
  above `--fail-on`); `--exit-zero` exits with `0` whatever the report
  says, without changing it. The binaries' smoke test runs it, and the
  example workflow `docs/examples/ci/cleanrules-audit.yml` keeps an HTML
  report of each test run as the artifact `cleanrules-report`.
- Statistics and coverage of a run (task T.10;
  [`spec/tests.md`](spec/tests.md), *Statistics*): in the Rust core,
  `cases::Runner::with_statistics(true)` counts, from each case's decision
  and before the next case is evaluated (no result tree is kept), how many
  times each rule was selected, fired (its condition `TRUE`, selected or
  not), did not fire or was unknown, and how many times each of its
  conditions was `TRUE`, `FALSE` or `UNKNOWN`: the tests of a rule set's
  conditions (every node other than `and`, `or` and `not`, located by a JSON
  Pointer, as the audit reads them) and the tests of a decision table's input
  cells (under a cell's `NOT`, its test, at the cell); for a table, also how
  many times each output value was given. Rules carry their pointer (the
  rule, or a table's row). A case whose evaluation raises an error counts
  only as a case. `Statistics::coverage()` gives, for each `CoverageMeasure`
  (`rule_selected`, `rule_fired`, `rule_not_fired`, `rule_unknown`,
  `condition_true`, `condition_false`, `condition_unknown`, `output_value`),
  the items reached, the items that can be reached, the `unreachable` ones
  (rules and tests that read no field, such as a catch-all row, cannot reach
  the measures of other truth values: they are left out of `total` and
  `missed`), and each `Missed` item with its pointer. They are the optional
  `statistics` member of a test run document (`TestRun::statistics`,
  `format::write_statistics`, schema in `test_run.schema.json`), end the test
  run's text, and are given as the run goes by
  `Runner::statistics(&TestRunState)` and `CaseRun::statistics()`; the run
  lays its counts out at its first result, in its `TestRunState`, so building
  a runner costs nothing more. 9 conformance vectors of the new kind
  `statistics` (`conformance/vectors/tests/statistics.json`, written by
  `conformance/tools/statistics_vectors.py`), which the binding runners skip
  and count until a binding gathers statistics; example
  `docs/examples/statistics.rs`.
- Comparing two versions of rules on the same cases (task T.4;
  [`spec/comparison.md`](spec/comparison.md)).
  - Rust API (`cleanrules::cases`): `Comparator` runs case files against two
    sides, `a` and `b`, each a `Runner` with its own limits
    (`Comparator::new`), or two bundles on their own case files
    (`Comparator::for_bundles`, or `with_bundles` for runners with limits),
    and gives a `TestComparison` (`compare`, `compare_until` to cancel both
    sides; `has_unexpected_changes`, `is_complete`, `is_partial`,
    `engine_limit_differences`). Its parts: `relation` (`Relation`, also
    `cases::Relation`: same or other rules by rule set digest, same or other
    engine by name, version and limits, so the two questions of
    `spec/bundles.md` stay apart); `bundles`, the `BundleComparison` of two
    bundles; each side as a `ComparedRun` (its test run's header with its
    `ruleset_digest`, its `TestRunLimits`, its summary and `OutcomeCounts`:
    `decisions`, `nothing_selected`, `with_unknown`, `error`); a
    `TestComparisonSummary`; and the listed `ComparedItem`s in comparison
    order, joined by path and id, each with a `ChangeKind`
    (`same_selection_other_output`, `other_selection_same_output`,
    `other_selection_other_output`, `other_unknown`, `error`, or a case
    `added` or `removed`), the `ChangedPart`s that differ (`selected`,
    `output`, `unknown`, `error`; errors by code and compared fields), why
    an unexpected change is unexpected (`Unstated`), and what each side gave
    (`CaseOutcome`, with a `CaseDecision` and its `SingleOutput`, or the
    error); a side whose runner gathers statistics (task T.10) carries them
    (`ComparedRun::statistics`). `TestComparison` is `Send + 'static` and
    `Comparator` is `Send + Sync`.
  - Expected changes add nothing to the case file format: a change is
    expected when side `b` passes a non-empty expectation that checks every
    part that differs, and for outputs names every payload key whose value
    differs (and states a switch between an output and none, or another
    number of outputs). A gone error is expected only by an expectation that
    states the new decision. Unexpected changes are explained first (the
    first `max_explained`, 5 by default, carry each side's
    `explanation_text`). A case one side cannot read the file of, did not
    reach because its run was interrupted, or whose file neither side can
    read, is not compared, never unchanged; a conflict (one bundle id and
    revision with other rules) is refused with `decision_mismatch`.
  - Format: output-only document `{"version": 1, "test_comparison": {...}}`
    (content key added to format version 1; readers give `unsupported`),
    with `format::write_test_comparison`, `write_compared_item` and
    `write_test_comparison_as` (JSON, YAML or the text fixed by snapshot
    tests), and JSON Schema `spec/schemas/v1/test_comparison.schema.json`
    with valid and invalid examples; kinds of change, parts and reasons may
    grow within version 1.
  - Conformance: 29 vectors of the new kind `test_comparison`
    (`conformance/vectors/comparison/`, written by
    `conformance/tools/comparison_vectors.py`), which the C ABI, Python,
    C++, JavaScript, Java, Scala and Go runners skip and count until T.9b;
    example `docs/examples/comparison.rs`.
- Case runner with incremental batches (tasks T.2 and T.3;
  [`spec/tests.md`](spec/tests.md), *Running cases*, *Test runs*): in the
  Rust core, `cases::Runner` (for a rule set, `Runner::for_table` and
  `Runner::for_bundle`) evaluates rules on the cases of `cases::CaseFile`s
  with `evaluate`, never calling an action, and gives one `CaseResult` per
  case, in run order: `passed`, `failed` with every `Mismatch` in the order
  of the expectation's keys (what was expected and what was given; an output
  asked of a decision without a single output fails with the reason "the
  decision has no single output (`<policy>`)"), or `error` with the error
  the case did not expect. An error never stops the run. Three names, the
  same in every language: `CaseFileRef` (a bundle's reference), `Cases` (a
  case file's content) and `CaseFile` (one file given to a run: its path, the
  digest of its bytes, and its cases or the error of reading it;
  `CaseFile::read`, `read_as`, `unreadable`, `bundle_files`, `bundle_file`,
  `case`). The core opens no files: a file the caller cannot open is the
  caller's error, or, with `CaseFile::unreadable`, that file's result. A case
  file that cannot be read is one error result with its path; a file whose
  path repeats an earlier one (or a second file without a path) is a
  `format_error` result, since a case is its path and its id; a bundle's case
  files are checked against their recorded digests (`decision_mismatch` at
  `/bundle/cases/<i>/digest`) and read under the bundle's recorded engine
  limits. The run keeps no result trees: each decision is reduced to what
  the expectation checks, and only the first `max_explained` failures with a
  decision (5 by default) carry `explanation_text`; `Runner::evaluate` and
  `Runner::explain` evaluate a case again. `Runner::iter` gives the results
  one at a time (`CaseRun`), and `Runner::next_result` drives the same run
  with an owned cursor, `TestRunState` (`Clone + Send`), for bindings that
  own their rules; a run is interrupted before an item by `TestRunLimits`
  (`max_results`, `max_steps`: one step per rule for each case) or by the
  caller (`CaseRun::cancel_when`, `CaseRun::cancel`, `Runner::stop`), and a
  run whose test run is asked for before its last result is partial
  (cancelled), never reported complete. A new output-only document,
  `{"version": 1, "test_run": {...}}`, additive in format version 1 (readers
  reject it with `unsupported`), with `engine` (name, version and the limits
  its case files were read with), `files` (each path and digest), `bundle`
  (id and revision, for a bundle's cases), an optional `ruleset_digest`
  (`TestRun::with_ruleset_digest`), its JSON Schema
  `spec/schemas/v1/test_run.schema.json`, `format::write_test_run`,
  `format::write_case_result` and `format::write_test_run_as` (JSON, YAML or
  the text the command line will print, fixed by snapshot tests). Mismatch
  keys may grow within the version (`ExpectationKey` is non-exhaustive);
  statuses are closed. 28 conformance vectors of a new kind, `test_run`,
  written by `conformance/tools/test_run_vectors.py` (checked in CI) and
  run by the core's runner; the C ABI, Python, C++, JavaScript, Java, Scala
  and Go runners skip and count them until the bindings run cases (T.9b).
  Example: `docs/examples/test_run.rs`.
- The command line `cleanrules` (task T.8a; new crate `crates/cli`,
  package `cleanrules-cli`; [`spec/cli.md`](spec/cli.md)): `cleanrules
  validate <file>` (what a document holds, with its rule set's summary, or
  why it does not read, with the exit code 1; with `--format json`, the
  result of the agents' `validate` tool, valid or not), `cleanrules
  audit <file>` (the static audit of a rule set, decision table, bundle or
  rule, in text or as the JSON audit document; `--fail-on
  error|warning|info|never`, `--max-terms`, `--max-steps`,
  `--ruleset-digest`) and `cleanrules draw <file>` (diagrams in `mermaid`,
  `dot`, `html` or `html_fragment`, to standard output or `--output`;
  `--max-diagram-size`). Documents are read from JSON, YAML, the rule syntax
  or CSV by their suffix or `--syntax`, or from standard input (`-`), as the
  core reads them. Exit codes for CI: `0` clean, `1` findings at or above
  `--fail-on`, `2` usage errors, `3` a file that cannot be read or written,
  a document that does not read, or an operation the core refuses. Errors go
  to standard error with their stable code, place (file, line and column or
  pointer) and hint, or as JSON with `--format json`, argument errors
  included; the command line adds the codes `usage_error` and `io_error`
  (in `spec/schemas/v1/error.schema.json`), and its error lines have the
  JSON Schema `spec/schemas/v1/cli-error.schema.json`. Prebuilt binaries for Linux (static
  musl, x64 and arm64), macOS (arm64 and x64) and Windows (x64 and arm64) are
  built and smoke-tested by `.github/workflows/cli-binaries.yml` as
  artifacts, not yet published; an example workflow for users that audits a
  repository's rules and fails on errors is
  `docs/examples/ci/cleanrules-audit.yml`.
- `cleanrules test <rules> [<cases>...]` (task T.8b, the `test` part;
  [`spec/cli.md`](spec/cli.md), *`test`*): runs case files against a rule
  set, decision table, bundle or rule with the core's runner and writes the
  test run in its text or, with `--format json`, as the `test_run` document;
  without case files, a bundle runs its own, opened relative to the bundle's
  folder and checked against their digests. `--syntax` applies to the rules,
  case files are JSON or YAML by their suffix, and `-` (standard input)
  appears at most once; `--max-results`, `--max-steps`, `--max-explained`
  and `--ruleset-digest`. Exit codes: `0` when every case ran and passed,
  `1` when a case failed or erred, a case file did not read, the run is
  partial or it had no cases, `2` usage errors, `3` rules that do not read
  or a case file that cannot be opened. The command line's tests run the
  `test_run` conformance vectors through it; the binaries' smoke test and
  the example CI workflow (`docs/examples/ci/cleanrules-audit.yml`, now with
  a test step that also runs bundles with their own case files) run it on
  `docs/examples`. Case file paths are recorded with `/` and without a
  leading `./`; a run without cases writes the note `no_cases` on standard
  error (in text, or as a JSON line under `--format json`, in
  `spec/schemas/v1/cli-error.schema.json`).
- `cleanrules diff <old> <new> [<cases>...]` (task T.8b, the `diff` part;
  [`spec/cli.md`](spec/cli.md), *`diff`*): compares two versions of rules on
  the same case files with the core's comparator and writes the comparison
  in its text or, with `--format json`, as the `test_comparison` document.
  The versions are read as the rules of `test` (with `--syntax` for both)
  and may be documents of different kinds or syntaxes; both run the case
  files given, or, without them, two bundles run each its own (with the
  comparison of the two bundles). Two bundles in conflict are refused with
  `decision_mismatch`, exit code `3`, with or without case files. `--fail-on unexpected|changed`,
  `--max-results` and `--max-steps` for both sides, and `--max-explained`.
  Exit codes: `0` when the comparison is complete, compared a case and has
  no unexpected change (with `--fail-on changed`, no change at all and no
  case added or removed), `1` otherwise, with the note `nothing_compared`
  when no case was compared on both sides; `2` usage errors (also when
  neither version is a bundle and no case files are given), `3` versions
  that do not read or case files that cannot be opened. There is no
  `--fail-on never`: an incomplete or empty comparison always exits with
  `1`. The command line's
  tests run 14 of the 29 `test_comparison` conformance vectors through it
  (the others cancel, set limits on one side only, or give the two sides
  different case files); the binaries' smoke test runs it, and the example
  CI workflow (`docs/examples/ci/cleanrules-audit.yml`, now "Audit, test and
  compare rules") compares, on a pull request, each rule file with its
  version on the base the pull request was merged onto (the first parent of
  its merge commit), skipping files that are new or whose base does not
  read; its annotations escape file names as GitHub documents.
- In the Rust core, for `diff` (task T.8b): `bundle::Bundle::check_revision`
  (the `decision_mismatch` of two bundles in conflict, which a comparison of
  their rules on other case files refuses too; `spec/comparison.md`,
  *Bundles*; the comparator now uses it), and
  `cases::TestComparisonSummary::compared` (items unchanged or changed) and
  `differs` (changes, added and removed cases).
- In the Rust core, for callers that read files (task T.8b):
  `format::size_limit` and `format::too_large` (the `limit_exceeded` of a
  document beyond the size limit of its syntax, with its size or, when the
  caller did not load it whole, "more bytes than the limit"),
  `cases::CaseFile::too_large`, `cases::CaseFile::bundle_files_bounded` with
  `cases::CaseFileBytes` (a bundle's case files loaded up to a bound the core
  gives, digest checks included; `spec/tests.md`, *Case files of a bundle*),
  and `cases::Runner::for_bundle_rules` (a bundle's rules for other case
  files, without `bundle` in the test run).
- `read` conformance vectors may give `bytes` with a `syntax`, for texts
  that are not UTF-8; five new vectors in `format/limits.json` (size before
  UTF-8 in every syntax, and a `format_error` at the first invalid byte),
  run by the core, C ABI, Python, JavaScript, Go, Java, Scala and C++
  runners.
- `audit::audit_document` in the Rust core (`spec/audit.md`, *Documents*):
  audits the rules a document holds, with pointers into that document: a
  bundle's prefixed with `/bundle`, and a rule document's under `/rule`,
  where the checks between rules (`shadowed`, `overlap`, `gap`) are
  `not_applicable`; a condition or a case file is `unsupported`. The audit
  document has a new optional key, `document` (`"bundle"` or `"rule"`,
  additive in format version 1; `Audit::document`, `AuditDocument`), and
  `source` is now the kind of rules audited. `Document::content_key` and
  `visual::DiagramFormat::for_document` (HTML for decision tables, Mermaid
  otherwise). Five new `audit` conformance
  vectors (`conformance/vectors/audit/documents.json`), which the core's
  runner and the command line's tests run.
- The static audit in Python and JavaScript (task T.9a;
  [`spec/audit.md`](spec/audit.md)). Python: `RuleSet.audit()` and
  `DecisionTable.audit()` (keyword options `max_terms`, `max_steps`, a limit
  beyond the core's being no limit, and `ruleset_digest`; the GIL is
  released while the core audits) return an immutable `Audit` with `source`,
  `document`, `hit_policy`, `aggregate`, `logic`, `strict`, `ruleset_digest`, `limits`
  (`AuditLimits`), `rules` (`AuditedRule`), `checks` (`CheckResult`),
  `not_modelled` (`NotModelled`), `undecided` (`Undecided`), `diagnostics`
  (`Diagnostic`: `code`, `severity`, `rules`, `message`, `pointer`, `path`,
  `groups`, and `witness` as Python data that `evaluate` takes; `str()` is
  the core's text of the diagnostic), `max_severity`, `at_least(severity)`,
  `status(check)`, `to_dict()` (the audit document) and `str()` (the text);
  `StrEnum`s `Severity` and `CheckStatus` (closed) and `DiagnosticCode`,
  `AuditCheck`, `UndecidedReason` and `AuditLimit`, whose unknown values
  (codes a later version adds) arrive as plain strings. `Summary` is now
  immutable too, and `dumps` of an audit says it is output only. JavaScript
  (Node addon, WebAssembly and Deno): `RuleSet.audit(options)` and
  `DecisionTable.audit(options)` (`{ limits: { maxTerms, maxSteps },
  rulesetDigest }`) return a frozen `Audit` with the same members in
  camelCase, `atLeast(severity)`, `toJSON()` and `toString()`, and the
  classes `Diagnostic` (whose `toString()` is the core's text),
  `AuditedRule`, `CheckResult`, `NotModelled` and `Undecided`; the types
  `Severity`, `CheckStatus`, `DiagnosticCode`, `AuditCheck`,
  `UndecidedReason`, `AuditLimit`, `AuditOptions` and `AuditLimits` (the open
  ones admit any string); in `cleanrules/native`, `RuleSet.audit(options)`
  and `Document.audit(options)` (`AuditWriteOptions`: the same options and
  `format`; `Document.audit` audits whatever `audit::audit_document`
  accepts: a rule set, a decision table, a bundle or a rule) write the text,
  or an audit document in JSON or YAML. In the core, for the bindings:
  `impl Display for Diagnostic` (a diagnostic on its own, with its bare
  pointer) and `Audit::diagnostic_text` (as the audit's text writes it,
  naming a table's cells), which the audit's text uses, `Audit::at_least`, `Severity` ordered by
  seriousness (`Info < Warning < Error`, so `max_severity` is a maximum),
  `Check` renamed `AuditCheck` so that every audit type has the same name in
  Rust, Python and JavaScript, and `CheckStatus` closed, as
  [`spec/audit.md`](spec/audit.md) now says (sources may grow). The command
  line's `--fail-on` uses `Audit::at_least`. The Python and JavaScript
  conformance runners now run the 35 `audit` vectors, checking each witness
  with the rule set's own evaluation: the 30 of rule sets and tables on both
  routes, and the 5 of other documents on the JSON route, through
  `audit_document` (the idiomatic APIs audit rule sets and tables only).
- Static audit of rule sets and decision tables (task T.7;
  [`spec/audit.md`](spec/audit.md)): in the Rust core, `audit::audit` and
  `audit::audit_table` (both return `Result<Audit>`: `unsupported` for a
  logic other than `boolean`) read every condition into the sets of inputs
  that make it `TRUE` and `FALSE` (per-field intervals over comparisons,
  `in`, `between`, `is_null` and fields used as conditions, combined with
  Kleene's tables) and report diagnostics with stable codes
  (`incompatible_types`, `mixed_types`, `unlisted_field`, `unsatisfiable`,
  `shadowed`, `overlap`, `gap`), a severity that depends on the hit policy
  (an overlap is an `error` under `unique`, and under `any` when the outputs
  differ, but `info` under `first` and `priority`), the rules involved and,
  for overlaps and gaps, a witness: an input that the rule set itself has
  evaluated, with its logic and strictness, before the finding is reported.
  The audit is sound but incomplete: what it cannot decide (tests it does
  not model, such as `matches` or `a > b`, witnesses it cannot build or
  whose evaluation raises, limits reached) is listed in the report with its
  reason, and it is bounded by `AuditLimits` (`max_terms`, `max_steps`; when
  the steps run out, each check gives one entry with the number of items it
  did not reach). `Audit::max_severity`, `Audit::with_ruleset_digest` (the
  report's optional `ruleset_digest`, as in decisions), `CheckResult`, and
  `from_name` on `Severity`, `DiagnosticCode` and `AuditCheck`. A new output-only
  document, `{"version": 1, "audit": {...}}`, additive in format version 1
  (readers reject it with `unsupported`; new codes, checks, reasons and
  limits may be added within the version, and consumers ignore those they
  do not know), with its JSON Schema `spec/schemas/v1/audit.schema.json`,
  `format::write_audit` and `format::write_audit_as` (JSON, YAML or the text
  the command line will print). 30 conformance vectors of a new kind,
  `audit`, run by the core's runner, which checks each witness with the rule
  set's own evaluation; the C ABI, Python, C++, JavaScript, Java, Scala and
  Go runners skip and count them until the bindings audit (task T.9).
  Example: `docs/examples/audit.rs`.
- Test cases (task T.1; `spec/tests.md`): a new document, the case file,
  `{"version": 1, "cases": {"description": ..., "metadata": {...}, "items":
  [...]}}`, additive in format version 1 (older readers reject it), read and
  written in JSON and YAML (not in text or CSV), with its JSON Schema
  `spec/schemas/v1/cases.schema.json`. `description` and `metadata` (as a
  rule's) are optional; each item is a case with an `id` (any non-empty
  string, unique in its file), an `input` (a data value) and an optional
  `expect`: `selected` (rules by effective id, in selection order), `output`
  (`null` for no output, or an object whose keys the output must have with
  equal values; other keys unchecked), `outputs` (one such object per
  selected rule), `unknown` (the rules whose condition is unknown, as a set)
  and `error` (`{"code": ...}`: `missing_field`, `type_mismatch` or
  `hit_policy_error`, given alone). A rule is named once in `selected` and
  `unknown`. Expected values are never out of range (`format_error`, unlike
  an input, where an int out of range reads as null), and match when they
  have the same canonical bytes: an int, a float and a decimal differ, and so
  do decimals of different scale. The spec also fixes the outcome of a case
  for the case runner to come: `error` only for an evaluation error the case
  does not expect, otherwise `failed` listing every key that does not match,
  in table order (an `output` asked of a decision without a single output
  fails), or `passed`. A case file gives no rule set (`format_error`) and has
  no diagram (`unsupported`); the `validate` tool reads it (`content`
  `"cases"`, also in `agents.schema.json`); a bundle's case files are these
  documents. 63 conformance vectors (`format/cases.json`, generated with their
  canonical bytes by `conformance/tools/canonical_vectors.py`) and one
  `validate` vector; `conformance/tools/check.py` now also validates the
  expected results of `tool` vectors against `agents.schema.json`; JSON Schema
  examples; the example case file `docs/examples/cases/discounts.json` and
  `docs/examples/cases.rs`.
  - Core: module `cases` (`Cases` with `with_description`, `with_metadata`
    and `items`; `Case`; `Expectation` with `with_selected`, `with_output`,
    `with_outputs`, `with_unknown` and `with_error`, and the getter `error`;
    `ExpectedOutput::{NothingSelected, Includes}`; `EXPECTED_ERROR_CODES`, a
    slice). The builders refuse what the reader refuses: an opaque value
    anywhere, and a null out of range in metadata and expected values.
    `ValueContext::Expected`, `Document::Cases` and `format::write_cases`.
  - C ABI: `CR_DOCUMENT_CASES`, read, written and hashed as any document.
  - Python and JavaScript: `loads`/`load` read a case file as `Cases` (task
    T.9b, above); JavaScript's `Document.read` of `cleanrules/native` reads
    it too (`kind` `"cases"`).
  - Beta: C++ `cr::document_content::cases`; Java `DocumentKind.CASES`, read
    through `ffi.Document`; Java, Scala and Go `loads`/`Loads` refuse a case
    file with `unsupported`, with `operation` and `reason`.
  - So that "case file" names the document, the bundle's reference to one
    (task R.5, unreleased) is now `CaseFileRef` in Rust, Python and
    JavaScript, checked with `digest_matches`/`digestMatches`, and a bundle's
    `case_matches`/`caseMatches` is `case_digest_matches`/`caseDigestMatches`
    (in `cleanrules/native`, `bundleCaseDigestMatches`); the C ABI's
    `cr_case_input` is unchanged. The R.5 entries below use the new names.
- Migration guide to the 1.0 contract (task R.6,
  [`docs/migration-1.0.md`](docs/migration-1.0.md)): every observable change
  of phase R since the draft format and APIs, with before and after examples
  in JSON, Python and JavaScript, how to check that a file still reads, and
  how to pin results with a bundle.
- API review of phase R (task R.6), applied before any release:
  - Core: `Build::round(scale)` and `Build::round_with(scale, mode)` in the
    fluent builder; `Display` for `RoundingMode`.
  - Python: `dumps(decision, *, format="json", ruleset_digest=False)` and
    `dump(...)` write decisions (a `TypeError` for `ruleset_digest` with
    anything else), as in JavaScript; `Decision.to_dict(ruleset_digest=True)`
    stays.
- Reproducible bundles (task R.5; `spec/bundles.md`): a new document,
  `{"version": 1, "bundle": {...}}`, additive in format version 1 (older
  readers reject it), read and written in JSON and YAML (not in text or CSV),
  with its JSON Schema `spec/schemas/v1/bundle.schema.json`. A bundle holds
  the rules (a rule set or a decision table), the `id` and `revision` its
  author gives them (forms fixed by the spec; the core never invents them),
  their `ruleset_digest`, the `engine` that made it (`name`, exact `version`,
  and the six `limits` that can change a result), the `contract` (the input
  schema of `spec/agents.md` and the output keys) and references to test case
  files (relative path and SHA-256 of their bytes; their content is opaque
  until T.1). Readers verify the rule set digest (`decision_mismatch` at
  `/bundle/ruleset_digest`) and, for a bundle of their own engine and
  version, the contract (`decision_mismatch` at `/bundle/contract/...`); a
  bundle of another engine is read and its engine reported, never refused.
  Comparing two bundles gives a relation (`same_rules_same_engine`,
  `same_rules_other_engine`, `other_rules_same_engine`,
  `other_rules_other_engine`, or `conflict` for one `id` and `revision` with
  two rule sets), whether they are identical, and the parts that differ. A
  bundle gives its rule set wherever a document gives one, is drawn as its
  rules, and the `validate` tool reads it (`content` `"bundle"`). 81
  conformance vectors (`format/bundles.json`, generated with their digests by
  `conformance/tools/canonical_vectors.py`; new vector kinds `bundle` and
  `bundle_compare`, and the flag `current_engine`), JSON Schema examples, and
  the example `docs/examples/bundles.rs`.
  - Core: module `bundle`: `Bundle::new(rules, BundleId, Revision)`
    (infallible: no case files, the default limits) with the consuming
    builders `with_cases`, `with_limits(&Limits)` and
    `with_engine_limits(EngineLimits)`; the checked newtypes `BundleId` and
    `Revision` (`new`, `FromStr`, `TryFrom<&str>`, `Display`, `as_str`);
    `BundleRules`, `Engine` (`is_current`), `EngineLimits` (`of`, `get`,
    `with`, `iter`, `check`, `to_limits`, `to_json`), the enum
    `EngineLimit`, `Contract` (`to_json`), `CaseFileRef` (the reference to
    a case file: path and digest, `digest_matches`), `BundleComparison`
    (named `Comparison` until task T.4; `differences()` gives the enum
    `Difference`), `Relation`,
    `ENGINE_NAME`, `ENGINE_VERSION` and `MAX_RECORDED_LIMIT`;
    `Bundle::case_digest_matches`; `Bundle` is `Eq` and `Hash` by its digest,
    computed once. `Document::Bundle` and `format::write_bundle`.
  - C ABI: `CR_DOCUMENT_BUNDLE`, `cr_document_new_bundle` (with
    `struct cr_case_input { path, path_len, bytes, bytes_len }`),
    `cr_document_compare_bundle` and `cr_document_new_ruleset`; C++
    `cr::document_content::bundle`.
  - Python: `Bundle(rules, *, id, revision, cases=(), omit_actions=False,
    max_...)` with `id`, `revision`, `rules`, `ruleset`, `ruleset_digest`,
    `engine` (`BundleEngine`, whose `limits` is a frozen `BundleLimits`),
    `contract` (the `TypedDict` `BundleContract`), `cases` (`CaseFileRef`,
    checked when made, with `digest_matches(content)`),
    `case_digest_matches(path, content)` (a `KeyError` naming the bundle's
    paths) and `compare`
    (`BundleComparison`, `BundleRelation`, and `differences` as
    `BundleDifference`, a `StrEnum`); `loads`, `dumps`, `load`, `dump`,
    `canonical_bytes` and `digest` take bundles, and a bundle pickles under
    the limits it records.
  - JavaScript and wasm (Node, browsers, Deno): `new Bundle(rules, { id,
    revision, cases, omitActions, limits })` with `id`, `revision`, `rules`,
    `ruleset`, `rulesetDigest`, `engine` (`{ name, version, limits,
    isCurrent }`), `contract`, `cases` (frozen `CaseFileRef` objects, also
    exported and checked when made, with `digestMatches(content)`),
    `caseDigestMatches(path, content)`, `compare(other)` and `toJSON()` (typed
    `BundleDocument`); the types `BundleDifference` and `BundleLimitName`;
    `loads`, `load`, `dumps`, `dump`, `canonicalBytes` and `digest` take
    bundles; a limit of 0 or above `Number.MAX_SAFE_INTEGER` is an
    `UnsupportedError`, as in every language; in `cleanrules/native`,
    `Document.makeBundle`, `document.compareBundle` and the document kind
    `'bundle'`.
  - Java, Scala, Go and C++ (beta) have no bundle type yet: `loads`/`Loads`
    refuse a bundle with `unsupported` once the core has read it, instead of
    reading it as its rule set; C++ `cr::document` and Java's
    `ffi.Document` read, write and hash it as any document
    (`DocumentKind.BUNDLE`).
- Decisions written with their rule set digest on request in every
  supported interface (closes a deviation of R.2): Python
  `dumps(decision, ruleset_digest=True)` or
  `Decision.to_dict(ruleset_digest=True)`, JavaScript `dumps(decision, {
  rulesetDigest: true })` (`dumps` and `dump` now take decisions, with their
  own TypeScript overload; `decision.write(format, { rulesetDigest })` in
  `cleanrules/native`),
  and in the C ABI `cr_decision_write_with` with the flag
  `CR_WRITE_RULESET_DIGEST`.

- Rule identity (task R.3; `spec/rules.md`, *Identity*): a rule may have an
  optional `id`, a non-empty string; its **effective id** is the id, or the
  name when it has none, and effective ids are unique within a rule set
  (`rule_definition_error`, checked after the names: two equal ids, or an id
  equal to the name of another rule without an id; one rule's id may still
  equal another rule's name when that rule has an id of its own). The id
  changes nothing in evaluation, and decisions, explanations, summaries and
  diagrams still name rules by name. To rename a rule and keep it the same
  rule when two versions are compared (phase T), give it an explicit id, its
  old name if it had none. Additive in format version 1: the JSON and YAML key
  `id`, written right after `name` (older readers reject it); the text syntax
  `RULE <name> ID <id>`, where `ID` is a keyword only right after a rule's
  name, so a field `id` needs no backticks. Decision table rows have no id in
  this version. 33 conformance vectors (reading and writing, errors and their
  order, YAML, text, and a decision and a summary that name rules by name),
  JSON Schema examples, and the example `docs/examples/rule_ids.rs`.
  - Core: `Rule::id(id)` (an empty id is a `rule_definition_error`),
    `Rule::get_id()` and `Rule::effective_id()`.
  - C ABI: `cr_rule_with_id`, `cr_rule_id` (`NULL` when none) and
    `cr_rule_effective_id`. C++: `rule::with_id`, `rule::id()`
    (`std::optional`) and `rule::effective_id()`.
  - Python: `Rule(..., id=...)`, `Rule.id` (`None` when none) and
    `Rule.effective_id`. JavaScript and wasm: the `Rule` option `id`, and
    `rule.id` (`null` when none) and `rule.effectiveId`.
  - Java: `Rule.id(String)`, `Optional<String> id()` and `effectiveId()`.
    Scala: `Rule(..., id = Some(...))`, `withId`, `id` (`Option`) and
    `effectiveId`. Go: the option `WithID`, `Rule.ID()` (`""` when none) and
    `Rule.EffectiveID()`.
- Canonical bytes and digests (task R.2; `spec/json-format.md`, *Canonical
  bytes*, *Digests*). Every document has one sequence of canonical bytes: the
  UTF-8 JSON of its canonical form with every object's members sorted by key,
  by Unicode code point (not by UTF-16 code unit, as RFC 8785 does), no
  insignificant whitespace, RFC 8785's string escapes (only `"`, `\` and
  characters below U+0020, as `\b`, `\t`, `\n`, `\f`, `\r` or `\u00xx`), ints
  bare up to 2⁵³ − 1 and `{"$int": "…"}` beyond, floats from their shortest
  round-trip digits (ties to the even digit) in plain notation for exponents
  from −4 to 15 and `1.5e-7` otherwise, decimals in their canonical text with
  their scale kept (`1.0` and `1.00` are different bytes), and dates,
  datetimes and opaque values as writers write them. A document's digest is
  the SHA-256 of those bytes, written `sha256:` and 64 lowercase hexadecimal
  digits. It covers the whole document (names, descriptions, tags, metadata,
  action names, settings) and identifies one concrete artifact: it does not
  promise that two rule sets decide alike (`x > 5` and `5 < x` differ). The
  rule set digest of a rule set is the digest of its rule set document; a rule
  or a decision table gives the digest of the rule set it gives. A rule's
  optional `id` (R.3) sorts like any other key and is absent when not given,
  so rules without one keep their bytes. 28 vectors of
  a new kind `canonical` and 8 `read` vectors of decisions, generated and
  checked by `conformance/tools/canonical_vectors.py`, an oracle independent of
  the core (Python's `repr`, `decimal` and `hashlib`), which CI runs.
  - Decisions: the optional key `ruleset_digest`, reserved until now, holds
    the rule set digest of the rule set that made the decision. Writers write
    it only when asked; readers verify it before every other check
    (`decision_mismatch` at `/decision/ruleset_digest`, or `format_error` for
    a malformed digest), and a decision read with it keeps it. The decision
    JSON Schema has it.
  - Core: dependency `sha2` (RustCrypto, without default features); module
    `digest` with `Digest` (`Display` and `FromStr` in the `sha256:` form,
    `of`, `as_bytes`); `Document::canonical_bytes` and `Document::digest`,
    `Rule::canonical_bytes` and `Rule::digest`, `RuleSet::canonical_bytes`
    and `RuleSet::digest`; `json::to_sorted_string` (the layout of canonical bytes for JSON whose numbers are already canonical);
    `Decision::with_ruleset_digest` and `Decision::carries_ruleset_digest`.
    Example `docs/examples/digests.rs`.
  - C ABI: `cr_document_canonical_bytes`, `cr_document_digest`,
    `cr_ruleset_canonical_bytes` and `cr_ruleset_digest`.
  - Python: `cleanrules.canonical_bytes(value, *, omit_actions=False)` and
    `cleanrules.digest(value, *, omit_actions=False)` for conditions, rules,
    rule sets and decision tables, with the errors of `dumps`.
  - JavaScript (Node, WebAssembly, Deno): `canonicalBytes(value, { omitActions })`
    (a `Uint8Array`) and `digest(value, { omitActions })`, with the errors of
    `dumps`; `Document.canonicalBytes()`/`digest()` and
    `RuleSet.canonicalBytes()`/`digest()` in `cleanrules/native`.
  - Java: `Documents.canonicalBytes(value[, omitActions])` (`byte[]`) and
    `Documents.digest(value[, omitActions])`; `canonicalBytes()` and `digest()`
    on `ffi.Document` and `ffi.RuleSet`. Scala: `canonicalBytes(value,
    omitActions = false)` and `digest(value, omitActions = false)`.
  - Go: `CanonicalBytes(value Document) ([]byte, error)` and
    `Digest(value Document) (string, error)`.
  - C++: `canonical_bytes()` and `digest()` on `cleanrules::document` and
    `cleanrules::ruleset`, throwing or with `error_info`.

- Path length limit (task B.12; `spec/json-format.md`, *Errors and limits*):
  a field path has at most `max_path_segments` segments, 256 by default, in
  conditions, payload values and the headers and cells of decision tables, in
  every format. Readers report the first segment beyond with
  `limit_exceeded` (`name` `max_path_segments`), at its JSON Pointer or, in
  text and CSV, where it starts; constructors check the default. The limit
  bounds the sparse value tree that a binding reads along a path, which was
  as deep as the longest path a rule set reads and was freed recursively, so
  a few hundred KiB of untrusted rules could overflow a host thread's stack.
  12 conformance vectors (JSON, YAML, text and CSV, at the limit and beyond).
  Constructors' errors show the start of the path and say how to get a
  longer one (a document read with the limit raised, or `Node::field_within`
  in Rust).
- Agents (`spec/agents.md`, *Building the schema*): an input schema describes
  paths up to `MAX_SCHEMA_DEPTH` (32) segments; a place that deep with fields
  below it is `{"description": ...}` and accepts anything, so a long path
  cannot make a deep schema. One vector. Core: `agents::MAX_SCHEMA_DEPTH`.
- Core: `value::too_many_constant_values` and `ValueCount::for_constants` /
  `ValueCount::beyond`: a native constant or rule metadata beyond the default
  `max_values` gets a hint that does not suggest raising a limit the caller
  cannot raise (Python, JavaScript, Java and Go use it). C ABI:
  `cr_error_new_constant_max_values(rule, rule_len, out, error)`.
- Core: `Limits::max_path_segments` and `Node::field_within(path, &limits)`;
  `Node::field` and `build::field(..).get(..)`/`.index(..)` refuse more than
  256 segments. `Value::drop_iteratively` stays for very small stacks.
- C ABI: `CR_LIMIT_MAX_PATH_SEGMENTS` (9); `cr_node_new_field` checks the
  default. C++: `cr::limit::max_path_segments`. Go: `Limits.MaxPathSegments`
  (a new field: `Limits` literals must name their fields).
  Java: `Limits.maxPathSegments()` and `withMaxPathSegments(n)`. JavaScript:
  `limits.maxPathSegments`. Python: `max_path_segments=` in `loads`, `load`,
  `rule_from_text`, `DecisionTable` and `DecisionTable.from_dataframe`.
  Erlang NIF: `max_path_segments` in the limits map and in
  `default_limits()`.

- C ABI (task R.1): `cr_tree_to_json(tree, index, ...)`, the canonical JSON
  of a result tree or of the subtree at a pre-order index (members in the
  order of the format's tables), which `cr_value_to_json` of `cr_tree_value`
  cannot give now that maps are sorted. Added to version 1 of the ABI. The
  core's new `json::by_key` gives an object's members in the order readers
  visit them (task R.1).
- Node `round` (task R.4, `spec/ast.md`, *Rounding*): an int or a decimal
  rounded to `scale` digits after the point (0 to 38), as a decimal, with a
  `mode` named as Java's `RoundingMode` (`half_even`, the default, `half_up`,
  `half_down`, `up`, `down`, `ceiling`, `floor`). A float operand is a type
  mismatch (strict mode raises), so floats are never rounded implicitly; a
  result beyond 38 digits is `decimal_overflow`; null propagates. JSON
  `{"op": "round", "operand": ..., "scale": 2, "mode": "half_up"}` (`mode`
  optional, always written), the keyword `ROUND(a, 2[, HALF_UP])` in the text
  format (`round` is now reserved: a field named so is written
  `` `round` ``), a leaf in diagrams, and in every binding: `Expr.round(scale,
  mode="half_even")` and `round(node, 2)` in Python, with the type
  `RoundingMode`; `round(scale, { mode })` in JavaScript, with the type
  `RoundingMode`; `round(scale[, java.math.RoundingMode])` in Java and Scala;
  `Round(scale)` and `RoundWith(scale, RoundingMode)` with `RoundHalfEven` …
  `RoundFloor` in Go; `cr::node::round(n, scale[, mode])` in C++; and
  `cr_node_new_round` in the C ABI, whose `cr_node_detail` gives `[scale,
  mode]`.
- Core (task R.4): `Decimal::{try_add, try_sub, try_mul, try_div, round,
  abs}` and `std::ops::Neg`, documented as rounding when the result does not
  fit; `value::RoundingMode`; `value::ArithmeticError` (`DivisionByZero`,
  `Overflow`, `InvalidOperation`, named after Python's `decimal` signals;
  `#[non_exhaustive]`), with `code()` giving the reason code of the null it
  becomes, and `From<ArithmeticError> for eval::ReasonCode`;
  `ast::check_round_scale`, which every reader and binding uses so that an
  out-of-range scale gives the same error everywhere (without echoing a
  number too large for its integers); `Node::round` and `Expr::Round`. No new
  dependency: the core keeps its own decimal type.
- Conformance (task R.4): `ast/decimals.json` (63 vectors: every operator with
  decimals, ints and floats, ideal scales, repeating quotients, ties to even,
  underflow, overflow, zero and infinities, strict mode, an exact comparison),
  `ast/rounding.json` (53: every mode on ties and near ties of both signs,
  padding, ints, carries, overflow, infinities, floats, null and a chained
  discount), 19 aggregate vectors (exact and order-independent sums, floats
  that cancel, float overflow, infinities, `min` and `max` of decimals), 13
  `read` vectors for `round` in JSON and text, a diagram, and an input schema.
  `conformance/tools/decimal_vectors.py` generates the first two from an oracle
  in Python's exact rationals and, with `--check` (run in CI), recomputes every
  arithmetic node and aggregate of every vector.
- Examples and docs: `docs/examples/decimals.rs` (a chained discount rounded
  to cents, an exact sum), the pitfalls "A float makes arithmetic a float" and
  "Round once, at the end" in `docs/pitfalls.md`, and notes on decimals given
  back in the Python, JavaScript, Java and Go READMEs.
- Tools for AI agents (`spec/agents.md`, task O.1): the contract that the MCP
  server (O.2) and the agent guardrails (O.3) implement. Five tools,
  `list_rulesets`, `summary`, `evaluate`, `explain` and `validate`, with
  arguments read as strictly as documents and JSON results; agent errors (the
  error's JSON form, always with a hint, and a pointer into the call's
  arguments or, for evaluation errors, into the input); the input schema of a
  rule set, a JSON Schema generated from its summary with the types its
  conditions expect; and compact explanations, the explanation's text cut to a
  budget of Unicode code points (any integral number from 256 to 1048576, 2000
  by default) keeping the selected rules first. JSON Schema
  `spec/schemas/v1/agents.schema.json`, and 59 conformance vectors of the new
  kind `tool`.
- Core: the module `cleanrules::agents`: `Catalog` (rule sets by name, with
  `insert`, `insert_with_actions` for rules whose action is host code,
  `remove`, `get`, `names`, `len`, `is_empty`, `FromIterator` and `Extend`,
  `with_tools` to offer only some tools, `call` and `call_text`), `Tool`,
  `ToolResult`, `input_schema`, `compact_explanation` (which rejects a budget
  out of range with the tool's `format_error`), `CompactExplanation`,
  `agent_error` and the budget constants. No new dependency.
- Python: `cleanrules.Catalog` (from a mapping of rule sets, with `call`,
  `names` and `tools`; arguments as JSON text or as Python data, whose
  `Decimal`, `date` and `datetime` values are written in the JSON format's
  encoding), `Tool`, `ToolResult`, `TOOLS`, `DEFAULT_BUDGET`, `MIN_BUDGET` and
  `MAX_BUDGET`; `RuleSet.input_schema()`; `Explanation.compact(budget=2000)`,
  which returns a `CompactExplanation`. Example: `docs/examples/agent_tools.py`.
- Conformance runners: the C ABI, C++, JavaScript, Java, Scala and Go runners
  skip `tool` vectors, counted and with their reason, until those bindings
  offer the tools (task O.1b).
- JSON format, version 1 (`spec/json-format.md`), the contract between
  languages: documents with `"version": 1`, the encoding of values (exact
  64-bit integers, floats with `{"$float": "inf"}`, `{"$decimal": ...}`,
  `{"$date": ...}` and `{"$datetime": ...}` with fixed offsets or RFC 9557 time
  zones, lists and maps), every condition node, canonical writing, error codes
  and limits. JSON Schemas in `spec/schemas/v1/`, checked against valid and
  invalid examples. The specification moved from `docs/spec/` to `spec/`.
- JSON format: rules (`name`, `when`, payload `then`, `priority`, `tags`,
  `description`, `metadata`) and rule sets (`hit_policy`, `aggregate`, `logic`,
  `strict`, `rules`), with JSON Schemas and the error codes
  `rule_definition_error`, `registry_error` and `unsupported`. Payload member
  order is significant. Actions are not serialized yet (writers take
  `omit_actions`), and rule metadata values must be data values.
- JSON format: decisions, with every rule's result tree (`truth` for
  conditions, `value` for values), structured reasons and the selected rules;
  outputs are derived from the payload trees. A decision is read with its rule
  set and checked against it node by node (`decision_mismatch`).
- Error catalogue (`spec/errors.md`): stable codes, the hierarchy under
  `CleanRulesError`, and the context fields that conformance vectors compare.
- Conformance vectors (`conformance/`): the vector format and its JSON Schema,
  a checker, 125 hand-picked and 1,821 generated vectors, and 187 vectors for
  reading documents, written from the spec.
- Data model (`spec/data-model.md`): values, decimals of 38 digits (as Arrow
  `Decimal128`), microsecond datetimes, opaque values for native data with no
  equivalent, nulls with a reason (`int_overflow`, the new `decimal_overflow`,
  `read_error`), and how each language's data is read and converted.
- Specification of explanations and summaries (`spec/explain.md`): rule
  status, requirements with `all`/`any` groups, simplification, the check that
  each way to fire really works, counterfactuals and notes. Their JSON forms
  are output-only documents.
- Specification: `matches` patterns use the syntax of Rust's `regex` crate, and
  a null constant is only allowed as the operand of `is_null` (also under
  `and`, `or` and `not`).
- YAML rule files (`spec/json-format.md`, *YAML*): the JSON subset of the YAML
  1.2 core schema, one document, no directives, anchors, aliases or tags,
  errors with line and column, and a 1 MiB default size limit of their own;
  38 new conformance vectors. Rust core: the `yaml` feature (`cleanrules::yaml`
  with `parse` and `to_string`, `format::read_yaml_document` and
  `format::read_yaml_decision_document`), `Limits::max_yaml_size`, and
  `read_parsed_document`/`read_parsed_decision_document` for documents already
  parsed.
- Python binding: `loads`, `load`, `dumps` and `dump` read and write
  conditions, rules and rule sets as JSON or YAML documents, from strings,
  bytes, paths or open files.
- Text syntax for conditions, rules and rule sets (`spec/text.md`):
  `RULE vip PRIORITY 10 IF customer.years > 5 THEN discount = 0.15`, with
  `AND`/`OR`/`NOT` (and `&`, `|`, `~`, as in fuzzytool), comparisons, `IN`,
  `BETWEEN`, `IS [NOT] NULL`, `MATCHES`, `STARTS WITH`, `ENDS WITH`,
  `CONTAINS`, arithmetic, typed literals (`DATE "…"`, `DECIMAL "…"`) and rule
  set headers (`HIT POLICY`, `AGGREGATE`, `LOGIC`, `STRICT`). Errors carry the
  line and column; every condition, rule and rule set without metadata has a
  canonical text that reads back as the same model. Rule files use the suffix
  `.rules` and have a 4 MiB default size limit. 86 new conformance vectors.
  Rust core: `cleanrules::text::{parse, parse_rule, to_string}`, `Display` for
  `Node`, and `Limits::max_text_size` (a new public field of `Limits`).
- Python binding: `format="text"` in `loads`, `load`, `dumps` and `dump`
  (`.rules` files), and `rule_from_text`, which reads one rule and can attach
  an action to it.
- Text of explanations and summaries (`spec/explain.md`, *Text* and
  *Summaries*), generated by the core and the same in every language:
  conditions, names and constants as in the canonical text, data values
  bounded (long strings, lists and maps are cut), gaps as plain numbers, days
  or durations. The canonical text writes a float as plain digits followed by
  `e0` when its magnitude is 0 or within [1e-4, 1e16) (`0.7e0`, not `7e-1`).
  Rust core: `Display` for `Explanation`, `RuleExplanation`, `Cause` and
  `Summary`, fixed by snapshot tests (`insta`); `RuleExplanation::rule` is now
  the rule (`&Rule`), not its name; `Summary::actions` and
  `Summary::with_actions`, which bindings use, and summaries in JSON mark a rule
  with an action (`"action": true`), as the spec said. The explanation and
  summary structs are `#[non_exhaustive]`: only `explain` and `summary` build
  them.
- Decision tables (`spec/tables.md`): inputs, outputs with optional output
  values, and rows whose cells use the text syntax without their column
  (`> 5`, `IN ('ES', 'PT')`, `-`). A table is read and written as a JSON or YAML
  document (`"decision_table"`, added to format version 1 with its JSON
  Schema) and as CSV (RFC 4180; commas, semicolons or tabs; settings lines
  `HIT POLICY`, `AGGREGATE`, `LOGIC`, `STRICT`, DMN letters such as `P` and
  `C+`; `RULE`, `PRIORITY`, `DESCRIPTION` and `THEN` columns), with errors
  located by line and column or JSON Pointer. It compiles into a rule set: the
  new `output_order` policy and `priority` rank rows by their output values, as
  in DMN. Reading a table is bounded by a count of cells and condition nodes
  (`Limits::max_table_size`, 2²¹ by default), since every input cell holds a
  copy of its column. 99 conformance vectors. Rust core: `cleanrules::table`
  (`DecisionTable` with `new`, `from_csv`, `to_csv` and `ruleset`,
  `TableConfig`, `TablePolicy`, `TableOutput`, `TableRow`),
  `Document::DecisionTable` and `format::write_table`. `RuleSet::new` checks
  rule names in `O(n log n)`.
- Python binding: `DecisionTable`, `TablePolicy`, `TableOutput` and
  `TableRow`; `format="csv"` and `.csv` files in `load`, `loads`, `dump` and
  `dumps`, which also read and write tables as JSON and YAML; `table.ruleset`
  (built on first use), `evaluate`, `evaluate_many` and `summary`. Tables are
  immutable and pickle. `load` and `dump` keep line breaks as written in every
  format, on every platform.
- Decision tables from grids (`spec/tables.md`, *Grids*): a header and rows of
  cells, as spreadsheets and data frames hold them. Text cells are read as CSV
  fields, other values as constants (equality under an input), and nodes built
  in a host language as they are; errors point into the grid (`/header/<c>`,
  `/rows/<r>/<c>`). An output cell written as a bare name that is one of its
  column's string values (`high` for `'high'`) gets a hint to quote it. 28
  conformance vectors, with the new `table_grid` input. Rust core:
  `DecisionTable::grid` and `GridBuilder` (`push_row`, `finish`), which build a
  table one row at a time, `DecisionTable::from_grid`, `table::HeaderItem` and
  `table::Cell`.
- Actions by registered name (`spec/rules.md`, *Actions*): a rule may name its
  action (`"do": "notify"` in JSON and YAML, `DO notify` in text), which is
  data: read, written and shown in summaries (`"do"` next to `"action": true`;
  `DO notify` in the text). The core never resolves or runs it. Bindings look
  names up only in a registry the caller supplies, never as import paths; an
  unknown name is a `registry_error` raised before anything runs. `DO` is now
  a keyword of the text syntax: a field named `do` is written `` `do` ``.
  16 conformance vectors. Rust core: `Rule::action_name`,
  `Rule::get_action_name` and `RuleSet::check_action_names`, which every
  binding uses to report an unknown or unbound name the same way.
- Python binding: `Rule(do="notify")` names an action, and `Rule.action_name`
  gives the name; `RuleSet.bind(actions)` resolves names in a mapping of callables,
  and `load`, `loads` and `rule_from_text` take `actions=`. `run` refuses a
  rule set with unbound names before evaluating. Named actions are written
  with their rules; only an action given as code without a name needs
  `omit_actions`. `RuleSummary.action_name` gives the name. A malformed
  registry is a `TypeError`.
- Python binding: `DecisionTable(header, rows, ...)` builds a table from rows,
  and `DecisionTable.from_dataframe` from a pandas or polars `DataFrame`
  (neither is imported; missing values are empty cells). A `str` cell is the
  text syntax, as in the table's CSV. `HeaderItem` types a header. `TableOutput`
  values default to none, and `load`, `loads` and the constructors take
  `max_table_size`.
- C ABI (`crates/ffi`, crate `cleanrules-ffi`, task E.1a): the header
  `crates/ffi/include/cleanrules.h`, generated by cbindgen and checked in CI,
  over a static and a shared library. Opaque handles (`cr_document`,
  `cr_ruleset`, `cr_decision`, `cr_limits`, `cr_error`) owned by the caller;
  texts in as a pointer and a length; documents read and written in JSON, YAML,
  the rule syntax and CSV; rule sets read from a rule set, a decision table or
  one rule; evaluation of a JSON input; recorded decisions read with their rule
  set; outputs, explanations and summaries as JSON, YAML or text. Every
  fallible function returns a `cr_status` and fills an optional `cr_error` with
  the message, the hint and the error's JSON form; misuse names the function,
  and panics become `CR_INTERNAL_ERROR`. `CR_ABI_VERSION` and
  `cr_abi_version()` version the ABI. The conformance vectors that need no
  native values (1,149) pass through it; its tests run under Miri, and
  `docs/examples/discounts.c` under the address and undefined behaviour
  sanitizers.
- C ABI, native values (task E.1b): `cr_value` builds data without JSON, with
  every kind of the data model (nulls with a reason, decimals from their text,
  dates, naive and aware datetimes, lists whose unset positions are null, maps,
  records, and opaque values as a type name and a token the program chooses),
  reads it back with `cr_value_kind`, `cr_value_get_*` and borrowed list and
  map items, and converts it to and from JSON. Values nest at most 1024 deep.
  `cr_ruleset_evaluate_value` evaluates one, with limits; `cr_ruleset_len`,
  `cr_ruleset_rule_name`, `cr_ruleset_hit_policy`, `cr_ruleset_aggregate`,
  `cr_ruleset_strict` and `cr_ruleset_field_paths` (the paths a rule set
  reads) describe a rule set; `cr_decision_len`, `cr_decision_fired`,
  `cr_decision_truth`, `cr_decision_selected_len`, `cr_decision_selected`,
  `cr_decision_output_value` and `cr_decision_outputs_value` read a decision
  without evaluating it again. Every evaluation vector also passes from a
  native value rebuilt with these functions, and their tests run under Miri.
- C ABI, actions, grids, nodes and batches (task E.1c): action registries of
  C functions by name (`cr_actions_new`, `cr_actions_add`), checked with
  `cr_ruleset_check_actions` and run with `cr_ruleset_run`. Each action gets
  a `cr_action_call` (`cr_action_call_decision`, `_rule`, `_input`, and
  `cr_action_call_fail`, whose message becomes the error's cause); a
  `CR_ACTION_ERROR` keeps the decision (`cr_error_decision`, the same handle
  the actions saw) and the rules whose actions had run. `cr_decision_rule_name`
  and `cr_decision_rule_output`. Decision tables from grids (`cr_grid_new`,
  `cr_grid_push_row`, `cr_grid_finish`; after a failed row a grid can only be
  freed); single conditions and values (`cr_node_read`, `cr_node_write`,
  `cr_node_evaluate_tree`, `cr_node_evaluate_value_tree`, with their result
  trees); and batches (`cr_ruleset_evaluate_many`, `cr_batch_len`,
  `cr_batch_get`), which report the first input that fails. Every
  conformance vector now runs through the C ABI.
- Python binding: `RuleSet.read_decision(text, format="json")` reads a
  recorded decision back, checked against the rule set (`decision_mismatch`
  otherwise), as `cr_ruleset_read_decision` does in C (task E.1d); it explains
  and writes like an evaluated one.
- CI builds and runs the C example on Windows with MSVC too (task E.1d).
- C++ (`bindings/cpp`, task E.2a): `cleanrules.hpp`, a header-only C++17
  layer over the C ABI. RAII handles (`ruleset`, `document`, `decision`,
  `batch`, `node`, `grid`, `actions`, `limits`) that move, and values
  (`value`) that also copy; borrowed views (`value_ref`, `decision_ref`).
  Values build from C++ data (`value::map({{"years", 7}})`, dates, opaque
  values) and read back with `as_int`, `as_string`, ... Errors as in
  `std::filesystem`: every call that can fail throws an exception of the
  hierarchy of `spec/errors.md` (`cleanrules::error`, `format_error`,
  `missing_field_error`, ...), or fills an `error_info &` and never throws;
  built without exceptions, only the second exists. Actions are C++
  callables, and one that throws stops the run with an `action_error`
  nested over its exception. Read from a temporary, views are owned copies.
  A CMake package (`find_package(cleanrules)`, targets `cleanrules::c` and
  `cleanrules::cleanrules`) that builds the C library with cargo, statically
  or shared, for the platform CMake builds for (`CLEANRULES_RUST_TARGET`),
  and installs both headers. The
  example `docs/examples/discounts.cpp`; CI builds and tests it on Linux and
  macOS under ASan and UBSan, and on Windows with MSVC.
- C and C++ packages (task E.2b): a Conan 2 recipe
  (`conan create bindings/cpp/conan`, option `shared`) with a `test_package`,
  and a vcpkg overlay port (`--overlay-ports=bindings/cpp/vcpkg/ports`, static
  or dynamic by triplet) with a manifest-mode test. Both build through the
  CMake package, so the build machine needs a Rust toolchain; both give the
  targets `cleanrules::c` and `cleanrules::cleanrules` (C++17 whatever the
  profile's C++ standard). CI builds both on Linux and Windows. The CMake
  package now supports MSVC's static C runtime (`CLEANRULES_MSVC_STATIC_CRT`,
  from `CMAKE_MSVC_RUNTIME_LIBRARY`; Conan's `compiler.runtime=static`,
  vcpkg's static CRT triplets), derives iOS targets, and hands cargo the C
  compiler as linker when building for another platform. Without cargo, CMake
  now says to install it with rustup.
- C++ conformance runner (task E.3): the ctest test `conformance` runs every
  conformance vector through `cleanrules.hpp` twice, as `json:<id>` (JSON
  entry points and the throwing overloads; `read` vectors also with
  `error_info`) and `native:<id>` (inputs built with the value constructors,
  the `error_info` overloads, and decisions read back with the decision
  readers), comparing with a lossless JSON parser of its own. Under
  `CLEANRULES_SANITIZERS`, any AddressSanitizer report fails a test, and so do
  leaks on Linux.
- Idiomatic JavaScript API (task F.2a), the root of the `cleanrules` npm
  package, the same in the Node addon and the WebAssembly build: conditions
  built with the `F` proxy and methods (`eq`, `ne`, `lt`, `le`, `gt`, `ge`,
  `and`, `or`, `not`, `add`, `sub`, `mul`, `div`, `neg`, `abs`, `isIn`,
  `between(low, high, { closed })`, `isNull`, `matches`, `startsWith`,
  `endsWith`, `contains`; fuzzytool's `&`, `|` and `~` are `.and()`, `.or()`
  and `.not()`), the functions `field(...path)`, `constant(value)`, `and`, `or`
  and `not`, and immutable `Expr`, `Field` and `Const` nodes (`tag`, `kind`,
  `children()`, `walk()`, `fieldPaths()`, `sameAs()`, `toString()` with the
  canonical text, `toJSON()` with the node's JSON form, `path`, `value`;
  assigning to one is a `TypeError`), built by the core's constructors so that
  a bad node fails at once with an `ExpressionError`. The proxy never makes a field thenable (`then`), keeps
  symbols, `toJSON`, inspection and methods as members, reaches keys named like
  methods and indices with `.at(...)` or `field(...)`, and refuses `F.items[0]`
  (ambiguous in JavaScript) and JavaScript operators on nodes (`F.age >= 18`)
  with an `ExpressionError` naming the fix. `Rule` (name, condition, payload,
  `priority`, `tags`, `description`, `metadata` and `do`, a function or an
  action's name) and `RuleSet` (`hitPolicy`, `aggregate`, `logic`, `strict`;
  iterable, `length`, `rules`, `get` (`undefined` for an unknown name, like
  `Map`), `has`, `rule` (a `RuleNotFoundError` listing the rules),
  `fieldPaths()`, `evaluate`, `evaluateMany`, `readDecision`, `bind(actions)`,
  `run(data)` and `summary()`), with Python's checks and errors (an unknown
  option is a `TypeError`; `toJSON()` of rules and rule sets is an
  `UnsupportedError` until they can be written). `Decision`
  (`ruleset`, `results`, `selected`, `fired`, `hitPolicy`, `outputs`,
  `output`, `aggregated`, `explain()`, `whyNot(name)`, `toJSON()`) gives
  native values, and opaque values as the very objects read. `run` calls the
  selected rules' actions with an `ActionContext` (`rule`, `data`, `result`,
  `output`, `decision`), refuses unbound names first, and stops with an
  `ActionError` (with `cause`, `executed` and the decision) when one throws or
  returns a promise. Explanations and summaries are frozen objects of the
  classes Python has (`Explanation`, `RuleExplanation`, `Cause`, `CauseGroup`,
  `Counterfactual`, `Note`, `Reason`, `Summary`, `RuleSummary`, `FieldUsage`,
  and `RuleResult`), with the core's text as `toString()` and its JSON
  documents as `toJSON()`. `ZonedDateTime`, the aware datetime given back:
  local fields, `offsetSeconds`, `timeZone`, `epochMicroseconds`, `toDate()`,
  `toTemporal()` and the RFC 9557 text; it reads back as input. What the core
  cannot hold (a forged marker, an instant beyond its range) is opaque and
  comes back as the object read. Each build makes its own API classes; passing
  an object to the other build is a `TypeError` that says so. TypeScript
  declarations with literal types (`HitPolicy`, `Aggregate`, `Truth`, `Status`,
  `Kind`, `Closed`, `Tag`, `NoteKind`, `GroupKind`, `CompareOp`, `ReasonCode`),
  a typed `F` whose `then` is `undefined` and whose indices are `never`, and
  `Fields<T>` (`F as Fields<Order>`: checked keys, nothing possibly `undefined`
  under `noUncheckedIndexedAccess`); tests on both builds, in Node and Deno,
  comparing the builds' errors, outputs, explanations and summaries; the example
  `docs/examples/discounts.mjs`. The native layer, `cleanrules/native`, does
  not change; both builds gain internal functions that build nodes, rules and
  rule sets and give values back in a private encoding shared by the two.
- Documents, decision tables and result trees in the JavaScript package (task
  F.2b), the same in the Node addon and the WebAssembly build: `loads(text, {
  format, limits, actions })` and `dumps(value, { format, omitActions })` for
  conditions, rules, rule sets and decision tables in JSON, YAML, the text
  syntax and CSV, with Python's checks (a value node is not a document; an
  action given as code is an `UnsupportedError` with its rule's `pointer`
  unless `omitActions`); `load(path, options)` and `dump(value, path,
  options)`, promises that read and write files in Node and Deno, the format
  from the extension (`.json`, `.yaml`, `.yml`, `.rules`, `.csv`), a file over
  its format's size limit left unread, and an `UnsupportedError` naming
  `loads` and `dumps` in browsers; `ruleFromText(text, { do, actions, limits
  })`, fuzzytool's verb. Rules and rule sets read from documents keep the
  core's own (they write back exactly), with their named actions bound by
  `actions`. `toJSON()` of `Rule` and `RuleSet` is now their JSON document (it
  was an `UnsupportedError`). `DecisionTable` (header items as text, an `Expr`
  or a `TableOutput`; cells as text, an `Expr`, `null`/`undefined` or a
  constant; `hitPolicy` including `output_order`, `aggregate`, `logic`,
  `strict`, `limits`; `inputs`, `outputs`, `rows` of `TableRow`, `ruleset`,
  `evaluate`, `evaluateMany`, `summary`, `toJSON()`), built by the core from
  the grid one item at a time, with errors at `/header/<c>` and
  `/rows/<r>/<c>`, also for values JavaScript cannot give. `evaluateTree(condition,
  data, { logic, strict })` and `evaluateValueTree(value, data, { strict })`
  give a `ResultTree` (`node`, `truth`, `value`, `reason`, `children`,
  `toJSON()`), and an action's `ActionContext` has the `tree` of its rule's
  condition. `cleanrules/wasm`, the WebAssembly build initialised by hand: the
  root's exports, the native classes in `native`, and `init(source)` (a URL, a
  `Request`, a `Response`, bytes or a `WebAssembly.Module`; the package's file
  when left out); no top-level `await`; before `init` resolves, what needs the
  module throws an `Error` with the code `ERR_CLEANRULES_NOT_INITIALISED` that
  says to call it, and a copy of an export taken before `init` forwards to the
  real value after it; `version` and `FORMAT_VERSION` are `undefined` until
  then; calling it twice is harmless. `loads` and `load` are typed
  `DecisionTable` for `format: 'csv'` and `Expr | Rule | RuleSet` for
  `'text'`. In rule sets and tables, an empty aggregate name (`''`) is an
  unknown aggregate (only `undefined` and `null` leave it out), as in Python;
  `evaluateTree` refuses a value node with its own hint. TypeScript declarations for all of it (`wasm.d.ts` for the new
  entry). The idiomatic API is made once per native layer, so `cleanrules` on
  WebAssembly and `cleanrules/wasm` share their classes. `npm test` measures
  the coverage of the JavaScript half with Node's own and fails under 90 % of
  lines. The example `docs/examples/risk.mjs`. Internal functions and classes,
  the same in both builds, read documents and tables and give result trees
  back; the native layer, `cleanrules/native`, does not change.
- JavaScript conformance runner (task F.3a, `bindings/js/test/conformance.test.js`):
  every vector, text, YAML and table reads included, through JSON on the
  native layer (`json:<id>`) and through native JavaScript data on the
  idiomatic API (`native:<id>`: conditions, rules and rule sets built in code
  and checked against the core's reading of the same JSON, inputs as `bigint`,
  `float(x)`, `decimal`, `date`, `datetime`, `Date`, Temporal and `Map`,
  results compared as the values given back, and the same data through the
  native layer compared exactly), with a lossless JSON reader and comparer of
  its own. It runs in `npm test`, `npm run test:wasm` and `npm run test:deno`,
  and alone with `npm run test:conformance`; vectors a route cannot run
  (grids have no JSON route) and native inputs no JavaScript form holds
  exactly (aware datetimes with microseconds without Temporal) are counted and
  listed. It found that a cause's node (`Cause.node`) gave float constants
  holding integers (`0.0`, `-0.0`) back as ints; the node now crosses as the
  core's JSON text. `toJSON()` of conditions, rules, rule sets, decision
  tables, decisions, explanations, summaries, result trees and errors now
  gives each float that holds an integer as `{"$float": n}`, so that
  `JSON.stringify` writes a document with the same meaning, which `loads` and
  `RuleSet.readDecision` read back (it wrote `1.0` as `1`, an int, and a
  decision so written was a `decision_mismatch`); the binding's Rust half
  decides it from the core's own writing (`stringifiable`, internal). Plain
  objects still lose the sign of a float zero and the order of integer-like
  keys; `dumps` and the native layer's `write()` are exact. The runner checks
  `JSON.stringify` of every decision, explanation, summary and result tree
  against the vectors, and reads every rule set, condition and document back
  with `loads` and `readDecision`.
- npm packages ready to publish, not published (task F.3b): the Linux glibc
  addons (`@cleanrules/node-linux-x64-gnu` and `-arm64-gnu`) are built in
  manylinux_2_28 containers and need glibc 2.28 or later, the floor of Node
  22's own binaries (they were built on Ubuntu 22.04 and needed 2.35); CI
  checks the symbol versions and runs the tests there on Node 22. The "Node
  binaries" workflow now also builds the WebAssembly module into the main
  package, runs `npm pack` for the nine packages, checks each tarball against
  an explicit list of files (`bindings/js/scripts/check-pack.js`: no tests,
  sources, addons or source maps in `cleanrules`; exactly its addon, a binary
  of its system and processor, in each platform package; one version
  throughout), and installs the tarballs into a new project on every platform
  (`bindings/js/scripts/install-packed.js`: `file:` specs and `overrides`,
  `npm install --offline`), where `import` and `require` of `cleanrules` and
  `cleanrules/native` must run on the platform package's addon and
  `--conditions=browser` on WebAssembly. The README lists the platforms and
  the WebAssembly fallback.
- Java binding, its native layer (task G.1a, `bindings/jvm`): Java 25 or
  later on the C ABI through the Foreign Function & Memory API, with bindings
  of `cleanrules.h` written by hand and no native code or dependencies of its
  own; module `io.github.cleanrules` (artifact
  `io.github.cleanrules:cleanrules`, not published). The package
  `io.github.cleanrules` holds what every layer shares: the errors, immutable
  `Limits`, the enums `Format`, `Truth`, `DocumentKind`, `HitPolicy` and
  `Aggregate` (with `jsonName()` and `fromJsonName`), and `CleanRules`
  (versions and where the library came from). The native layer is
  `io.github.cleanrules.ffi`, as `cleanrules/native` is in JavaScript:
  `Document`, `RuleSet` (read in JSON, YAML, text or CSV, written, summarized,
  described with `logic()` among others, evaluated on Java data or JSON, in
  batches from any `Iterable`, `readDecision`, `checkActions` and `run`),
  `Decision` (`firedAt`, `truth`, `selected`, outputs as Java values, written
  and explained), `Node` (read, written, its field paths, and its result trees
  on Java data or JSON), `Action` and `ActionCall`; the internals are a
  package the module does not export. Java data is read along the paths the
  rules read, each object once: `Optional`, numbers with `BigInteger` and
  `BigDecimal`, strings, enum constants as their names, `java.time` and the
  legacy dates, lists, arrays, maps (sequenced maps in order, others sorted),
  records, and the public fields and JavaBean accessors of other objects;
  anything of the Java platform not listed, and the binding's own objects, is
  opaque and never read through, and opaque values come back as the same
  objects; an index beyond `Integer.MAX_VALUE` is missing. Outputs come back as `Long`, `Double`, `BigDecimal`,
  `LocalDate`, `LocalDateTime`, `ZonedDateTime`, unmodifiable lists and
  sequenced maps. Errors are unchecked exceptions with the hierarchy of
  `spec/errors.md` (`CleanRulesException`, `MissingFieldException`...), with
  `code()`, `hint()`, every context field (`line()`, `column()` and `row()` as
  `OptionalInt`) and `json()`; a getter that threw is the cause of a
  strict-mode `EvaluationException`, and an error of the virtual machine is
  never wrapped. Actions are lambdas called through one upcall stub that never
  lets an exception cross the native frames: what an action throws is the
  cause of the `ActionException`, which has the decision. An `ActionCall` is
  usable from other threads during its call only, and its `decision()` is one
  copy shared by the actions of a run. Handles are `AutoCloseable` with a `Cleaner` behind them,
  and a count of the calls using each, so closing twice does nothing, use
  after close is an `IllegalStateException`, and closing while another thread
  evaluates frees when that evaluation ends. The library is found by the
  system property `cleanrules.library.path`, the environment variable
  `CLEANRULES_LIBRARY_PATH`, `java.library.path` or the system loader, and one
  that is missing, of another ABI or format version, or loaded without native
  access for the module is a clear `UnsatisfiedLinkError`, every time. Gradle build (Kotlin DSL, wrapper, `--release 25`,
  `-Xlint:all -Werror`, javadoc with `-Xdoclint:all -Werror`) that builds the
  C ABI with cargo before its JUnit 5 tests, including a smoke pass of 131
  conformance vectors through JSON and 127 through Java data, and the example
  `docs/examples/Discounts.java` on the class path and the module path; CI job
  `jvm` on Linux, macOS and Windows with Temurin 25, which first checks the
  Gradle wrapper jar against the sha256 pinned in the repository and the one
  Gradle publishes.
- C ABI: `cr_node_field_paths`, the paths a single node reads, as
  `cr_ruleset_field_paths` gives a rule set's, so that a binding reads only
  those from native data when it evaluates a node; and `cr_ruleset_logic`, the
  rule set's logic as a static string, like `cr_ruleset_hit_policy`. C++:
  `ruleset::logic()` and `node::field_paths()` (both overloads).
- Idiomatic Java API (task G.1b, package `io.github.cleanrules`): conditions
  built with static imports and methods (`Conditions.field`, `constant`,
  `and`, `or`, `not`; `Expr` with `eq`...`ge`, `and`, `or`, `not`, `isIn`,
  `between` with `Closed`, `isNull`, `matches`, `startsWith`, `endsWith`,
  `contains`, `add`, `sub`, `mul`, `div`, `neg`, `abs`; `Field` with `path()`
  and `at(...)`, `Const` with `value()`), Java values as constants, the core's
  checks and messages, and the node's `tag()`, `kind()`, `children()`,
  `walk()`, `fieldPaths()`, `toJson()` and text; `equals` and `hashCode` are
  structural identity, with the core's platform-independent hash. Rules as
  immutable steps (`Rule.named(name).when(condition).then(key, value)
  .priority(n).tags(...).description(...).metadata(...).action(name or
  code)`); `RuleSet.of(...)` and `RuleSet.builder()` (hit policy, aggregate,
  logic, strict), an `Iterable<Rule>` with `get(name)`, `rule(name)` (the
  core's `RuleNotFoundException`), `evaluate`, `evaluateMany`,
  `readDecision`, `bind`, `run` (with or without `Limits`) and `summary()`;
  `Decision` (`AutoCloseable`, closing optional: `results()`, `selected()`,
  `fired()`, `outputs()`, `output()`, `aggregated()`, `explain()`,
  `whyNot(name)`, `toJson()`), `RuleResult`, `Action` and `ActionContext`,
  with the core's `action_error`; explanations and summaries as objects
  (`Explanation`, `RuleExplanation`, `Requirement`, `Cause` with
  `Cause.FieldValue`, `CauseGroup` with `GroupKind`, `Counterfactual` with a
  gap as a number, a `Period` of days or a `Duration`, `Note` with
  `NoteKind`, `Reason`, `Status`, `Summary`, `RuleSummary`, `FieldUsage` with
  `FieldUsage.Payload`), with the core's texts as `toString()`. Example
  `docs/examples/DiscountRules.java`, run by a test.
- C ABI, to build in code (task G.1b), with the core's checks and errors:
  `cr_node_new_field`, `cr_node_new_constant`, `cr_node_new_compare`,
  `cr_node_new_and`, `cr_node_new_or`, `cr_node_new_not`, `cr_node_new_is_in`,
  `cr_node_new_between`, `cr_node_new_is_null`, `cr_node_new_matches`,
  `cr_node_new_string_test`, `cr_node_new_arith`, `cr_node_new_abs` and
  `cr_node_new_neg`; what a node says about itself (`cr_node_tag`,
  `cr_node_kind`, `cr_node_children_len`, `cr_node_child`, `cr_node_detail`,
  `cr_node_same`, and `cr_node_hash`, FNV-1a over a fixed-width
  little-endian encoding, the same on every platform for one version); rules
  (`cr_rule`: `cr_rule_new`, `cr_rule_with_payload`, `cr_rule_with_priority`,
  `cr_rule_with_tags`, `cr_rule_with_description`, `cr_rule_with_metadata`,
  `cr_rule_with_action`, `cr_rule_tags`, `cr_rule_metadata`,
  `cr_rule_free`); `cr_ruleset_new`; `cr_ruleset_rule_position`, a lookup by
  name whose miss is the core's `rule_not_found`; `cr_ruleset_summary_actions`,
  the summary with the rules whose action is code marked;
  `cr_decision_explain_value`, the explanation document's structure as a
  value with the texts of each rule and cause and `holds`
  (`spec/json-format.md`, *Explanations*); and `cr_error_new_action`, the
  core's `action_error` for bindings that run actions themselves. The C
  example `docs/examples/discounts.c` builds a rule with them. C++:
  `node::field`, `constant`, `compare`, `arith`, `and_` and `or_` (named nodes
  and temporaries), `not_`, `is_in`, `between`, `is_null`, `matches`,
  `string_test`, `abs`, `neg`, and `tag()`, `kind()`, `children()`,
  `detail()`, `same_as()`, `hash()`, with `std::hash` and `std::equal_to`;
  `rule` with `make` and `with_*`; `ruleset::make` with `ruleset_settings`,
  `rule_position` and `summary(actions, format)`; `decision::explanation()`.
- Idiomatic Java API, second part (task G.1d): documents with `Documents`
  (`loads` from a `String` or UTF-8 bytes, `load(Path)` with the format of its
  extension, both with `Limits` and an action registry that binds the rules
  read; `dumps` and `dump(Path)`, with `omitActions`), returning a
  `DocumentContent`, a sealed
  interface of `Expr`, `Rule`, `RuleSet` and `DecisionTable` to take apart
  with a `switch`; rules and rule sets read keep the core's rules and write
  back exactly. `Documents.ruleFromText` (fuzzytool's verb: one rule, `rule_1`
  without a `RULE` line, with code, a registry, limits, or limits and a
  registry).
  `DecisionTable` from a grid (`DecisionTable.of(header, rows)` and
  `DecisionTable.builder()`: header items as text, `Expr` or `TableOutput`,
  cells as text, `Expr` or constants, `TablePolicy`, aggregate, logic,
  strict, limits; errors point at `/header/<c>` or `/rows/<r>/<c>`), with
  `hitPolicy()`, `aggregate()`, `logic()`, `isStrict()`, `inputs()`,
  `outputs()`, `rows()` (`TableRow`), `ruleSet()`, `evaluate`,
  `evaluateMany`, `summary()` and `toJson()`. `Expr.evaluateTree(data[,
  logic, strict])` and `evaluateValueTree(data[, strict])` give a
  `ResultTree` (`node()`, `truth()`, `value()`, `reason()`, `children()`,
  `toJson()`), and `ActionContext.tree()` the tree of the rule's condition.
  Example `docs/examples/RiskTable.java`, run by a test.
- The Java jar carries the native library (task G.1c): one jar,
  `io.github.cleanrules:cleanrules` (not published), with the C ABI library
  of the eight platforms of the npm packages at
  `/native/<platform>/<file>` (`darwin-x64`, `darwin-arm64`, `linux-x64-gnu`
  and `linux-arm64-gnu` for glibc 2.28 or later, `linux-x64-musl` and
  `linux-arm64-musl`, `win32-x64-msvc` and `win32-arm64-msvc`), each with its
  SHA-256 in `<file>.sha256`, and the platforms in the manifest
  (`Cleanrules-Native-Platforms`). After `cleanrules.library.path` and
  `CLEANRULES_LIBRARY_PATH`, which still come first, the binding takes this
  platform's library from the jar (on Linux, glibc or musl as the JVM's own C
  library, read from `/proc/self/maps` or the `java` launcher's program
  interpreter), extracts it into a new directory `cleanrules-native-<random>`
  under the new system property `cleanrules.tmpdir` or `java.io.tmpdir`
  (`rwx------` where there are POSIX permissions; on Windows with the access
  control lists of that directory, private in the default per-user
  `%TEMP%`), checks its size and SHA-256, loads it, and deletes it at once on
  Linux and macOS, so nothing is left unless the JVM dies while loading it; on
  Windows, which cannot delete a loaded DLL, a later JVM of the same user
  deletes such directories once they are an hour old and hold nothing but an
  unloaded library, never through a symbolic link or a junction. `java.library.path` and
  the system's loader are searched only when the jar has no library for the
  platform; a platform without one, a directory that cannot be written, a
  library that does not load and a damaged jar are each an
  `UnsatisfiedLinkError` naming the platform and the properties to set.
  `./gradlew jar` bundles the host's library (`cargo build --release --target
  <host's triple>`, musl linked dynamically on musl), and
  `-Pcleanrules.natives.dir=<dir>` prebuilt ones. New workflow "JVM natives"
  (`.github/workflows/jvm-natives.yml`, manual, pull requests that touch the
  binding, the core or the C ABI, and tags; it publishes nothing): the eight
  libraries (glibc ones in manylinux_2_28 containers, checked to need glibc
  2.28 at most; musl ones in Alpine), one jar checked by
  `bindings/jvm/scripts/check-jar.py` (exactly the eight, each a binary of its
  system and processor, glibc 2.28 at most, musl's libc for musl), and a
  smoke run from the jar with no override on the class path and the module
  path on Linux, macOS and Windows, x64 and arm64 (Microsoft's OpenJDK 25 on
  Windows arm64, where Temurin has none), on glibc 2.28 in manylinux_2_28
  with a checked Temurin 25 tarball, and in Alpine with Temurin 25. The
  examples run from the jar without `-Dcleanrules.library.path`. The Java
  README has a section on restricted environments (read-only containers,
  GraalVM native image, the macOS hardened runtime, jlink and jpackage,
  profilers).
- Scala 3 layer over the Java binding (task G.2): artifact
  `io.github.cleanrules:cleanrules-scala_3` (Scala 3.3 LTS, subproject
  `bindings/jvm/scala` of the same Gradle build), package
  `io.github.cleanrules.scaladsl`. Conditions with fuzzytool's operators (`&`,
  `|`, `~`), comparisons (`<`, `<=`, `>`, `>=`, `===`, `=!=`), arithmetic (`+`,
  `-`, `*`, `/`, unary `-`, `abs`), `isIn`, `between`, `isNull`, `matches`,
  `startsWith`, `endsWith` and `contains`, on `Expr`, `Field` and `Const`,
  which wrap the Java nodes (`==` is structural identity); field paths with
  `F.customer.age`, `F.items(0).price` and `F("key")` (`Dynamic`); typed
  constants (`Constant`, `Operand`, `None` as the null constant), also on the
  left for numbers, dates and datetimes (`1000 < F.total`, top-level
  extensions); an enum case with parameters as a constant is an
  `ExpressionException` that names it. `Rule(name, when, payload = ...,
  priority, tags, description, metadata, actionName, action)` and `with...`
  steps (`withTags` with varargs or a collection), `RuleSet(rules*)` and
  `RuleSet(rules, hitPolicy, aggregate, logic, strict)` (with `strict`, not
  `isStrict`), actions as Scala functions (`ActionContext => Unit`), `bind`,
  `run`, `evaluateMany`, `readDecision` and `ruleFromText`. Decisions with
  Scala types (`Option`, `Seq`, `VectorMap`), and explanations, summaries and
  result trees as case classes for pattern matching (`Explanation`,
  `RuleExplanation`, `Requirement` with `Cause` and `CauseGroup`,
  `FieldValue`, `Counterfactual`, `Note`, `Reason`, `Summary`,
  `RuleSummary`, `FieldUsage`, `ResultTree`), each with its Java object in
  `asJava` and its text as `toString`, with private constructors (built by
  `fromJava`). Extensions for errors: `ruleOption`, `pathOption`,
  `pointerOption`, `lineOption`, `columnOption`, `rowOption` and an
  `ActionException`'s `scalaDecision`. Scala data read lazily, only the paths
  the rules read: case classes by field name, `Option`, `Seq`, arrays, `Map`,
  `BigDecimal`, `BigInt`, Scala 3 enums and case objects (their names), and
  Java lists and maps holding Scala values. Errors are the Java binding's exceptions. Example
  `docs/examples/DiscountRules.scala`, run by a test.
- Scala 3 layer: documents and decision tables (task G.2b), delegating to the
  Java binding's `Documents` and `DecisionTable`. `loads(text[, format,
  actions, limits])` (a string or UTF-8 bytes) and `load(path[, format,
  actions, limits])` give a `DocumentContent`, the union `Expr | Rule |
  RuleSet | DecisionTable` of the Scala types for an exhaustive `match`
  (`DocumentContent.fromJava` and `asJava`); `actions` binds named actions to
  Scala functions on load, and `format` of a file is an `Option`.
  `dumps(value[, format, omitActions])` and `dump(value, path[, format,
  omitActions])` write one. `ruleFromText` takes `limits` too
  (`ruleFromText(text[, actions, limits])`). `DecisionTable(header, rows,
  hitPolicy, aggregate, logic, strict, limits)` with Scala cells (text,
  `Expr`, Scala constants, `None` for an empty cell, `Some(x)`) in any Scala
  collections, `TableOutput(name, values*)` with Scala constants, and
  `TableRow` as a case class with a private constructor; a table gives its
  settings (`strict`, `aggregate` as an `Option`), `inputs`, `outputs`, `rows`,
  `ruleSet`, `evaluate`, `evaluateMany` (also with limits), `summary` and
  `toJson` with Scala types. An enum case without parameters or a case object
  in a cell is its name as a string (`'High'`), as `spec/tables.md` (*Grids*)
  says of every value that is not a string; one with parameters, in a cell or
  an output's values, is an `ExpressionException` at its pointer
  (`/rows/<r>/<c>`, `/header/<c>`). `RuleSet.readDecision` takes `limits`, as
  Java's does. Example `docs/examples/RiskTable.scala`, run by a test.
- Java conformance runner (task G.3a, `bindings/jvm`, `ConformanceTest`):
  every vector, text, YAML and table reads included, through JSON on the
  native layer (`json:<id>`, decisions also through its readers) and through
  Java data on the idiomatic API (`native:<id>`: conditions, rules and rule
  sets built in code and checked against the core's reading of the same JSON;
  inputs as `Long`, `Integer`, `Short`, `BigInteger`, `Double`, `BigDecimal`,
  `LocalDate`, `LocalDateTime`, `Instant`, `OffsetDateTime`, `ZonedDateTime`,
  lists and `LinkedHashMap`; results compared as the values given back and as
  their `toJson()`, and the same data through the native layer compared
  exactly), with a lossless JSON reader and comparer of its own. It runs in
  `./gradlew test` and `check` (about 3 seconds), so CI runs it on Linux,
  macOS and Windows; grids have no JSON route, and every skip is counted and
  listed in `java/build/reports/conformance/conformance.txt`. It replaces the
  smoke pass of G.1a.
- Scala conformance route (task G.3c, `bindings/jvm`, `ScalaConformanceSuite`):
  every vector through the Scala layer (`scala:<id>`): conditions, rules and
  rule sets built with `F`, the operators, `Rule(...)` and `RuleSet(...)` and
  checked against the core's reading of the same JSON; inputs as Scala data
  (`Long`, `Int`, `BigInt`, `Double`, `BigDecimal`, `java.time`, `None` and
  `Some`, `Vector`, `List`, `Array`, `VectorMap`, `ListMap`, `SeqMap`, plain
  `Map`s with sorted keys, case classes); results compared as the Scala
  values given back, each class checked, and as their `toJson`; reads through
  `loads`, `dumps`, `ruleFromText`, `DecisionTable(...)` (grids included) and
  `readDecision`. It runs in `./gradlew test` and `check`, so CI runs it on
  Linux, macOS and Windows; the report is
  `scala/build/reports/conformance/conformance.txt`. The Java runner's engine
  (`Conformance`, `TestJson`, `JavaValues`) moved to the Java project's test
  fixtures (Gradle's `java-test-fixtures`, not published), unchanged in what
  it runs and checks.
- Conformance vector `rules/payloads/map-order-kept`: a map passed through a
  payload keeps the order of its keys, also unsorted and nested
  (`spec/data-model.md`, *Lists and maps*); no vector checked it before.
- Java: `RuleSet.readDecision(text, format, limits)` in the idiomatic API, as
  the native layer, Python and JavaScript have it (found by the conformance
  runner: `format/decisions/tree-too-deep` could not run through the
  idiomatic API).
- Maven artifacts of the JVM bindings, built and checked but not published
  (task G.3b; signing and uploading to Maven Central are M.2):
  `io.github.cleanrules:cleanrules` and
  `io.github.cleanrules:cleanrules-scala_3`, which depends on it (same
  version) and on `org.scala-lang:scala3-library_3`, both in `compile` scope.
  Gradle's own `maven-publish` plugin
  (`bindings/jvm/gradle/publishing.gradle.kts`) writes each with its sources
  and javadoc jars (the Scaladoc for Scala), a POM with name, description,
  project URL, licence (Apache-2.0), developer, SCM and issue management,
  Gradle module metadata (Java 25) and checksums (`md5`, `sha1`, `sha256`,
  `sha512`) to a local repository only
  (`./gradlew publishAllPublicationsToStagingRepository`, into
  `bindings/jvm/build/staging`). `bindings/jvm/scripts/check-staging.py`
  checks it against Maven Central's requirements (coordinates, release
  version, files, checksums, POM fields, dependency scopes, module metadata,
  what each jar holds, and the native libraries as `check-jar.py` checks
  them; signatures deferred), and `bindings/jvm/scripts/resolve-staging.sh`
  resolves both from it in a clean Gradle project, with Gradle module
  metadata and with the POMs only, and runs a Java and a Scala smoke program
  with the library from the jar. The "JVM natives" workflow stages them with
  the eight libraries, checks them (on a tag, at the tag's version), and
  resolves and runs them on Linux, macOS and Windows, x64 and arm64, and in
  Alpine. The javadoc now documents the exported packages only (not
  `io.github.cleanrules.internal`), and its title names cleanrules.
- Go binding, first part (task H.1a, `bindings/go`, module
  `github.com/cleanrules/cleanrules/bindings/go`, package `cleanrules`, not
  published): cgo over the C ABI, Go 1.24 or later, standard library only. It
  links the static library cargo builds in the repository by its full path
  (on Windows, for the `x86_64-pc-windows-gnu` target, since cgo links with
  MinGW-w64), or another one with the tag `cleanrules_external` and
  `CGO_LDFLAGS`. Conditions built with functions and methods
  (`Field("customer", "age").Ge(18).And(Field("country").IsIn("ES", "PT"))`,
  `And`, `Or`, `Not`, every node of `spec/ast.md`), checked by the core as
  they are built, with the error carried along the chain (`Err`), the core's
  text as `String()`, and `Tag`, `Kind`, `Children`, `FieldPaths`, `Equal`
  and `Hash`; `NewRule` and `NewRuleSet` with functional options (`Then`,
  `WithPriority`, `WithTags`, `WithDescription`, `WithMetadata`,
  `WithAction`; `WithHitPolicy` with `HitPolicyFirst`...`HitPolicyCollect`,
  `WithAggregate` with `AggregateSum`...`AggregateCount`, `WithLogic`,
  `WithStrict`), `Rule.With` and `Must`; `RuleSet.Evaluate` and
  `EvaluateMany` on Go data read along the rule set's paths only (maps by
  their string keys, `map[any]any` included, slices, structs by exported
  field as `encoding/json` chooses them, with `cleanrules` and `json` tags,
  pointers, `time.Time`, `math/big`, and the binding's `Decimal`, `Date` and
  `DateTime`, which marshal to and from their text), each container read once
  per input; `Decision` with Go values back as copies (results, selected,
  fired, outputs, output, aggregated, `TruthTrue`/`TruthFalse`/
  `TruthUnknown`), its JSON document (`JSON`), `Explain` and `WhyNot` as
  objects from `cr_decision_explain_value` with the core's text and JSON
  (`Explanation.JSON`, `ForRule`; working after the rule set is closed),
  `Summary` as objects; `Bind` and `Run` with Go functions as actions, called
  through one `//export` trampoline and a `cgo.Handle` in C memory, each on a
  goroutine of its own so that nothing unwinds through the core's frames: an
  action's error is wrapped in the `action_error`, and a panic or
  `runtime.Goexit` is raised again by `Run`; errors as values, one `*Error`
  with the code and context (`Pointer` nil where it does not apply) and a
  sentinel per code for `errors.Is`, never with a C function's name, and
  `invalid_argument` never from what a program gives. Rule sets and decisions
  have `Close` (safe while other goroutines use them) and are freed by
  `runtime.AddCleanup` otherwise; nil and zero values give errors, never
  panics. Tests with `testing` only (every operator and its text, each Go kind
  both ways, structs against `encoding/json`, map keys and their order,
  errors, actions, panics, `runtime.Goexit`, goroutines, cleanups and shared
  ownership, `-race` and `cgocheck2`), a strict smoke pass over 623
  conformance vectors through this API and Go data, and the example
  `docs/examples/discounts.go`. CI: job `go` on Linux, macOS and Windows
  (`gofmt`, `go vet`, `go test -count=1`, which a rebuilt Rust library needs,
  since Go caches test results by the link flags).
- A limit on the values read from native data, `max_values` (1,000,000 by
  default; `spec/data-model.md`, *Reading native data*, *Limits*): data whose
  objects are shared, such as a "diamond" that references the same object
  twice at each of 30 levels, was converted once per reference, and a list
  could declare any length, so an input could exhaust memory. Every binding
  that reads native data now counts what it reads for one input (each value
  placed where a path ends or stops, with everything inside it, a shared
  object each time; each position of a list or record the paths go through,
  checked before it is allocated) and refuses an input beyond the limit, as
  every other limit does, in strict mode and outside it: `limit_exceeded` (a
  `FormatError`) with `name` `max_values` and, in a batch, the `row`, built by
  the core. Native constants and rule metadata are converted under the
  default limit too, the error naming the rule when it is known. Core:
  `Limits::max_values`, `value::ValueCount` and `value::too_many_values`;
  `Limits` and `NullCause` are now `#[non_exhaustive]`. C ABI:
  `CR_LIMIT_MAX_VALUES` and `cr_error_new_max_values`. Python: `max_values=`
  on `RuleSet.evaluate`, `evaluate_many` and `run`, `DecisionTable.evaluate`
  and `evaluate_many`, `evaluate_tree` and `evaluate_value_tree`.
  JavaScript: `limits.maxValues`, with `{ limits }` options on `evaluate`,
  `evaluateMany`, `run` (also `DecisionTable`), `evaluateTree` and
  `evaluateValueTree`, and a last `limits` argument on the native layer's
  `evaluate`, `evaluateMany` and `run`. Java: `Limits.maxValues` and
  `withMaxValues`, applied by every evaluation that takes `Limits`, and new
  overloads `Expr.evaluateTree(data, logic, strict, limits)`,
  `evaluateValueTree(data, strict, limits)` and the same on `ffi.Node`; Scala
  through Java's `Limits`, with the same two tree overloads. C++:
  `limit::max_values`. Conformance: 14 vectors in `rules/limits.json`, with
  the new optional `limits` (`max_values`) of `evaluate` vectors, run with
  native data only. Go follows with H.1c.
- Go binding (task H.1c): `max_values` on Go data. `Limits.MaxValues`
  (1,000,000 by default; 0 keeps the default, a negative value is a
  `format_error`), and `WithLimits` now also applies to `RuleSet.Evaluate`,
  `EvaluateMany` and `Run` and `DecisionTable.Evaluate` and `EvaluateMany`
  (a new option type, `EvaluateOption`, which these take as variadic
  options) and to `Expr.EvaluateTree` and `EvaluateValueTree`, where only
  `MaxValues` acts: Go data has a limit of its own, and the evaluations give
  the C ABI no limits, as before. The reader counts what it places as the specification says
  (a copy of a shared container counts its size, kept with it, and is never
  made beyond the limit; a slice or an array along the paths counts its
  length before it is allocated, so `make([]struct{}, math.MaxInt)` is
  refused at once) and refuses an input beyond the limit, strict or not,
  with the core's `limit_exceeded` (`Name` `"max_values"`, `Row` in a batch).
  `Const`, comparisons with Go values, `Then`, `IsIn`, `WithTags` and
  `WithMetadata` convert under the default limit, the errors of tags and
  metadata naming the rule.
  The Go smoke pass runs `rules/limits.json` with Go data (13 vectors; the
  one with a limit of 0 is skipped and counted, since 0 is the default in
  Go).
- Go conformance runner (task H.2a, `bindings/go`, `TestConformance`): every
  vector, text, YAML and table reads included, through JSON text
  (`json:<id>`: `Loads`, `Dumps`, `ReadDecision`, and unexported JSON entry
  points for inputs in `jsonentry.go`, over the C ABI's
  `cr_ruleset_evaluate`, `cr_value_from_json` and `cr_node_evaluate_tree`, as
  Python's private ones; decisions also through their methods) and through Go
  data on the idiomatic API (`native:<id>`: conditions, rules and rule sets
  built in code and checked against the core's reading of the same JSON;
  inputs as every integer type, `big.Int`, `float32` and `float64`, `Decimal`,
  `Date`, `DateTime`, `time.Time`, slices, arrays, maps and structs, named
  types and pointers, in turn; results compared as the Go values given back,
  each Go type checked, and as their JSON forms), with a lossless JSON reader
  and comparer of its own. It runs in `go test` (about 6 seconds with a debug
  library), so CI runs it on Linux, macOS and Windows, and prints its report;
  grids have no JSON route, the `max_values` vectors run with Go data only,
  and the one vector with a limit of 0 has no Go route (0 keeps the default):
  every skip is counted and listed in `bindings/go/build/reports/conformance.txt`.
  It replaces the smoke pass of H.1a.
- Go binding, second part (task H.1b): documents, decision tables, result
  trees and prebuilt libraries. `Loads` (a string; bytes as `string(b)`) and
  `Load` (a file, its format from its extension `.json`, `.yaml`, `.yml`,
  `.rules` or `.csv`, refused before reading when beyond its size limit) give
  a `Document`, a sealed interface of `*Expr`, `*Rule`, `*RuleSet` and
  `*DecisionTable` read with a type switch; `Dumps` and `Dump` write one.
  Options of their own types (`LoadOption`, `TextOption`, `DumpOption`,
  `ReadOption`, `TableOption`, `TreeOption`, `ValueTreeOption`), and an option
  shared by several functions is a value of all their types (`FormatOption`,
  `LimitsOption`, `ActionsOption`, `AggregateOption`, `LogicOption`,
  `StrictOption`), so the compiler rejects an option where it does not apply:
  `WithFormat` (`FormatJSON`, `FormatYAML`, `FormatText`, `FormatCSV`),
  `WithLimits` with a `Limits` struct mirroring the C ABI's limits
  (`DefaultLimits`; a 0 field keeps the default, a negative one is a
  `format_error`; `MaxSize` sets every size limit unless `MaxYAMLSize` or
  `MaxTextSize` is set) and `WithActions` (binds a rule set's action names on
  loading; checks a rule's). A nil option of any kind is a
  `rule_definition_error` whose hint lists the function's options. Go has no
  `omit_actions`: a Go rule only names its action, which is always written.
  `RuleFromText` (fuzzytool's verb), `RuleSet.ReadDecision` with format and
  limits. `NewDecisionTable(header, rows, ...TableOption)` over the C ABI's
  open grid: header items are CSV header texts (through pointers, named
  string types too), input `*Expr`s or `TableOutput`s; cells are text
  (`string`), empty (`nil` or a nil pointer other than a nil
  `*Expr`, which is an `expression_error`), nodes (`*Expr`), named string
  types as values (`type Level string`, Go's enums: a constant under inputs
  and outputs, the name or description under `RULE` and `DESCRIPTION`, an
  error under `PRIORITY`, never a field name) and other constants, each
  given with its kind (`cr_grid_push_row_cells`), with errors pointing at
  `/header/<c>` and `/rows/<r>/<c>`; `WithTablePolicy`
  (`TablePolicyFirst`...`TablePolicyOutputOrder`, `TablePolicyCollect`), and
  `WithAggregate`, `WithLogic` and `WithStrict` shared with rule sets.
  `DecisionTable` gives `HitPolicy`, `Aggregate`, `Logic`, `Strict`,
  `Inputs`, `Outputs`, `Len`, `Rows` (`TableRow`: name, priority as
  `*int64`, description, cells as `*Expr` or nil), `RuleSet` (compiled once),
  `Evaluate`, `EvaluateMany`, `Summary`, `JSON` and `Close`.
  `Expr.EvaluateTree` (with `WithLogic` and `WithStrict`),
  `EvaluateValueTree` (with `WithStrict`) and `ActionContext.Tree` give a
  `ResultTree` (`Tag`, `Path`, `Truth`, `Value`, `Reason`, `Children`,
  `Node()`, `JSON()`). Prebuilt static libraries (release with fat LTO and
  one codegen unit, debug information stripped: 5 to 12 MB each) for eight
  platforms at `lib/<os>_<arch>[_musl]/libcleanrules_ffi.a` of the module Go
  users will get (task H.2), linked by `link_<os>_<arch>.go` files with each
  target's system libraries as Rust 1.97 lists them: macOS x64 and arm64
  (macOS 11.0), Linux x64 and arm64 with glibc 2.28 or later, the same with
  musl (Alpine) under the tag `cleanrules_musl`, Windows x64 (MinGW-w64's GCC,
  Rust's GNU target) and arm64 (llvm-mingw, Rust's GNU LLVM target); another
  platform, Android and iOS included, stops the build with an error that
  names the problem, and so does a build without cgo. In this repository
  they need the tag `cleanrules_prebuilt`, and the default stays the library
  cargo builds. `bindings/go/scripts/assemble.py` writes the module (the
  package as it builds with that tag, the header, the libraries, and empty
  packages so that `go mod vendor` copies them), `check-libs.py` checks it
  (each library an archive of objects of its platform, and C probes linked
  in manylinux_2_28 and Alpine: glibc 2.28 at most, or musl's libc), and the
  workflow "Go libraries" (`go-libs.yml`, Rust 1.97) builds, assembles and
  checks it and uses it from a clean module, also vendored, with the
  package's tests, on Linux, macOS and Windows, x64 and arm64, and in Alpine.
  Example `docs/examples/risk_table.go`.
- Go module `github.com/cleanrules/cleanrules-go`, assembled and checked but
  not published (task H.2b; its repository, push and tags are M.2):
  `bindings/go/scripts/assemble.py` writes the tree that repository will
  hold, with `go.mod` (the module path and go directive only), the package's
  Go files as they build with the prebuilt libraries, the header, the eight
  libraries, a README for Go users with absolute links
  (`bindings/go/scripts/README.module.md`), LICENSE, NOTICE and `VERSION`
  (the workspace's). `bindings/go/scripts/check-module.py` checks it: exactly
  those files, each Go file as assembled from `bindings/go`, Go's and
  GitHub's size limits, no `require` or `replace`, the version (a semantic
  version, the workspace's; `--release` on tags, and 0.0.0 refused there),
  the README's links (absolute, and to files and headings that exist) and
  its table of platforms (the same as the binding's README), LICENSE,
  NOTICE and header as the repository's, and the libraries as
  `check-libs.py` checks them. `bindings/go/scripts/smoke.sh` now resolves
  the tree from a clean module outside the repository with `GOPROXY=off`
  (no other module, no `go.sum`), checks that the library reports the
  tree's `VERSION`, and runs the README's example, also vendored. The
  workflow "Go libraries" runs it on every platform and in Alpine, and
  pushes, tags and publishes nothing.
- Erlang binding (task N.2): the OTP application `cleanrules` in
  `bindings/erlang` (rebar3, Erlang/OTP 26 or later), with a NIF written with
  rustler 0.39.0 on the core (crate `cleanrules-erlang`, a workspace member)
  and its internal module `cleanrules_nif`: rule sets read from documents as
  immutable resources shared by processes, evaluation of one input (on the
  normal scheduler within a measured budget, else on a dirty CPU scheduler),
  batches, explanations, summaries and conversions on dirty CPU schedulers,
  Erlang terms read and given back as `spec/data-model.md` (*Erlang*) says,
  `max_values` counted, panics caught as `{error, #{code => internal_error}}`
  and the core's errors as `{error, Map}`. Prebuilt libraries for eight
  platforms, downloaded and checked against `nif-checksums.config` when a
  package is compiled (`scripts/nif.escript`); the workflow "Erlang NIFs"
  builds and uses them, and publishes nothing. Common Test suites, and an
  `erlang` job in CI (Linux with OTP 26 and 29, Windows, macOS). After the API
  review: decisions as maps with `results`, `selected`, `output` and
  `aggregated`; `decision_write/4` and `decision_read/4` for decision
  documents; summaries also as terms; `error_parent/1`; an error's `node` as
  its JSON form as a term; a rule set whose call on the normal scheduler took
  over a millisecond goes to a dirty scheduler from then on; and caller
  limits `max_depth` and `max_nesting` above 2,048 refused with `badarg`
  (deeper documents overflow a dirty scheduler's stack). The errors of
  Erlang are described in `spec/errors.md` (*In each language*). The
  idiomatic module `cleanrules` is task N.3.
- Core: `Value::drop_iteratively`, which drops a value with an explicit stack.
  The sparse value tree of an input is as deep as the longest field path a
  rule set reads, and dropping it recursively overflowed a BEAM scheduler's
  stack (a path of 20,000 segments crashed the VM); bindings drop such values
  with it.
- Data model (`spec/data-model.md`, *Erlang*; task N.1): how Erlang terms
  become values and come back, ahead of the Erlang binding (phase N): maps
  with binary or atom keys (never creating atoms), integers of any size,
  floats, UTF-8 binaries as text, the atoms `true`, `false`, `null`,
  `undefined` and `nil`, `calendar` dates and datetimes, decimals and aware
  datetimes as tuples tagged by the binding, and Elixir's `Date`,
  `NaiveDateTime`, `DateTime` and `Decimal` structs. No vectors: the Erlang
  runner (task N.4) will run every vector with Erlang terms.
- Diagrams (task V.1, `spec/visual.md`): the core draws conditions, rules,
  rule sets, explanations and decision tables as DOT (Graphviz), Mermaid and
  standalone HTML (no script, no external resource), or an HTML fragment to
  embed, with no graphics library. A condition is its tree (`all`, `any`,
  `not`, and each other node a leaf in the canonical text); a rule adds its
  outputs and action; a rule set shows, from its summary, the fields each
  rule reads and its outputs, ranked by the policy; an explanation shows each
  rule's causes marked with their truth values (classes and words, so colour
  is never the only mark) and counterfactuals, the selected rules
  highlighted; a decision table is its HTML grid, with the status of each row
  when given a decision of its rule set. Labels are escaped for each format
  (DOT strings, Mermaid entity codes, HTML; HTML elements also carry their
  colours in `style` attributes, for sanitizers that remove `<style>`) and
  cut at 100 characters, and a
  diagram has at most `max_diagram_size` elements (20,000 by default;
  `limit_exceeded` with `name`). Rust: `cleanrules::visual` (`DiagramFormat`,
  `draw_condition`, `draw_rule`, `draw_ruleset`, `draw_explanation`,
  `draw_table`, `draw_document` with an optional decision for a table's
  grid; `Mark`, `TruthClass` and the sealed `ToMark` trait, which the graded
  truth values of phase J implement in the core with `Mark::degree`)
  and `Limits::max_diagram_size`. C ABI: `cr_node_draw`, `cr_rule_draw`,
  `cr_ruleset_draw` (with the flags of actions given as code),
  `cr_decision_draw` and `cr_document_draw` (a table with an optional
  decision), the formats `CR_DIAGRAM_DOT`, `CR_DIAGRAM_MERMAID`,
  `CR_DIAGRAM_HTML` and `CR_DIAGRAM_HTML_FRAGMENT`, and the limit
  `CR_LIMIT_MAX_DIAGRAM_SIZE`; each text is the caller's, freed with
  `cr_string_free`. 42 conformance vectors of the new kind `draw`
  (`conformance/vectors/visual/`), run by the core and the C ABI and skipped,
  counted and explained by the other runners until the bindings draw (V.2).
  Example in `docs/examples/diagrams.md`.
- Fuzzy logics in the core (task J.1a): fuzzytool's t-norms, s-norms and
  complements, selected by name, as logics with the capability `Graded`
  (`spec/ast.md`, *Truth values*, *Logics*). The logics `min`, `prod`,
  `lukasiewicz`, `einstein`, `hamacher` (parameter `gamma`, default 0),
  `drastic`, `nilpotent`, `yager` and `dombi` (parameter `p`) and `frank`
  (parameter `s`), each a t-norm with its dual s-norm; the complements
  `standard`, `sugeno` (`lam`) and `yager` (`w`). A truth value is an
  interval of degrees: a known degree `d` is `[d, d]` and unknown is
  `[0, 1]`; connectives work on the bounds, so crisp values follow Kleene's
  tables exactly, and the boundary conditions of norms hold exactly where
  fuzzytool's floating-point formulas approximate them. Numbers in `[0, 1]`
  in the data are degrees (`spec/data-model.md`, *Fuzzy degrees*). Result
  trees write a degree as a float and an undetermined interval as
  `[lo, hi]` (`spec/json-format.md`, *Result trees*), and a logic has a JSON
  form, a name or `{"name": ..., "p": ..., "complement": ...}`
  (*Logics*, JSON Schema `spec/schemas/v1/logic.schema.json`); fuzzytool's
  aliases `product` and `zadeh` are read, and written back under the
  canonical names. Core: `logic::{Fuzzy, Norm, Complement, Interval,
  Graded, AnyLogic}` (`Norm::{hamacher, yager, dombi, frank,
  with_parameter}` and `Complement::{sugeno, yager, from_name, registered}`
  check parameters; `AnyLogic::{from_name, with_parameter, from_parts,
  as_fuzzy, evaluate_tree}`; `Graded::firing_degree`; `Display` for
  `Interval`, and `visual::ToMark` for `Interval`, so that diagrams mark a
  degree as `0.7` and an interval as `[0.2, 0.9]`), the new `LogicName` variants with `is_graded` and
  `parameter_key`, `eval::AnyTree`, and `format::{read_logic, write_logic,
  write_any_result, any_result_value, write_graded_result,
  graded_result_value, write_graded_truth}`; graded logics evaluate one
  condition (`AnyLogic::evaluate_tree`, or `evaluate_tree` with a `Fuzzy`). Rule sets and decision
  tables still take `boolean` only: a graded logic there is `unsupported`
  until firing degrees (task J.2). Checked against fuzzytool 0.7.0
  (`crates/core/tests/data/fuzzytool_norms.json`, 7,168 values) and 98
  conformance vectors in `ast/logics.json`, generated from fuzzytool by
  `conformance/tools/fuzzy_vectors.py`, plus 6 read vectors. The bindings
  select graded logics in J.1b; their runners skip the graded vectors and
  count them. Example: `docs/examples/fuzzy.rs`. New core dependency:
  `libm` 0.2.16 (pure Rust, musl's algorithms, MIT, without default
  features), for every power and logarithm of the fuzzy logics, so every
  platform and WebAssembly compute the same bits.
- C ABI: `cr_grid_push_row_cells`, a grid row whose cells say what they are
  (`CR_CELL_TEXT`, `CR_CELL_VALUE`, `CR_CELL_NODE`), so that a string can be
  a value, such as a host language's enum constant, which the core reads by
  its column (task H.1b review).
- C ABI, for what rules, documents, tables and result trees hold (task
  G.1d): `cr_ruleset_rule`, `cr_rule_name`, `cr_rule_description`,
  `cr_rule_action`, `cr_rule_priority`, `cr_rule_when`, `cr_rule_payload_len`,
  `cr_rule_payload_key`, `cr_rule_payload_value` and `cr_rule_from_text`;
  `cr_document_new_condition`, `cr_document_new_rule`,
  `cr_document_condition` and `cr_document_rule`; grids with an open header
  (`cr_grid_new_open`, `cr_grid_add_column_text`, `cr_grid_add_column_input`,
  `cr_grid_add_column_output`) and cells that are nodes
  (`cr_grid_push_row_nodes`); `cr_document_table_value`,
  `cr_document_table_row`, `cr_document_table_input` and
  `cr_document_table_cell`; result trees as handles (`cr_tree`:
  `cr_tree_new_condition`, `cr_tree_new_value`, `cr_decision_rule_tree`,
  `cr_tree_value`, `cr_tree_len`, `cr_tree_node`, `cr_tree_free`). C++:
  `ruleset::rule_at`, `rule::from_text`, `name()` (borrowed),
  `description()`, `action_name()`, `priority()`, `when()` and `payload()` of
  a rule, `document::from_condition`, `from_rule`, `as_condition` and
  `as_rule`.
- Core (task G.1d): `format::result_value`, a result tree as a value, written
  by the same generic writer as `write_result` (the C ABI's `cr_tree_value`);
  and `Document::condition`, the one check that only a condition is a
  condition document, used by the JSON and YAML readers, the text reader and
  `cr_document_new_condition`.
- Core: `RuleSet::rule_position`, the lookup of a rule by name, with the
  `rule_not_found` error (`no rule named "x"`, the names there are);
  `Config::from_names`, a rule set's settings by name (whose hints
  `TableConfig::from_names` shares); `Rule::with_payload_entry` and
  `Rule::try_metadata`, which checks that metadata is data;
  `rules::action_error` and `ActionFailure`, the `action_error` of an action a
  binding ran, now shared by JavaScript (same messages) and the C ABI; and
  `format::explanation_value`, the explanation as a value with its texts.
- Specification: in Java, `equals` and `hashCode` of nodes are structural
  identity (`spec/ast.md`); the Java values given back include constants,
  metadata, explanation values and gaps (`spec/data-model.md`); the C ABI's
  explanation value (`spec/json-format.md`, *Explanations*). With G.1d, the
  Java values given back also cover a decision table's output values and row
  priorities and the values of a result tree (`spec/data-model.md`); the C
  ABI's result tree value (`spec/json-format.md`, *Result trees*); and Java's
  empty cells in grids (`spec/tables.md`, *Grids*).
- WebAssembly build of the JavaScript binding (task F.1b): the same npm
  package `cleanrules` runs in browsers, Deno (2.6 or later) and other runtimes
  on a WebAssembly module built with wasm-bindgen, with the same API as the
  Node addon (`cleanrules` and `cleanrules/native`: the same classes, methods,
  options, errors and their messages, markers and `ActionCall`).
  `package.json` `exports` picks the build: `node` loads the addon; `deno`
  imports the module as a module source, with no permission
  (`index.deno.js`, `native.deno.js`); `browser` and `default` fetch it by URL
  (`index.wasm.js`, `native.wasm.js`, which use no Node API). The module,
  also exported as `cleanrules/wasm/cleanrules_bg.wasm` for bundlers, is
  1.8 MiB, 643 KiB gzipped; `npm pack` refuses a missing or stale one. On Node
  without a prebuilt addon, `--conditions=browser` runs it. The package is now
  ES modules, one copy of the shared code; CommonJS still works on Node
  through `require(esm)`, and TypeScript compiling to CommonJS needs
  `"module": "nodenext"`. The Rust crate, renamed `cleanrules-js`, has one
  shared module and two thin front ends chosen by target (napi-rs on native
  targets, wasm-bindgen on `wasm32`), which check arguments the same way.
  Differences: the module's objects also have wasm-bindgen's `free()`; a
  second release does nothing and a released object is a clear `TypeError`.
  The test suite runs on both builds in Node and on the module in Deno, and
  compares the builds' members and errors; CI adds a job for it, with wasm32
  clippy and `wasm-bindgen` pinned to the crate's version. Changes to the Node
  build: arguments of the wrong kind (a text, an options object, a rule
  position, a document) are `TypeError`s with the binding's own messages, the
  classes' constructors throw a `TypeError` that says where objects come from,
  `[Symbol.dispose]()` does nothing, the engine's own objects passed as data
  are opaque, and built-in objects are told apart by brand and tag in any
  realm (array and string iterators are now opaque like the other iterators).
- Node binding (`bindings/js`, npm package `cleanrules`, task F.1a): the
  engine as a native addon built with napi-rs, for Node 22.12 and later (N-API
  9), with one optional package per platform (`@cleanrules/node-<platform>`:
  Linux x64 and arm64 with glibc and musl, macOS x64 and arm64, Windows x64 and
  arm64); the package refuses an addon of another version. The native layer is
  `cleanrules/native`: `Document`, `RuleSet`, `Decision` and `Node` read and
  write JSON, YAML, the rule syntax and CSV (`{ format, limits }`, with
  `maxSize`, `maxNesting`, `maxDepth`, `maxTableSize`, `maxYamlSize`,
  `maxTextSize`), evaluate native JavaScript data or JSON values, one input or
  a batch, read recorded decisions, explain and summarise (as text by default,
  as in C++), and evaluate single condition and value nodes
  (`{ logic, strict }`). `run(data, actions)` calls the selected rules' named
  actions as synchronous JavaScript functions with an `ActionCall` (`ruleName`,
  `position`, `input`, `truth`, `outputJson`, `decision`); one that throws or
  returns a promise stops the run with `ActionError`. Native data is read as
  `spec/data-model.md` says for JavaScript (only the paths the rules read, each
  object and getter once, getters but never methods, prototypes, symbols or
  `#` fields; `Map`, typed arrays, `Date` and Temporal values; bytes opaque).
  `cleanrules` itself exports what is final: `decimal`, `float`, `date` and
  `datetime` for the kinds JavaScript lacks (branded with
  `Symbol.for('cleanrules.marker')`), `FORMAT_VERSION`, `version`, and the
  errors, `CleanRulesError` and its subclasses, with `code`, `hint`, `context`,
  `cause` (what a getter or an action threw) and `toJSON()`. Outputs and
  explanations come out in the JSON format. TypeScript declarations with
  literal types (`Format`, `HitPolicy`, `Aggregate`, `DocumentKind`, `Truth`),
  tests with `node:test` (`npm --prefix bindings/js test`), a CI job on Linux,
  macOS and Windows with Node 22, 24 and 26 that also checks that every version
  matches, a workflow that builds and tests the release addon on every
  platform, and the example `docs/examples/discounts.js`.
- C ABI: `cr_value_clone`, a deep copy of a value that keeps null reasons and
  opaque tokens, and `cr_decision_clone`, which keeps a decision borrowed from
  a batch, an action call or an error.
- Core: `TableConfig::from_names` (a grid's settings by name, with a hint
  listing the valid names, now also used by Python) and `text::parse_node`
  (one expression of any kind).
- Data model (`spec/data-model.md`): the C value builder makes opaque values
  from a type name and the program's token, never from a C pointer with a
  release callback, and refuses dates, datetimes and offsets a value cannot
  hold; a time zone is kept only under the exact spelling of the bundled
  database (`AwareDateTime::from_native`, also in Python).
- Core: `Decision::selected_positions`, which the Python binding now uses.
- Errors (`spec/errors.md`): a stable number per code for C (*Numeric codes*)
  and a stable JSON form of every error (*JSON form*, with the JSON Schema
  `spec/schemas/v1/error.schema.json`), written by
  `cleanrules::format::write_error`.
- Formats (`spec/json-format.md`, *Documents*): which documents each format
  holds, and a rule set from any document: a rule set, a decision table's, or
  a rule set of one rule with the default settings.
- Core: `format::DocumentFormat` with `read_document_as` and
  `write_document_as` (any format from bytes; text that is not UTF-8 is a
  `format_error` at the first invalid byte, in every format), `parse_as`,
  `read_decision_document_as`, `write_decision_as`, `write_explanation_as`,
  `write_summary_as`, `Document::into_ruleset`, `json::utf8_text` and
  `Limits::with_max_size`, so that every binding reads and writes formats the
  same way. The Python binding uses them.
- Python binding: `str()` of an `Explanation`, a `RuleExplanation`, a `Cause`
  and a `Summary` gives that text, and `str()` of a condition its canonical
  text (`x > 5 AND NOT vip`; `repr()` is still the Python that builds it).
  `RuleSummary.action`, and `Summary.to_dict()` marks rules with an action.
  The text is made on first use, so `explain()` costs nothing more.
- Python binding, safety: frames, tracebacks, code objects, generators,
  coroutines and functions in the data are opaque; a rule can no longer reach
  the program's globals or locals through them. Decisions in reference cycles
  are freed by the garbage collector. `ActionContext.tree` gives the result
  tree of the rule's condition.
- Rust core and spec: a read error met in the middle of a path gives
  `read_error` (and raises in strict mode) instead of an ordinary null;
  `Error::unsupported` sets `operation` and `reason`.
- Python binding: `evaluate_tree` and `evaluate_value_tree` evaluate one node
  and return its `ResultTree` (`spec/ast.md`, *Evaluating one node*).
- Python conformance runner: every vector runs through the binding's JSON
  entry points and, except the `read` vectors, with native Python data and the
  Python API; all pass.
- Python binding: actions (`Rule(..., do=...)`) and `RuleSet.run`, which runs
  the actions of the selected rules in order with an `ActionContext` and stops
  at the first that raises with `ActionError`. `Rule` and `RuleSet` pickle and
  copy. The public API is fully typed (`pyright --verifytypes`).
- Python binding: numpy and pandas values: numpy scalars, `datetime64` (a
  naive datetime, truncated to the microsecond), arrays as lists, `NaT`,
  `pandas.NA` and `pandas.NaT` as nulls, `Timestamp`s, and pandas rows from
  `iterrows()` and `itertuples()`.
- Python binding: input data is read as `spec/data-model.md` says: only the
  paths a rule set reads, each object once; mappings, records (namedtuples,
  objects with `keys()` such as pandas rows), sequences and objects' public
  data attributes (dataclasses, attrs, Pydantic, properties), never private
  names, methods, classes or modules. A getter that raises gives `read_error`,
  and strict mode chains the original exception. Opaque values come back as
  the same object.
- Rust core: records, maps whose entries also have positions (`Map::record`),
  read by key and by position.
- Errors carry the context fields `node` (the operand that broke a
  construction rule, or the innermost node whose evaluation failed),
  `operation` and `reason` (`spec/errors.md`), in the Rust core and in Python,
  where `node` is an `Expr` and appears in the message.
- Python binding: `Rule`, `RuleSet` (a sequence of rules by position and by
  name), `HitPolicy`, `Aggregate`, `Truth`, `Status`, `Decision` (`results`,
  `selected`, `fired`, read-only `outputs` and `output`, `aggregated`,
  `explain()`, `why_not()`, `to_dict()`), `RuleResult`, `Explanation`,
  `RuleExplanation`, `Cause`, `CauseGroup`, `Reason`, `Counterfactual`, `Note`,
  `Summary`, `FieldUsage` and `RuleSummary`, evaluated and explained by the
  core. Explanations hold Python values (gaps are numbers or `timedelta`s).
  Input data is converted whole for now (dicts, lists and scalars), with a
  depth limit and cycle detection. Rule sets can be shared by threads, also on
  free-threaded Python; evaluation releases the GIL.
- Python binding: conditions built with `F`, `Field`, `Const`, operators and
  methods (`is_in`, `between`, `is_null`, `matches`, `starts_with`,
  `ends_with`, `contains`, `abs`), with guards against Python
  pitfalls and a `repr` that is Python source; every construction rule is
  checked by the core. The exception hierarchy of `spec/errors.md`
  (`cleanrules.CleanRulesError` and its subclasses, with codes and context).
  Nodes pickle through the JSON format.
- Rust core: `AwareDateTime::from_native` builds an aware datetime from a
  native one as `spec/data-model.md` says, and the crate re-exports `jiff`.
- Python binding scaffold (`bindings/python`, PyO3 and maturin): the
  `cleanrules` package with its native module, `__version__` and
  `FORMAT_VERSION`. Wheels: `abi3` for CPython 3.11+, `cp314t` for
  free-threaded 3.14, and `abi3t` for CPython 3.15+; the module supports free
  threading. CI builds and tests the wheels and the sdist (not published yet).
- Benchmark comparison with zen-engine (`benchmarks/zen`), on the same rules
  as a zen decision table, after checking that both engines select the same
  rules for every input.
- Benchmarks of the Rust core (`criterion`, `crates/core/benches/`): the `eval`
  and `explain` suites over a shared loan screening workload, with the first
  results in `benchmarks/results/`.
- Property tests of the Rust core (`proptest`): non-strict evaluation never
  fails and gives a reason exactly for unknown truths and null values; strict
  mode agrees or raises an evaluation error; De Morgan and double negation
  hold on evaluation; conditions round-trip through JSON; every decision reads
  back; and explanation causes all hold for selected rules, none hold for
  achievable rules that did not fire, and are all unknown for unknown ones.
- `cleanrules::explain`: explanations (status, `all`/`any` requirements,
  simplification, options checked to make the rule fire, causes with the values
  read, counterfactuals with exact gaps, notes) and summaries, with their JSON
  forms. The conformance runner passes all 317 explanation and 3 summary vectors.
- `cleanrules::format::read_decision_document`: decisions read with their rule
  set, rebuilt into a `Decision` and checked as `spec/json-format.md` requires
  (`decision_mismatch`).
- `cleanrules::rules`: rules, rule sets, the six hit policies, payloads,
  aggregates, batches and decisions; rule and rule set documents, and decisions
  written in JSON. The conformance runner passes all 302 evaluation vectors.
- `cleanrules::eval`: the evaluator, generic over the logic, with result
  trees, structured reasons, exact comparisons, 64-bit overflow, and strict
  mode; result trees in JSON (`format::write_result`). The core's conformance
  runner passes all 1,326 condition and value vectors.
- `cleanrules::logic`: the `Logic` trait, Kleene's three-valued logic
  registered as `"boolean"`, and lookup by name with `registry_error`.
- `cleanrules::build`: idiomatic Rust construction of conditions, with
  methods for comparisons and tests, operators for connectives and arithmetic,
  and the first construction error reported by `.build()`.
- `cleanrules::ast`: the condition AST, valid by construction, with the
  construction rules of `spec/ast.md`, structural identity and field paths.
- `cleanrules::format::read_document` and `write_document` for condition
  documents, with the error order and locations of the spec.
- `cleanrules::format::value`: values in JSON, read as constants, data or
  recorded values and written in canonical form, including datetimes with
  fixed offsets or IANA time zones checked against the bundled database.
- `cleanrules::json`: a strict JSON reader and writer that keeps member order
  and number literals, rejects duplicate keys, lone surrogates and byte order
  marks, reports errors by line and column in code points, enforces size and
  nesting limits, and never overflows the stack.
- Core value model: `Value` (null with a reason, booleans, ints, floats,
  38-digit decimals, strings, dates, naive and aware datetimes, lists, maps,
  opaque values), exact comparison across ints, floats and decimals, type
  groups, equality under `ANY`, and the core `Error` with the stable codes of
  `spec/errors.md`.
- Rust workspace with the core crate `cleanrules` (edition 2024, MSRV 1.95):
  strict lints (no `unsafe`, clippy pedantic, no `unwrap` or printing in
  library code), rustfmt, cargo-deny, and CI on Linux, macOS and Windows.
- Repository skeleton: README, license, changelog, `.gitignore`.
- Development roadmap (`docs/PLAN.md`) and Claude Code project configuration
  (`CLAUDE.md`, `.claude/`).

### Changed

- Diagrams in HTML give their column header cells `scope="col"`
  ([`spec/visual.md`](spec/visual.md), *HTML*), as their row headers had
  `scope="row"`, for screen readers (task T.5); the `draw` vectors and
  snapshots follow.
- Python and JavaScript: `BundleRelation` is now `Relation`, shared by
  `BundleComparison.relation` and `TestComparison.relation` (task T.9b;
  `docs/migration-1.0.md`). The Rust core's `cases::Summary` is now
  `cases::TestRunSummary`, the name it has in Python and JavaScript.

- Size before UTF-8 (`spec/json-format.md`, *Errors and limits*): reading
  bytes in any format (`format::read_document_as`, `format::parse_as`)
  checks the size limit of the format before decoding them, so bytes beyond
  it are `limit_exceeded` even when they are not UTF-8 (they were a
  `format_error` in YAML, the rule syntax and CSV). Python's `loads` gives
  `bytes` to the core as they are, so bytes that are not UTF-8 are now the
  core's `FormatError` at their line and column, after the size check (they
  were decoded in Python first). The size-limit messages of every reader
  come from `format::too_large`, with the same text as before.

- The Rust core's `bundle::Comparison` is now `bundle::BundleComparison`,
  the name it has in Python and JavaScript, so that it does not read as the
  comparison of test runs (task T.4, `cases::TestComparison`).

- The text of an audit of a decision table names each cell by its row and
  column before its pointer, as `row es, input country
  (/decision_table/rows/0/inputs/0)` (`spec/audit.md`, *Text*).

- Shared names for the test runner and the audit (API review of T.2 and
  T.3; branches built on T.7 follow them): `audit::AuditSource` is now
  `rules::RulesSource`, re-exported as `audit::RulesSource` and
  `cases::RulesSource`, and is the `source` of both an `Audit` and a
  `TestRun`. Within the unreleased runner: `RunLimits` is `TestRunLimits`,
  `max_cases` is `max_results` (the limit, its JSON key and the interruption
  reason), the result key `explanation` is `explanation_text`,
  `Runner::with_ruleset_digest` is `TestRun::with_ruleset_digest`, and
  `CaseFile::of_bundle` is `CaseFile::bundle_file` (by path).
- Java: `DocumentKind` has a new constant, `BUNDLE` (task R.5), so a
  `switch` that lists every kind needs a case for it. Go's `Loads` and Java's
  `Documents.loads` refuse a bundle document with `unsupported` instead of
  failing (Java) or reading it as the rule set it holds (Go).
- `decision_mismatch` also covers a bundle whose `ruleset_digest` or contract
  is not that of the rules it holds (`spec/errors.md`).
- Floats are written from their shortest round-trip digits with an exact tie
  broken towards the even last digit, as ECMAScript, Java and Python do
  (`201409170638417.125` is written `201409170638417.12`, which the core wrote
  `…17.13` before), and their layout (plain or exponent notation) is now part
  of the format (`spec/json-format.md`, *Numbers*, *Canonical bytes*); readers
  still accept any layout.

- Field paths longer than 256 segments are refused by default (task B.12):
  by every reader unless `max_path_segments` is raised, and by the field
  constructors of every language (`Node::field`, `cr_node_new_field`, `F` and
  `Field` in Python, `field` in JavaScript, `Conditions.field` on the JVM,
  `Field` in Go, `node::field` in C++), with `limit_exceeded`.
- **Incompatible with the earlier draft of format version 1** (task R.1,
  author's decision of 2026-11-15; the format stays at `"version": 1`
  because nothing has been published): JSON objects have no significant
  member order (`spec/json-format.md`, *Objects*). Two documents whose
  objects hold the same members in other orders are the same document, with
  the same results, errors, explanations and diagrams. Arrays and the order
  of rules keep their meaning. In detail:
  - a payload (`then`) is an association: its keys are kept, evaluated,
    explained, drawn, printed and given back sorted by Unicode code point
    (not by UTF-16 code unit), whatever the order they were written or built
    in; a key given twice keeps its last value. Before, a payload kept the
    order of its definition. Summaries list a rule's output keys, and the
    payload reads of each field, in that order;
  - maps in data, metadata and the `aggregated` member of a decision are
    compared without order and given back sorted by key, by code point, in
    every language: Python `dict`s, JavaScript plain objects (whose
    integer-like keys still come first, which now changes nothing), Java
    `SequencedMap`s and Scala `VectorMap`s, Go `map[string]any`, Erlang maps,
    C and C++ (`cr_value_map_entry` and `value::entry` count positions among
    the keys sorted). A Java `SequencedMap`, a Scala `SeqMap` or a JavaScript
    `Map` no longer keeps its order. A record (a namedtuple, a pandas row, a
    C ABI record) still reads integer segments by position;
  - the first error among an object's keys follows their code point order:
    unknown keys (before, the first in the text), payload keys (shape,
    construction and `rule_definition_error`, also in the rule syntax), the
    keys of metadata and of maps, an object's `$`-keys (the type is the first
    `$`-key by code point, and the extra key the first other one), and an agent tool's
    unknown or repeated arguments. Keys that a table defines are still
    checked in the order of their table;
  - reading a decision accepts `then` with the payload's keys in any order
    (before, `decision_mismatch`), so a decision written with
    `JSON.stringify` in JavaScript reads back even when a payload key is
    integer-like;
  - conformance runners compare objects without regard to member order
    (`conformance/README.md`, *Comparing*). Vectors retired:
    `rules/payloads/order-kept`, `rules/payloads/map-order-kept`,
    `format/rules/payload-order` and `format/decisions/then-keys-order`;
    added: `rules/payloads/keys-without-order`,
    `rules/payloads/map-keys-without-order`, `format/rules/payload-keys-sorted`,
    `format/rules/payload-condition-first-by-key`,
    `format/rules/payload-shape-first-by-key`,
    `format/rules/metadata-error-first-by-key`,
    `format/rules/unknown-keys-first-by-key`,
    `format/conditions/unknown-keys-first-by-key`,
    `format/values/typed-keys-by-code-point`,
    `format/documents/unknown-keys-first-by-key`,
    `format/decisions/then-keys-any-order`,
    `agents/arguments/unknown-members-first-by-key`,
    `explain/summaries/payload-keys-by-code-point`,
    `visual/rules/payload-entries-by-code-point`,
    `format/text/payload-keys-by-code-point` and
    `format/text/payload-condition-first-by-key`,
    `format/text/payload-construction-first-by-key` (the rule syntax builds
    payload values by key, so their construction errors match JSON's);
    `format/text/names` now prints its payload by key, and the input schemas
    of `agents/input-schemas.json` list `properties` and `required` by key;
  - the input schema of a rule set (`spec/agents.md`) lists a map's
    `properties`, and its `required` keys, by key, by code point (before, in
    order of first appearance);
  - the C ABI stays at version 1 (`CR_ABI_VERSION`), as the format stays at
    1: nothing has been published, so `cr_value_map_entry`,
    `cr_rule_payload_key` and `cr_rule_payload_value` giving entries by key
    are noted here instead of raising it. A guide from the earlier draft
    comes with task R.6.
- Core (task R.1): `Map` keeps its entries sorted by key (lookups by binary
  search; a record keeps its positions apart), `Rule::then()`,
  `Rule::with_payload` and `Rule::with_payload_entry` keep payload keys
  sorted, and `json::same` compares objects whatever their order.
- Bindings (task R.1): Python's `Rule.then`, JavaScript's `Rule.then`
  (integer-like keys still first, as in any plain object), Java's
  `Rule.then()`, Scala's `Rule.payload` and Go's `Rule.Payload()` give the
  payload's keys sorted by code point, and the binding checks the payload's
  values, and the metadata's, by key (so a NaN in two payload values is
  reported at the first key); Java's `Rule.then(Map)` adds a map's entries by
  key whatever its kind. Java's `ResultTree.toJson()` and Go's
  `ResultTree.JSON()` write the canonical form through `cr_tree_to_json`. The Go runner no longer gives maps with unsorted keys as structs, the
  JavaScript runner no longer reorders expected maps as plain objects do, and
  the Scala runner passes plain `Map`s for every map.
- Decimal arithmetic (task R.4, `spec/ast.md`, *Arithmetic* and *Decimal
  arithmetic*), **incompatible with the draft** of format version 1, which
  stays `"version": 1` because it was not published: `add`, `sub`, `mul`,
  `div`, `abs` and `neg` on decimals, or on a decimal and an int, now give a
  decimal instead of converting to float64; a float among the operands still
  gives a float, and two ints keep their kinds (`div` of two ints is still a
  float). Decimal results are exact whenever they fit in 38 digits, with the
  ideal scale (`max(a, b)` for `add` and `sub`, `a + b` for `mul`,
  `max(a − b, 0)` for `div`), and are otherwise rounded half to even to 38
  significant digits, never more than 38 after the point, within the
  operation itself, so a division keeps 38 significant digits
  (`1 / 3.0` is `0.33333333333333333333333333333333333333`). A result that does
  not fit at any scale is null with reason `decimal_overflow`, a division by
  any zero is `division_by_zero`, and infinities follow IEEE 754 (`inf - inf`
  is `nan_result`). Comparisons are unchanged. The reason `decimal_overflow`
  now also covers arithmetic results, and its text in explanations reads
  `decimal overflow in <paths>` (was `decimal out of range in <path>`).
- `collect` aggregates (task R.4, `spec/rules.md`, *`COLLECT` aggregates*),
  incompatible with the draft: `sum` adds every value exactly, floats included
  (as exact binary fractions), and rounds once, so it no longer depends on rule
  order (`1 + 1 + 1e16` and `1e16 + 1 + 1` are both `1e16 + 2`; before, the
  second was `1e16`): an int for ints, a decimal with the largest scale for
  ints and decimals (`0.1 + 0.2` is `0.3`), and the nearest float when there
  is a float (the float `0.1` plus the decimal `0.2` is the float `0.3`). `min`
  and `max` return a decimal unchanged, compared exactly (before, decimals were
  converted to float first).
- Input schemas for agents (`spec/agents.md`, *Types of a field*): an operand
  of arithmetic, and a field compared with arithmetic, take `number` and
  `decimal` (was `number` only); the operand of `round`, and a field compared
  with `round`, take `decimal`.
- `ROUND` is a keyword of the text syntax (task R.4, `spec/text.md`),
  **incompatible with the draft**: wherever rules are read as text, a field,
  key or column named `round` (in any case) must be written between backticks
  as its first segment (`` `round` > 1 ``; `order.round` still reads). This
  covers rule files, `rule_from_text` and its equivalents, and the headers and
  cells of decision tables in CSV, JSON and YAML, which are text (a column
  named `round` is written `` `round` ``); conditions in JSON and YAML
  documents are trees and do not change. In the
  bindings, `.round` is now the method, so a field named `round` after a dot
  is reached as `F.x["round"]` in Python, `F.x.at('round')` in JavaScript and
  `F.x("round")` in Scala (Java and Go name fields by strings).
- Core: `Decimal::checked_sub` is renamed `Decimal::exact_sub` (it never
  rounds, unlike `try_sub`); `DecimalError` is `#[non_exhaustive]`.
- **Migration note for JavaScript**: an output or aggregate computed from a
  `decimal(...)` operand is now a `Decimal`, no longer a `number`; read it with
  `String(d)` or `d.toJSON()`. Python gets a `Decimal`, Java and Scala a
  `BigDecimal`, Go a `cr.Decimal` and Erlang a `cleanrules_decimal` tuple where
  they got floats.
- Conformance: `ast/nodes/decimal-to-float` and
  `rules/aggregates/decimal-to-float` are removed; the arithmetic results of
  132 generated vectors and of `agents/tools/evaluate-rule-order`, the
  aggregate of `rules/aggregates/float-decimal-sum` and the input schema of
  `agents/input-schemas/types` follow the new rules.
- `registry_error` is also raised for a rule set or a tool that a tool call
  for agents names (`spec/errors.md`, `spec/agents.md`), with the pointer
  `/ruleset` for a rule set.
- C ABI (task G.4): two hints that every binding on the ABI shows no longer
  name a C constant or function: an input nested deeper than the nesting
  limit (`cr_ruleset_evaluate_value`, `_many`, `cr_ruleset_run`) says "raise
  max_nesting if the input is trusted" (was "raise CR_LIMIT_MAX_NESTING
  ..."), and a failed action says "later actions did not
  run; the error carries the decision", as the core does (was "...;
  cr_error_decision gives the decision").
- Core (task J.1a): an unknown logic's `registry_error` lists every logic
  (`available` has eleven names, and the hint names them), and the C ABI's
  `cr_ruleset_logic` knows every name. `LogicName` gains variants (it is
  `#[non_exhaustive]`), and `LogicName::ALL` is a slice, `&'static
  [LogicName]`.
- Go binding (task H.2b): the module path is
  `github.com/cleanrules/cleanrules-go`, the one Go users will import, in this
  repository too (it was `github.com/cleanrules/cleanrules/bindings/go`, never
  published); the examples and tests import it.
- Go binding (task H.1c): `IsIn` with one slice converts it as a whole under
  the default `max_values` before checking each value (it copied the slice
  into a `[]any` first), and `EvaluateMany` with rows that are not a slice or
  an array no longer converts them before the core's `evaluation_error`.
  Errors are read as the C ABI writes them: the package no longer strips the
  name of a C function from messages and JSON forms, which the ABI no longer
  writes. `RuleSet.Evaluate`, `EvaluateMany` and `Run` and
  `DecisionTable.Evaluate` and `EvaluateMany` gained variadic options
  (`...EvaluateOption`): every call still compiles, but a type that declared
  the old method set (`interface{ Evaluate(any) (*Decision, error) }`) or a
  function value of the old type no longer matches (harmless before the
  module is published, H.2). `WithTags` beyond the default `max_values` names
  its rule, as `WithMetadata` does. A batch with more rows than memory can
  hold is an `evaluation_error` instead of a panic.
- Specification: `max_values` in `spec/json-format.md` (*Errors and limits*)
  and `spec/data-model.md` (*Reading native data*, *Limits*, and *Constants*);
  `limit_exceeded` for native data and constants beyond it, with `name` and
  `row`, and its place in *Which error comes first*, in `spec/errors.md`; and
  `spec/ast.md`. Additive: the format version stays 1; the conformance
  vectors gain `rules/limits.json` and an optional `limits` for `evaluate`
  vectors (`conformance/README.md`, `vectors.schema.json`), which the runners
  without native data (core, C ABI, C++) and the JSON routes skip.
- Go binding (task H.1b): `RuleOption` and `RuleSetOption` are interfaces,
  and `WithLogic`, `WithStrict` and `WithAggregate` also apply to decision
  tables (and the first two to result trees); a nil option is the
  `rule_definition_error` a zero one was. On Windows on arm64 the repository
  links `target/aarch64-pc-windows-gnullvm/debug`. `spec/tables.md`
  (*Grids*): in Go, only values of type `string` are text, a named string
  type is a value, and `nil` is an empty cell; a string value (an enum
  constant) is a constant under an input or an output, the name or
  description under `RULE` or `DESCRIPTION`, and a `format_error` under
  `PRIORITY`; `spec/data-model.md` (*Go*): table output values, result trees
  and row priorities given back, and opaque values of a decision read from a
  document as `nil`.
- Core: a string value in a grid's `PRIORITY` column is a `format_error`, as
  `spec/tables.md` says, even one that spells a number; only text is read as
  a number (task H.1b review).
- Java and Scala: an enum constant in a `DecisionTable` row is given to the
  core as a value (`cr_grid_push_row_cells`) instead of a quoted literal, so
  under `RULE` or `DESCRIPTION` it is the name or description (its name, not
  `'HIGH'`), and under `PRIORITY` an error; any `CharSequence` that is not a
  `String` is a value too, as only strings are text; Scala's enum cases and
  case objects follow (task H.1b review).
- Core: a value or the null constant read as a condition document (JSON, YAML
  or text) says "only a condition can be a document, not the value ..." (it
  was "'add' is not a condition"), with a hint; the code and the pointer or
  position are the same (task G.1d).
- Go data and errors (`spec/data-model.md`, *Go*; `spec/errors.md`; task
  H.1a): `uintptr`, slices and arrays of bytes, `time.Duration`, `big.Float`,
  `big.Rat`, complex numbers, channels, functions and the binding's own
  objects are opaque; a string that is not UTF-8 is opaque; `big.Int` (not
  only `*big.Int`) is an int; `cr.Decimal` can be a null with
  `decimal_overflow`, and a NaN is a null; maps are read by their string keys
  (named key types included; for `map[any]any`, the keys whose dynamic kind is
  string), other entries and keys that are not UTF-8 left out, instead of
  making a map with other key kinds opaque; `time.Local` and a location with
  one offset for all time are a fixed offset, any other location its zone;
  structs are read as `encoding/json` chooses their fields, in declaration
  order, and a `cleanrules` tag, when a field has one, is the only tag read
  (so `json:"-"` leaves out only a field without one); a container is read
  once per input; an opaque value gives back the value before its pointers
  are followed, and when two opaque Go values are the same object; and the
  table *Values given back* for Go, with the aware datetimes that read back
  at their offset (a zone Go does not know, a zone of one offset such as
  `Etc/GMT+5` or `UTC`). In Go, `*Error` has a field per context field
  (`Pointer` nil, `Line` and `Column` 0, `Row` -1 where they do not apply),
  each code has a sentinel, `invalid_argument` and `internal_error` are bugs
  of the binding, and `ErrClosed` (a closed, nil or zero object) is the one
  error that is not an `*Error`.
- Data (`spec/data-model.md`, *Lists and maps*, *Opaque values*): the rule
  that a container that contains itself, or is nested more than 256 deep, is
  opaque where a path ends is now general, for every binding that converts
  containers whole (Java and JavaScript already did it); a string that is not
  valid UTF-8 (Go) is among the opaque values.
- Java and Scala data (`spec/data-model.md`, *Java and Scala*; task G.2):
  the rows the Scala layer reads are marked as such; Scala 3 `enum` cases
  without parameters and case objects are their names; a `LazyList` is never
  forced, and Scala sets, tuples, functions and every other object of the
  Scala library (packages `scala.*`) are opaque, also when given to the Java
  binding directly, which no longer reads them as JavaBeans nor reads a member
  that a class of the Scala library declares; the Java reader makes every
  `scala.Product` opaque (a case class held by a record or a JavaBean was read
  as an empty bean); a case class's fields are those with a public accessor in
  the class file (`private` and `private[this]` left out); a hand-written
  product with empty or repeated element names is opaque; the Scala layer's
  objects are the binding's own, so opaque; the Scala values given back. In Scala, `==` of nodes is structural
  identity and `===`/`=!=` build `eq`/`ne` (`spec/ast.md`); Scala raises the
  Java binding's exceptions (`spec/errors.md`).
- Java: `ActionException.decision()` is the idiomatic `Decision` of
  `RuleSet.run` (task G.1b); the native layer's decision, from
  `io.github.cleanrules.ffi.RuleSet.run`, is `nativeDecision()`.
- The license is now the Apache License 2.0 (it was MIT), with a NOTICE that
  names Jose L. Salmeron as the author and that every redistribution, and
  every derived work, must keep (section 4(d) of the license).
- Data model (`spec/data-model.md`): an entry of a native map whose key is not
  a string is left out (it was "made opaque", without saying under which key;
  Python already left it out); a list has no missing elements, so holes and
  `undefined` elements of a JavaScript array are null; in JavaScript, every
  `number` that is not a safe integer is a float, infinities included, and
  `Uint8Array`, `Buffer`, `ArrayBuffer` and `DataView` are opaque like bytes in
  other languages. Native data only, so no conformance vector changes.
- Data model (`spec/data-model.md`, *JavaScript and TypeScript*): values given
  back to JavaScript are specified (*Values given back*): null of any reason as
  `null`, ints as `number` within ±(2⁵³ − 1) and `bigint` beyond, floats as
  `number`, decimals as `cr.Decimal` with the canonical text, dates and naive
  datetimes as `cr.LocalDate` and `cr.NaiveDateTime`, aware datetimes as the
  new `cr.ZonedDateTime` (with `toTemporal()` in its zone or at its offset, a
  `RangeError` for an offset with seconds), lists as arrays, maps as plain
  objects (a key such as `__proto__` an own property), opaque values as the
  objects read (`null` in a decision read from a document); counterfactual
  gaps and priorities by the same rules. Each reads back as the same value,
  except the keys `__proto__` and `constructor` of a plain object, an opaque
  given back as `null`, and a float holding an integer; payloads and outputs
  are frozen shallowly. `cr.ZonedDateTime` is a new input row. Native data
  only, so no conformance vector changes.
- Data model (`spec/data-model.md`, *JavaScript and TypeScript*): objects of
  the runtime (`Error`, `Set`, `WeakMap`, `WeakSet`, `WeakRef`,
  `FinalizationRegistry`, `Promise`, `RegExp`, boxed primitives, iterators,
  generators, module namespaces, and the binding's own objects) are opaque,
  recognised by brand or by `Symbol.toStringTag`; they were "anything not
  listed". Native data only, so no conformance vector changes.
- Data model (`spec/data-model.md`, *Values given back*): a decision table's
  output values and the values of a result tree also come back to JavaScript
  by its rules, and they, a table row's priority and a table output's values
  follow its rules for priorities and shallow freezing. JSON format
  (`spec/json-format.md`, *Writing errors*): bindings name `omit_actions` in
  their language's case (`omitActions` in JavaScript). Text syntax
  (`spec/text.md`): `ruleFromText` where camel case is the idiom. Tables
  (`spec/tables.md`, *Grids*): in JavaScript, `null`, `undefined` and holes are
  empty cells. No conformance vector changes.
- Data model (`spec/data-model.md`, *Java and Scala*): values given back to
  Java are specified (*Values given back*): null of any reason as `null`, ints
  as `Long`, floats as `Double`, decimals as `BigDecimal` (the infinities as
  `Double`'s), dates and naive datetimes as `LocalDate` and `LocalDateTime`,
  aware datetimes as `ZonedDateTime` in their zone or at a `ZoneOffset`, lists
  and maps as unmodifiable `List` and `SequencedMap`, opaque values as the
  objects read (`null` in a decision read from a document). On the way in, sets
  and other collections that are not lists, `byte[]`, iterators, lambdas,
  threads, class loaders, classes and every other object of the Java platform
  not listed are opaque and never read through; records keep their
  components' order; other objects are maps sorted by name, an accessor
  winning over a field, and never a member a class of the platform declares;
  a public member of a class that is not public is read where the package is
  open, or through a public supertype. Enum constants are strings, their
  `name()`, and the binding's own objects are opaque. Errors
  (`spec/errors.md`): Java's exceptions have an accessor for each context
  field and `json()`, an `ActionException` has the decision, and misuses are
  `IllegalArgumentException` (`CR_INVALID_ARGUMENT`) and
  `IllegalStateException` (`CR_INTERNAL_ERROR`, closed objects, ended action
  calls).
  Native data only, so no conformance vector changes.
- Errors (`spec/errors.md`): in JavaScript the context fields are in `context`,
  because an error's `name` is its class, and an `ActionError` has the
  `decision`.
- The Conan recipe also exports the Node binding's crate (manifest, build
  script and sources), now a member of the workspace that cargo loads.
- The conformance vectors of `registry_error` for an unknown logic in a table
  or in text list the `name`, which `spec/errors.md` marks as compared.
- The text syntax reserves `DO` (task D.4): a field, key or rule named `do`,
  in any case, is now written between backticks or quotes.
- `Summary::with_actions` adds the rules whose action is code to those that
  name theirs, which the core marks itself, instead of replacing every flag.
- Strict-mode errors write a field's path as the text syntax does
  (`missing field items[2].price`, not `items.[2].price`), as explanations
  already did (task D.5).
### Fixed

- JavaScript (task B.12): the sparse value tree of an input was decoded
  recursively, with large frames in a debug build, so a rule set reading a
  path of 256 segments crashed a worker thread with a 1 MiB stack; and a
  value converted whole at the end of a long path went beyond the decoder's
  nesting bound (an internal error). The decoder now uses an explicit stack
  and has no nesting bound of its own. The reader of JavaScript data
  (`lib/read.js`), the encoding of values given back (`out::value`) and their
  decoding (`lib/output.js`) were recursive too, and failed in a worker with
  a small stack (Windows, 0.5 MiB); they now use explicit stacks.
- Python (task B.12): the reader of Python data was recursive, so a path of
  256 segments ending at a deeply nested value crashed Python 3.11 on a
  512 KiB thread; it now uses an explicit stack.
- Java (task G.4): `maxNesting` and the other document limits given to an
  evaluation bounded the Java (and Scala) data read for it, which only
  `maxValues` should do, as in Python, JavaScript and Go
  (`spec/json-format.md`, *Errors and limits*); a deep input was refused with
  a hint that named the C constant `CR_LIMIT_MAX_NESTING`. `RuleSet.evaluate`,
  `evaluateMany` and `run`, `DecisionTable`'s and those of `ffi.RuleSet` now
  apply only `maxValues` to Java data; `evaluateJson` and `evaluateManyJson`
  still bound JSON input with the other limits.
- C ABI: the messages of argument errors (`CR_INVALID_ARGUMENT`, and core
  errors about an argument, such as a key that is not UTF-8) began with the C
  function's name (`cr_value_map_insert: key is not valid UTF-8`), in the
  message and the JSON form, which every binding on the ABI showed (Go
  stripped it). They now say only what is wrong and how to fix it.
- Java: an enum constant given as a cell of a `DecisionTable` grid is now a
  constant, its name as a string (`'HIGH'`), as `spec/tables.md` (*Grids*)
  says of every value that is not a string; it was read as text, the field
  named `HIGH` (task G.2b).
- A condition, result tree or data value at the default limits no longer
  overflows a small thread stack: the core read, evaluated, explained and wrote
  them recursively, so a condition 256 nodes deep needed about 2 MiB of stack
  to be read and 4 MiB to be evaluated in a debug build (1 MiB in a release
  build), and the deepest rule text 3.9 MiB (640 KiB), which crashed the JVM
  test runner on Linux and Windows, where a Java thread has 1 MiB. Every walk
  over conditions, result trees, explanations, texts and data now keeps its
  state on the heap; at the default limits every operation needs at most
  128 KiB of stack in a release build and 512 KiB in a debug build
  (`spec/json-format.md`, *Errors and limits*), and the conformance vectors
  run on threads of that size in the core and through the C ABI.
- Java binding (found in task G.1c): on a Java runtime with no native linker
  for the platform (`Linker.nativeLinker()` throws), loading the library was
  an `ExceptionInInitializerError` that hid why; it is now an
  `UnsatisfiedLinkError` that says so, every time, like any other loading
  failure.
- The C header now declares `cr_value_get_bool`, `cr_value_get_int`,
  `cr_value_get_float` and `cr_value_get_opaque_token`, which the library
  exported but cbindgen skipped, since a macro defined them; a test now checks
  that the header declares every exported function.
- The shared C library names itself for the dynamic loader as it is found once
  installed: `@rpath/libcleanrules_ffi.dylib` on macOS (it was the absolute
  path of the build) and the SONAME `libcleanrules_ffi.so` on Linux (it had
  none).
- Reading a decision accepts every form of a value that the JSON format
  allows: the aggregate (`aggregated`) and the two copies of a `between`
  operand were compared as raw JSON, so `{"$float": 608}`, `{"$int": "3"}`,
  `{"$map": ...}`, reasons that spell out their defaults or members in another
  order were a `decision_mismatch`. They are now read as values and compared
  as values, so a decision written by `JSON.stringify` in JavaScript reads back;
  an int and a float still differ. An `aggregated` that is neither an object
  nor null, or holds a malformed value, is now a `format_error` found with the
  shape, as for result trees, instead of a `decision_mismatch`.

