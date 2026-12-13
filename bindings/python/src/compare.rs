//! Comparing two versions of rules on the same cases (`spec/comparison.md`)
//! and the statistics of a run (`spec/tests.md`, *Statistics*): the core
//! runs both sides, joins and classifies every item and counts; Python
//! builds its objects from what this module gives
//! (`python/cleanrules/_compare.py`).
//!
//! A [`PyComparator`] owns both sides' rules and case files. The core's
//! comparator lists an item only once both sides have run (an item's
//! explanation and the order of the items depend on all of them), so a
//! comparison is made in one call, which asks `cancel` before each item of
//! either side.

use cleanrules::Error;
use cleanrules::cases::{
    CaseFile, CaseOutcome, Comparator, ComparedItem, Missed, SingleOutput, Statistics,
    TestComparison, TestRunLimits,
};
use cleanrules::format::{write_compared_item, write_statistics, write_test_comparison};
use cleanrules::json::to_string;
use cleanrules::logic::Truth;
use pyo3::exceptions::PyTypeError;
use pyo3::prelude::*;
use pyo3::types::{PyList, PyTuple};

use crate::cases::{PyCaseFile, Tested, ask, owned, run_limits, vector_runner, vector_side};
use crate::convert;
use crate::errors::{self, IntoPyResult};

fn truth_name(truth: Option<Truth>) -> Option<&'static str> {
    truth.map(|truth| match truth {
        Truth::True => "true",
        Truth::False => "false",
        Truth::Unknown => "unknown",
    })
}

/// A Python view of a run's statistics: `(json, text, constants, outputs,
/// missed)`, `json` their JSON form as text, `text` the core's text,
/// `constants` each rule's `(constant, [condition constants])` (a truth
/// value's name, or `None` for an item that reads a field), `outputs` each
/// output column's values as `(value, pointer)`, the value as Python data
/// (or `None` for a rule set), and
/// `missed` for each measure of the coverage, in order, the value of each
/// item missed that is an output value (`None` for the others).
pub(crate) fn statistics_to_py<'py>(
    py: Python<'py>,
    statistics: &Statistics,
) -> PyResult<Bound<'py, PyTuple>> {
    let constants = statistics
        .rules
        .iter()
        .map(|rule| {
            let conditions: Vec<Option<&str>> = rule
                .conditions
                .iter()
                .map(|condition| truth_name(condition.constant()))
                .collect();
            (truth_name(rule.constant()), conditions).into_pyobject(py)
        })
        .collect::<PyResult<Vec<_>>>()?;
    let outputs = match &statistics.outputs {
        None => py.None().into_bound(py),
        Some(outputs) => {
            let columns = outputs
                .iter()
                .map(|output| {
                    let values = output
                        .values
                        .iter()
                        .map(|value| {
                            (convert::to_py(py, &value.value)?, value.pointer()).into_pyobject(py)
                        })
                        .collect::<PyResult<Vec<_>>>()?;
                    Ok(PyList::new(py, values)?.into_any())
                })
                .collect::<PyResult<Vec<_>>>()?;
            PyList::new(py, columns)?.into_any()
        }
    };
    let missed = statistics
        .coverage()
        .iter()
        .map(|measure| {
            let values = measure
                .missed
                .iter()
                .map(|item| match item {
                    Missed::OutputValue { value, .. } => convert::to_py(py, value),
                    _ => Ok(py.None().into_bound(py)),
                })
                .collect::<PyResult<Vec<_>>>()?;
            Ok(PyList::new(py, values)?.into_any())
        })
        .collect::<PyResult<Vec<_>>>()?;
    PyTuple::new(
        py,
        [
            to_string(&write_statistics(statistics))
                .into_pyobject(py)?
                .into_any(),
            statistics.to_string().into_pyobject(py)?.into_any(),
            PyList::new(py, constants)?.into_any(),
            outputs,
            PyList::new(py, missed)?.into_any(),
        ],
    )
}

