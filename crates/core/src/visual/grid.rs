//! A decision table's grid in HTML (`spec/visual.md`, *Decision tables*).

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::coverage::{condition_mark, rule_mark};
use super::model::{Class, Kind, line, too_large};
use super::render::{html_description, html_text, table_div};
use crate::cases::{RuleStatistics, Statistics};
use crate::error::{Error, ErrorCode, Result};
use crate::explain::Status;
use crate::explain::statuses;
use crate::explain::text::status;
use crate::json::Limits;
use crate::rules::Decision;
use crate::table::csv::output_header;
use crate::table::{DecisionTable, label};
use crate::text::{cell_text, table_text};

/// The status of each row's rule, in row order, or `decision_mismatch` when
/// the decision's rules are not the table's: another count, or a row whose
/// rule the decision lacks, named in the message.
fn row_statuses(table: &DecisionTable, decision: &Decision<'_>) -> Result<Vec<Status>> {
    let results = decision.results();
    let by_name: BTreeMap<&str, Status> = results
        .iter()
        .map(|r| r.rule.name())
        .zip(statuses(decision))
        .collect();
    let rows = table.rows();
    let mismatch = |why: String| {
        Error::new(
            ErrorCode::DecisionMismatch,
            format!("the decision is not of this table's rule set: {why}"),
        )
        .with_hint("draw the table with a decision of the rule set it compiles into")
    };
    let mut found = Vec::with_capacity(rows.len());
    for (r, row) in rows.iter().enumerate() {
        let name = label(r, row);
        match by_name.get(name.as_str()) {
            Some(&status) => found.push(status),
            None => {
                return Err(mismatch(format!(
                    "it has no rule {name:?}, the rule of row {}",
                    r + 1
                )));
            }
        }
    }
    if results.len() != rows.len() {
        return Err(mismatch(format!(
            "it has {} rules, and the table {} rows",
            results.len(),
            rows.len()
        )));
    }
    Ok(found)
}

/// A cell: a column header (`th`, with its scope) or data (`td`), its
/// text bounded and escaped.
fn cell(out: &mut String, tag: &str, text: &str) {
    let scope = if tag == "th" { " scope=\"col\"" } else { "" };
    let _ = write!(out, "<{tag}{scope}>{}</{tag}>", html_text(&line(text)));
}

/// What a grid's rows are marked with.
enum Marks<'a> {
    /// Nothing.
    Plain,
    /// The status of each row's rule in a decision.
    Statuses(Vec<Status>),
    /// The counts and coverage of a run's statistics.
    Coverage(&'a Statistics),
}

/// The columns of a grid: the rule, the marks, the priority, the inputs,
/// the outputs and the description.
fn column_count(table: &DecisionTable, marks: usize) -> usize {
    let rows = table.rows();
    1 + marks
        + usize::from(rows.iter().any(|r| r.priority.is_some()))
        + table.inputs().len()
        + table.outputs().len()
        + usize::from(rows.iter().any(|r| r.description.is_some()))
}

/// The header and cells of a grid with a report's coverage, which has five
/// more columns (`spec/presentation.md`, *Report diagrams*), or without marks.
pub(super) fn cell_count(table: &DecisionTable, coverage: bool) -> usize {
    let marks = if coverage { COVERAGE_HEADERS.len() } else { 0 };
    (table.rows().len() + 1).saturating_mul(column_count(table, marks))
}

/// The headers of the columns of a grid's coverage.
const COVERAGE_HEADERS: [&str; 5] = ["COVERAGE", "SELECTED", "FIRED", "NOT FIRED", "UNKNOWN"];

/// The grid in its `div`.
pub(super) fn grid(
    table: &DecisionTable,
    decision: Option<&Decision<'_>>,
    limits: &Limits,
) -> Result<String> {
    let marks = match decision {
        Some(decision) => Marks::Statuses(row_statuses(table, decision)?),
        None => Marks::Plain,
    };
    marked_grid(table, &marks, limits)
}

/// The grid in its `div`, with each row and input cell marked by the counts
/// and coverage of `statistics`, found by their pointers (`spec/presentation.md`,
/// *Report diagrams*).
pub(super) fn coverage_grid(
    table: &DecisionTable,
    statistics: &Statistics,
    limits: &Limits,
) -> Result<String> {
    marked_grid(table, &Marks::Coverage(statistics), limits)
}

