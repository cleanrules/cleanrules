//! The commands (`spec/cli.md`): each reads its document, calls the core and
//! writes what the core gives.

use std::io::{self, Write};
use std::path::{Path, PathBuf};

use cleanrules::agents::{Catalog, agent_error};
use cleanrules::audit::{AuditLimits, audit_document};
use cleanrules::bundle::{Bundle, EngineLimits};
use cleanrules::cases::{CaseFile, CaseFileBytes, Comparator, Runner, TestComparison};
use cleanrules::explain::summary;
use cleanrules::format::{
    Document, DocumentFormat, size_limit, write_audit_as, write_test_comparison_as,
    write_test_run_as,
};
use cleanrules::json::{Json, Limits, to_string, utf8_text};
use cleanrules::visual::{DiagramFormat, draw_document};

use crate::args::{
    AuditArgs, DiffArgs, DiffFailOn, DrawArgs, ReportFormat, Source, Syntax, TestArgs, ValidateArgs,
};
use crate::failure::{Exit, Failure};
use crate::read::{bounded, io_failure, is_stdin, load, read, syntax_of};

/// `validate` (`spec/cli.md`, *`validate`*): exit 1 for a document that
/// does not read, whose error is the result.
pub(crate) fn validate(args: &ValidateArgs) -> Result<Exit, Failure> {
    let limits = Limits::default();
    let loaded = load(&args.source, &limits)?;
    if args.format.is_json() {
        // The agents' tool, given the text once, so the result is theirs.
        let result = match loaded
            .too_large(&limits)
            .map_or_else(|| utf8_text(&loaded.bytes), Err)
        {
            Ok(text) => {
                let call = Json::Object(vec![
                    ("document".to_owned(), Json::String(text.to_owned())),
                    (
                        "format".to_owned(),
                        Json::String(loaded.format.as_str().to_owned()),
                    ),
                ]);
                Catalog::new().call("validate", &call).content
            }
            // Text beyond the size limit, which was not loaded whole, or
            // that is not UTF-8, which a tool call cannot carry: the error
            // the reader gives for it, as the tool writes errors.
            Err(error) => Json::Object(vec![
                ("valid".to_owned(), Json::Bool(false)),
                ("error".to_owned(), agent_error(&error)),
            ]),
        };
        write_stdout(&to_string(&result))?;
        let valid = matches!(&result, Json::Object(members)
            if members.iter().any(|(k, v)| k == "valid" && *v == Json::Bool(true)));
        return Ok(if valid { Exit::Clean } else { Exit::Findings });
    }
    let file = shown(&loaded.file);
    let document = match loaded.document(&limits) {
        Ok(document) => document,
        Err(failure) => {
            write_stdout(&format!("{file}: invalid\n{}", failure.render(false)))?;
            return Ok(Exit::Findings);
        }
    };
    let mut text = format!("{file}: valid {}", document.content_key());
    if !matches!(document, Document::Condition(_) | Document::Cases(_)) {
        let ruleset = document.into_ruleset().map_err(|error| Failure::Core {
            file: Some(loaded.file.clone()),
            error,
        })?;
        text.push('\n');
        text.push_str(&summary(&ruleset).to_string());
    }
    write_stdout(&text)?;
    Ok(Exit::Clean)
}

/// `audit` (`spec/cli.md`, *`audit`*).
pub(crate) fn audit(args: &AuditArgs) -> Result<Exit, Failure> {
    let (document, loaded) = read(&args.source, &Limits::default())?;
    let mut limits = AuditLimits::default();
    if let Some(n) = args.max_terms {
        limits = limits.with_max_terms(n);
    }
    if let Some(n) = args.max_steps {
        limits = limits.with_max_steps(n);
    }
    let core = |error| Failure::Core {
        file: Some(loaded.file.clone()),
        error,
    };
    let report = audit_document(&document, &limits)
        .map_err(core)?
        .with_ruleset_digest(args.ruleset_digest);
    write_stdout(&write_audit_as(&report, report_format(args.format)).map_err(core)?)?;
    // At or above the threshold, as the core orders severities.
    let fails = args
        .fail_on
        .severity()
        .is_some_and(|threshold| report.at_least(threshold));
    Ok(if fails { Exit::Findings } else { Exit::Clean })
}

