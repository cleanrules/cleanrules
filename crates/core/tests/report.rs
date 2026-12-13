//! Reports (`spec/presentation.md`): a test run, a comparison and an
//! audit of one version of the rules shown together, with the first problems
//! of each part detailed, the next listed and the rest counted; the checks
//! that each part is of the rules; the text, JSON and HTML forms, with
//! snapshots; and properties: the problems are cut in order, and no text
//! from the rules or the cases becomes markup in the HTML.

// A test: a panic is the failure report.
#![allow(clippy::unwrap_used, clippy::panic)]

use cleanrules::audit::{AuditLimits, Severity, audit, audit_table};
use cleanrules::bundle::{Bundle, BundleId, Revision};
use cleanrules::cases::{
    Case, CaseFile, CaseStatus, Cases, Comparator, Expectation, Runner, TestRun, TestRunLimits,
};
use cleanrules::format::{Document, DocumentFormat, read_document, write_report, write_report_as};
use cleanrules::json::{Limits, to_string};
use cleanrules::report::{PartStatus, Report, ReportLimits};
use cleanrules::rules::RuleSet;
use cleanrules::table::DecisionTable;
use cleanrules::{ErrorCode, Map, Value};
use proptest::prelude::*;

const RULES: &str = include_str!("../../../docs/examples/discounts.json");
const CASES: &str = include_str!("../../../docs/examples/cases/discounts.json");

fn rules(text: &str) -> RuleSet {
    match read_document(text, &Limits::default()).unwrap() {
        Document::RuleSet(ruleset) => ruleset,
        other => panic!("not a rule set: {other:?}"),
    }
}

fn parse(text: &str) -> RuleSet {
    cleanrules::text::parse(text, &Limits::default())
        .unwrap()
        .into_ruleset()
        .unwrap()
}

fn file(path: &str, text: &str) -> CaseFile {
    CaseFile::read(path, text.as_bytes(), &Limits::default())
}

/// The example rules with vip giving 20%.
fn vip_20() -> RuleSet {
    rules(&RULES.replace("\"0.15\"", "\"0.20\""))
}

/// The cases of the examples, with the expectation of loyal wrong and a
/// file that cannot be read.
fn failing_files() -> Vec<CaseFile> {
    let wrong = CASES.replace(
        r#""selected": ["loyal"], "output": { "discount": { "$decimal": "0.05" } }"#,
        r#""selected": ["vip"], "output": { "discount": { "$decimal": "0.05" } }"#,
    );
    vec![
        file("cases/discounts.json", &wrong),
        file("cases/broken.json", "{\"version\": 1, \"cases\": {}}"),
    ]
}

fn run(ruleset: &RuleSet, files: &[CaseFile]) -> TestRun {
    Runner::new(ruleset)
        .with_statistics(true)
        .run(files)
        .with_ruleset_digest(true)
}

/// The text of a report with this engine's version as `<version>`.
fn redact(text: &str) -> String {
    text.replace(cleanrules::bundle::ENGINE_VERSION, "<version>")
}

