# cleanrules command line

`cleanrules` audits, tests, compares, reports on, validates and draws rule sets and decision tables
of the [cleanrules](https://github.com/cleanrules/cleanrules) rules engine,
with exit codes made for CI. Every report, diagram and error it prints is written by the
engine's core, so it is the same text you get from Rust, Python or
JavaScript. The full contract is [`spec/cli.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/cli.md).

> **Pre-alpha.** Prebuilt binaries are not released yet: build it from
> source, or take a binary from the artifacts of the `CLI binaries` workflow.

```console
$ cargo install --locked --git https://github.com/cleanrules/cleanrules cleanrules-cli
```

## Commands

```text
cleanrules validate [--syntax <syntax>] [--format text|json] <file>
cleanrules audit    [--syntax <syntax>] [--format text|json] [--fail-on error|warning|info|never]
                    [--max-terms <n>] [--max-steps <n>] [--ruleset-digest] <file>
cleanrules test     [--syntax <syntax>] [--format text|json] [--max-results <n>]
                    [--max-steps <n>] [--max-explained <n>] [--ruleset-digest]
                    <rules> [<cases>...]
cleanrules diff     [--syntax <syntax>] [--format text|json] [--fail-on unexpected|changed]
                    [--max-results <n>] [--max-steps <n>] [--max-explained <n>]
                    <old> <new> [<cases>...]
cleanrules report   [--syntax <syntax>] [--format text|json|html] [--output <path>]
                    [--compare <old>] [--audit] [--fail-on error|warning|info|never]
                    [--exit-zero] [--max-results <n>] [--max-steps <n>]
                    [--audit-max-terms <n>] [--audit-max-steps <n>]
                    [--max-details <n>] [--max-listed <n>] [--max-diagram-size <n>]
                    [--title <text>] <rules> [<cases>...]
cleanrules draw     [--syntax <syntax>] [--format mermaid|dot|html|html_fragment]
                    [--output <path>] [--max-diagram-size <n>] <file>
```

- **`validate`** reads a document and says what it holds, with the summary of
  its rules, or why it does not read (exit code 1); `--format json` gives the
  result of the agents' `validate` tool.
- **`audit`** runs the static audit ([`spec/audit.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/audit.md))
  of a rule set, a decision table, a bundle or a rule: overlapping rules,
  gaps, unsatisfiable conditions, shadowed rules, incompatible and mixed
  types, and table cells that read a field by mistake, each with a severity
  that depends on the hit policy, and an input that shows overlaps and gaps.
  `--format json` gives the audit document, with its JSON Schema
  `spec/schemas/v1/audit.schema.json`.
- **`test`** runs test cases ([`spec/tests.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/tests.md))
  against a rule set, decision table, bundle or rule: each case's input is
  evaluated, never running an action, and checked against what the case
  expects (the rules selected, the outputs, the rules left unknown, or an
  error). Failed cases are listed with what differs and the explanation of
  the decision (the first five, or `--max-explained`). Case files are JSON or
  YAML; without them, a bundle runs the case files it lists, checked against
  their digests. `--format json` gives the test run document, with its JSON
  Schema `spec/schemas/v1/test_run.schema.json`.
- **`diff`** compares two versions of rules on the same test cases
  ([`spec/comparison.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/comparison.md)):
  both run the case files given (or, for two bundles, each runs its own),
  and every case whose decision changed is listed with how (other rules
  selected, other outputs, other unknown rules, an error) and whether the
  change is expected. A change is expected when the new version's case
  states the new decision, so a deliberate change is made by updating the
  expectations of the cases it affects; the first five changes (or
  `--max-explained`) carry the explanation of each version's decision.
  The versions may be documents of different kinds or syntaxes, compared by
  what they decide. `--format json` gives the test comparison document, with
  its JSON Schema `spec/schemas/v1/test_comparison.schema.json`.
