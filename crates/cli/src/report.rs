//! `report` (`spec/cli.md`, *`report`*): runs the cases as `test` does, with
//! their statistics, compares with another version as a comparison does
//! when `--compare` names one, audits when `--audit` is given, and writes
//! the core's report of the rules in text, JSON or HTML. Every part and
//! the report itself are the core's (`CLAUDE.md`, invariant 2): the command
//! reads files and passes what it read.

use std::path::{Path, PathBuf};

use clap::{Args, ValueEnum};
use cleanrules::audit::{AuditLimits, audit, audit_document, audit_table};
use cleanrules::bundle::BundleRules;
use cleanrules::cases::{CaseFile, Comparator, TestRunLimits};
use cleanrules::format::{Document, DocumentFormat, write_report_as};
use cleanrules::json::Limits;
use cleanrules::report::{Report, ReportLimits};

use crate::args::{EXIT_CODES, FailOn, RunLimitArgs, Source, Syntax};
use crate::commands::{
    Rules, bundle_case_files, check_files, core_of, given_case_files, note, read_rules, rules_of,
    shown, usage_of, with_line_break, write_stdout,
};
use crate::failure::{Exit, Failure};
use crate::read::{io_failure, read};

/// What a report is written as.
#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub(crate) enum ReportOutput {
    /// Text for terminals and CI logs
    Text,
    /// The report document, on one line
    Json,
    /// One self-contained HTML file, with diagrams
    Html,
}

impl ReportOutput {
    pub(crate) fn is_json(self) -> bool {
        self == ReportOutput::Json
    }
}

#[derive(Debug, Args)]
#[command(after_help = EXIT_CODES)]
pub(crate) struct ReportArgs {
    /// The rules reported on: a rule set, decision table, bundle or rule, or
    /// - for standard input
    #[arg(value_name = "RULES")]
    pub(crate) rules: PathBuf,
    /// Case files (.json, .yaml, .yml), or - for standard input; without
    /// them, a bundle runs the case files it lists
    #[arg(value_name = "CASES")]
    pub(crate) cases: Vec<PathBuf>,
    /// The syntax of the rules, and of --compare's; by default, from their
    /// file's suffix (.json, .yaml, .yml, .rules, .csv), and json for
    /// standard input
    #[arg(long, value_enum, value_name = "SYNTAX")]
    pub(crate) syntax: Option<Syntax>,
    /// What to write
    #[arg(long, value_enum, default_value_t = ReportOutput::Text)]
    pub(crate) format: ReportOutput,
    /// Write the report to this file instead of standard output
    #[arg(long, value_name = "PATH")]
    pub(crate) output: Option<PathBuf>,
    /// Compare with this version of the rules, run on the same cases (two
    /// bundles without cases: each on its own)
    #[arg(long, value_name = "OLD")]
    pub(crate) compare: Option<PathBuf>,
    /// Audit the rules
    #[arg(long)]
    pub(crate) audit: bool,
    /// The audit fails, and the report with it, with a diagnostic of this
    /// severity or a more serious one; with never, the audit is shown for
    /// information only
    #[arg(long, value_enum, value_name = "SEVERITY", default_value_t = FailOn::Error)]
    pub(crate) fail_on: FailOn,
    /// Exit with 0 whenever the report is written, whatever it holds (the
    /// report itself is unchanged)
    #[arg(long)]
    pub(crate) exit_zero: bool,
    #[arg(
        long,
        value_name = "N",
        help = "The most boxes of one node's description (audit limit max_terms) [default: 256]"
    )]
    pub(crate) audit_max_terms: Option<usize>,
    #[arg(
        long,
        value_name = "N",
        help = "The most steps of the whole audit (audit limit max_steps) [default: 1000000]"
    )]
    pub(crate) audit_max_steps: Option<usize>,
    #[command(flatten)]
    pub(crate) run_limits: RunLimitArgs,
    #[arg(
        long,
        value_name = "N",
        help = "Detail, and explain, at most this many problems of each part (report limit \
                max_details) [default: 5]"
    )]
    pub(crate) max_details: Option<usize>,
    #[arg(
        long,
        value_name = "N",
        help = "List at most this many more problems of each part, one line each (report limit \
                max_listed) [default: 100]"
    )]
    pub(crate) max_listed: Option<usize>,
    /// The most elements of all the diagrams of the HTML [default: 20000]
    #[arg(long, value_name = "N")]
    pub(crate) max_diagram_size: Option<usize>,
    /// A title for the report, such as the name of a change or a date
    #[arg(long, value_name = "TEXT")]
    pub(crate) title: Option<String>,
}