/// `test` (`spec/cli.md`, *`test`*): the core runs the cases and writes the
/// test run; exit 0 when every case ran and passed, 1 when one failed or
/// erred, when the run is partial or when it has no cases.
pub(crate) fn test(args: &TestArgs) -> Result<Exit, Failure> {
    let usage = usage_of("test");
    // Usage first, before any file is read.
    let formats = check_files(std::iter::once(&args.rules), &args.cases, &usage)?;
    let limits = Limits::default();
    let (rules, file) = read_rules(&args.rules, args.syntax, &limits)?;
    let core = core_of(&file);
    let own_cases = args.cases.is_empty();
    let files = match (&rules, own_cases) {
        (Rules::Bundle(bundle), true) => bundle_case_files(bundle, &args.rules)?,
        (_, true) => {
            return Err(usage(format!(
                "no case files given to run against {}: give them after the rules, or give a \
                 bundle that lists its own",
                shown(&file)
            )));
        }
        (_, false) => given_case_files(&args.cases, formats, &limits)?,
    };
    let runner = rules
        .runner(own_cases, &limits)
        .map_err(&core)?
        .with_limits(args.run_limits.limits(args.max_explained));
    let run = runner.run(&files).with_ruleset_digest(args.ruleset_digest);
    write_stdout(&write_test_run_as(&run, report_format(args.format)).map_err(core)?)?;
    if run.summary.total() == 0 && !run.summary.is_partial() {
        note(
            "no_cases",
            "no cases ran, so nothing was tested: the run exits with 1",
            args.format.is_json(),
        );
    }
    // A run passes when every case ran and passed, and there was one.
    Ok(if run.passes() {
        Exit::Clean
    } else {
        Exit::Findings
    })
}

/// `diff` (`spec/cli.md`, *`diff`*): the core runs both versions on the
/// cases and compares them; exit 0 when the comparison is complete, compared
/// something and found no change it fails on, 1 otherwise.
pub(crate) fn diff(args: &DiffArgs) -> Result<Exit, Failure> {
    let usage = usage_of("diff");
    // Usage first, before any file is read.
    let formats = check_files([&args.old, &args.new], &args.cases, &usage)?;
    let limits = Limits::default();
    let (old, old_file) = read_rules(&args.old, args.syntax, &limits)?;
    let (new, new_file) = read_rules(&args.new, args.syntax, &limits)?;
    // The comparison of the new version with the old one, so its errors
    // name the new file.
    let about_new = core_of(&new_file);
    // Two bundles in conflict are refused, whatever case files they run,
    // before any case file is opened.
    if let (Rules::Bundle(a), Rules::Bundle(b)) = (&old, &new) {
        a.check_revision(b).map_err(&about_new)?;
    }
    let run_limits = args.run_limits.limits(None);
    let comparison = if args.cases.is_empty() {
        // Two bundles, each on the case files it lists.
        let (Rules::Bundle(a), Rules::Bundle(b)) = (&old, &new) else {
            let not_bundles: Vec<&str> = [(&old, &old_file), (&new, &new_file)]
                .into_iter()
                .filter(|(rules, _)| !matches!(rules, Rules::Bundle(_)))
                .map(|(_, file)| shown(file))
                .collect();
            let which = match not_bundles.as_slice() {
                [one] => format!("{one} is not a bundle with case files of its own"),
                _ => format!(
                    "{} are not bundles with case files of their own",
                    not_bundles.join(" and ")
                ),
            };
            return Err(usage(format!(
                "no case files given to compare the two versions on, and {which}: give case \
                 files after the two versions, which both run, or give two bundles"
            )));
        };
        let comparator = Comparator::new(
            Runner::for_bundle(a).with_limits(run_limits),
            Runner::for_bundle(b).with_limits(run_limits),
        )
        .and_then(|comparator| comparator.with_bundles(a, b))
        .map_err(&about_new)?;
        let files_a = bundle_case_files(a, &args.old)?;
        let files_b = bundle_case_files(b, &args.new)?;
        compare(comparator, args.max_explained, &files_a, &files_b)
    } else {
        // Both versions on the same case files, read once with the default
        // limits, which both sides record.
        let a = old.runner(false, &limits).map_err(core_of(&old_file))?;
        let b = new.runner(false, &limits).map_err(core_of(&new_file))?;
        let comparator = Comparator::new(a.with_limits(run_limits), b.with_limits(run_limits))
            .map_err(&about_new)?;
        let files = given_case_files(&args.cases, formats, &limits)?;
        compare(comparator, args.max_explained, &files, &files)
    };
    let written = write_test_comparison_as(&comparison, report_format(args.format))
        .map_err(|error| Failure::Core { file: None, error })?;
    write_stdout(&written)?;
    let summary = &comparison.summary;
    let compared = summary.compared() > 0;
    if !compared && !summary.partial {
        note(
            "nothing_compared",
            "no case ran on both versions, so no decision was compared: the comparison exits \
             with 1",
            args.format.is_json(),
        );
    }
    // Beyond what a comparison fails on (`TestComparison::passes`), any
    // change or added or removed case with `--fail-on changed`.
    let changed = matches!(args.fail_on, DiffFailOn::Changed) && summary.differs() > 0;
    Ok(if comparison.passes() && !changed {
        Exit::Clean
    } else {
        Exit::Findings
    })
}

