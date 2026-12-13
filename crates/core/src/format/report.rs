//! The JSON form of a report (`spec/presentation.md`, *Report JSON*), output only.

use super::test_comparison::write_test_comparison_with;
use super::test_run::{number, string, strings, write_test_run_with};
use crate::cases::{CaseResult, CaseStatus, ComparedItem};
use crate::format::write_audit;
use crate::json::Json;
use crate::report::{Problems, Report};

/// The content of a report document: the object under `"report"`.
#[must_use]
pub fn write_report(report: &Report<'_>) -> Json {
    let mut members = Vec::new();
    if let Some(title) = report.title() {
        members.push(("title".to_owned(), string(title)));
    }
    let ruleset = report.ruleset();
    let hit_policy = match report.table() {
        Some(table) => table.config().hit_policy.as_str(),
        None => ruleset.hit_policy().as_str(),
    };
    members.push(("source".into(), string(report.source().as_str())));
    members.push(("hit_policy".into(), string(hit_policy)));
    if let Some(aggregate) = ruleset.aggregate() {
        members.push(("aggregate".into(), string(aggregate.as_str())));
    }
    members.push(("logic".into(), string(ruleset.logic().as_str())));
    if ruleset.strict() {
        members.push(("strict".into(), Json::Bool(true)));
    }
    members.push((
        "ruleset_digest".into(),
        string(&report.ruleset_digest().to_string()),
    ));
    if let Some((id, revision)) = report.bundle() {
        members.push((
            "bundle".into(),
            Json::Object(vec![
                ("id".into(), string(id.as_str())),
                ("revision".into(), string(revision.as_str())),
            ]),
        ));
    }
    members.push((
        "fail_on".into(),
        report
            .fail_on()
            .map_or(Json::Null, |severity| string(severity.as_str())),
    ));
    let limits = report.limits();
    members.push((
        "limits".into(),
        Json::Object(vec![
            ("max_details".into(), number(limits.max_details)),
            ("max_listed".into(), number(limits.max_listed)),
        ]),
    ));
    let mut status = Vec::new();
    for (part, part_status) in [
        ("test_run", report.test_run_status()),
        ("test_comparison", report.test_comparison_status()),
        ("audit", report.audit_status()),
    ] {
        if let Some(part_status) = part_status {
            status.push((part.to_owned(), string(part_status.as_str())));
        }
    }
    status.push(("passes".to_owned(), Json::Bool(report.passes())));
    members.push(("status".into(), Json::Object(status)));
    if let (Some(run), Some(results)) = (report.test_run(), report.test_run_problems()) {
        members.push((
            "test_run".into(),
            write_test_run_with(run, results.detailed.iter().copied()),
        ));
        members.push(("more_results".into(), write_more(&results, listed_result)));
    }
    if let (Some(comparison), Some(items)) =
        (report.test_comparison(), report.test_comparison_problems())
    {
        members.push((
            "test_comparison".into(),
            write_test_comparison_with(comparison, items.detailed.iter().copied()),
        ));
        members.push(("more_items".into(), write_more(&items, listed_item)));
    }
    if let Some(audit) = report.audit() {
        members.push(("audit".into(), write_audit(audit)));
    }
    Json::Object(members)
}

fn write_more<T>(problems: &Problems<'_, T>, listed: impl Fn(&T) -> Json) -> Json {
    Json::Object(vec![
        (
            "listed".into(),
            Json::Array(problems.listed.iter().map(|p| listed(p)).collect()),
        ),
        ("omitted".into(), number(problems.omitted)),
    ])
}

fn place(path: Option<&String>, id: Option<&String>) -> Vec<(String, Json)> {
    let mut members = Vec::new();
    if let Some(path) = path {
        members.push(("path".to_owned(), string(path)));
    }
    if let Some(id) = id {
        members.push(("id".to_owned(), string(id)));
    }
    members
}

/// A listed result: its place, status, and mismatch keys or error code.
fn listed_result(result: &CaseResult) -> Json {
    let mut members = place(result.path.as_ref(), result.id.as_ref());
    members.push(("status".into(), string(result.status.as_str())));
    if result.status == CaseStatus::Failed {
        members.push((
            "keys".into(),
            strings(result.mismatches.iter().map(|m| m.key().as_str())),
        ));
    }
    if let (CaseStatus::Error, Some(error)) = (result.status, &result.error) {
        members.push(("code".into(), string(error.code().as_str())));
    }
    Json::Object(members)
}

/// A listed item: its place, kind, and whether a change is expected and
/// what differs.
fn listed_item(item: &ComparedItem) -> Json {
    let mut members = place(item.path.as_ref(), item.id.as_ref());
    members.push(("change".into(), string(item.kind.as_str())));
    if let Some(expected) = item.expected {
        members.push(("expected".into(), Json::Bool(expected)));
        members.push((
            "differences".into(),
            strings(item.differences.iter().map(|part| part.as_str())),
        ));
    }
    Json::Object(members)
}
