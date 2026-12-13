//! `cleanrules report`, run as a user runs it (`spec/cli.md`, *`report`*):
//! the parts it makes, its three formats, its exit codes with `--fail-on`,
//! and its usage errors.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, missing_docs)]

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use cleanrules::json::{Json, Limits, parse};

struct Run {
    code: i32,
    stdout: String,
    stderr: String,
}

fn data() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data")
}

fn examples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/examples")
}

fn run_in(dir: &Path, args: &[&str]) -> Run {
    let output = Command::new(env!("CARGO_BIN_EXE_cleanrules"))
        .args(args)
        .current_dir(dir)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    Run {
        code: output.status.code().unwrap(),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

fn run(args: &[&str]) -> Run {
    run_in(&data(), args)
}

fn json(text: &str) -> Json {
    parse(text.trim_end(), &Limits::default()).unwrap()
}

fn get<'a>(json: &'a Json, key: &str) -> Option<&'a Json> {
    match json {
        Json::Object(members) => members.iter().find(|(k, _)| k == key).map(|(_, v)| v),
        _ => None,
    }
}

fn keys(json: &Json) -> Vec<&str> {
    match json {
        Json::Object(members) => members.iter().map(|(k, _)| k.as_str()).collect(),
        other => panic!("not an object: {other:?}"),
    }
}

/// A scratch file under the target directory.
fn scratch(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("report");
    std::fs::create_dir_all(&dir).unwrap();
    dir.join(name)
}

#[test]
fn a_report_of_the_example_cases_passes() {
    let examples = examples();
    let rules = examples.join("discounts.json");
    let cases = examples.join("cases/discounts.json");
    let report = run_in(
        &examples,
        &[
            "report",
            "discounts.json",
            "cases/discounts.json",
            "--audit",
        ],
    );
    assert_eq!(report.code, 0, "{}", report.stderr);
    insta::assert_snapshot!("report_examples", report.stdout);

    let report = run(&[
        "report",
        rules.to_str().unwrap(),
        cases.to_str().unwrap(),
        "--audit",
        "--format",
        "json",
    ]);
    assert_eq!(report.code, 0, "{}", report.stderr);
    let document = json(&report.stdout);
    let content = get(&document, "report").unwrap();
    assert_eq!(
        keys(content),
        [
            "source",
            "hit_policy",
            "logic",
            "ruleset_digest",
            "fail_on",
            "limits",
            "status",
            "test_run",
            "more_results",
            "audit"
        ]
    );
    // The run gathered its statistics and carries its digest.
    let run = get(content, "test_run").unwrap();
    assert!(get(run, "statistics").is_some());
    assert_eq!(get(run, "ruleset_digest"), get(content, "ruleset_digest"));
    // The audit fails at warning: the example rules have a gap.
    let report = run_in(
        &examples,
        &[
            "report",
            "discounts.json",
            "cases/discounts.json",
            "--audit",
            "--fail-on",
            "warning",
        ],
    );
    assert_eq!(report.code, 1);
    assert!(report.stdout.contains("audit: failed, 0 errors, 1 warning"));
}

#[test]
fn a_report_is_written_as_html() {
    let output = scratch("examples.html");
    let report = run_in(
        &examples(),
        &[
            "report",
            "discounts.json",
            "cases/discounts.json",
            "--audit",
            "--format",
            "html",
            "--title",
            "<nightly>",
            "--output",
            output.to_str().unwrap(),
        ],
    );
    assert_eq!(report.code, 0, "{}", report.stderr);
    assert_eq!(report.stdout, "");
    let html = std::fs::read_to_string(&output).unwrap();
    assert!(html.starts_with("<!DOCTYPE html>\n"));
    assert!(html.ends_with("</html>\n"));
    assert!(html.contains("<h1>&lt;nightly&gt;</h1>"));
    for forbidden in ["<script", "src=", "href=\"http", "url("] {
        assert!(!html.contains(forbidden), "{forbidden}");
    }
    assert!(html.contains("class=\"node coverage_full\""));
    // Diagrams beyond the bound are left out, with a note.
    let report = run_in(
        &examples(),
        &[
            "report",
            "discounts.json",
            "cases/discounts.json",
            "--format",
            "html",
            "--max-diagram-size",
            "1",
        ],
    );
    assert_eq!(report.code, 0, "{}", report.stderr);
    assert!(
        report
            .stdout
            .contains("The diagrams from here on are left out")
    );
}