fn compare(
    comparator: Comparator<'_>,
    max_explained: Option<usize>,
    files_a: &[CaseFile],
    files_b: &[CaseFile],
) -> TestComparison {
    let comparator = match max_explained {
        Some(n) => comparator.with_max_explained(n),
        None => comparator,
    };
    comparator.compare(files_a, files_b)
}

/// The text or the JSON of a report.
fn report_format(format: ReportFormat) -> DocumentFormat {
    if format.is_json() {
        DocumentFormat::Json
    } else {
        DocumentFormat::Text
    }
}

/// The `usage_error` of `command`, with its help as the hint.
pub(crate) fn usage_of(command: &'static str) -> impl Fn(String) -> Failure {
    move |message| Failure::Usage {
        message,
        hint: format!("see cleanrules {command} --help"),
    }
}

/// The core's error about `file`.
pub(crate) fn core_of(file: &str) -> impl Fn(cleanrules::Error) -> Failure + '_ {
    move |error| Failure::Core {
        file: Some(file.to_owned()),
        error,
    }
}

/// The usage errors of the files of `test` and `diff`, found before any
/// file is read: standard input given more than once among the `rules` and
/// the `cases`, or a case file whose suffix gives no case file syntax.
/// Otherwise the syntax of each case file.
pub(crate) fn check_files<'p>(
    rules: impl IntoIterator<Item = &'p PathBuf>,
    cases: &'p [PathBuf],
    usage: &impl Fn(String) -> Failure,
) -> Result<Vec<DocumentFormat>, Failure> {
    let stdin = rules
        .into_iter()
        .chain(cases)
        .filter(|path| is_stdin(path))
        .count();
    if stdin > 1 {
        return Err(usage(
            "standard input (-) is given more than once: it holds one document".to_owned(),
        ));
    }
    cases
        .iter()
        .map(|path| case_syntax(path).ok_or_else(|| usage(case_suffix(path))))
        .collect()
}

/// The rules of `path`, read as every command reads its document, with
/// `syntax` when it is given, and the file as it was given. A rule gives the
/// rule set of that rule; a condition and a case file give the core's error
/// (`spec/json-format.md`, *A rule set from a document*).
pub(crate) fn read_rules(
    path: &Path,
    syntax: Option<Syntax>,
    limits: &Limits,
) -> Result<(Rules, String), Failure> {
    let source = Source {
        file: path.to_path_buf(),
        syntax,
    };
    let (document, loaded) = read(&source, limits)?;
    let rules = rules_of(document, &loaded.file)?;
    Ok((rules, loaded.file))
}

