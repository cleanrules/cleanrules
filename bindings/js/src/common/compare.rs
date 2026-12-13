//! Comparing two versions of rules on the same cases (`spec/comparison.md`)
//! and the statistics of a run (`spec/tests.md`, *Statistics*) for both
//! front ends: the core runs both sides, joins, classifies, explains and
//! counts; this code drives a comparison over rules and case files it owns
//! and gives what the core made in the encoding of `out`
//! (`lib/api/cases.js`, `lib/api/results.js`).
//!
//! The core lists an item only once both sides have run (the order of the
//! items and which ones are explained depend on all of them), so a
//! comparison is made in one call, which asks `cancel` before each item of
//! either side.
//!
//! Internal: the JavaScript half checks the arguments' types, so these
//! functions take what it already checked.

use cleanrules::cases::{
    CaseFile, CaseOutcome, Comparator, ComparedItem, Missed, SingleOutput, Statistics,
    TestComparison, TestRunLimits,
};
use cleanrules::format::{
    write_compared_item, write_error, write_statistics, write_test_comparison,
};
use cleanrules::json::{Json, JsonNumber, to_string};

use super::cases::{CaseFileCore, Tested};
use super::{Outcome, Problem, out};

fn string(text: &str) -> Json {
    Json::String(text.to_owned())
}

fn count(n: usize) -> Json {
    Json::Number(JsonNumber::from_literal(n.to_string()))
}

fn strings(items: &[String]) -> Json {
    Json::Array(items.iter().map(|item| string(item)).collect())
}

/// The statistics of a run as JSON: `[form, text, constants, outputs,
/// missed]`, `form` their JSON form made stringifiable, `text` the core's
/// text, `constants` each rule's `[constant, [condition constants]]` (a
/// truth value's name, or `null` for an item that reads a field), `outputs`
/// each output column's values as `[value, pointer]`, the value in the
/// encoding of `out` (or `null` for a rule set), and `missed`, for each
/// measure of the coverage in order, the value of each item missed that is
/// an output value, in the encoding of `out` (`null` for the others).
pub(crate) fn statistics_data(statistics: &Statistics) -> Json {
    let truth = |constant: Option<cleanrules::logic::Truth>| {
        constant.map_or(Json::Null, |truth| string(out::truth_name(truth)))
    };
    let mut form = write_statistics(statistics);
    out::stringifiable(&mut form);
    let constants = statistics
        .rules
        .iter()
        .map(|rule| {
            Json::Array(vec![
                truth(rule.constant()),
                Json::Array(
                    rule.conditions
                        .iter()
                        .map(|condition| truth(condition.constant()))
                        .collect(),
                ),
            ])
        })
        .collect();
    let outputs = statistics.outputs.as_ref().map_or(Json::Null, |outputs| {
        Json::Array(
            outputs
                .iter()
                .map(|output| {
                    Json::Array(
                        output
                            .values
                            .iter()
                            .map(|value| {
                                Json::Array(vec![out::value(&value.value), string(value.pointer())])
                            })
                            .collect(),
                    )
                })
                .collect(),
        )
    });
    let missed = statistics
        .coverage()
        .iter()
        .map(|measure| {
            Json::Array(
                measure
                    .missed
                    .iter()
                    .map(|item| match item {
                        Missed::OutputValue { value, .. } => out::value(value),
                        _ => Json::Null,
                    })
                    .collect(),
            )
        })
        .collect();
    Json::Array(vec![
        form,
        string(&statistics.to_string()),
        Json::Array(constants),
        outputs,
        Json::Array(missed),
    ])
}

/// What one side gave an item: `[status, decision, error,
/// explanationText]`, `decision` `null` or `[selected, outputKind, output,
/// outputs, unknown]` (`outputKind` `"output"`, `"nothing_selected"` or
/// `"no_single_output"`, values in the encoding of `out`), and `error` the
/// error's JSON form as text, or `null`.
fn outcome_data(outcome: &CaseOutcome) -> Json {
    let decision = outcome.decision.as_ref().map_or(Json::Null, |decision| {
        let (kind, output) = match &decision.output {
            SingleOutput::Output(map) => ("output", out::map(map)),
            SingleOutput::NothingSelected => ("nothing_selected", Json::Null),
            _ => ("no_single_output", Json::Null),
        };
        Json::Array(vec![
            strings(&decision.selected),
            string(kind),
            output,
            Json::Array(decision.outputs.iter().map(out::map).collect()),
            strings(&decision.unknown),
        ])
    });
    Json::Array(vec![
        string(outcome.status.as_str()),
        decision,
        outcome
            .error
            .as_ref()
            .map_or(Json::Null, |error| string(&to_string(&write_error(error)))),
        outcome
            .explanation_text
            .as_deref()
            .map_or(Json::Null, string),
    ])
}

/// One item: `[form, a, b]`, its JSON form as a comparison writes it (made
/// stringifiable), and what each side gave as `outcome_data` writes it, or
/// `null`.
fn item_data(item: &ComparedItem) -> Json {
    let mut form = write_compared_item(item);
    out::stringifiable(&mut form);
    Json::Array(vec![
        form,
        item.a.as_ref().map_or(Json::Null, outcome_data),
        item.b.as_ref().map_or(Json::Null, outcome_data),
    ])
}

