# Presenting test runs, comparisons and audits

**Status:** draft, format version `1` (task T.5). JSON Schema:
[`schemas/v1/report.schema.json`](schemas/v1/report.schema.json).

A **report** puts together what a user needs to judge one version of their
rules before they ship it: the results of its test cases (`tests.md`), with
their statistics and coverage, the comparison with the version it replaces
(`comparison.md`), and its static audit (`audit.md`). It shows the problems
first and in detail, a few of them, and summarises the rest, so that it stays
readable and bounded however many cases there are. It is written in three
forms: a JSON document for tools, a text for terminals and CI logs, and one
self-contained HTML file to open in a browser or keep as a CI artifact, with
the diagrams of the rules (`visual.md`) coloured by what the cases reached.

A report is made from results the core already has: it runs no case, compares
nothing and audits nothing itself. The same rules and results give the same
report, byte for byte, in every form and on every platform.

```json
{
  "version": 1,
  "report": {
    "source": "ruleset",
    "hit_policy": "priority",
    "logic": "boolean",
    "ruleset_digest": "sha256:d46695c1f45a34646895abac362da9c116947c1d6e2b145297646eb7ea257c18",
    "fail_on": "error",
    "limits": { "max_details": 5, "max_listed": 100 },
    "status": { "test_run": "failed", "audit": "passed", "passes": false },
    "test_run": { "source": "ruleset", "…": "a test run whose results are the first that did not pass" },
    "more_results": { "listed": [{ "path": "cases/discounts.json", "id": "loyal-gets-5", "status": "failed", "keys": ["output"] }], "omitted": 0 },
    "audit": { "source": "ruleset", "…": "the audit" }
  }
}
```

The parts are always taken in the same order, in every form: the **test
run**, the **test comparison**, then the **audit**.

## Report parts

A report is **of one version of the rules**: a rule set, a decision table (as
the rule set it compiles to, `tables.md`, *Compiling*) or the rules of a
bundle. It holds any of three **parts**, each made beforehand from those
rules:

| Part | What it is | Made by |
|---|---|---|
| test run | the results of running cases against the rules, with their statistics when the run gathered them | a run (`tests.md`, *Running cases*) |
| test comparison | the rules, as side `b`, compared with another version, side `a`, on test cases | a comparison (`comparison.md`) |
| audit | the static audit of the rules | an audit (`audit.md`) |

Any combination of the parts may be given, none included: a report with no
part shows its rules only. A test run and a comparison may be given together:
the test run says which cases of the rules fail, including those that failed
in `a` too and so did not change (a comparison lists changes only,
`comparison.md`, *JSON*), and the comparison what changed since version `a`.

Each part must be **of the rules reported on**, which the report checks
before it holds the part:

- the rule set digest (`json-format.md`, *Rule set digests*) of the rules the
  part was made from is that of the report's rules: the test run's rules, the
  comparison's side `b`, the rules audited;
- what was tested, compared or audited (`source`, a rule set or a decision
  table) is the same;
- a test run of a bundle's own case files (one with a `bundle`), or a
  comparison whose side `b` ran them, is reported on that bundle: the same
  `id` and `revision`.

A part that is not is a `decision_mismatch` (`errors.md`), whose message says
which part and what differs. An audit of a rule document (`audit.md`,
*Documents*) is of the rule set of that one rule, and is reported on that
rule set.

The **statistics** a report shows and draws (*Report diagrams*) are those of
its test run when it has them, and otherwise those of its comparison's side
`b` when they were gathered (`comparison.md`, *JSON*).

**One pointer base.** The pointers of one report locate everything in the
same document. When its runs ran a bundle's own case files, the statistics
point into the bundle (`/bundle/ruleset/…`, `tests.md`, *Statistics*), and
the audit is the audit of the bundle (`audit.md`, *Documents*); otherwise,
including a bundle's rules run on other case files, the statistics point into
the rules' own document (`/ruleset/…`, `/decision_table/…`), and the audit is
that of the rules alone (`audit`, `audit_table`). A caller that makes the
parts, such as the command line (`cli.md`, *`report`*), audits accordingly;
the diagrams find each rule and condition by its pointer under that base.

## Report details

A report lists the problems of its parts in two depths, so that a run of a
million cases gives a report of the same size as one of a hundred:

- the first **`max_details`** problems of a part (5 unless the caller sets
  it) are **detailed**: written whole, as their part's document writes them,
  with the explanation the run or the comparison gave them;
- the next **`max_listed`** problems (100 unless the caller sets it) are
  **listed**: one line each, which says which case and what kind of problem;
- the rest are **omitted**, and counted.

Both limits are counts of at least 0. The **problems** are:

- of a test run, the results that are not `passed` (`failed` or `error`), in
  run order;
- of a comparison, the items it lists (`comparison.md`, *JSON*: its changes,
  added and removed cases): the **unexpected changes first**, in comparison
  order, and then the other items, in comparison order.

The audit is written whole: its size is bounded by the rules and the audit's
limits (`audit.md`, *Limits*), not by the cases. So are the statistics, one
entry per rule and condition (`tests.md`, *Statistics*).

A detailed result or change has its explanation's text when the run or the
comparison explained it: a run explains its first `max_explained` failures
and a comparison its first `max_explained` changes (`tests.md`, *Explaining
failures*; `comparison.md`, *Explaining changes*). A caller that wants every
detailed problem explained runs with `max_explained` at least `max_details`,
as the command line does (`cli.md`, *`report`*); the report never evaluates a
case again to explain it.

*Rationale.* The detailed problems are the ones a reader acts on, and an
explanation is long; the listed ones tell how far a problem reaches, and
which cases to look at next, without their size. The complete lists are the
part's own document, which the same run or comparison writes.

## Report status

Each part has a **status**, the one its own command would exit with
(`cli.md`, *Exit codes*):

| Part | `passed` when | Otherwise |
|---|---|---|
| `test_run` | it is complete, has at least one result, and every result is `passed` | `failed` |
| `test_comparison` | it has no unexpected change, is complete (`comparison.md`, *Joining*), and compared at least one item on both sides | `failed` |
| `audit` | with a threshold (`fail_on`: `error`, `warning` or `info`; `error` unless the caller chooses another), it has no diagnostic at or above it | `failed` |

Without a threshold (`fail_on` null), the audit's status is
**`informational`**, whatever it found: it is shown for information, never
as `passed`, and it fails nothing. A report **passes** when no part it holds
has the status `failed`; one with no part passes. The JSON records the
threshold and every status (*Report JSON*), so a consumer reads the verdict
without deriving it; the text and the HTML show them too.

*Rationale.* The audit is the only part with a threshold, the one `audit`
has (`cli.md`, *`audit`*). A report written for information only (a CI step
that keeps it as an artifact) must still say what the audit found, so not
judging the audit is a status of its own, and exiting with 0 whatever the
report holds is the caller's choice, apart from what the report says
(`cli.md`, *`report`*, `--exit-zero`).

## Report JSON

A report document has the content key `"report"` (`json-format.md`,
*Documents*). Like the documents it holds, it is output only: readers reject
it with `unsupported`.