/// The rules a document gives, read from `file`: a rule gives the rule set
/// of that rule; a condition and a case file give the core's error.
pub(crate) fn rules_of(document: Document, file: &str) -> Result<Rules, Failure> {
    Ok(match document {
        Document::DecisionTable(table) => Rules::Table(table),
        Document::Bundle(bundle) => Rules::Bundle(bundle),
        other => Rules::RuleSet(other.into_ruleset().map_err(core_of(file))?),
    })
}

/// The case files given on the command line, in order, each read as its
/// `format` with `limits`.
pub(crate) fn given_case_files(
    cases: &[PathBuf],
    formats: Vec<DocumentFormat>,
    limits: &Limits,
) -> Result<Vec<CaseFile>, Failure> {
    cases
        .iter()
        .zip(formats)
        .map(|(path, format)| case_file(path, format, limits))
        .collect()
}

/// The rules `test` runs cases against, each version `diff` compares, and
/// the rules `report` reports on.
pub(crate) enum Rules {
    RuleSet(cleanrules::rules::RuleSet),
    Table(cleanrules::table::DecisionTable),
    Bundle(Box<Bundle>),
}

impl Rules {
    /// The runner of these rules: of a bundle on its own case files when
    /// `own_cases`; otherwise of the rules alone, on case files given on the
    /// command line, read with `limits`, which the run records.
    pub(crate) fn runner(
        &self,
        own_cases: bool,
        limits: &Limits,
    ) -> Result<Runner<'_>, cleanrules::Error> {
        if let (Rules::Bundle(bundle), true) = (self, own_cases) {
            // Its case files are read with the limits it records.
            return Ok(Runner::for_bundle(bundle));
        }
        let runner = match self {
            Rules::Bundle(bundle) => Runner::for_bundle_rules(bundle),
            Rules::Table(table) => Runner::for_table(table),
            Rules::RuleSet(ruleset) => Runner::new(ruleset),
        };
        Ok(runner.with_engine_limits(EngineLimits::of(limits)?))
    }
}

/// The syntax of a case file given on the command line: JSON or YAML, by its
/// suffix, and JSON for standard input.
pub(crate) fn case_syntax(path: &Path) -> Option<DocumentFormat> {
    if is_stdin(path) {
        return Some(DocumentFormat::Json);
    }
    match syntax_of(path)? {
        Syntax::Json => Some(DocumentFormat::Json),
        Syntax::Yaml => Some(DocumentFormat::Yaml),
        Syntax::Text | Syntax::Csv => None,
    }
}

pub(crate) fn case_suffix(path: &Path) -> String {
    format!(
        "cannot read {} as a case file: case files are .json, .yaml or .yml",
        path.to_string_lossy()
    )
}

/// A case file given on the command line, read as `format` with `limits`:
/// with its path as given, written with `/` and without a leading `./`
/// (`spec/cli.md`, *`test`*), or without one from standard input. A file
/// that cannot be opened stops the command; one that does not read as a
/// case file is its own result.
pub(crate) fn case_file(
    path: &Path,
    format: DocumentFormat,
    limits: &Limits,
) -> Result<CaseFile, Failure> {
    let file = path.to_string_lossy().into_owned();
    let stdin = is_stdin(path);
    let (bytes, size) = bounded(path, size_limit(format, limits)).map_err(|error| {
        let shown = if stdin { "standard input" } else { &file };
        io_failure(&file, &format!("cannot read {shown}"), &error)
    })?;
    let recorded = recorded_path(&file);
    let name = (!stdin).then_some(recorded.as_str());
    Ok(if bytes.len() > size_limit(format, limits) {
        CaseFile::too_large(name, format, size, limits)
    } else {
        CaseFile::read_as(name, &bytes, format, limits)
    })
}

/// The path a run records for a case file given on the command line: with
/// `/` between its segments on every system, and without a leading `./`, so
/// that runs line up across systems and invocations.
fn recorded_path(file: &str) -> String {
    let mut path = if cfg!(windows) {
        file.replace('\\', "/")
    } else {
        file.to_owned()
    };
    while let Some(rest) = path.strip_prefix("./") {
        path = rest.to_owned();
    }
    path
}

