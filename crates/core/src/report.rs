//! Reports (`spec/presentation.md`): a test run, a test comparison and an
//! audit of one version of the rules, shown together, with the first
//! problems of each part detailed, the next listed and the rest counted.
//!
//! A [`Report`] is made from results the core already has, and borrows them:
//! it runs no case, compares nothing and audits nothing itself, and the same
//! rules and results give the same report in every form. It is written as a
//! JSON document ([`crate::format::write_report`]), as text (its `Display`)
//! and as one self-contained HTML file ([`Report::to_html`]), with the
//! diagrams of the rules coloured by the coverage of the run.
//!
//! ```
//! use cleanrules::audit::{AuditLimits, audit};
//! use cleanrules::cases::{Case, CaseFile, Cases, Runner};
//! use cleanrules::json::Limits;
//! use cleanrules::report::Report;
//! use cleanrules::{Map, Value};
//!
//! let rules = cleanrules::text::parse("RULE adult IF age >= 18", &Limits::default())?
//!     .into_ruleset()?;
//! let mut input = Map::new();
//! input.insert("age", Value::Int(20));
//! let files = [CaseFile::new(Cases::new([Case::new("one", Value::Map(input))?])?)];
//! let run = Runner::new(&rules).with_statistics(true).run(&files);
//! let checked = audit(&rules, &AuditLimits::default())?;
//! let report = Report::new(&rules).with_test_run(&run)?.with_audit(&checked)?;
//! assert!(report.passes());
//! assert!(report.to_string().contains("test run: passed, 1 result: 1 passed"));
//! assert!(report.to_html(&Limits::default()).starts_with("<!DOCTYPE html>"));
//! # Ok::<(), cleanrules::Error>(())
//! ```

mod html;
mod text;

use crate::audit::{Audit, Severity};
use crate::bundle::{Bundle, BundleId, BundleRules, Revision};
use crate::cases::{
    CaseResult, CaseStatus, ComparedItem, RulesSource, Statistics, TestComparison, TestRun,
};
use crate::digest::Digest;
use crate::error::{Error, ErrorCode, Result};
use crate::rules::RuleSet;
use crate::table::DecisionTable;

/// The problems detailed in each part of a report, unless the caller says
/// otherwise (`spec/presentation.md`, *Report details*).
pub const DEFAULT_MAX_DETAILS: usize = 5;

/// The problems listed, one line each, after the detailed ones, unless the
/// caller says otherwise.
pub const DEFAULT_MAX_LISTED: usize = 100;

/// How many problems of each part a report details and lists
/// (`spec/presentation.md`, *Report details*).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub struct ReportLimits {
    /// The problems written whole, with their explanations.
    pub max_details: usize,
    /// The problems after those, written in one line each.
    pub max_listed: usize,
}

impl Default for ReportLimits {
    fn default() -> Self {
        Self {
            max_details: DEFAULT_MAX_DETAILS,
            max_listed: DEFAULT_MAX_LISTED,
        }
    }
}

impl ReportLimits {
    /// These limits, detailing at most `max_details` problems of each part.
    #[must_use]
    pub fn with_max_details(mut self, max_details: usize) -> Self {
        self.max_details = max_details;
        self
    }

    /// These limits, listing at most `max_listed` problems of each part after
    /// the detailed ones.
    #[must_use]
    pub fn with_max_listed(mut self, max_listed: usize) -> Self {
        self.max_listed = max_listed;
        self
    }
}

/// The problems of a part, in their order, cut into the detailed, the listed
/// and the number omitted (`spec/presentation.md`, *Report details*).
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub struct Problems<'a, T> {
    /// The first `max_details`, written whole.
    pub detailed: Vec<&'a T>,
    /// The next `max_listed`, written in one line each.
    pub listed: Vec<&'a T>,
    /// How many are neither.
    pub omitted: usize,
}

impl<'a, T> Problems<'a, T> {
    fn cut(problems: impl IntoIterator<Item = &'a T>, limits: ReportLimits) -> Self {
        let mut detailed = Vec::new();
        let mut listed = Vec::new();
        let mut omitted = 0;
        for problem in problems {
            if detailed.len() < limits.max_details {
                detailed.push(problem);
            } else if listed.len() < limits.max_listed {
                listed.push(problem);
            } else {
                omitted += 1;
            }
        }
        Self {
            detailed,
            listed,
            omitted,
        }
    }
}

