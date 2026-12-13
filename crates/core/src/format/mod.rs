//! The JSON format of `spec/json-format.md`: reading and writing documents.

mod audit;
mod bundle;
mod cases;
mod condition;
mod decision;
mod document;
mod error;
mod explain;
mod logic;
mod report;
pub mod result;
mod rules;
mod statistics;
pub(crate) mod table;
pub(crate) mod test_comparison;
pub(crate) mod test_run;
pub mod value;

pub use audit::write_audit;
pub use bundle::write_bundle;
pub use cases::write_cases;
pub use condition::write_node;
pub use document::{
    Document, DocumentFormat, parse_as, read_decision_document, read_decision_document_as,
    read_document, read_document_as, read_parsed_decision_document, read_parsed_document,
    size_limit, too_large, write_audit_as, write_decision_as, write_document, write_document_as,
    write_explanation_as, write_report_as, write_summary_as, write_test_comparison_as,
    write_test_run_as,
};
#[cfg(feature = "yaml")]
pub use document::{read_yaml_decision_document, read_yaml_document};
pub use error::write_error;
pub use explain::{explanation_value, write_explanation, write_summary};
pub use logic::{read_logic, write_logic};
pub use report::write_report;
pub use result::{
    any_result_value, graded_result_value, result_value, write_any_result, write_graded_result,
    write_graded_truth, write_path, write_reason, write_result, write_truth,
};
pub use rules::{write_decision, write_rule, write_ruleset};
pub use statistics::write_statistics;
pub use table::write_table;
pub use test_comparison::{write_compared_item, write_test_comparison};
pub use test_run::{write_case_result, write_test_run};
pub use value::{ValueContext, read_value, write_value};

use crate::ast::Node;
use crate::error::Result;
use crate::json::{Json, Limits};

/// Read a node (a condition or a value) from JSON already parsed, checking its
/// shape and then building it, as inside a document. `pointer` locates it in
/// errors.
///
/// # Errors
///
/// `format_error`, `limit_exceeded` or `expression_error`, as for documents.
pub fn read_node(json: &Json, pointer: &str, limits: &Limits) -> Result<Node> {
    condition::build(condition::shape(json, pointer, 1, limits)?)
}

/// Read a rule set's content (the object under `"ruleset"`) from JSON already
/// parsed, as inside a document. `pointer` locates it in errors.
///
/// # Errors
///
/// As [`read_document`] for a rule set document.
pub fn read_ruleset(json: &Json, pointer: &str, limits: &Limits) -> Result<crate::rules::RuleSet> {
    rules::build_ruleset(rules::shape_ruleset(json, pointer, limits)?)
}