/// A Python view of what one side gave an item: `(status, decision, error,
/// explanation_text)`, `decision` `None` or `(selected, output_kind, output,
/// outputs, unknown)` with `output_kind` `"output"`, `"nothing_selected"` or
/// `"no_single_output"`, and `error` the exception, or `None`.
fn outcome_to_py<'py>(py: Python<'py>, outcome: &CaseOutcome) -> PyResult<Bound<'py, PyTuple>> {
    let none = || py.None().into_bound(py);
    let decision = match &outcome.decision {
        None => none(),
        Some(decision) => {
            let (kind, output) = match &decision.output {
                SingleOutput::Output(map) => (
                    "output",
                    convert::to_py(py, &cleanrules::Value::Map(map.clone()))?,
                ),
                SingleOutput::NothingSelected => ("nothing_selected", none()),
                _ => ("no_single_output", none()),
            };
            let outputs = decision
                .outputs
                .iter()
                .map(|map| convert::to_py(py, &cleanrules::Value::Map(map.clone())))
                .collect::<PyResult<Vec<_>>>()?;
            PyTuple::new(
                py,
                [
                    PyList::new(py, &decision.selected)?.into_any(),
                    kind.into_pyobject(py)?.into_any(),
                    output,
                    PyList::new(py, outputs)?.into_any(),
                    PyList::new(py, &decision.unknown)?.into_any(),
                ],
            )?
            .into_any()
        }
    };
    let error = match &outcome.error {
        Some(error) => errors::to_py(py, error)
            .into_value(py)
            .into_bound(py)
            .into_any(),
        None => none(),
    };
    PyTuple::new(
        py,
        [
            outcome.status.as_str().into_pyobject(py)?.into_any(),
            decision,
            error,
            outcome
                .explanation_text
                .as_deref()
                .into_pyobject(py)?
                .into_any(),
        ],
    )
}

/// A Python view of one item: `(json, a, b)`, `json` its JSON form as a
/// comparison writes it, and `a` and `b` what each side gave, as
/// `outcome_to_py` writes it, or `None`.
fn item_to_py<'py>(py: Python<'py>, item: &ComparedItem) -> PyResult<Bound<'py, PyTuple>> {
    let side = |outcome: &Option<CaseOutcome>| -> PyResult<Bound<'py, PyAny>> {
        match outcome {
            Some(outcome) => Ok(outcome_to_py(py, outcome)?.into_any()),
            None => Ok(py.None().into_bound(py)),
        }
    };
    PyTuple::new(
        py,
        [
            to_string(&write_compared_item(item))
                .into_pyobject(py)?
                .into_any(),
            side(&item.a)?,
            side(&item.b)?,
        ],
    )
}

/// The comparison of two versions of rules on the same cases, immutable.
#[pyclass(frozen, name = "TestComparison", module = "cleanrules._cleanrules")]
pub(crate) struct PyTestComparison {
    comparison: TestComparison,
}

#[pymethods]
impl PyTestComparison {
    /// The content of the test comparison document (`spec/comparison.md`,
    /// *JSON*), as JSON text.
    fn to_json(&self) -> String {
        to_string(&write_test_comparison(&self.comparison))
    }

    /// The comparison as text (`spec/comparison.md`, *Text*).
    fn text(&self) -> String {
        self.comparison.to_string()
    }