/// The status of a part of a report: the one its own command would exit
/// with (`spec/presentation.md`, *Report status*). A closed set.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PartStatus {
    /// Nothing the part fails on.
    Passed,
    /// A case that did not pass, an unexpected change, an incomplete run or
    /// comparison, or a diagnostic at or above the threshold.
    Failed,
    /// An audit that the report does not judge (no threshold): shown for
    /// information, whatever it found, never as passed.
    Informational,
}

impl PartStatus {
    /// `passed`, `failed` or `informational`.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            PartStatus::Passed => "passed",
            PartStatus::Failed => "failed",
            PartStatus::Informational => "informational",
        }
    }

    fn of(passed: bool) -> Self {
        if passed {
            PartStatus::Passed
        } else {
            PartStatus::Failed
        }
    }
}

/// The rules a report is of.
#[derive(Clone, Copy, Debug)]
enum Rules<'a> {
    RuleSet(&'a RuleSet),
    Table(&'a DecisionTable),
    Bundle(&'a Bundle),
}

/// A report of one version of the rules (`spec/presentation.md`): any of
/// a test run, a test comparison (the rules as side `b`) and an audit, each
/// checked to be of those rules.
#[derive(Clone, Debug)]
pub struct Report<'a> {
    rules: Rules<'a>,
    title: Option<String>,
    limits: ReportLimits,
    fail_on: Option<Severity>,
    test_run: Option<&'a TestRun>,
    comparison: Option<&'a TestComparison>,
    audit: Option<&'a Audit>,
}

impl<'a> Report<'a> {
    fn of(rules: Rules<'a>) -> Self {
        Self {
            rules,
            title: None,
            limits: ReportLimits::default(),
            fail_on: Some(Severity::Error),
            test_run: None,
            comparison: None,
            audit: None,
        }
    }

    /// A report of a rule set, with no part yet.
    #[must_use]
    pub fn new(ruleset: &'a RuleSet) -> Self {
        Self::of(Rules::RuleSet(ruleset))
    }

    /// A report of a decision table, through the rule set it compiles to.
    #[must_use]
    pub fn for_table(table: &'a DecisionTable) -> Self {
        Self::of(Rules::Table(table))
    }

    /// A report of a bundle's rules, carrying its id and revision.
    #[must_use]
    pub fn for_bundle(bundle: &'a Bundle) -> Self {
        Self::of(Rules::Bundle(bundle))
    }

    /// This report with a title, such as the name of a change or the time of
    /// a CI run: the core adds no time of its own.
    #[must_use]
    pub fn with_title(mut self, title: impl Into<String>) -> Self {
        self.title = Some(title.into());
        self
    }

    /// This report with other limits.
    #[must_use]
    pub fn with_limits(mut self, limits: ReportLimits) -> Self {
        self.limits = limits;
        self
    }

    /// This report, failing its audit at `severity` or a more serious one
    /// (`Some(Severity::Error)` unless set), or, with `None`, showing the
    /// audit for information only ([`PartStatus::Informational`]): the
    /// audit's status that the report records and shows, and what
    /// [`Report::passes`] asks.
    #[must_use]
    pub fn with_fail_on(mut self, severity: Option<Severity>) -> Self {
        self.fail_on = severity;
        self
    }

    /// This report, holding a test run of its rules.
    ///
    /// # Errors
    ///
    /// `decision_mismatch` when the run is not of the report's rules: other
    /// rules by their rule set digest, another source, or a bundle's own
    /// cases reported on other rules than that bundle.
    pub fn with_test_run(mut self, run: &'a TestRun) -> Result<Self> {
        self.check(
            "test run",
            run.rules_digest(),
            run.source,
            run.bundle.as_ref(),
        )?;
        self.test_run = Some(run);
        Ok(self)
    }

    /// This report, holding a comparison whose side `b` ran its rules.
    ///
    /// # Errors
    ///
    /// `decision_mismatch` when side `b` is not of the report's rules, as for
    /// [`Report::with_test_run`].
    pub fn with_test_comparison(mut self, comparison: &'a TestComparison) -> Result<Self> {
        let b = &comparison.b;
        self.check(
            "test comparison's side b",
            b.ruleset_digest,
            b.source,
            b.bundle.as_ref(),
        )?;
        self.comparison = Some(comparison);
        Ok(self)
    }

    /// This report, holding an audit of its rules.
    ///
    /// # Errors
    ///
    /// `decision_mismatch` when the audit is not of the report's rules.
    pub fn with_audit(mut self, audit: &'a Audit) -> Result<Self> {
        self.check("audit", audit.rules_digest(), audit.source, None)?;
        self.audit = Some(audit);
        Ok(self)
    }

    /// Check that a part is of the report's rules (`spec/presentation.md`, *Report
    /// parts*).
    fn check(
        &self,
        part: &str,
        digest: Digest,
        source: RulesSource,
        bundle: Option<&(BundleId, Revision)>,
    ) -> Result<()> {
        let mismatch = |why: String, hint: &str| {
            Err(Error::new(
                ErrorCode::DecisionMismatch,
                format!("the {part} is not of the rules reported on: {why}"),
            )
            .with_hint(hint))
        };
        if digest != self.ruleset_digest() {
            return mismatch(
                format!(
                    "its rule set digest is {digest}, and theirs {}",
                    self.ruleset_digest()
                ),
                "give the report the parts made from the rules it reports on",
            );
        }
        if source != self.source() {
            let words = |source: RulesSource| match source {
                RulesSource::RuleSet => "a rule set",
                RulesSource::DecisionTable => "a decision table",
            };
            return mismatch(
                format!(
                    "it is of {}, and they are {}",
                    words(source),
                    words(self.source())
                ),
                "give the report the parts made from the rules it reports on",
            );
        }
        if let Some((id, revision)) = bundle
            && self.bundle() != Some((id, revision))
        {
            return mismatch(
                format!(
                    "it ran the cases of the bundle {} revision {}, which is not the one reported \
                     on",
                    id.as_str(),
                    revision.as_str()
                ),
                "report on that bundle, with Report::for_bundle",
            );
        }
        Ok(())
    }

    /// The rule set the rules are, or compile to.
    #[must_use]
    pub fn ruleset(&self) -> &'a RuleSet {
        match self.rules {
            Rules::RuleSet(ruleset) => ruleset,
            Rules::Table(table) => table.ruleset(),
            Rules::Bundle(bundle) => bundle.ruleset(),
        }
    }

    /// The decision table, when the rules are one.
    #[must_use]
    pub fn table(&self) -> Option<&'a DecisionTable> {
        match self.rules {
            Rules::RuleSet(_) => None,
            Rules::Table(table) => Some(table),
            Rules::Bundle(bundle) => match bundle.rules() {
                BundleRules::DecisionTable(table) => Some(table),
                BundleRules::RuleSet(_) => None,
            },
        }
    }

    /// The bundle's id and revision, for a bundle's rules.
    #[must_use]
    pub fn bundle(&self) -> Option<(&'a BundleId, &'a Revision)> {
        match self.rules {
            Rules::Bundle(bundle) => Some((bundle.id(), bundle.revision())),
            _ => None,
        }
    }

    /// What the rules are: a rule set or a decision table.
    #[must_use]
    pub fn source(&self) -> RulesSource {
        if self.table().is_some() {
            RulesSource::DecisionTable
        } else {
            RulesSource::RuleSet
        }
    }

    /// The rule set digest of the rules, which identifies them.
    #[must_use]
    pub fn ruleset_digest(&self) -> Digest {
        self.ruleset().digest()
    }

    /// The title, when one was given.
    #[must_use]
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// The limits.
    #[must_use]
    pub fn limits(&self) -> ReportLimits {
        self.limits
    }

    /// The severity at and above which the audit fails, if any.
    #[must_use]
    pub fn fail_on(&self) -> Option<Severity> {
        self.fail_on
    }

    /// The test run, when the report holds one.
    #[must_use]
    pub fn test_run(&self) -> Option<&'a TestRun> {
        self.test_run
    }

    /// The comparison, when the report holds one.
    #[must_use]
    pub fn test_comparison(&self) -> Option<&'a TestComparison> {
        self.comparison
    }

    /// The audit, when the report holds one.
    #[must_use]
    pub fn audit(&self) -> Option<&'a Audit> {
        self.audit
    }

    /// The statistics the report shows and draws: its test run's, or else
    /// its comparison's side `b`'s.
    #[must_use]
    pub fn statistics(&self) -> Option<&'a Statistics> {
        self.test_run
            .and_then(|run| run.statistics.as_ref())
            .or_else(|| self.comparison.and_then(|c| c.b.statistics.as_ref()))
    }

    /// The problems of the test run: its results that did not pass, in run
    /// order, cut by the limits.
    #[must_use]
    pub fn test_run_problems(&self) -> Option<Problems<'a, CaseResult>> {
        self.test_run.map(|run| {
            Problems::cut(
                run.results
                    .iter()
                    .filter(|r| r.status != CaseStatus::Passed),
                self.limits,
            )
        })
    }

    /// The problems of the comparison: its items, the unexpected changes
    /// first and then the others, each in comparison order, cut by the
    /// limits.
    #[must_use]
    pub fn test_comparison_problems(&self) -> Option<Problems<'a, ComparedItem>> {
        self.comparison.map(|comparison| {
            let unexpected = |item: &ComparedItem| item.expected == Some(false);
            let first = comparison.items.iter().filter(|i| unexpected(i));
            let then = comparison.items.iter().filter(|i| !unexpected(i));
            Problems::cut(first.chain(then), self.limits)
        })
    }

    /// The status of the test run: passed when it is complete, has a result
    /// and every result passed ([`TestRun::passes`]).
    #[must_use]
    pub fn test_run_status(&self) -> Option<PartStatus> {
        self.test_run.map(|run| PartStatus::of(run.passes()))
    }

    /// The status of the comparison: passed when it has no unexpected change
    /// and is complete ([`TestComparison::passes`]).
    #[must_use]
    pub fn test_comparison_status(&self) -> Option<PartStatus> {
        self.comparison.map(|c| PartStatus::of(c.passes()))
    }

    /// The status of the audit: failed when a diagnostic is at least the
    /// severity it fails on ([`Report::with_fail_on`]); informational when
    /// the report has no threshold.
    #[must_use]
    pub fn audit_status(&self) -> Option<PartStatus> {
        self.audit.map(|audit| match self.fail_on {
            Some(severity) => PartStatus::of(!audit.at_least(severity)),
            None => PartStatus::Informational,
        })
    }

    /// Whether no part the report holds failed; a report with no part
    /// passes, and an informational audit does not fail it.
    #[must_use]
    pub fn passes(&self) -> bool {
        [
            self.test_run_status(),
            self.test_comparison_status(),
            self.audit_status(),
        ]
        .into_iter()
        .flatten()
        .all(|status| status != PartStatus::Failed)
    }

    /// The prefix of the pointers of the statistics a report draws:
    /// `/bundle` when its runs ran a bundle's own case files, so that they
    /// point into the bundle (`spec/presentation.md`, *Report parts*).
    pub(crate) fn pointer_prefix(&self) -> &'static str {
        let own = self.test_run.map_or_else(
            || self.comparison.is_some_and(|c| c.b.bundle.is_some()),
            |run| run.bundle.is_some(),
        );
        if own { "/bundle" } else { "" }
    }

    /// The report as one self-contained HTML document (`spec/presentation.md`,
    /// *Report HTML*): no script and no external resource, light and dark,
    /// with the diagrams of the rules coloured by the coverage of the run,
    /// bounded by `limits.max_diagram_size` over all of them (diagrams beyond
    /// it are left out, with a note).
    #[must_use]
    pub fn to_html(&self, limits: &crate::json::Limits) -> String {
        html::html(self, limits)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn problems_are_cut_in_order() {
        let items = [1, 2, 3, 4, 5, 6];
        let limits = ReportLimits::default()
            .with_max_details(2)
            .with_max_listed(3);
        let problems = Problems::cut(&items, limits);
        assert_eq!(problems.detailed, [&1, &2]);
        assert_eq!(problems.listed, [&3, &4, &5]);
        assert_eq!(problems.omitted, 1);
        let none = Problems::cut(&items, limits.with_max_details(0).with_max_listed(0));
        assert!(none.detailed.is_empty() && none.listed.is_empty());
        assert_eq!(none.omitted, 6);
    }

    #[test]
    fn statuses_have_names() {
        assert_eq!(PartStatus::Passed.as_str(), "passed");
        assert_eq!(PartStatus::Failed.as_str(), "failed");
        assert_eq!(PartStatus::Informational.as_str(), "informational");
    }
}