- **`report`** puts together what you need to judge a version of your rules
  ([`spec/presentation.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/presentation.md)):
  its test run with the coverage of the cases, the comparison with an older
  version (`--compare`) and its audit (`--audit`), the failures and
  unexpected changes first, a few in detail (`--max-details`) and the rest
  listed or counted. `--format html` writes one self-contained HTML file (no
  script, no network; light and dark) with the diagrams of the rules coloured
  by what the cases reached, to keep as a CI artifact; `--format json` gives
  the report document, with its JSON Schema
  `spec/schemas/v1/report.schema.json`, with the status of each part. It
  exits with 1 when a part fails; `--fail-on` is the audit's threshold
  (`never` shows the audit for information only), and `--exit-zero` exits
  with 0 whatever the report says, without changing it.
- **`draw`** writes the diagram of a condition, rule, rule set, decision table
  or bundle ([`spec/visual.md`](https://github.com/cleanrules/cleanrules/blob/main/spec/visual.md)): Mermaid by default,
  HTML for decision tables.

`<file>` (and the `<rules>` of `test` and `report`, and `<old>` and `<new>` of `diff`) is read in the syntax its suffix gives
(`.json`, `.yaml`/`.yml`, `.rules` for the rule syntax, `.csv` for decision
tables), or the one `--syntax` gives; `-` reads standard input, JSON unless
`--syntax` says otherwise. Case files go by their suffix, `.json`, `.yaml` or
`.yml`, and `-` may be given once; a case file's path is recorded with `/`
and without a leading `./`. A run without cases fails, with the note
`no_cases` on standard error, and a comparison that compared no case with
the note `nothing_compared`.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | done, nothing found at or above `--fail-on`; for `test`, every case ran and passed; for `diff`, the comparison is complete, compared at least one case, and found nothing `--fail-on` fails on; for `report`, no part failed (or `--exit-zero`) |
| `1` | `audit` found a diagnostic at or above `--fail-on` (default `error`), `validate` a document that does not read, `test` a case that failed or erred, a case file that does not read, a partial run (`--max-results`, `--max-steps`) or no cases at all, or `diff` an unexpected change (any change or case added or removed, with `--fail-on changed`), an incomplete comparison or nothing compared, or `report` a part that failed (its tests, an unexpected change, an incomplete comparison or one that compared nothing, or its audit at or above `--fail-on`) |
| `2` | usage error (for `diff`, also no case files when the two versions are not both bundles) |
| `3` | a file could not be read or written (a case file that is not there included), a document did not read, or the operation is not supported for it (such as auditing a case file, or comparing two bundles in conflict) |

## Example

```console
$ cleanrules audit age.rules
Audit of a rule set: 2 rules, hit policy unique, logic boolean
error    overlap  adult, senior: rules adult and senior both fire for the witness, so the unique hit policy raises hit_policy_error: make their conditions exclusive, or use first or priority
           witness: {"age":65}
warning  gap  no rule fires for the witness, so the decision has no output: add a rule whose condition covers it; a rule with the condition TRUE would fire with every other rule
           witness: {"age":0}
Checks: types complete, fields not applicable, unsatisfiable complete, shadowed not applicable, overlap complete, gap complete
$ echo $?
1
$ cleanrules audit age.rules --fail-on never --format json > audit.json
$ cleanrules draw age.rules --format dot --output age.dot
$ cleanrules test age.rules cases/age.json
Test run of a rule set: 2 rules, hit policy unique, logic boolean
FAILED  cases/age.json  "child"
          selected: expected ["adult"], actual []
          output: expected {"band":"adult"}, actual null
          explanation:
            HIT POLICY unique: selected no rule
            [ ] adult (not fired): age >= 18
                - age >= 18 is false (age = 10); short by 8
            [ ] senior (not fired): age >= 65
                - age >= 65 is false (age = 10); short by 55
ERROR   cases/age.json  "senior"
          hit_policy_error: 2 rules fired under the unique hit policy
          hint: make the conditions mutually exclusive, or use first or priority
4 results: 2 passed, 1 failed, 1 error
$ echo $?
1
$ cleanrules test bundle.json --format json > test-run.json
$ cleanrules diff discounts.rules new/discounts.rules cases/discounts.json
Comparison of two test runs: other rules, same engine (other_rules_same_engine)
a: a rule set, 3 rules, hit policy priority, logic boolean, sha256:8fbea85c5715c98c5d026e8a85bffcb48d9a0fecfccd6641249f14ab82b263bd
b: a rule set, 3 rules, hit policy priority, logic boolean, sha256:d46695c1f45a34646895abac362da9c116947c1d6e2b145297646eb7ea257c18
UNEXPECTED  cases/discounts.json  "vip-gets-15"
            same_selection_other_output (output)
            b did not pass its case
            a: passed, selected ["vip"], output {"discount":{"$decimal":"0.15"}}, unknown ["blocked"]
            b: failed, selected ["vip"], output {"discount":{"$decimal":"0.20"}}, unknown ["blocked"]
            a explanation:
              ...
4 items: 3 unchanged, 1 changed (0 expected, 1 unexpected), 0 added, 0 removed, 0 not compared
$ echo $?
1
$ cleanrules diff release/bundle.json bundle.json --format json > comparison.json
$ cleanrules report age.rules cases/age.json --compare old-age.rules --audit --format html --output report.html
$ echo $?
1
$ cleanrules audit rules.json
error[format_error]: unknown key "whn"
  --> rules.json at /ruleset/rules/0/whn
  hint: it may come from a newer version of cleanrules
```

## In CI

[`docs/examples/ci/cleanrules-audit.yml`](https://github.com/cleanrules/cleanrules/blob/main/docs/examples/ci/cleanrules-audit.yml)
is a GitHub Actions workflow that audits every rule file of a repository,
runs the case files found next to it under `cases/` and, on a pull request,
compares each rule file with its version on the base branch over those
cases; it fails on errors, failed cases or unexpected changes, keeping each
JSON report as an artifact. Until binaries are
released, it builds `cleanrules` from source.

## Licence

Apache License 2.0, created by Jose L. Salmeron: redistributions keep the
[NOTICE](https://github.com/cleanrules/cleanrules/blob/main/NOTICE) with its
attribution of authorship.