/// A comparison as JSON: `[document, text, items, statisticsA,
/// statisticsB, hasUnexpectedChanges, isComplete, compared, differs]`, the
/// test comparison document made stringifiable, its text, each item as
/// `item_data` writes it, each side's statistics as `statistics_data` writes
/// them (or `null`), and the core's answers and counts of its summary.
fn comparison_data(comparison: &TestComparison) -> String {
    let mut document = Json::Object(vec![
        (
            "version".to_owned(),
            Json::Number(JsonNumber::from_literal(
                cleanrules::FORMAT_VERSION.to_string(),
            )),
        ),
        (
            "test_comparison".to_owned(),
            write_test_comparison(comparison),
        ),
    ]);
    out::stringifiable(&mut document);
    let side =
        |statistics: &Option<Statistics>| statistics.as_ref().map_or(Json::Null, statistics_data);
    to_string(&Json::Array(vec![
        document,
        string(&comparison.to_string()),
        Json::Array(comparison.items.iter().map(item_data).collect()),
        side(&comparison.a.statistics),
        side(&comparison.b.statistics),
        Json::Bool(comparison.has_unexpected_changes()),
        Json::Bool(comparison.is_complete()),
        count(comparison.summary.compared()),
        count(comparison.summary.differs()),
    ]))
}

/// A comparison to make, over the rules and case files it owns, and the
/// comparison once it is made.
pub(crate) struct ComparisonCore {
    a: Option<Tested>,
    b: Option<Tested>,
    files_a: Vec<CaseFile>,
    files_b: Vec<CaseFile>,
    limits_a: TestRunLimits,
    limits_b: TestRunLimits,
    max_explained: Option<usize>,
    statistics: bool,
    made: Option<String>,
}

impl ComparisonCore {
    /// A comparison with each side's run limits (`max_results`,
    /// `max_steps`), the most changes explained, and whether each side
    /// gathers statistics; without its sides' rules and case files yet.
    pub(crate) fn new(
        limits_a: TestRunLimits,
        limits_b: TestRunLimits,
        max_explained: Option<usize>,
        statistics: bool,
    ) -> Self {
        Self {
            a: None,
            b: None,
            files_a: Vec::new(),
            files_b: Vec::new(),
            limits_a,
            limits_b,
            max_explained,
            statistics,
            made: None,
        }
    }

    /// Give side `b` (or side `a`) its rules: a rule set, a table or a
    /// bundle (two bundles are compared with the comparison of the
    /// bundles).
    pub(crate) fn set(&mut self, b: bool, tested: Tested) {
        if b {
            self.b = Some(tested);
        } else {
            self.a = Some(tested);
        }
    }

    /// Check the two sides before anything runs.
    ///
    /// # Errors
    ///
    /// `decision_mismatch` for two bundles in conflict.
    pub(crate) fn check(&self) -> Outcome<()> {
        self.comparator().map(|_| ())
    }

    fn comparator(&self) -> Outcome<Comparator<'_>> {
        let (Some(a), Some(b)) = (&self.a, &self.b) else {
            return Err(Problem::Internal(
                "a comparison is given both sides first".to_owned(),
            ));
        };
        let mut comparator = Comparator::new(
            a.runner(self.limits_a, self.statistics),
            b.runner(self.limits_b, self.statistics),
        )?;
        if let (Some(a), Some(b)) = (a.bundle(), b.bundle()) {
            comparator = comparator.with_bundles(a, b)?;
        }
        if let Some(max) = self.max_explained {
            comparator = comparator.with_max_explained(max);
        }
        Ok(comparator)
    }

    fn not_made(&self) -> Outcome<()> {
        if self.made.is_some() {
            return Err(Problem::Internal(
                "case files are given before the comparison is made".to_owned(),
            ));
        }
        Ok(())
    }

    /// Give side `b` (or side `a`) one more case file.
    pub(crate) fn add(&mut self, b: bool, file: &CaseFileCore) -> Outcome<()> {
        self.not_made()?;
        let files = if b {
            &mut self.files_b
        } else {
            &mut self.files_a
        };
        files.push(file.file.clone());
        Ok(())
    }

    /// Give side `b` (or side `a`), a bundle's, its bundle's case files, in
    /// its order, each loaded by `load(path, bound)` (its bytes) up to the
    /// bound the core picks, which also checks each file's digest; the first
    /// error of `load` is returned.
    pub(crate) fn add_bundle_files<E>(
        &mut self,
        b: bool,
        load: impl FnMut(&str, usize) -> Result<Vec<u8>, E>,
    ) -> Result<Outcome<()>, E> {
        if let Err(problem) = self.not_made() {
            return Ok(Err(problem));
        }
        let Some(tested) = (if b { &self.b } else { &self.a }) else {
            return Ok(Err(Problem::Internal(
                "a side is given its rules before its case files".to_owned(),
            )));
        };
        let files = match tested.bundle_files(load)? {
            Ok(files) => files,
            Err(problem) => return Ok(Err(problem)),
        };
        if b {
            self.files_b.extend(files);
        } else {
            self.files_a.extend(files);
        }
        Ok(Ok(()))
    }

    /// The comparison as `comparison_data` writes it, made at the first
    /// call: `cancel` is asked before each item of either side, side `a`'s
    /// first. The JavaScript half never touches the comparison while
    /// `cancel` is asked (`lib/api/cases.js`, `diff`), so no second borrow of
    /// it is made.
    pub(crate) fn compare(&mut self, cancel: impl FnMut() -> bool) -> Outcome<String> {
        if let Some(made) = &self.made {
            return Ok(made.clone());
        }
        let comparison = self
            .comparator()?
            .compare_until(&self.files_a, &self.files_b, cancel);
        let data = comparison_data(&comparison);
        self.made = Some(data.clone());
        Ok(data)
    }
}