/// The case files a bundle lists, at their paths relative to the bundle's
/// folder (the current one for standard input), loaded up to the bound the
/// core gives and checked by the core against their digests
/// (`CaseFile::bundle_files_bounded`).
pub(crate) fn bundle_case_files(bundle: &Bundle, file: &Path) -> Result<Vec<CaseFile>, Failure> {
    let folder = if is_stdin(file) {
        PathBuf::new()
    } else {
        file.parent().map(Path::to_path_buf).unwrap_or_default()
    };
    let shown_bundle = shown(&file.to_string_lossy()).to_owned();
    CaseFile::bundle_files_bounded(bundle, |case_ref, bound| {
        let path = folder.join(case_ref.path());
        let (bytes, size) = bounded(&path, bound).map_err(|error| {
            let shown = path.to_string_lossy().into_owned();
            let mut failure = io_failure(&shown, &format!("cannot read {shown}"), &error);
            if let Failure::Io { hint, .. } = &mut failure
                && error.kind() == io::ErrorKind::NotFound
            {
                let index = bundle
                    .cases()
                    .iter()
                    .position(|c| c.path() == case_ref.path())
                    .unwrap_or_default();
                *hint = Some(format!(
                    "the bundle {shown_bundle} lists it at /bundle/cases/{index}/path, relative to \
                     the bundle's folder, or the current folder when the bundle comes from \
                     standard input"
                ));
            }
            failure
        })?;
        Ok(if bytes.len() > bound {
            CaseFileBytes::TooLarge { size }
        } else {
            CaseFileBytes::Whole(bytes)
        })
    })
}

/// Write a note to standard error (`spec/cli.md`, *Errors*): in text, or as
/// one line of JSON.
pub(crate) fn note(code: &str, message: &str, json: bool) {
    let line = if json {
        let note = Json::Object(vec![
            ("code".to_owned(), Json::String(code.to_owned())),
            ("message".to_owned(), Json::String(message.to_owned())),
        ]);
        to_string(&Json::Object(vec![("note".to_owned(), note)]))
    } else {
        format!("note[{code}]: {message}")
    };
    // Nothing is left to report a failure to write a note to.
    let _ = writeln!(io::stderr().lock(), "{line}");
}

/// `draw` (`spec/cli.md`, *`draw`*).
pub(crate) fn draw(args: &DrawArgs) -> Result<Exit, Failure> {
    let (document, loaded) = read(&args.source, &Limits::default())?;
    let format = args.format.map_or_else(
        || DiagramFormat::for_document(&document),
        crate::args::Diagram::format,
    );
    let mut limits = Limits::default();
    if let Some(n) = args.max_diagram_size {
        limits.max_diagram_size = n;
    }
    let diagram =
        draw_document(&document, None, format, &limits).map_err(|error| Failure::Core {
            file: Some(loaded.file.clone()),
            error,
        })?;
    match &args.output {
        Some(path) => {
            let file = path.to_string_lossy().into_owned();
            std::fs::write(path, with_line_break(&diagram).as_bytes())
                .map_err(|error| io_failure(&file, &format!("cannot write {file}"), &error))?;
        }
        None => write_stdout(&diagram)?,
    }
    Ok(Exit::Clean)
}

/// Write `text` to standard output, ending with a line break. A reader that
/// stops early (`| head`) is not an error.
pub(crate) fn write_stdout(text: &str) -> Result<(), Failure> {
    let mut stdout = io::stdout().lock();
    match stdout
        .write_all(with_line_break(text).as_bytes())
        .and_then(|()| stdout.flush())
    {
        Err(error) if error.kind() != io::ErrorKind::BrokenPipe => {
            Err(io_failure("-", "cannot write to standard output", &error))
        }
        _ => Ok(()),
    }
}

pub(crate) fn with_line_break(text: &str) -> std::borrow::Cow<'_, str> {
    if text.ends_with('\n') {
        text.into()
    } else {
        format!("{text}\n").into()
    }
}

pub(crate) fn shown(file: &str) -> &str {
    if file == "-" { "<stdin>" } else { file }
}
