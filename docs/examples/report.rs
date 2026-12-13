//! A report of one version of rules (`spec/presentation.md`): the
//! discount rules with vip at 20%, tested on the example cases with their
//! statistics, compared with the current version, and audited. The report
//! details the first problems of each part and lists the rest, and is
//! written as text, as JSON and as one self-contained HTML file, whose
//! diagrams are coloured by what the cases reached.
//!
//! Run it with `cargo run -p cleanrules --example report`, or with
//! `-- --html` to print the HTML (`> report.html`, and open it in a browser).

#![allow(clippy::print_stdout)]

use cleanrules::audit::{AuditLimits, audit};
use cleanrules::cases::{CaseFile, Comparator, Runner, TestRunLimits};
use cleanrules::format::{DocumentFormat, read_document, write_report_as};
use cleanrules::json::Limits;
use cleanrules::report::{Report, ReportLimits};

const RULES: &str = include_str!("discounts.json");
const CASES: &str = include_str!("cases/discounts.json");

fn main() -> cleanrules::Result<()> {
    let limits = Limits::default();
    let old = read_document(RULES, &limits)?.into_ruleset()?;
    let new = read_document(&RULES.replace("\"0.15\"", "\"0.20\""), &limits)?.into_ruleset()?;
    // The core never opens files: the caller gives each case file's bytes.
    let files = [CaseFile::read(
        "cases/discounts.json",
        CASES.as_bytes(),
        &limits,
    )];

    // The parts, each made from the new version: a run with its statistics,
    // the comparison with the old version (the new one is side b) and the
    // audit. Every detailed problem is explained: max_explained is at least
    // max_details.
    let details = ReportLimits::default().with_max_details(3);
    let run = Runner::new(&new)
        .with_limits(TestRunLimits::default().with_max_explained(details.max_details))
        .with_statistics(true)
        .run(&files);
    let comparison = Comparator::new(Runner::new(&old), Runner::new(&new))?
        .with_max_explained(details.max_details)
        .compare(&files, &files);
    let audited = audit(&new, &AuditLimits::default())?;

    let report = Report::new(&new)
        .with_title("vip at 20%")
        .with_limits(details)
        .with_test_run(&run)?
        .with_test_comparison(&comparison)?
        .with_audit(&audited)?;
    // The change of vip-gets-15 is unexpected: the cases still say 15%.
    assert!(!report.passes());

    if std::env::args().any(|arg| arg == "--html") {
        print!("{}", report.to_html(&limits));
        return Ok(());
    }
    println!("{report}");
    println!("{}", write_report_as(&report, DocumentFormat::Json)?);
    Ok(())
}