/// What `report` read: the rules, the old version, the case files and the
/// audit, which is made as the document is read.
struct Inputs {
    rules: Rules,
    /// The rules' file as given.
    file: String,
    old: Option<(Rules, PathBuf)>,
    /// Whether the case files are a bundle's own.
    own_cases: bool,
    files: Vec<CaseFile>,
    audited: Option<cleanrules::audit::Audit>,
}

/// Read what `report` needs, as `test` and `diff` read it, with their usage
/// errors.
fn inputs(args: &ReportArgs, limits: &Limits) -> Result<Inputs, Failure> {
    let usage = usage_of("report");
    // Usage first, before any file is read.
    let formats = check_files(
        std::iter::once(&args.rules).chain(&args.compare),
        &args.cases,
        &usage,
    )?;
    let (document, loaded) = read(
        &Source {
            file: args.rules.clone(),
            syntax: args.syntax,
        },
        limits,
    )?;
    let mut audit_limits = AuditLimits::default();
    if let Some(n) = args.audit_max_terms {
        audit_limits = audit_limits.with_max_terms(n);
    }
    if let Some(n) = args.audit_max_steps {
        audit_limits = audit_limits.with_max_steps(n);
    }
    // One pointer base per report (`spec/presentation.md`, *Report parts*):
    // a bundle run on its own cases is audited as the bundle (pointers under
    // /bundle, as its statistics), one run on other cases as its rules
    // alone (as its statistics); a rule as a rule document (under /rule).
    let audited = if args.audit {
        let audited = match &document {
            Document::Bundle(bundle) if !args.cases.is_empty() => match bundle.rules() {
                BundleRules::DecisionTable(table) => audit_table(table, &audit_limits),
                _ => audit(bundle.ruleset(), &audit_limits),
            },
            _ => audit_document(&document, &audit_limits),
        };
        Some(audited.map_err(core_of(&loaded.file))?)
    } else {
        None
    };
    let rules = rules_of(document, &loaded.file)?;
    let old = match &args.compare {
        Some(path) => Some((read_rules(path, args.syntax, limits)?.0, path.clone())),
        None => None,
    };
    // Two bundles in conflict are refused, whatever case files they run,
    // before any case file is opened, as `diff` refuses them.
    if let (Some((Rules::Bundle(a), _)), Rules::Bundle(b)) = (&old, &rules) {
        a.check_revision(b).map_err(core_of(&loaded.file))?;
    }
    let own_cases = args.cases.is_empty();
    let is_bundle = matches!(rules, Rules::Bundle(_));
    if own_cases && !is_bundle && (old.is_some() || !args.audit) {
        return Err(usage(format!(
            "no case files given to run against {}: give them after the rules, give a bundle \
             that lists its own, or give --audit alone",
            shown(&loaded.file)
        )));
    }
    if let (true, Some((old_rules, old_path))) = (own_cases, &old)
        && !matches!(old_rules, Rules::Bundle(_))
    {
        return Err(usage(format!(
            "without case files, --compare needs two bundles, each with its own case files: \
             {} is not a bundle",
            shown(&old_path.to_string_lossy())
        )));
    }
    let files: Vec<CaseFile> = match (&rules, own_cases) {
        (Rules::Bundle(bundle), true) => bundle_case_files(bundle, &args.rules)?,
        (_, true) => Vec::new(),
        (_, false) => given_case_files(&args.cases, formats, limits)?,
    };
    Ok(Inputs {
        rules,
        file: loaded.file,
        old,
        own_cases,
        files,
        audited,
    })
}

/// The comparison of the old version (side `a`) with the rules (side `b`):
/// on the case files given, or two bundles each on its own.
fn comparison(
    inputs: &Inputs,
    run_limits: TestRunLimits,
    limits: &Limits,
) -> Result<Option<cleanrules::cases::TestComparison>, Failure> {
    let Some((old_rules, old_path)) = &inputs.old else {
        return Ok(None);
    };
    let own = inputs.own_cases;
    let about = core_of(&inputs.file);
    let comparator = Comparator::new(
        old_rules
            .runner(own, limits)
            .map_err(&about)?
            .with_limits(run_limits),
        inputs
            .rules
            .runner(own, limits)
            .map_err(&about)?
            .with_limits(run_limits),
    )
    .map_err(&about)?;
    let (comparator, old_files) = match (old_rules, &inputs.rules, own) {
        (Rules::Bundle(a), Rules::Bundle(b), true) => (
            comparator.with_bundles(a, b).map_err(&about)?,
            bundle_case_files(a, old_path)?,
        ),
        _ => (comparator, Vec::new()),
    };
    let old_files: &[CaseFile] = if own { &old_files } else { &inputs.files };
    Ok(Some(
        comparator
            .with_max_explained(run_limits.max_explained)
            .compare(old_files, &inputs.files),
    ))
}

