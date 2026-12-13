//! The text of a report (`spec/presentation.md`, *Report text*), as the command
//! line prints it. Fixed by snapshot tests.

use std::fmt;
use std::fmt::Write as _;

use super::{PartStatus, Problems, Report};
use crate::audit::Severity;
use crate::cases::compare_text::{
    item_label, summary_line as comparison_summary, write_comparison_footer,
    write_comparison_header, write_item,
};
use crate::cases::text::{
    result_label, summary_line as run_summary, write_result, write_run_footer, write_run_header,
};
use crate::cases::{CaseResult, CaseStatus, ComparedItem};

pub(super) fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// What the rules are, as a test run's header writes it, after `Report of`.
pub(super) fn rules_words(report: &Report<'_>) -> String {
    let ruleset = report.ruleset();
    let what = match report.source() {
        crate::cases::RulesSource::RuleSet => "a rule set",
        crate::cases::RulesSource::DecisionTable => "a decision table",
    };
    let policy = match report.table() {
        Some(table) => table.config().hit_policy.as_str(),
        None => ruleset.hit_policy().as_str(),
    };
    let mut out = String::new();
    if let Some((id, revision)) = report.bundle() {
        let _ = write!(
            out,
            "bundle {} revision {}, ",
            id.as_str(),
            revision.as_str()
        );
    }
    let _ = write!(
        out,
        "{what}: {}, hit policy {policy}",
        plural(ruleset.rules().len(), "rule", "rules")
    );
    if let Some(aggregate) = ruleset.aggregate() {
        let _ = write!(out, ", aggregate {}", aggregate.as_str());
    }
    let _ = write!(out, ", logic {}", ruleset.logic().as_str());
    if ruleset.strict() {
        out.push_str(", strict");
    }
    out
}

/// A title on one line: each control character (line breaks included) a
/// space.
pub(super) fn title_line(title: &str) -> String {
    title
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

/// The audit's counts by severity, from the most serious.
pub(super) fn severity_counts(audit: &crate::audit::Audit) -> String {
    let count = |severity| {
        audit
            .diagnostics
            .iter()
            .filter(|d| d.severity == severity)
            .count()
    };
    format!(
        "{}, {}, {} info",
        plural(count(Severity::Error), "error", "errors"),
        plural(count(Severity::Warning), "warning", "warnings"),
        count(Severity::Info)
    )
}

/// The one-line summary of each part the report holds, in order: its name,
/// its status and its summary.
pub(super) fn part_lines(report: &Report<'_>) -> Vec<(&'static str, PartStatus, String)> {
    let mut lines = Vec::new();
    if let (Some(run), Some(status)) = (report.test_run(), report.test_run_status()) {
        lines.push(("test run", status, run_summary(run)));
    }
    if let (Some(comparison), Some(status)) =
        (report.test_comparison(), report.test_comparison_status())
    {
        lines.push(("test comparison", status, comparison_summary(comparison)));
    }
    if let (Some(audit), Some(status)) = (report.audit(), report.audit_status()) {
        lines.push(("audit", status, severity_counts(audit)));
    }
    lines
}

/// The one line of a listed result: its status, path and id, and its
/// mismatch keys or its error's code.
pub(super) fn listed_result(result: &CaseResult) -> String {
    let status = match result.status {
        CaseStatus::Passed => "PASSED",
        CaseStatus::Failed => "FAILED",
        CaseStatus::Error => "ERROR",
    };
    let label = result_label(result.path.as_ref(), result.id.as_ref());
    let label = if label.is_empty() {
        "(a case file without a path)".to_owned()
    } else {
        label
    };
    let what = match (&result.error, result.mismatches.is_empty()) {
        (Some(error), _) => error.code().as_str().to_owned(),
        (None, false) => {
            let keys: Vec<&str> = result.mismatches.iter().map(|m| m.key().as_str()).collect();
            format!("({})", keys.join(", "))
        }
        (None, true) => String::new(),
    };
    format!("{status:<8}{label}  {what}").trim_end().to_owned()
}

/// The one line of a listed item: its label, path and id, and its kind with
/// the parts that differ.
pub(super) fn listed_item(item: &ComparedItem) -> String {
    let label = result_label(item.path.as_ref(), item.id.as_ref());
    let label = if label.is_empty() {
        "(a case file without a path)".to_owned()
    } else {
        label
    };
    let mut line = format!("{:<12}{label}", item_label(item));
    if item.kind.is_change() {
        let parts: Vec<&str> = item.differences.iter().map(|p| p.as_str()).collect();
        let _ = write!(line, "  {} ({})", item.kind.as_str(), parts.join(", "));
    }
    line
}

fn write_more<T>(
    f: &mut fmt::Formatter<'_>,
    problems: &Problems<'_, T>,
    one: &str,
    many: &str,
    line: impl Fn(&T) -> String,
) -> fmt::Result {
    for problem in &problems.listed {
        writeln!(f, "{}", line(problem))?;
    }
    if problems.omitted > 0 {
        writeln!(f, "{} not shown", plural(problems.omitted, one, many))?;
    }
    Ok(())
}

impl fmt::Display for Report<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if let Some(title) = self.title() {
            writeln!(f, "{}", title_line(title))?;
        }
        writeln!(
            f,
            "Report of {}, {}",
            rules_words(self),
            self.ruleset_digest()
        )?;
        for (part, status, summary) in part_lines(self) {
            writeln!(f, "{part}: {}, {summary}", status.as_str())?;
        }
        if let (Some(run), Some(results)) = (self.test_run(), self.test_run_problems()) {
            writeln!(f)?;
            write_run_header(f, run)?;
            for result in &results.detailed {
                write_result(f, result)?;
            }
            write_more(f, &results, "more result", "more results", listed_result)?;
            write_run_footer(f, run)?;
        }
        if let (Some(comparison), Some(items)) =
            (self.test_comparison(), self.test_comparison_problems())
        {
            writeln!(f)?;
            write_comparison_header(f, comparison)?;
            for item in &items.detailed {
                write_item(f, item)?;
            }
            write_more(f, &items, "more item", "more items", listed_item)?;
            write_comparison_footer(f, comparison)?;
        }
        if let Some(audit) = self.audit() {
            writeln!(f)?;
            write!(f, "{audit}")?;
        }
        Ok(())
    }
}