#[test]
fn a_report_details_the_first_problems_and_lists_the_rest() {
    let ruleset = rules(RULES);
    let files = failing_files();
    let run = run(&ruleset, &files);
    assert_eq!((run.summary.failed, run.summary.error), (1, 1));
    let report = Report::new(&ruleset)
        .with_limits(ReportLimits::default().with_max_details(1))
        .with_test_run(&run)
        .unwrap();
    let results = report.test_run_problems().unwrap();
    assert_eq!(results.detailed.len(), 1);
    assert_eq!(
        results.detailed[0].id.as_deref(),
        Some("newsletter-is-loyal")
    );
    assert_eq!(results.listed.len(), 1);
    assert_eq!(results.listed[0].status, CaseStatus::Error);
    assert_eq!(results.omitted, 0);
    assert_eq!(report.test_run_status(), Some(PartStatus::Failed));
    assert!(!report.passes());
    let json = to_string(&write_report(&report));
    assert!(json.contains(r#""more_results":{"listed":[{"path":"cases/broken.json","status":"error","code":"format_error"}],"omitted":0}"#), "{json}");
    // Nothing listed: everything after the details is omitted.
    let report = report.with_limits(
        ReportLimits::default()
            .with_max_details(0)
            .with_max_listed(0),
    );
    let results = report.test_run_problems().unwrap();
    assert!(results.detailed.is_empty() && results.listed.is_empty());
    assert_eq!(results.omitted, 2);
    insta::assert_snapshot!("omitted", report.to_string());
}

#[test]
fn a_report_of_the_examples() {
    let old = rules(RULES);
    let new = vip_20();
    let files = failing_files();
    let run = run(&new, &files);
    let comparison = Comparator::new(Runner::new(&old), Runner::new(&new))
        .unwrap()
        .compare(&files, &files);
    let audited = audit(&new, &AuditLimits::default()).unwrap();
    let report = Report::new(&new)
        .with_title("Change vip to 20% <draft>")
        .with_test_run(&run)
        .unwrap()
        .with_test_comparison(&comparison)
        .unwrap()
        .with_audit(&audited)
        .unwrap();
    assert_eq!(report.test_comparison_status(), Some(PartStatus::Failed));
    insta::assert_snapshot!("examples_text", report.to_string());
    insta::assert_snapshot!(
        "examples_json",
        redact(&write_report_as(&report, DocumentFormat::Json).unwrap())
    );
    let html = report.to_html(&Limits::default());
    // The title is escaped, the page has no script and loads nothing.
    assert!(html.contains("<h1>Change vip to 20% &lt;draft&gt;</h1>"));
    // Nothing loads: a content security policy forbids it as well.
    assert!(html.contains(
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">"
    ));
    for forbidden in ["<script", "src=", "href=\"http", "@import", "url("] {
        assert!(!html.contains(forbidden), "{forbidden}");
    }
    insta::assert_snapshot!("examples_html", html);
}

#[test]
fn unexpected_changes_come_first() {
    let old = parse("RULE b IF x > 5 THEN n = 2\nRULE a IF x > 1 THEN n = 1");
    let new = parse("RULE b IF x > 5 THEN n = 3\nRULE a IF x > 1 THEN n = 1");
    // Case "early" changes as its expectation states; "late" changes too,
    // unexpectedly; both select b.
    let mut big = Map::new();
    big.insert("x", Value::Int(9));
    let mut expected = Map::new();
    expected.insert("n", Value::Int(3));
    let early = Case::new("early", Value::Map(big.clone()))
        .unwrap()
        .with_expect(
            Expectation::new()
                .with_output(cleanrules::cases::ExpectedOutput::Includes(expected))
                .unwrap(),
        );
    let late = Case::new("late", Value::Map(big)).unwrap();
    let files = [CaseFile::new(Cases::new([early, late]).unwrap())];
    let comparison = Comparator::new(Runner::new(&old), Runner::new(&new))
        .unwrap()
        .compare(&files, &files);
    let ids: Vec<_> = comparison.items.iter().map(|i| i.id.as_deref()).collect();
    assert_eq!(ids, [Some("early"), Some("late")]);
    let report = Report::new(&new)
        .with_limits(ReportLimits::default().with_max_details(1))
        .with_test_comparison(&comparison)
        .unwrap();
    let items = report.test_comparison_problems().unwrap();
    assert_eq!(items.detailed[0].id.as_deref(), Some("late"));
    assert_eq!(items.listed[0].id.as_deref(), Some("early"));
    let json = to_string(&write_report(&report));
    assert!(json.contains(r#""more_items":{"listed":[{"id":"early","change":"same_selection_other_output","expected":true,"differences":["output"]}],"omitted":0}"#), "{json}");
    insta::assert_snapshot!("comparison_text", report.to_string());
}

#[test]
fn parts_must_be_of_the_rules_reported_on() {
    let old = rules(RULES);
    let new = vip_20();
    let files = failing_files();
    let other_run = run(&old, &files);
    let error = Report::new(&new).with_test_run(&other_run).unwrap_err();
    assert_eq!(error.code(), ErrorCode::DecisionMismatch);
    assert!(
        error
            .message()
            .contains("the test run is not of the rules reported on")
    );
    let other_audit = audit(&old, &AuditLimits::default()).unwrap();
    let error = Report::new(&new).with_audit(&other_audit).unwrap_err();
    assert_eq!(error.code(), ErrorCode::DecisionMismatch);
    // The comparison is of side b.
    let backwards = Comparator::new(Runner::new(&new), Runner::new(&old))
        .unwrap()
        .compare(&files, &files);
    let error = Report::new(&new)
        .with_test_comparison(&backwards)
        .unwrap_err();
    assert!(error.message().contains("side b"), "{}", error.message());
    assert!(Report::new(&old).with_test_comparison(&backwards).is_ok());

    // A table is not its rule set; a bundle's own cases are of that bundle.
    let table = DecisionTable::from_csv(
        "HIT POLICY,first\nRULE,age,THEN ok\nadult,>= 18,TRUE\n",
        &Limits::default(),
    )
    .unwrap();
    let table_run = Runner::for_table(&table).run(&[]);
    let error = Report::new(table.ruleset())
        .with_test_run(&table_run)
        .unwrap_err();
    assert!(
        error
            .message()
            .contains("it is of a decision table, and they are a rule set"),
        "{}",
        error.message()
    );
    assert!(Report::for_table(&table).with_test_run(&table_run).is_ok());
    let bundle = Bundle::new(
        cleanrules::bundle::BundleRules::from(table.clone()),
        BundleId::new("acme/age").unwrap(),
        Revision::new("1").unwrap(),
    );
    let bundle_run = Runner::for_bundle(&bundle).run(&[]);
    let error = Report::for_table(&table)
        .with_test_run(&bundle_run)
        .unwrap_err();
    assert!(error.message().contains("acme/age"), "{}", error.message());
    assert!(
        Report::for_bundle(&bundle)
            .with_test_run(&bundle_run)
            .is_ok()
    );
}

#[test]
fn a_report_of_a_table_draws_its_grid_with_coverage() {
    let csv = "HIT POLICY,unique\nRULE,age,country,THEN rate\nminor,< 18,-,0\nadult,>= 18,\"IN ('ES', 'PT')\",1\nabroad,>= 18,\"NOT IN ('ES', 'PT')\",2\n";
    let table = DecisionTable::from_csv(csv, &Limits::default()).unwrap();
    let bundle = Bundle::new(
        cleanrules::bundle::BundleRules::from(table.clone()),
        BundleId::new("acme/rates").unwrap(),
        Revision::new("7").unwrap(),
    );
    let mut input = Map::new();
    input.insert("age", Value::Int(30));
    input.insert("country", Value::String("ES".to_owned()));
    let mut minor = Map::new();
    minor.insert("age", Value::Int(3));
    let files = [CaseFile::new(
        Cases::new([
            Case::new("adult", Value::Map(input)).unwrap(),
            Case::new("minor", Value::Map(minor)).unwrap(),
        ])
        .unwrap(),
    )];
    let run = Runner::for_bundle_rules(&bundle)
        .with_statistics(true)
        .run(&files);
    let audited = audit_table(&table, &AuditLimits::default()).unwrap();
    let report = Report::for_bundle(&bundle)
        .with_fail_on(Some(Severity::Warning))
        .with_test_run(&run)
        .unwrap()
        .with_audit(&audited)
        .unwrap();
    assert!(report.passes());
    insta::assert_snapshot!("table_text", report.to_string());
    let html = report.to_html(&Limits::default());
    assert!(html.contains("<tr class=\"coverage_"), "rows are marked");
    insta::assert_snapshot!("table_html", html);
}

#[test]
fn diagrams_beyond_the_bound_are_left_out() {
    let ruleset = rules(RULES);
    let files = failing_files();
    let run = run(&ruleset, &files);
    let report = Report::new(&ruleset).with_test_run(&run).unwrap();
    let mut limits = Limits::default();
    // The rule set's diagram fits; its first rule's tree does not.
    limits.max_diagram_size = 16;
    let html = report.to_html(&limits);
    assert!(html.contains("cleanrules-rule-set"));
    assert!(html.contains("The diagrams from here on are left out"));
    assert!(!html.contains("cleanrules cleanrules-rule\""));
    limits.max_diagram_size = 1;
    let html = report.to_html(&limits);
    assert!(!html.contains("cleanrules-rule-set"));
}

#[test]
fn a_report_without_parts_shows_its_rules() {
    let ruleset = parse("RULE a IF x > 1");
    let report = Report::new(&ruleset);
    assert!(report.passes());
    assert!(report.test_run_problems().is_none());
    let html = report.to_html(&Limits::default());
    assert!(html.contains("it shows the rules only"));
    assert_eq!(
        write_report_as(&report, DocumentFormat::Text).unwrap(),
        format!(
            "Report of a rule set: 1 rule, hit policy first, logic boolean, {}\n",
            ruleset.digest()
        )
    );
    assert!(write_report_as(&report, DocumentFormat::Csv).is_err());
    let error = read_document(
        &format!(
            "{{\"version\":1,\"report\":{}}}",
            to_string(&write_report(&report))
        ),
        &Limits::default(),
    )
    .unwrap_err();
    assert_eq!(error.code(), ErrorCode::Unsupported);
}

#[test]
fn the_audit_status_follows_its_threshold() {
    let ruleset = parse("RULE a IF x > 1\nRULE b IF x > 2");
    let audited = audit(&ruleset, &AuditLimits::default()).unwrap();
    assert!(audited.at_least(Severity::Info));
    let report = Report::new(&ruleset).with_audit(&audited).unwrap();
    let statuses = [None, Some(Severity::Info)]
        .map(|fail_on| report.clone().with_fail_on(fail_on).audit_status().unwrap());
    assert_eq!(statuses, [PartStatus::Informational, PartStatus::Failed]);
    // An informational audit does not fail the report, whatever it found.
    assert!(report.clone().with_fail_on(None).passes());
}

/// A text a reader would see as markup if it were not escaped: a made-up
/// element, then quotes, ampersands and closing tags.
fn hostile() -> impl Strategy<Value = String> {
    proptest::collection::vec(
        prop_oneof![
            Just("<script>".to_owned()),
            Just("\"".to_owned()),
            Just("'".to_owned()),
            Just("&amp;".to_owned()),
            Just("</div>".to_owned()),
            "[a-z]{1,3}",
        ],
        0..4,
    )
    .prop_map(|parts| format!("<x-evil>{}", parts.concat()))
}

/// A hostile text that a single-quoted string of the rule syntax holds as
/// it is: no quote or backslash.
fn plain_hostile() -> impl Strategy<Value = String> {
    proptest::collection::vec(
        prop_oneof![
            Just("<script>".to_owned()),
            Just("&amp;".to_owned()),
            Just("</div>".to_owned()),
            "[a-z]{1,3}",
        ],
        0..4,
    )
    .prop_map(|parts| format!("<x-evil>{}", parts.concat()))
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Rule names, case ids, paths, values, the title, the cells and output
    /// values of a table, the items of a comparison and the messages of an
    /// audit are user data: none of them becomes markup in the HTML.
    #[test]
    fn no_user_text_becomes_markup(
        name in hostile(), id in hostile(), value in hostile(), cell in plain_hostile()
    ) {
        let rule = |name: &str, n: i64| {
            let when = cleanrules::build::field("x")
                .eq(cleanrules::build::constant(Value::String(value.clone())))
                .build()
                .unwrap();
            cleanrules::rules::Rule::new(name, when)
                .unwrap()
                .with_payload_entry(value.clone(), cleanrules::build::constant(n).build().unwrap())
                .unwrap()
        };
        // Two rules that overlap: the audit names them in its messages.
        let rules = |n| RuleSet::new(
            vec![rule(&name, n), rule(&format!("{name}2"), n)],
            cleanrules::rules::Config::default(),
        ).unwrap();
        let (old, new) = (rules(1), rules(2));
        let mut input = Map::new();
        input.insert("x", Value::String(value.clone()));
        let case = Case::new(id.clone(), Value::Map(input)).unwrap()
            .with_expect(Expectation::new().with_selected(["nothing"]).unwrap());
        let files = [CaseFile::new(Cases::new([case]).unwrap()).with_path(id.clone())];
        let run = Runner::new(&new).with_statistics(true).run(&files);
        let comparison = Comparator::new(Runner::new(&old), Runner::new(&new))
            .unwrap()
            .compare(&files, &files);
        let audited = audit(&new, &AuditLimits::default()).unwrap();
        let report = Report::new(&new)
            .with_title(id.clone())
            .with_test_run(&run)
            .unwrap()
            .with_test_comparison(&comparison)
            .unwrap()
            .with_audit(&audited)
            .unwrap();
        for html in [
            report.to_html(&Limits::default()),
            report.clone().with_limits(ReportLimits::default().with_max_details(0)).to_html(&Limits::default()),
        ] {
            prop_assert!(!html.contains("<x-evil"));
            prop_assert!(html.contains("&lt;x-evil&gt;"));
            prop_assert!(!html.contains("<script>"));
        }
        // A table: its cells, and the output values in its grid and coverage.
        let csv = format!(
            "HIT POLICY,first\nRULE,x,\"THEN rate IN ('{cell}', 'b')\"\nr1,= '{cell}','{cell}'\n"
        );
        let table = DecisionTable::from_csv(&csv, &Limits::default()).unwrap();
        let mut input = Map::new();
        input.insert("x", Value::String(cell.clone()));
        let files = [CaseFile::new(Cases::new([Case::new("one", Value::Map(input)).unwrap()]).unwrap())];
        let run = Runner::for_table(&table).with_statistics(true).run(&files);
        let html = Report::for_table(&table).with_test_run(&run).unwrap().to_html(&Limits::default());
        prop_assert!(!html.contains("<x-evil"));
        prop_assert!(html.contains("Values of the output rate"));
        prop_assert!(html.contains("&lt;x-evil&gt;"));
    }

    /// The problems are those of the test run that did not pass, in run
    /// order, cut into the detailed, the listed and the omitted.
    #[test]
    fn problems_are_cut_in_run_order(passes in proptest::collection::vec(any::<bool>(), 0..12),
                                     details in 0usize..4, listed in 0usize..4) {
        let ruleset = parse("RULE a IF x > 1");
        let cases: Vec<Case> = passes.iter().enumerate().map(|(i, pass)| {
            let mut input = Map::new();
            input.insert("x", Value::Int(5));
            let selected: &[&str] = if *pass { &["a"] } else { &[] };
            Case::new(format!("c{i}"), Value::Map(input)).unwrap()
                .with_expect(Expectation::new().with_selected(selected.iter().copied()).unwrap())
        }).collect();
        let files = [CaseFile::new(Cases::new(cases).unwrap())];
        let run = Runner::new(&ruleset)
            .with_limits(TestRunLimits::default().with_max_explained(0))
            .run(&files);
        let report = Report::new(&ruleset)
            .with_limits(ReportLimits::default().with_max_details(details).with_max_listed(listed))
            .with_test_run(&run).unwrap();
        let results = report.test_run_problems().unwrap();
        let failed: Vec<String> = passes.iter().enumerate().filter(|(_, p)| !**p).map(|(i, _)| format!("c{i}")).collect();
        let shown: Vec<String> = results.detailed.iter().chain(&results.listed)
            .map(|r| r.id.clone().unwrap()).collect();
        prop_assert_eq!(&shown[..], &failed[..shown.len()]);
        prop_assert_eq!(results.detailed.len(), failed.len().min(details));
        prop_assert_eq!(shown.len() + results.omitted, failed.len());
        prop_assert_eq!(report.passes(), failed.is_empty() && !passes.is_empty());
    }
}

/// Every part with what its HTML and text show beyond the examples: listed
/// and omitted problems, cases on one side only, files that cannot be read,
/// partial runs, decisions without a single output, tests not modelled and
/// items left undecided, fields and groups of a diagnostic, and output
/// values never given.
#[test]
fn every_kind_of_problem_is_shown() {
    let old = parse("HIT POLICY collect\nRULE a IF x > 1 THEN n = 1\nRULE b IF x > 5 THEN n = 2");
    let new = parse(
        "HIT POLICY collect\nRULE a IF x > 1 THEN n = 1\nRULE b IF x > 5 THEN n = 3\n\
         RULE c IF name MATCHES 'a.*' AND (x > 'z' OR x IS NULL) THEN n = 4",
    );
    let both = r#"{"version":1,"cases":{"items":[
        {"id":"big","input":{"x":9},"expect":{"selected":["a"]}},
        {"id":"small","input":{"x":2},"expect":{"outputs":[{"n":5}]}},
        {"id":"none","input":{},"expect":{"selected":["a"]}}]}}"#;
    let only_old = r#"{"version":1,"cases":{"items":[{"id":"gone","input":{"x":3}}]}}"#;
    let only_new = r#"{"version":1,"cases":{"items":[{"id":"new","input":{"x":3}}]}}"#;
    let files_a = [
        file("cases/both.json", both),
        file("cases/side.json", only_old),
        file("cases/broken.json", "{"),
    ];
    let files_b = [
        file("cases/both.json", both),
        file("cases/side.json", only_new),
        file("cases/broken.json", "[]"),
    ];
    let comparison = Comparator::new(
        Runner::new(&old),
        Runner::new(&new).with_limits(TestRunLimits::default().with_max_results(4)),
    )
    .unwrap()
    .compare(&files_a, &files_b);
    assert!(comparison.is_partial());
    let run = Runner::new(&new)
        .with_statistics(true)
        .with_limits(TestRunLimits::default().with_max_results(4))
        .run(&files_b);
    let audited = audit(&new, &AuditLimits::default().with_max_steps(3)).unwrap();
    assert!(!audited.not_modelled.is_empty() && !audited.undecided.is_empty());
    let report = Report::new(&new)
        .with_title("line one\nline two")
        .with_fail_on(None)
        .with_limits(
            ReportLimits::default()
                .with_max_details(1)
                .with_max_listed(1),
        )
        .with_test_run(&run)
        .unwrap()
        .with_test_comparison(&comparison)
        .unwrap()
        .with_audit(&audited)
        .unwrap();
    let text = report.to_string();
    assert!(text.starts_with("line one line two\n"), "{text}");
    assert!(text.contains("more item"), "{text}");
    assert!(text.contains("Partial run"), "{text}");
    let html = report.to_html(&Limits::default());
    for shown in [
        "(the audit is shown for information: it has no threshold)",
        "Not modelled (",
        "Undecided (",
        "More items (1)",
        "More results (1)",
        "Partial run: interrupted by",
        "not shown.",
    ] {
        assert!(html.contains(shown), "{shown} is not in the HTML");
    }
    // Every item detailed: those of one side only have no result on the other.
    let html = report
        .clone()
        .with_limits(ReportLimits::default())
        .to_html(&Limits::default());
    for shown in ["no result", "outputs <code>", "badge neutral"] {
        assert!(html.contains(shown), "{shown} is not in the HTML");
    }
}

/// A table whose output values are not all given, diagnostics with a field
/// and its groups, and a run of no case files.
#[test]
fn tables_show_their_output_values() {
    let csv = "HIT POLICY,first\nRULE,x,\"THEN rate IN (0, 1, 2)\"\nlow,< 'a',0\nhigh,> 5,1\n";
    let table = DecisionTable::from_csv(csv, &Limits::default()).unwrap();
    let mut input = Map::new();
    input.insert("x", Value::Int(9));
    let files = [CaseFile::new(
        Cases::new([Case::new("high", Value::Map(input)).unwrap()]).unwrap(),
    )];
    let run = Runner::for_table(&table).with_statistics(true).run(&files);
    let audited = audit_table(&table, &AuditLimits::default()).unwrap();
    assert!(audited.diagnostics.iter().any(|d| d.path.is_some()));
    let report = Report::for_table(&table)
        .with_test_run(&run)
        .unwrap()
        .with_audit(&audited)
        .unwrap();
    let html = report.to_html(&Limits::default());
    for shown in [
        "Values of the output rate",
        "field <code>x</code>",
        "groups ",
        "rate = <code>2</code>",
    ] {
        assert!(html.contains(shown), "{shown} is not in the HTML");
    }
    // A run of no case files.
    let empty = Runner::for_table(&table).run(&[]);
    let html = Report::for_table(&table)
        .with_test_run(&empty)
        .unwrap()
        .to_html(&Limits::default());
    assert!(html.contains("No case files."));
}

/// The rest of what a report shows: the header of rules with an aggregate
/// and strict evaluation, sides that ran under other engine limits, error
/// mismatches and decisions without a single output, expected changes and
/// changes their expectation does not state, files without a path, errors
/// with hints, diagnostics with a pointer, and unreachable items.
#[test]
fn the_rest_of_what_a_report_shows() {
    let limits = Limits::default();
    let old = parse("HIT POLICY first\nRULE a IF x > 1 THEN n = 1\nRULE b IF x > 0 THEN n = 2");
    let new = parse(
        "HIT POLICY first\nRULE a IF x > 1 THEN n = 7\nRULE b IF x > 0 THEN n = 2\n\
         RULE never IF 1 > 2 AND x + 1 > 'a' THEN n = 9",
    );
    let cases = r#"{"version":1,"cases":{"items":[
        {"id":"stated","input":{"x":5},"expect":{"output":{"n":7}}},
        {"id":"unstated","input":{"x":5},"expect":{"selected":["a"]}},
        {"id":"nothing","input":{"x":-1},"expect":{"output":null}},
        {"id":"wants an error","input":{"x":0.5},"expect":{"error":{"code":"missing_field"}}}]}}"#;
    let unreadable = CaseFile::unreadable(
        None,
        cleanrules::Error::new(ErrorCode::FormatError, "no bytes").with_hint("give it bytes"),
    );
    let files = [file("cases/c.json", cases), unreadable];
    let other_engine = cleanrules::bundle::EngineLimits::of(&limits.with_max_size(1000)).unwrap();
    let comparison = Comparator::new(
        Runner::new(&old).with_engine_limits(other_engine),
        Runner::new(&new),
    )
    .unwrap()
    .compare(&files, &files);
    let run = Runner::new(&new).with_statistics(true).run(&files);
    let audited = audit(&new, &AuditLimits::default()).unwrap();
    assert!(audited.diagnostics.iter().any(|d| d.pointer.is_some()));
    let report = Report::new(&new)
        .with_test_run(&run)
        .unwrap()
        .with_test_comparison(&comparison)
        .unwrap()
        .with_audit(&audited)
        .unwrap();
    let html = report.to_html(&limits);
    for shown in [
        "Engine limits differ: max_size a 1000",
        "Both the rules and the engine differ",
        "b&#39;s expectation does not check: output",
        "badge passed\">expected",
        "(a case file without a path)",
        "hint: give it bytes",
        "no error",
        "at <code>/ruleset/rules/2/when",
    ] {
        assert!(html.contains(shown), "{shown} is not in the HTML");
    }
    let text = report
        .clone()
        .with_limits(ReportLimits::default().with_max_details(0))
        .to_string();
    assert!(
        text.contains("ERROR   (a case file without a path)  format_error"),
        "{text}"
    );
    assert!(text.contains("(error)"), "{text}");

    // Rules with an aggregate and strict evaluation, and a decision without
    // a single output that a case asks for.
    let collect = parse("HIT POLICY collect AGGREGATE sum\nSTRICT\nRULE a IF x > 1 THEN n = 1");
    let run = Runner::new(&collect)
        .with_statistics(true)
        .run(&[file("c.json", r#"{"version":1,"cases":{"items":[{"id":"one","input":{"x":5},"expect":{"outputs":[{"n":2}]}}]}}"#)]);
    let report = Report::new(&collect).with_test_run(&run).unwrap();
    assert!(
        report
            .to_string()
            .contains("aggregate sum, logic boolean, strict")
    );
    assert!(report.to_html(&limits).contains("Mismatches"));
    // Bundles compared: their relation and differences.
    let bundle = |revision: &str, rules: &RuleSet| {
        Bundle::new(
            cleanrules::bundle::BundleRules::from(rules.clone()),
            BundleId::new("acme/n").unwrap(),
            Revision::new(revision).unwrap(),
        )
    };
    let (a, b) = (bundle("1", &old), bundle("2", &new));
    let comparison = Comparator::for_bundles(&a, &b).unwrap().compare(&[], &[]);
    let html = Report::for_bundle(&b)
        .with_test_comparison(&comparison)
        .unwrap()
        .to_html(&limits);
    assert!(
        html.contains("Bundles: <code>other_rules_same_engine</code>, differences"),
        "bundles"
    );
    let same = Comparator::for_bundles(&b, &b).unwrap().compare(&[], &[]);
    let html = Report::for_bundle(&b)
        .with_test_comparison(&same)
        .unwrap()
        .to_html(&limits);
    assert!(html.contains(", identical</p>"));
}