/// `report` (`spec/cli.md`, *`report`*): exit 0 when no part of the report
/// failed (or with `--exit-zero`), 1 when one failed.
pub(crate) fn report(args: &ReportArgs) -> Result<Exit, Failure> {
    let limits = Limits::default();
    let inputs = inputs(args, &limits)?;
    let details = args
        .max_details
        .unwrap_or(cleanrules::report::DEFAULT_MAX_DETAILS);
    let run_limits = args.run_limits.limits(Some(details));
    let about = core_of(&inputs.file);
    // No test run for the audit alone: rules without case files.
    let tested = !inputs.own_cases || matches!(inputs.rules, Rules::Bundle(_));
    let run = if tested {
        Some(
            inputs
                .rules
                .runner(inputs.own_cases, &limits)
                .map_err(&about)?
                .with_limits(run_limits)
                .with_statistics(true)
                .run(&inputs.files)
                .with_ruleset_digest(true),
        )
    } else {
        None
    };
    let comparison = comparison(&inputs, run_limits, &limits)?;
    let mut report_limits = ReportLimits::default().with_max_details(details);
    if let Some(n) = args.max_listed {
        report_limits = report_limits.with_max_listed(n);
    }
    let mut report = match &inputs.rules {
        Rules::RuleSet(ruleset) => Report::new(ruleset),
        Rules::Table(table) => Report::for_table(table),
        Rules::Bundle(bundle) => Report::for_bundle(bundle),
    }
    .with_limits(report_limits)
    .with_fail_on(args.fail_on.severity());
    if let Some(title) = &args.title {
        report = report.with_title(title.clone());
    }
    let report = with_parts(
        report,
        run.as_ref(),
        comparison.as_ref(),
        inputs.audited.as_ref(),
    )
    .map_err(&about)?;
    let text = match args.format {
        ReportOutput::Html => {
            let mut drawing = limits;
            if let Some(n) = args.max_diagram_size {
                drawing.max_diagram_size = n;
            }
            report.to_html(&drawing)
        }
        ReportOutput::Json => write_report_as(&report, DocumentFormat::Json).map_err(&about)?,
        ReportOutput::Text => write_report_as(&report, DocumentFormat::Text).map_err(&about)?,
    };
    match &args.output {
        Some(path) => write_file(path, &text)?,
        None => write_stdout(&text)?,
    }
    if run
        .as_ref()
        .is_some_and(|run| run.summary.total() == 0 && !run.summary.is_partial())
    {
        note(
            "no_cases",
            "no cases ran, so nothing was tested: the tests of the report fail",
            args.format.is_json(),
        );
    }
    if let Some(comparison) = &comparison
        && comparison.summary.compared() == 0
        && !comparison.summary.partial
    {
        note(
            "nothing_compared",
            "no case ran on both versions, so no decision was compared: the comparison of the \
             report fails",
            args.format.is_json(),
        );
    }
    Ok(if args.exit_zero || report.passes() {
        Exit::Clean
    } else {
        Exit::Findings
    })
}

/// The report holding the parts made, each checked by the core to be of its
/// rules.
fn with_parts<'a>(
    mut report: Report<'a>,
    run: Option<&'a cleanrules::cases::TestRun>,
    comparison: Option<&'a cleanrules::cases::TestComparison>,
    audited: Option<&'a cleanrules::audit::Audit>,
) -> cleanrules::Result<Report<'a>> {
    if let Some(run) = run {
        report = report.with_test_run(run)?;
    }
    if let Some(comparison) = comparison {
        report = report.with_test_comparison(comparison)?;
    }
    if let Some(audited) = audited {
        report = report.with_audit(audited)?;
    }
    Ok(report)
}

/// Write `text` to the file at `path`, created or replaced, ending with a
/// line break.
fn write_file(path: &Path, text: &str) -> Result<(), Failure> {
    let file = path.to_string_lossy().into_owned();
    std::fs::write(path, with_line_break(text).as_bytes())
        .map_err(|error| io_failure(&file, &format!("cannot write {file}"), &error))
}