fn marked_grid(table: &DecisionTable, marks: &Marks<'_>, limits: &Limits) -> Result<String> {
    let rows = table.rows();
    let ranked = rows.iter().any(|r| r.priority.is_some());
    let described = rows.iter().any(|r| r.description.is_some());
    let mark_columns = match marks {
        Marks::Plain => 0,
        Marks::Statuses(_) => 1,
        Marks::Coverage(_) => COVERAGE_HEADERS.len(),
    };
    let columns = column_count(table, mark_columns);
    // Counted before anything is written: the header and every cell.
    let limit = limits.max_diagram_size;
    if (rows.len() + 1).saturating_mul(columns) > limit {
        return Err(too_large(Kind::Table, limit));
    }
    // Each row's rule, by its row, for the coverage.
    let by_row: BTreeMap<usize, &RuleStatistics> = match marks {
        Marks::Coverage(statistics) => statistics
            .rules
            .iter()
            .filter_map(|rule| rule.row.map(|r| (r, rule)))
            .collect(),
        _ => BTreeMap::new(),
    };
    let mut out = grid_head(table, marks, ranked, described);
    for (r, row) in rows.iter().enumerate() {
        let rule = by_row.get(&r).copied();
        let rule_mark = rule.map(rule_mark);
        match (marks, &rule_mark) {
            (Marks::Statuses(statuses), _) => {
                let class = Class::of_status(statuses[r]);
                let _ = write!(
                    out,
                    "<tr class=\"{}\" style=\"{}\">",
                    class.name(),
                    class.css()
                );
            }
            (Marks::Coverage(_), Some(mark)) => {
                let _ = write!(out, "<tr class=\"{}\">", mark.reach.class());
            }
            _ => out.push_str("<tr>"),
        }
        let _ = write!(
            out,
            "<th scope=\"row\">{}</th>",
            html_text(&line(&label(r, row)))
        );
        match (marks, rule, &rule_mark) {
            (Marks::Statuses(statuses), _, _) => cell(&mut out, "td", status(statuses[r]).1),
            (Marks::Coverage(_), Some(rule), Some(mark)) => {
                cell(&mut out, "td", &mark.words);
                for count in [rule.selected, rule.fired, rule.not_fired, rule.unknown] {
                    cell(&mut out, "td", &count.to_string());
                }
            }
            (Marks::Coverage(_), _, _) => {
                for _ in COVERAGE_HEADERS {
                    cell(&mut out, "td", "");
                }
            }
            (Marks::Plain, _, _) => {}
        }
        if ranked {
            let priority = row.priority.map(|p| p.to_string()).unwrap_or_default();
            cell(&mut out, "td", &priority);
        }
        input_cells(&mut out, table, row, rule);
        for output in &row.outputs {
            cell(
                &mut out,
                "td",
                &output.as_ref().map(table_text).unwrap_or_default(),
            );
        }
        if described {
            let _ = write!(
                out,
                "<td class=\"description\">{}</td>",
                row.description
                    .as_deref()
                    .map(html_description)
                    .unwrap_or_default()
            );
        }
        out.push_str("</tr>\n");
    }
    out.push_str("</tbody>\n</table>\n");
    Ok(table_div(&out))
}

/// The input cells of a row, each marked by the coverage of its condition
/// when the rule has statistics.
fn input_cells(
    out: &mut String,
    table: &DecisionTable,
    row: &crate::table::TableRow,
    rule: Option<&RuleStatistics>,
) {
    for (c, (input, subject)) in row.inputs.iter().zip(table.inputs()).enumerate() {
        // A table refuses, when it is built, an input cell with no cell
        // text (`spec/tables.md`, *Canonical text*), so the fallback, the
        // whole condition, is never written.
        let text = input.as_ref().map_or_else(
            || "-".to_owned(),
            |c| cell_text(c, subject).unwrap_or_else(|| c.to_string()),
        );
        let condition = rule.and_then(|rule| {
            let at = format!("{}/inputs/{c}", rule.pointer);
            rule.conditions
                .iter()
                .find(|condition| condition.pointer == at)
        });
        // The counts are those of the cell's test (`spec/tests.md`,
        // *Conditions*): under a `NOT`, the test below it, which the marks
        // name, so that `NOT IN` does not read as its own counts.
        let mark = condition.map(|condition| {
            let mark = condition_mark(condition);
            match input {
                Some(node) if node.tag() != condition.op => named(mark, condition.op),
                _ => mark,
            }
        });
        match mark {
            Some(mark) => {
                let _ = write!(
                    out,
                    "<td class=\"{}\">{}<div class=\"counts\">{}</div><div class=\"reach\">{}</div></td>",
                    mark.reach.class(),
                    html_text(&line(&text)),
                    html_text(&mark.counts),
                    html_text(&mark.words)
                );
            }
            None => cell(out, "td", &text),
        }
    }
}

/// A mark whose counts and missed outcomes are of the test `op` under the
/// cell's `NOT`: `in: true 1, …`, `missed: in false`.
fn named(mut mark: super::coverage::CoverageMark, op: &str) -> super::coverage::CoverageMark {
    mark.counts = format!("{op}: {}", mark.counts);
    if let Some(at) = mark.words.find("missed: ") {
        let (reach, missed) = mark.words.split_at(at + "missed: ".len());
        let missed: Vec<String> = missed.split(", ").map(|m| format!("{op} {m}")).collect();
        mark.words = format!("{reach}{}", missed.join(", "));
    }
    mark
}

/// The opening of a grid: its caption and its header row.
fn grid_head(table: &DecisionTable, marks: &Marks<'_>, ranked: bool, described: bool) -> String {
    let config = table.config();
    let mut caption = format!("HIT POLICY {}", config.hit_policy.as_str());
    if let Some(aggregate) = config.aggregate {
        let _ = write!(caption, " AGGREGATE {}", aggregate.as_str());
    }
    let mut out = format!(
        "<table class=\"grid\">\n<caption>{}</caption>\n<thead><tr>",
        html_text(&line(&caption))
    );
    cell(&mut out, "th", "RULE");
    match marks {
        Marks::Plain => {}
        Marks::Statuses(_) => cell(&mut out, "th", "STATUS"),
        Marks::Coverage(_) => {
            for header in COVERAGE_HEADERS {
                cell(&mut out, "th", header);
            }
        }
    }
    if ranked {
        cell(&mut out, "th", "PRIORITY");
    }
    for input in table.inputs() {
        cell(&mut out, "th", &table_text(input));
    }
    for output in table.outputs() {
        cell(&mut out, "th", &output_header(output));
    }
    if described {
        cell(&mut out, "th", "DESCRIPTION");
    }
    out.push_str("</tr></thead>\n<tbody>\n");
    out
}