| Key | Required | JSON type |
|---|---|---|
| `title` | when given | string: a title the caller gives, such as the name of the change or the time of a CI run; the core adds no time of its own |
| `source` | yes | `"ruleset"` or `"decision_table"`: the rules reported on (a bundle's rules are one or the other) |
| `hit_policy` | yes | the policy: a rule set's, or a decision table's (with `output_order`) |
| `aggregate` | with an aggregate | the aggregate |
| `logic` | yes | the logic |
| `strict` | when `true` | `true` |
| `ruleset_digest` | yes | string: the rule set digest of the rules reported on, which identifies them |
| `bundle` | for a bundle's rules | object: the bundle's `id` and `revision` |
| `fail_on` | yes | the audit's threshold, `"error"`, `"warning"` or `"info"`, or `null` without one (*Report status*) |
| `limits` | yes | object: `max_details` and `max_listed`, ints |
| `status` | yes | object: for each part present, by its key, its status (`"passed"`, `"failed"`, or `"informational"` for the audit), then `passes`, a boolean (*Report status*) |
| `test_run` | with a test run | object: the test run as a test run document holds it (`tests.md`, *Test runs*), whose `results` are the detailed results only |
| `more_results` | with a test run | object: `listed`, the listed results, and `omitted`, the number of results that did not pass and are neither detailed nor listed |
| `test_comparison` | with a comparison | object: the comparison as a test comparison document holds it (`comparison.md`, *JSON*), whose `items` are the detailed items only, in the order of *Report details* |
| `more_items` | with a comparison | object: `listed`, the listed items, and `omitted`, the number of items neither detailed nor listed |
| `audit` | with an audit | object: the audit as an audit document holds it (`audit.md`, *JSON*) |

A test run part keeps its summary and statistics whole; only its `results`
are cut, as `tests.md` (*Test runs*) allows: a consumer counts with the
summary, never with the length of `results`. A comparison part keeps its
summary and sides whole, and its `items` are cut and ordered unexpected
first, as `comparison.md` (*Not yet*) foresees.

A **listed result**:

| Key | Required | JSON type |
|---|---|---|
| `path` | when its file has one | string |
| `id` | for a case | string |
| `status` | yes | `"failed"` or `"error"` |
| `keys` | for `failed` | array: the keys of its mismatches, in their order |
| `code` | for `error` | string: its error's code |

A **listed item**:

| Key | Required | JSON type |
|---|---|---|
| `path` | when its file has one | string |
| `id` | for a case | string |
| `change` | yes | its kind of change, `"added"` or `"removed"` |
| `expected` | for a change | boolean |
| `differences` | for a change | array of the parts that differ |

Writers write the keys in the order of their tables, and every array even
when it is empty. Errors in the parts are written in their JSON form;
conformance vectors compare them by code and compared fields (`errors.md`,
*Comparing errors*), and an audit's diagnostics without their `message` and
`witness`, as audit vectors do.

**Extensions.** Within format version 1, new optional keys and new parts may
be added: consumers ignore those they do not know, and a part they do not
know in `status`. The statuses are a closed set. The parts follow the
extension rules of their own documents.

## Report text

*Not checked by vectors: the core's snapshot tests fix it.*

The text of a report, as the command line prints it, is generated by the
core:

```text
Nightly run
Report of a rule set: 3 rules, hit policy priority, logic boolean, sha256:d46695c1f45a34646895abac362da9c116947c1d6e2b145297646eb7ea257c18
test run: failed, 3 results: 1 passed, 1 failed, 1 error
audit: failed, 1 error, 1 warning, 0 info

Test run of a rule set: 3 rules, hit policy priority, logic boolean
FAILED  cases/discounts.json  "loyal-gets-5"
          selected: expected ["loyal"], actual ["vip"]
          explanation:
            HIT POLICY priority: selected vip
            ...
ERROR   cases/strict.json  format_error
1 more result not shown
3 results: 1 passed, 1 failed, 1 error

Audit of a rule set: 3 rules, hit policy priority, logic boolean
...
```

- The title, when there is one, on its own line, each control character
  (line breaks included) a space.
- A header with the rules: `Report of`, a bundle's id and revision, what
  they are, as in a test run's header (`tests.md`, *Text*), and their rule
  set digest.
- One line per part, in the order of the parts: the part (`test run`,
  `test comparison`, `audit`), its status (*Report status*), and its
  summary: the last line of its text, or, for the audit, the number of
  diagnostics of each severity.
- Then each part, after a blank line, in the same order: its own text
  (`tests.md`, *Text*, with the statistics; `comparison.md`, *Text*;
  `audit.md`, *Text*), in which the detailed problems are written as there,
  followed by one line per listed problem and by
  `<n> more result(s) not shown` or `<n> more item(s) not shown` when some
  are omitted, before the part's summary. A listed result is its status in
  capitals, its path and its id, and its mismatch keys in parentheses or its
  error's code; a listed item is its label (`EXPECTED`, `UNEXPECTED`,
  `ADDED`, `REMOVED`), its path and its id, and its kind with the parts that
  differ in parentheses.

## Report HTML

*Not checked by vectors: the core's snapshot tests fix it.*

The HTML of a report is one document, made for people, that a browser shows
from a file, a CI artifact or an e-mail attachment:

- **Self-contained.** No script, no external resource (style sheet, font,
  image or frame) and no network request: its style is in one `<style>`
  element, its diagrams are HTML, drawn by the core as `visual.md` draws them
  (*HTML*), not by a script such as Mermaid, and its content security policy
  (`<meta http-equiv="Content-Security-Policy" content="default-src 'none';
  style-src 'unsafe-inline'">`) forbids any load. A report is often opened
  where the network is off or scripts are not allowed (a CI artifact, a mail
  client, a viewer with a strict content policy), and a renderer loaded from
  elsewhere would make what it shows depend on a third party and on the day
  it is opened.