#[test]
fn a_report_compares_with_another_version() {
    let report = run(&[
        "report",
        "unique.rules",
        "cases/ages.json",
        "--compare",
        "clean.rules",
        "--audit",
        "--max-details",
        "1",
        "--max-listed",
        "1",
    ]);
    assert_eq!(report.code, 1);
    insta::assert_snapshot!("report_compare", report.stdout);
    let report = run(&[
        "report",
        "unique.rules",
        "cases/ages.json",
        "--compare",
        "clean.rules",
        "--format",
        "json",
        "--max-details",
        "0",
        "--max-listed",
        "1",
    ]);
    let document = json(&report.stdout);
    let content = get(&document, "report").unwrap();
    let more = get(content, "more_items").unwrap();
    assert_eq!(
        parse(r#"{"listed":[{"path":"cases/ages.json","id":"child","change":"other_selection_other_output","expected":false,"differences":["selected","output"]}],"omitted":2}"#, &Limits::default()).unwrap(),
        more.clone()
    );
    // --fail-on never: exit 0 whatever the report holds.
    let report = run(&[
        "report",
        "unique.rules",
        "cases/ages.json",
        "--compare",
        "clean.rules",
        "--exit-zero",
    ]);
    assert_eq!(report.code, 0);
    assert!(report.stdout.contains("test run: failed"));
    // The same version: nothing changes, but the cases still fail.
    let report = run(&[
        "report",
        "unique.rules",
        "cases/ages.json",
        "--compare",
        "unique.rules",
    ]);
    assert_eq!(report.code, 1);
    assert!(report.stdout.contains("test comparison: passed"));
    assert!(report.stdout.contains("test run: failed"));
}

#[test]
fn a_bundle_reports_on_its_own_cases() {
    let report = run(&["report", "bundle/discounts.json", "--audit"]);
    assert_eq!(report.code, 0, "{}{}", report.stdout, report.stderr);
    assert!(report.stdout.starts_with("Report of bundle "));
    // Two bundles without cases: each runs its own.
    let report = run(&[
        "report",
        "bundle/discounts.json",
        "--compare",
        "bundle/discounts.json",
        "--format",
        "json",
    ]);
    assert_eq!(report.code, 0, "{}", report.stderr);
    let document = json(&report.stdout);
    let comparison = get(get(&document, "report").unwrap(), "test_comparison").unwrap();
    assert!(get(comparison, "bundles").is_some());
}

#[test]
fn a_run_without_cases_fails_with_a_note() {
    let report = run(&["report", "clean.rules", "cases/empty.json"]);
    assert_eq!(report.code, 1);
    assert!(report.stdout.contains("test run: failed, 0 results"));
    assert!(
        report.stderr.starts_with("note[no_cases]: "),
        "{}",
        report.stderr
    );
    // The audit alone needs no cases.
    let report = run(&["report", "clean.rules", "--audit"]);
    assert_eq!(report.code, 0, "{}", report.stdout);
    assert!(!report.stdout.contains("test run:"));
}

#[test]
fn report_usage_errors() {
    for args in [
        &["report", "clean.rules"][..],
        &[
            "report",
            "clean.rules",
            "--compare",
            "unique.rules",
            "--audit",
        ][..],
        &[
            "report",
            "bundle/discounts.json",
            "--compare",
            "clean.rules",
        ][..],
        &["report", "clean.rules", "cases/notes.txt"][..],
        &["report", "-", "-"][..],
        &[
            "report",
            "clean.rules",
            "cases/ages.json",
            "--format",
            "svg",
        ][..],
    ] {
        let report = run(args);
        assert_eq!(report.code, 2, "{args:?}: {}", report.stderr);
        assert!(
            report.stderr.starts_with("error[usage_error]: "),
            "{args:?}"
        );
    }
    let report = run(&["report", "clean.rules", "--format", "json"]);
    assert_eq!(report.code, 2);
    let error = json(&report.stderr);
    assert_eq!(
        get(get(&error, "error").unwrap(), "code"),
        Some(&Json::String("usage_error".into()))
    );
    // A file that cannot be opened, and rules that do not read: 3.
    let report = run(&["report", "missing.rules", "cases/ages.json"]);
    assert_eq!(report.code, 3);
    let report = run(&[
        "report",
        "unique.rules",
        "cases/ages.json",
        "--compare",
        "broken.rules",
    ]);
    assert_eq!(report.code, 3);
    let report = run(&["report", "condition.rules", "--audit"]);
    assert_eq!(report.code, 3);
}

/// The `report` vectors (`conformance/vectors/report`) are checked by the
/// core's runner: the command makes its parts with its own options (it
/// always gathers statistics and explains up to `--max-details`), so it
/// counts them and runs its own tests instead.
#[test]
fn report_vectors_are_the_cores() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../conformance/vectors/report");
    let mut count = 0;
    for entry in std::fs::read_dir(dir).unwrap() {
        let text = std::fs::read_to_string(entry.unwrap().path()).unwrap();
        let file = parse(&text, &Limits::default().with_max_size(64 << 20)).unwrap();
        let Some(Json::Array(vectors)) = get(&file, "vectors") else {
            panic!("no vectors")
        };
        for vector in vectors {
            let kind = get(get(vector, "given").unwrap(), "kind");
            assert_eq!(kind, Some(&Json::String("report".into())));
            count += 1;
        }
    }
    assert_eq!(count, 22, "report vectors");
}