    /// The items, as `item_to_py` gives them.
    fn items<'py>(&self, py: Python<'py>) -> PyResult<Vec<Bound<'py, PyTuple>>> {
        self.comparison
            .items
            .iter()
            .map(|item| item_to_py(py, item))
            .collect()
    }

    /// The statistics of side `b` (or of side `a`), as `statistics_to_py`
    /// gives them, when its run gathered them.
    fn statistics<'py>(&self, py: Python<'py>, b: bool) -> PyResult<Option<Bound<'py, PyTuple>>> {
        let side = if b {
            &self.comparison.b
        } else {
            &self.comparison.a
        };
        side.statistics
            .as_ref()
            .map(|statistics| statistics_to_py(py, statistics))
            .transpose()
    }

    /// Whether some change is unexpected.
    #[getter]
    fn has_unexpected_changes(&self) -> bool {
        self.comparison.has_unexpected_changes()
    }

    /// Whether every item was compared.
    #[getter]
    fn is_complete(&self) -> bool {
        self.comparison.is_complete()
    }

    /// The core's counts of the summary that the JSON form does not write:
    /// `(compared, differs)`.
    #[getter]
    fn summary_counts(&self) -> (usize, usize) {
        let summary = &self.comparison.summary;
        (summary.compared(), summary.differs())
    }
}

/// A comparison to make, over the rules and case files it owns, and the
/// comparison once it is made.
#[pyclass(name = "Comparator", module = "cleanrules._cleanrules")]
pub(crate) struct PyComparator {
    a: Tested,
    b: Tested,
    files_a: Vec<CaseFile>,
    files_b: Vec<CaseFile>,
    limits: TestRunLimits,
    limits_b: TestRunLimits,
    max_explained: Option<usize>,
    statistics: bool,
    comparison: Option<Py<PyTestComparison>>,
}

impl PyComparator {
    /// The core's comparator of the two sides: two bundles' with the
    /// comparison of the bundles.
    fn comparator(&self) -> Result<Comparator<'_>, Error> {
        let mut comparator = Comparator::new(
            self.a.runner(self.limits, self.statistics),
            self.b.runner(self.limits_b, self.statistics),
        )?;
        if let (Some(a), Some(b)) = (self.a.bundle(), self.b.bundle()) {
            comparator = comparator.with_bundles(a, b)?;
        }
        if let Some(max) = self.max_explained {
            comparator = comparator.with_max_explained(max);
        }
        Ok(comparator)
    }

    /// Make the comparison, once: the GIL is released while the core runs
    /// both sides, and `ask` is asked, with the GIL, before each item.
    fn make(
        &mut self,
        py: Python<'_>,
        mut ask: impl FnMut() -> bool + Send,
    ) -> PyResult<Py<PyTestComparison>> {
        if let Some(comparison) = &self.comparison {
            return Ok(comparison.clone_ref(py));
        }
        let comparator = self.comparator().or_raise(py)?;
        let (files_a, files_b) = (&self.files_a, &self.files_b);
        let comparison = py.detach(|| comparator.compare_until(files_a, files_b, &mut ask));
        let comparison = Py::new(py, PyTestComparison { comparison })?;
        self.comparison = Some(comparison.clone_ref(py));
        Ok(comparison)
    }
}

#[pymethods]
impl PyComparator {
    /// The comparison, made at the first call: `cancel`, a callable, is
    /// asked before each item of either side, side `a`'s first; one that
    /// raises stops both sides, and its exception is raised, as is Ctrl-C,
    /// once the comparison is made (partial).
    #[pyo3(signature = (cancel=None))]
    #[allow(clippy::needless_pass_by_value)] // PyO3 extracts arguments by value.
    fn compare(
        &mut self,
        py: Python<'_>,
        cancel: Option<Py<PyAny>>,
    ) -> PyResult<Py<PyTestComparison>> {
        let mut raised = None;
        let comparison = self.make(py, || {
            if raised.is_some() {
                return true;
            }
            if ask(cancel.as_ref(), &mut raised) {
                return true;
            }
            // Ctrl-C between items: both sides stop (cancelled), then the
            // signal's exception propagates.
            Python::attach(|py| match py.check_signals() {
                Ok(()) => false,
                Err(error) => {
                    raised = Some(error);
                    true
                }
            })
        })?;
        match raised {
            Some(error) => Err(error),
            None => Ok(comparison),
        }
    }
}