- **Escaped.** Every text that comes from the rules, the cases or the data
  (names, ids, paths, values, messages, explanations, the title) is escaped
  as `visual.md` (*HTML*) escapes text, so no rule name or value becomes
  markup.
- **Accessible.** The language is given (`lang="en"`); headings follow the
  sections; tables have captions and header cells with their scope; and
  colour is never the only mark: every status, severity, kind of change and
  coverage is also written in words.
- **Light and dark.** The page follows the reader's colour scheme
  (`prefers-color-scheme`): in a dark scheme, its panels, borders, tints and
  the classes of the diagrams (`visual.md`, *Classes*) take a dark palette
  that keeps their contrast with the text.
- **Deterministic and bounded.** It holds no time, path or random value
  that the caller did not give. Its problems are those of *Report details*;
  its diagrams are bounded by `max_diagram_size` (`visual.md`, *Limits*),
  counted over all the diagrams of the report together, and the diagrams
  that would pass that bound are left out, with a note that says why and how
  to draw a part of the rules (`cleanrules draw`). A diagram that cannot be
  drawn for another reason is replaced by its error.

Its sections, after a header with the title and the rules, in this order,
each present when what it shows is:

1. **Summary**: a table with each part, its status and its summary, and
   whether the report passes, with the audit's threshold.
2. **Test run**: the detailed results that did not pass, each with its
   mismatches (expected and actual), its error and its explanation, and a
   table of the listed results.
3. **Test comparison**: the relation, the two sides, the detailed items, the
   unexpected changes first, each with what each side gave and its
   explanations, and a table of the listed items.
4. **Audit**: the diagnostics, with their severity, rules, message, place
   and witness, the checks, and what was not modelled or left undecided.
5. **Coverage**: when there are statistics, each measure (`tests.md`,
   *Coverage*) with the items it missed and their pointers, and the counts
   of each rule (and of each output value, for a decision table).
6. **Rules**: the diagrams (*Report diagrams*).

## Report diagrams

*Not checked by vectors: the core's snapshot tests fix it.*

The rules are drawn as `visual.md` draws them in HTML: a rule set as its
diagram (*Rule sets*) and each rule's tree (*Rules*); a decision table as its
grid (*Decision tables*). When the report has statistics, each rule and each
condition (`tests.md`, *Statistics*, *Conditions*) is marked with its counts
and its **coverage**, found by its pointer under the report's base (*Report
parts*): a rule's tree by the rule's pointer, each leaf of its condition (a
test, `visual.md`, *Conditions*) by the condition's; a grid's row by its
rule's pointer, and each input cell by the cell's.

| Coverage | A rule | A condition |
|---|---|---|
| `covered` | fired, and did not fire, each in some decision | was `TRUE`, and `FALSE`, each in some decision |
| `partly covered` | only one of the two | only one of the two |
| `not covered` | neither: it was unknown, or there were no decisions | neither |

An outcome that a constant item can never have (`tests.md`, *Coverage*:
unreachable) is not needed for `covered`. The mark is written in words: the
counts (`selected 1, fired 1, not fired 1, unknown 1`, or `true 2, false 0,
unknown 1`) and what was missed (`missed: false`); and it is drawn with a
colour and a border of its own. The `UNKNOWN` count is shown and does not
change the coverage, since only data with missing or null values reaches it.

A cell's counts are those of its **test** (`tests.md`, *Conditions*), which,
for a negated cell such as `NOT IN ('ES', 'PT')`, is the test under the `NOT`:
the counts and what was missed then name it (`in: true 1, false 0, unknown
1`, `missed: in false`), so that they are not read as the cell's own truth
values.

## Not yet

*Informative: what this version leaves out, so that a later version can add
it as optional keys (`json-format.md`, *Versioning*).*

- Reports of several versions or several bundles in one document, trends
  across reports, and reports made from saved test runs, comparisons and
  audits (those documents are output only, so a report is made where they
  are made).
- Choosing which problems a report details (by file, rule or kind) rather
  than the first ones; diagrams rendered as SVG inside the HTML; a print
  style.