#[test]
fn report_help() {
    let help = run(&["report", "--help"]);
    assert_eq!(help.code, 0);
    insta::assert_snapshot!("help_report", help.stdout);
}

/// `--fail-on never` shows the audit for information, never as passed,
/// whatever it found; `--exit-zero` only changes the exit code.
#[test]
fn an_audit_without_a_threshold_is_informational() {
    let report = run(&["report", "unique.rules", "--audit", "--fail-on", "never"]);
    assert_eq!(report.code, 0, "{}", report.stderr);
    assert!(
        report
            .stdout
            .contains("audit: informational, 1 error, 1 warning, 0 info"),
        "{}",
        report.stdout
    );
    let report = run(&[
        "report",
        "unique.rules",
        "--audit",
        "--exit-zero",
        "--format",
        "json",
    ]);
    assert_eq!(report.code, 0);
    let document = json(&report.stdout);
    let content = get(&document, "report").unwrap();
    assert_eq!(get(content, "fail_on"), Some(&Json::String("error".into())));
    let status = get(content, "status").unwrap();
    assert_eq!(get(status, "audit"), Some(&Json::String("failed".into())));
    assert_eq!(get(status, "passes"), Some(&Json::Bool(false)));
    // The audit's own limits.
    let report = run(&[
        "report",
        "unique.rules",
        "--audit",
        "--audit-max-steps",
        "3",
        "--audit-max-terms",
        "7",
        "--format",
        "json",
    ]);
    let document = json(&report.stdout);
    let limits = get(
        get(get(&document, "report").unwrap(), "audit").unwrap(),
        "limits",
    )
    .unwrap();
    assert_eq!(
        limits,
        &parse(r#"{"max_terms":7,"max_steps":3}"#, &Limits::default()).unwrap()
    );
}

/// One pointer base per report: a bundle run on other case files is audited
/// as its rules alone, as its statistics point; on its own, as the bundle.
#[test]
fn a_report_has_one_pointer_base() {
    let pointers = |args: &[&str]| -> Vec<String> {
        let report = run(args);
        assert_eq!(report.code, 0, "{}", report.stderr);
        let document = json(&report.stdout);
        let mut found = Vec::new();
        let mut pending = vec![&document];
        while let Some(value) = pending.pop() {
            match value {
                Json::Object(members) => {
                    for (key, value) in members {
                        match value {
                            Json::String(text) if key == "pointer" => found.push(text.clone()),
                            other => pending.push(other),
                        }
                    }
                }
                Json::Array(items) => pending.extend(items),
                _ => {}
            }
        }
        found
    };
    let own = pointers(&[
        "report",
        "bundle/discounts.json",
        "--audit",
        "--format",
        "json",
    ]);
    assert!(
        !own.is_empty() && own.iter().all(|p| p.starts_with("/bundle/")),
        "{own:?}"
    );
    let other = pointers(&[
        "report",
        "bundle/discounts.json",
        "bundle/cases/discounts.json",
        "--audit",
        "--format",
        "json",
    ]);
    assert!(
        !other.is_empty() && other.iter().all(|p| !p.starts_with("/bundle")),
        "{other:?}"
    );
}

/// Write in a scratch folder, as `name`, the bundle `acme/ages` of `rules` at
/// `revision`, listing `cases` (path, case file of the test data); its path.
fn write_bundle(name: &str, rules: &str, revision: &str, cases: &[(&str, &str)]) -> String {
    use cleanrules::bundle::{Bundle, BundleId, CaseFileRef, Revision};
    use cleanrules::format::{DocumentFormat, write_document_as};
    let folder = scratch("bundles");
    std::fs::create_dir_all(&folder).unwrap();
    let ruleset = cleanrules::text::parse(rules, &Limits::default())
        .unwrap()
        .into_ruleset()
        .unwrap();
    let bundle = Bundle::new(
        ruleset,
        BundleId::new("acme/ages").unwrap(),
        Revision::new(revision).unwrap(),
    )
    .with_cases(cases.iter().map(|(path, source)| {
        let bytes = std::fs::read(data().join("cases").join(source)).unwrap();
        CaseFileRef::new(path, &bytes).unwrap()
    }))
    .unwrap();
    let path = folder.join(name);
    let text = write_document_as(&bundle.into_document(), DocumentFormat::Json).unwrap();
    std::fs::write(&path, text).unwrap();
    path.to_string_lossy().into_owned()
}

/// Two bundles in conflict (the same id and revision, other rules) are
/// refused as `diff` refuses them, with case files or not, before any case
/// file is opened: the old bundle lists a file that is not there.
#[test]
fn bundles_in_conflict_are_refused() {
    let rules = "RULE adult IF age >= 18 THEN band = 'adult'";
    let other = "HIT POLICY first\nRULE adult IF age >= 21 THEN band = 'adult'";
    let new = write_bundle("new.json", rules, "1", &[]);
    let old = write_bundle(
        "old.json",
        other,
        "1",
        &[("cases/missing.json", "ages.json")],
    );
    for cases in [&[][..], &["cases/passing.yaml"][..]] {
        let mut args = vec!["report", new.as_str(), "--compare", old.as_str()];
        args.extend(cases);
        let report = run(&args);
        assert_eq!((report.code, report.stdout.as_str()), (3, ""), "{args:?}");
        assert!(
            report.stderr.starts_with("error[decision_mismatch]: "),
            "{}",
            report.stderr
        );
        assert!(
            report.stderr.contains(&format!("--> {new}\n")),
            "{}",
            report.stderr
        );
    }
}

/// A comparison that compared no case fails, with the note `diff` gives.
#[test]
fn a_comparison_of_nothing_fails_with_a_note() {
    let report = run(&[
        "report",
        "unique.rules",
        "cases/empty.json",
        "--compare",
        "clean.rules",
    ]);
    assert_eq!(report.code, 1);
    assert!(
        report.stdout.contains("test comparison: failed"),
        "{}",
        report.stdout
    );
    assert!(
        report.stderr.contains("note[nothing_compared]: "),
        "{}",
        report.stderr
    );
}