/// The rules of one side, or a `TypeError` naming what it takes.
fn side(value: &Bound<'_, PyAny>, name: &str) -> PyResult<Tested> {
    Tested::of(value).ok_or_else(|| {
        PyTypeError::new_err(format!(
            "{name} is a RuleSet, a DecisionTable or a Bundle, not {}",
            convert::type_name(value)
        ))
    })
}

/// A comparison of side `a` running `files_a` with side `b` running
/// `files_b`, each a `RuleSet`, a `DecisionTable` or a `Bundle` (two bundles
/// are compared with the comparison of the bundles), each within its run
/// limits (side `b` within side `a`'s unless `limits_b`, `(max_results,
/// max_steps)`, says). A conflict is raised here (`decision_mismatch`),
/// before anything runs.
#[pyfunction]
#[pyo3(signature = (a, b, files_a, files_b, max_results=None, max_steps=None, max_explained=None, statistics=false, limits_b=None))]
#[allow(clippy::too_many_arguments)]
pub(crate) fn compare_runs(
    py: Python<'_>,
    a: &Bound<'_, PyAny>,
    b: &Bound<'_, PyAny>,
    files_a: Vec<PyRef<'_, PyCaseFile>>,
    files_b: Vec<PyRef<'_, PyCaseFile>>,
    max_results: Option<usize>,
    max_steps: Option<usize>,
    max_explained: Option<usize>,
    statistics: bool,
    limits_b: Option<(Option<usize>, Option<usize>)>,
) -> PyResult<PyComparator> {
    let limits = run_limits(max_results, max_steps, None);
    let run = PyComparator {
        a: side(a, "a")?,
        b: side(b, "b")?,
        files_a: owned(files_a),
        files_b: owned(files_b),
        limits,
        limits_b: limits_b.map_or(limits, |(max_results, max_steps)| {
            run_limits(max_results, max_steps, None)
        }),
        max_explained,
        statistics,
        comparison: None,
    };
    run.comparator().or_raise(py)?;
    Ok(run)
}

/// One side of a test comparison vector given as JSON text: the rules
/// document, a case file document or `(path, text)` files, and its run
/// limits `(max_results, max_steps)`.
type VectorSide = (
    String,
    Option<String>,
    Vec<(String, String)>,
    Option<usize>,
    Option<usize>,
);

/// Compare the two sides of a test comparison vector, for the conformance
/// runner's JSON route: the comparison's content, as JSON text. Two
/// bundles are compared with the comparison of the bundles; a conflict is
/// raised.
#[pyfunction]
#[pyo3(name = "_test_comparison")]
#[pyo3(signature = (a, b, max_explained=None, cancel_after=None))]
#[allow(clippy::needless_pass_by_value)] // PyO3 extracts tuples by value.
pub(crate) fn py_test_comparison(
    py: Python<'_>,
    a: VectorSide,
    b: VectorSide,
    max_explained: Option<usize>,
    cancel_after: Option<usize>,
) -> PyResult<String> {
    let (doc_a, files_a) = vector_side(py, &a.0, a.1.as_deref(), &a.2)?;
    let (doc_b, files_b) = vector_side(py, &b.0, b.1.as_deref(), &b.2)?;
    let runner_a = vector_runner(&doc_a)?.with_limits(run_limits(a.3, a.4, None));
    let runner_b = vector_runner(&doc_b)?.with_limits(run_limits(b.3, b.4, None));
    let mut comparator = Comparator::new(runner_a, runner_b).or_raise(py)?;
    if let (
        cleanrules::format::Document::Bundle(bundle_a),
        cleanrules::format::Document::Bundle(bundle_b),
    ) = (&doc_a, &doc_b)
    {
        comparator = comparator.with_bundles(bundle_a, bundle_b).or_raise(py)?;
    }
    if let Some(max) = max_explained {
        comparator = comparator.with_max_explained(max);
    }
    let mut asked = 0;
    let comparison = comparator.compare_until(&files_a, &files_b, || {
        asked += 1;
        cancel_after.is_some_and(|after| asked > after)
    });
    Ok(to_string(&write_test_comparison(&comparison)))
}
