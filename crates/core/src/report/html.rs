//! The HTML of a report (`spec/presentation.md`, *Report HTML*): one document with
//! no script and no external resource, light and dark, every text from the
//! rules, cases or data escaped. Fixed by snapshot tests.

use std::fmt::Write as _;

use super::text::{part_lines, plural, rules_words, severity_counts, title_line};
use super::{PartStatus, Problems, Report};
use crate::audit::{Audit, CheckStatus, Severity, UndecidedReason};
use crate::cases::compare_text::{
    error_text, item_label, relation_words, side_words, summary_line as comparison_summary,
};
use crate::cases::text::{result_label, summary_line as run_summary};
use crate::cases::{
    CaseResult, CaseStatus, ComparedItem, Mismatch, Missed, SingleOutput, Statistics,
    TestComparison, TestRun,
};
use crate::error::{Error, ErrorCode};
use crate::format::test_run::{mismatch_values, strings, write_output};
use crate::format::write_value;
use crate::json::{Json, Limits, to_string};
use crate::visual::coverage::{
    Drawn, dark_classes, diagram_style, rule_mark, rule_tree, ruleset_diagram, table_grid,
};
use crate::visual::html_text as e;

/// The style of a report, after the diagrams' (`spec/visual.md`, *HTML*):
/// colours as custom properties, with a dark palette for a dark colour
/// scheme.
const STYLE: &str = "\
:root{color-scheme:light dark;--bg:#ffffff;--fg:#202124;--muted:#5f6368;--panel:#f8f9fa;--border:#dadce0;--link:#1a0dab;\
--passed-bg:#e6f4ea;--passed-fg:#0d652d;--failed-bg:#fce8e6;--failed-fg:#a50e0e;--warning-bg:#fef7e0;--warning-fg:#7a4100;\
--info-bg:#e8f0fe;--info-fg:#174ea6;--full-bg:#e6f4ea;--full-line:#1e8e3e;--partial-bg:#fef7e0;--partial-line:#e37400;\
--none-bg:#fce8e6;--none-line:#d93025}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,\"Segoe UI\",Helvetica,Arial,sans-serif}
.report{max-width:1100px;margin:0 auto;padding:24px}
a{color:var(--link)}
h1{font-size:1.6em;margin:0 0 4px}
h2{font-size:1.3em;margin:32px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--border)}
h3{font-size:1.05em;margin:16px 0 6px}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.9em}
pre{background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:8px 12px;overflow-x:auto;white-space:pre-wrap;overflow-wrap:anywhere}
nav ul{list-style:none;padding:0;margin:8px 0;display:flex;flex-wrap:wrap;gap:16px}
table.data{border-collapse:collapse;margin:8px 0;width:100%}
table.data th,table.data td{border:1px solid var(--border);padding:4px 8px;text-align:left;vertical-align:top;overflow-wrap:break-word}
table.data ul{margin:0;padding-left:18px}
table.data thead th{background:var(--panel)}
caption{text-align:left;font-weight:600;padding:4px 0}
.problem{border:1px solid var(--border);border-left-width:6px;border-radius:6px;padding:4px 12px 8px;margin:12px 0;background:var(--panel)}
.problem.failed{border-left-color:var(--failed-fg)}
.problem.passed{border-left-color:var(--passed-fg)}
.problem.neutral{border-left-color:var(--muted)}
.badge{display:inline-block;white-space:nowrap;border:1px solid currentColor;border-radius:10px;padding:0 8px;font-size:0.85em;font-weight:600}
.badge.passed{background:var(--passed-bg);color:var(--passed-fg)}
.badge.failed,.badge.error{background:var(--failed-bg);color:var(--failed-fg)}
.badge.warning{background:var(--warning-bg);color:var(--warning-fg)}
.badge.info{background:var(--info-bg);color:var(--info-fg)}
.badge.neutral{background:var(--panel);color:var(--fg)}
.note{color:var(--muted)}
.diagram{overflow-x:auto;margin:8px 0 16px}
.cleanrules{color:var(--fg)}
.cleanrules .description{color:var(--muted)}
.cleanrules th,.cleanrules td{border-color:var(--border)}
.cleanrules ul.tree ul{border-left-color:var(--border)}
.cleanrules .coverage_full{background:var(--full-bg);border:2px solid var(--full-line)}
.cleanrules .coverage_partial{background:var(--partial-bg);border:2px dashed var(--partial-line)}
.cleanrules .coverage_none{background:var(--none-bg);border:2px dotted var(--none-line)}
.cleanrules .reach{font-weight:600}
";

/// The dark palette: the custom properties, then the diagrams' classes.
const DARK: &str = "\
:root{--bg:#1b1c1e;--fg:#e8eaed;--muted:#bdc1c6;--panel:#26272a;--border:#80868b;--link:#8ab4f8;\
--passed-bg:#0d3b1e;--passed-fg:#a8dab5;--failed-bg:#4a1512;--failed-fg:#f6aea9;--warning-bg:#3d2e00;--warning-fg:#fde293;\
--info-bg:#1a2a44;--info-fg:#aecbfa;--full-bg:#0d3b1e;--full-line:#81c995;--partial-bg:#3d2e00;--partial-line:#fdd663;\
--none-bg:#4a1512;--none-line:#f28b82}
";

/// A JSON value in compact form, escaped, in `<code>`.
fn json(value: &Json) -> String {
    format!("<code>{}</code>", e(&to_string(value)))
}

fn code(text: &str) -> String {
    format!("<code>{}</code>", e(text))
}

fn badge(class: &str, words: &str) -> String {
    format!("<span class=\"badge {class}\">{}</span>", e(words))
}

fn status_badge(status: PartStatus) -> String {
    badge(status.as_str(), status.as_str())
}

/// A table with a caption, a header row and rows of cells already written.
fn table(out: &mut String, caption: &str, headers: &[&str], rows: &[Vec<String>]) {
    let _ = write!(
        out,
        "<table class=\"data\">\n<caption>{}</caption>\n<thead><tr>",
        e(caption)
    );
    for header in headers {
        let _ = write!(out, "<th scope=\"col\">{}</th>", e(header));
    }
    out.push_str("</tr></thead>\n<tbody>\n");
    for row in rows {
        out.push_str("<tr>");
        for (i, cell) in row.iter().enumerate() {
            if i == 0 {
                let _ = write!(out, "<th scope=\"row\">{cell}</th>");
            } else {
                let _ = write!(out, "<td>{cell}</td>");
            }
        }
        out.push_str("</tr>\n");
    }
    out.push_str("</tbody>\n</table>\n");
}

/// The place of a result or item: its path and id, or that its file has
/// no path.
fn place(path: Option<&String>, id: Option<&String>) -> String {
    let label = result_label(path, id);
    if label.is_empty() {
        "(a case file without a path)".to_owned()
    } else {
        e(&label)
    }
}

/// An error: its code, location and message, and its hint.
fn error(out: &mut String, error: &Error) {
    let _ = writeln!(out, "<p>{}</p>", code(&error_text(error)));
    if let Some(hint) = error.hint() {
        let _ = writeln!(out, "<p class=\"note\">hint: {}</p>", e(hint));
    }
}

fn explanation(out: &mut String, summary: &str, text: &str) {
    let _ = writeln!(
        out,
        "<details><summary>{}</summary>\n<pre>{}</pre>\n</details>",
        e(summary),
        e(text.trim_end())
    );
}

fn more_line<T>(out: &mut String, problems: &Problems<'_, T>, one: &str, many: &str) {
    if problems.omitted > 0 {
        let what = if problems.omitted == 1 { one } else { many };
        let _ = writeln!(
            out,
            "<p class=\"note\">{} {what} not shown.</p>",
            problems.omitted
        );
    }
}

/// The report as one HTML document.
pub(super) fn html(report: &Report<'_>, limits: &Limits) -> String {
    let heading = report
        .title()
        .map_or_else(|| "cleanrules report".to_owned(), title_line);
    let heading = heading.as_str();
    let mut out = String::from(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
         <meta name=\"color-scheme\" content=\"light dark\">\n\
         <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">\n",
    );
    let _ = writeln!(out, "<title>{}</title>", e(heading));
    let _ = write!(
        out,
        "<style>\n{}{STYLE}@media (prefers-color-scheme: dark) {{\n{DARK}{}}}\n</style>\n</head>\n<body>\n<div class=\"report\">\n",
        diagram_style(),
        dark_classes()
    );
    header(&mut out, report, heading);
    out.push_str("<main>\n");
    summary(&mut out, report);
    if let Some(run) = report.test_run() {
        tests_section(&mut out, report, run);
    }
    if let Some(comparison) = report.test_comparison() {
        comparison_section(&mut out, report, comparison);
    }
    if let Some(audit) = report.audit() {
        audit_section(&mut out, audit);
    }
    if let Some(statistics) = report.statistics() {
        coverage_section(&mut out, statistics);
    }
    rules_section(&mut out, report, limits);
    out.push_str("</main>\n</div>\n</body>\n</html>\n");
    out
}

fn header(out: &mut String, report: &Report<'_>, heading: &str) {
    let _ = writeln!(out, "<header>\n<h1>{}</h1>", e(heading));
    let _ = writeln!(out, "<p>Report of {}</p>", e(&rules_words(report)));
    let _ = writeln!(
        out,
        "<p>Rule set digest {}</p>",
        code(&report.ruleset_digest().to_string())
    );
    out.push_str("<nav aria-label=\"Sections\"><ul><li><a href=\"#summary\">Summary</a></li>");
    let sections = [
        (report.test_run().is_some(), "test-run", "Test run"),
        (
            report.test_comparison().is_some(),
            "test-comparison",
            "Test comparison",
        ),
        (report.audit().is_some(), "audit", "Audit"),
        (report.statistics().is_some(), "coverage", "Coverage"),
        (true, "rules", "Rules"),
    ];
    for (present, id, name) in sections {
        if present {
            let _ = write!(out, "<li><a href=\"#{id}\">{name}</a></li>");
        }
    }
    out.push_str("</ul></nav>\n</header>\n");
}

fn section(out: &mut String, id: &str, title: &str) {
    let _ = writeln!(
        out,
        "<section id=\"{id}\" aria-labelledby=\"{id}-title\">\n<h2 id=\"{id}-title\">{title}</h2>"
    );
}

fn summary(out: &mut String, report: &Report<'_>) {
    section(out, "summary", "Summary");
    let lines = part_lines(report);
    if lines.is_empty() {
        out.push_str(
            "<p>This report holds no test run, comparison or audit: it shows the rules only.</p>\n",
        );
    } else {
        let rows: Vec<Vec<String>> = lines
            .iter()
            .map(|(part, status, summary)| {
                let anchor = part.replace(' ', "-");
                vec![
                    format!("<a href=\"#{anchor}\">{}</a>", e(part)),
                    status_badge(*status),
                    e(summary),
                ]
            })
            .collect();
        table(out, "Parts", &["Part", "Status", "Summary"], &rows);
        let verdict = if report.passes() {
            PartStatus::Passed
        } else {
            PartStatus::Failed
        };
        let _ = writeln!(
            out,
            "<p>Report: {}{}</p>",
            status_badge(verdict),
            match report.fail_on() {
                Some(severity) if report.audit().is_some() => format!(
                    " <span class=\"note\">(the audit fails at {} or above)</span>",
                    severity.as_str()
                ),
                None if report.audit().is_some() => {
                    " <span class=\"note\">(the audit is shown for information: it has no \
                     threshold)</span>"
                        .to_owned()
                }
                _ => String::new(),
            }
        );
    }
    out.push_str("</section>\n");
}

/// What a side gave, in the cells of a row.
fn outcome_cells(side: &str, outcome: Option<&crate::cases::CaseOutcome>) -> Vec<String> {
    let Some(outcome) = outcome else {
        return vec![
            e(side),
            "<span class=\"note\">no result</span>".to_owned(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
        ];
    };
    let mut cells = vec![e(side), e(outcome.status.as_str())];
    match &outcome.decision {
        Some(decision) => {
            cells.push(json(&strings(&decision.selected)));
            cells.push(match &decision.output {
                SingleOutput::Output(map) => json(&write_output(map)),
                SingleOutput::NothingSelected => json(&Json::Null),
                SingleOutput::NoSingleOutput => format!(
                    "outputs {}",
                    json(&Json::Array(
                        decision.outputs.iter().map(write_output).collect()
                    ))
                ),
            });
            cells.push(json(&strings(&decision.unknown)));
        }
        None => cells.extend([String::new(), String::new(), String::new()]),
    }
    cells.push(
        outcome
            .error
            .as_ref()
            .map(|error| code(&error_text(error)))
            .unwrap_or_default(),
    );
    cells
}

fn item_article(out: &mut String, item: &ComparedItem) {
    let label = item_label(item);
    let (class, badge_class) = match (item.kind.is_change(), item.expected) {
        (true, Some(true)) => ("passed", "passed"),
        (true, _) => ("failed", "failed"),
        (false, _) => ("neutral", "neutral"),
    };
    let _ = writeln!(
        out,
        "<article class=\"problem {class}\">\n<h3>{} {}</h3>",
        badge(badge_class, &label.to_ascii_lowercase()),
        place(item.path.as_ref(), item.id.as_ref())
    );
    if item.kind.is_change() {
        let parts: Vec<&str> = item.differences.iter().map(|p| p.as_str()).collect();
        let _ = writeln!(
            out,
            "<p>Change {} in {}</p>",
            code(item.kind.as_str()),
            e(&parts.join(", "))
        );
        let why = if item.id.is_none() {
            Some("a case file has no expectation".to_owned())
        } else if item.unstated.contains(&crate::cases::Unstated::Status) {
            Some("b did not pass its case".to_owned())
        } else if item.unstated.is_empty() {
            None
        } else {
            let parts: Vec<&str> = item.unstated.iter().map(|why| why.as_str()).collect();
            Some(format!(
                "b's expectation does not check: {}",
                parts.join(", ")
            ))
        };
        if let Some(why) = why {
            let _ = writeln!(out, "<p>Unexpected: {}</p>", e(&why));
        }
    }
    let rows = vec![
        outcome_cells("a", item.a.as_ref()),
        outcome_cells("b", item.b.as_ref()),
    ];
    table(
        out,
        "What each side gave",
        &["Side", "Status", "Selected", "Output", "Unknown", "Error"],
        &rows,
    );
    for (side, outcome) in [("a", &item.a), ("b", &item.b)] {
        if let Some(text) = outcome.as_ref().and_then(|o| o.explanation_text.as_ref()) {
            explanation(out, &format!("Explanation of {side}"), text);
        }
    }
    out.push_str("</article>\n");
}

/// The table of a comparison's two sides: what each ran and its results.
fn sides_table(out: &mut String, comparison: &TestComparison) {
    let sides: Vec<Vec<String>> = [("a", &comparison.a), ("b", &comparison.b)]
        .into_iter()
        .map(|(name, run)| {
            let summary = &run.summary;
            let mut results = format!(
                "{}: {} passed, {} failed, {}",
                plural(summary.total(), "result", "results"),
                summary.passed,
                summary.failed,
                plural(summary.error, "error", "errors")
            );
            if let Some(interrupted) = summary.interrupted {
                let _ = write!(
                    results,
                    "; partial: interrupted by {}, {} not run",
                    interrupted.reason.as_str(),
                    interrupted.remaining
                );
            }
            vec![
                e(name),
                e(&side_words(run)),
                code(&run.ruleset_digest.to_string()),
                e(&results),
            ]
        })
        .collect();
    table(
        out,
        "Sides",
        &["Side", "Rules", "Rule set digest", "Results"],
        &sides,
    );
}

fn comparison_section(out: &mut String, report: &Report<'_>, comparison: &TestComparison) {
    section(out, "test-comparison", "Test comparison");
    let _ = writeln!(
        out,
        "<p>Relation: {} ({})</p>",
        e(relation_words(comparison.relation)),
        code(comparison.relation.as_str())
    );
    if let Some(bundles) = &comparison.bundles {
        let what = if bundles.is_identical() {
            "identical".to_owned()
        } else {
            let differences: Vec<&str> = bundles.differences().iter().map(|d| d.as_str()).collect();
            format!("differences {}", differences.join(", "))
        };
        let _ = writeln!(
            out,
            "<p>Bundles: {}, {}</p>",
            code(bundles.relation().as_str()),
            e(&what)
        );
    }
    let limits: Vec<String> = comparison
        .engine_limit_differences()
        .into_iter()
        .map(|(limit, a, b)| format!("{} a {a}, b {b}", limit.as_str()))
        .collect();
    if !limits.is_empty() {
        let _ = writeln!(
            out,
            "<p>Engine limits differ: {}</p>",
            e(&limits.join("; "))
        );
    }
    if comparison.relation == crate::bundle::Relation::OtherRulesOtherEngine {
        out.push_str(
            "<p class=\"note\">Both the rules and the engine differ, so a change may come from either.</p>\n",
        );
    }
    sides_table(out, comparison);
    let _ = writeln!(out, "<p>{}</p>", e(&comparison_summary(comparison)));
    if let Some(items) = report.test_comparison_problems() {
        for item in &items.detailed {
            item_article(out, item);
        }
        if !items.listed.is_empty() {
            let rows: Vec<Vec<String>> = items
                .listed
                .iter()
                .map(|item| {
                    let parts: Vec<&str> =
                        item.differences.iter().map(|part| part.as_str()).collect();
                    vec![
                        e(&item_label(item).to_ascii_lowercase()),
                        place(item.path.as_ref(), item.id.as_ref()),
                        if item.kind.is_change() {
                            code(item.kind.as_str())
                        } else {
                            String::new()
                        },
                        e(&parts.join(", ")),
                    ]
                })
                .collect();
            table(
                out,
                &format!("More items ({})", items.listed.len()),
                &["Item", "Case", "Change", "Differences"],
                &rows,
            );
        }
        more_line(out, &items, "more item", "more items");
    }
    out.push_str("</section>\n");
}

fn mismatch_rows(result: &CaseResult) -> Vec<Vec<String>> {
    result
        .mismatches
        .iter()
        .map(|mismatch| {
            let key = e(mismatch.key().as_str());
            if let Mismatch::Error { expected, actual } = mismatch {
                let actual = match actual {
                    Some(error) => code(&error_text(error)),
                    None => "no error".to_owned(),
                };
                return vec![key, code(expected.as_str()), actual];
            }
            let (expected, actual) = mismatch_values(mismatch);
            let actual = match actual {
                Some(actual) => json(&actual),
                None => e(&mismatch.reason().unwrap_or_default()),
            };
            vec![key, json(&expected), actual]
        })
        .collect()
}

fn tests_section(out: &mut String, report: &Report<'_>, run: &TestRun) {
    section(out, "test-run", "Test run");
    let _ = writeln!(out, "<p>{}</p>", e(&run_summary(run)));
    if let Some(interrupted) = run.summary.interrupted {
        let _ = writeln!(
            out,
            "<p>Partial run: interrupted by {}, {} not run.</p>",
            code(interrupted.reason.as_str()),
            interrupted.remaining
        );
    }
    if run.files.is_empty() {
        out.push_str("<p class=\"note\">No case files.</p>\n");
    }
    if let Some(results) = report.test_run_problems() {
        for result in &results.detailed {
            let status = result.status.as_str();
            let _ = writeln!(
                out,
                "<article class=\"problem failed\">\n<h3>{} {}</h3>",
                badge(
                    if result.status == CaseStatus::Error {
                        "error"
                    } else {
                        "failed"
                    },
                    status
                ),
                place(result.path.as_ref(), result.id.as_ref())
            );
            if !result.mismatches.is_empty() {
                table(
                    out,
                    "Mismatches",
                    &["Key", "Expected", "Actual"],
                    &mismatch_rows(result),
                );
            }
            if let Some(err) = &result.error {
                error(out, err);
            }
            if let Some(text) = &result.explanation_text {
                explanation(out, "Explanation", text);
            }
            out.push_str("</article>\n");
        }
        if !results.listed.is_empty() {
            let rows: Vec<Vec<String>> = results
                .listed
                .iter()
                .map(|result| {
                    let what = result.error.as_ref().map_or_else(
                        || {
                            let keys: Vec<&str> =
                                result.mismatches.iter().map(|m| m.key().as_str()).collect();
                            e(&keys.join(", "))
                        },
                        |error| code(error.code().as_str()),
                    );
                    vec![
                        e(result.status.as_str()),
                        place(result.path.as_ref(), result.id.as_ref()),
                        what,
                    ]
                })
                .collect();
            table(
                out,
                &format!("More results ({})", results.listed.len()),
                &["Status", "Case", "Keys or error"],
                &rows,
            );
        }
        more_line(out, &results, "more result", "more results");
    }
    out.push_str("</section>\n");
}

fn audit_section(out: &mut String, audit: &Audit) {
    section(out, "audit", "Audit");
    let _ = writeln!(out, "<p>{}</p>", e(&severity_counts(audit)));
    if audit.diagnostics.is_empty() {
        out.push_str("<p>No findings.</p>\n");
    } else {
        let rows: Vec<Vec<String>> = audit
            .diagnostics
            .iter()
            .map(|d| {
                let class = match d.severity {
                    Severity::Error => "error",
                    Severity::Warning => "warning",
                    Severity::Info => "info",
                };
                let mut place = Vec::new();
                if let Some(pointer) = &d.pointer {
                    place.push(format!("at {}", code(&audit.place(pointer))));
                }
                if let Some(path) = &d.path {
                    place.push(format!("field {}", code(&crate::text::path(path))));
                }
                if !d.groups.is_empty() {
                    let groups: Vec<&str> = d.groups.iter().map(|g| g.as_str()).collect();
                    place.push(format!("groups {}", e(&groups.join(", "))));
                }
                if let Some(witness) = &d.witness {
                    place.push(format!("witness {}", json(&write_value(witness))));
                }
                vec![
                    badge(class, d.severity.as_str()),
                    code(d.code.as_str()),
                    e(&d.rules.join(", ")),
                    e(&d.message),
                    place.join("<br>"),
                ]
            })
            .collect();
        table(
            out,
            "Diagnostics",
            &["Severity", "Code", "Rules", "Message", "Where"],
            &rows,
        );
    }
    let checks: Vec<Vec<String>> = audit
        .checks
        .iter()
        .map(|c| {
            let status = match c.status {
                CheckStatus::NotApplicable => "not applicable",
                other => other.as_str(),
            };
            vec![code(c.check.as_str()), e(status)]
        })
        .collect();
    table(out, "Checks", &["Check", "Status"], &checks);
    if !audit.not_modelled.is_empty() {
        let rows: Vec<Vec<String>> = audit
            .not_modelled
            .iter()
            .map(|n| {
                vec![
                    e(&n.rule),
                    code(n.op),
                    code(&audit.place(&n.pointer)),
                    n.limit.map(|l| code(l.as_str())).unwrap_or_default(),
                ]
            })
            .collect();
        table(
            out,
            &format!("Not modelled ({})", rows.len()),
            &["Rule", "Test", "Where", "Limit"],
            &rows,
        );
    }
    if !audit.undecided.is_empty() {
        let rows: Vec<Vec<String>> = audit
            .undecided
            .iter()
            .map(|u| {
                let mut reason = code(u.reason.as_str());
                if let UndecidedReason::Limit(limit) = u.reason {
                    let _ = write!(reason, " ({})", code(limit.as_str()));
                }
                if let Some(remaining) = u.remaining {
                    let _ = write!(reason, ", {remaining} not reached");
                }
                vec![code(u.check.as_str()), e(&u.rules.join(", ")), reason]
            })
            .collect();
        table(
            out,
            &format!("Undecided ({})", rows.len()),
            &["Check", "Rules", "Reason"],
            &rows,
        );
    }
    out.push_str("</section>\n");
}

/// An item a measure missed, in words, with its pointer.
fn missed(statistics: &Statistics, item: &Missed) -> String {
    match item {
        Missed::Rule { rule, pointer } => format!("{} {}", e(rule), code(pointer)),
        Missed::Condition { rule, pointer } => {
            let condition = statistics
                .rules
                .iter()
                .flat_map(|r| r.conditions.iter())
                .find(|c| &c.pointer == pointer);
            let op = condition.map(|c| c.op).unwrap_or_default();
            let header = condition
                .and_then(crate::cases::ConditionStatistics::column)
                .and_then(|c| statistics.input_header(c));
            match header {
                Some(header) => format!(
                    "{} at row {}, input {} ({})",
                    code(op),
                    e(rule),
                    e(header),
                    code(pointer)
                ),
                None => format!("{} {} at {}", e(rule), code(op), code(pointer)),
            }
        }
        Missed::OutputValue { output, value, .. } => {
            format!("{} = {}", e(output), json(&write_value(value)))
        }
    }
}

fn coverage_section(out: &mut String, statistics: &Statistics) {
    section(out, "coverage", "Coverage");
    let _ = writeln!(
        out,
        "<p>{}, {}.</p>",
        plural(statistics.cases, "case", "cases"),
        plural(statistics.decisions, "decision", "decisions")
    );
    let rows: Vec<Vec<String>> = statistics
        .coverage()
        .iter()
        .map(|measure| {
            let missed_items = if measure.missed.is_empty() {
                String::new()
            } else {
                let items: Vec<String> = measure
                    .missed
                    .iter()
                    .map(|item| format!("<li>{}</li>", missed(statistics, item)))
                    .collect();
                format!("<ul>{}</ul>", items.concat())
            };
            let status = if measure.covered == measure.total {
                badge("passed", "all")
            } else {
                badge("warning", "some missed")
            };
            vec![
                e(measure.measure.words()),
                format!("{} of {} {status}", measure.covered, measure.total),
                if measure.unreachable > 0 {
                    measure.unreachable.to_string()
                } else {
                    String::new()
                },
                missed_items,
            ]
        })
        .collect();
    table(
        out,
        "Coverage by measure",
        &["Measure", "Covered", "Unreachable", "Missed"],
        &rows,
    );
    let rules: Vec<Vec<String>> = statistics
        .rules
        .iter()
        .map(|rule| {
            let mark = rule_mark(rule);
            vec![
                e(&rule.name),
                rule.selected.to_string(),
                rule.fired.to_string(),
                rule.not_fired.to_string(),
                rule.unknown.to_string(),
                format!(
                    "<span class=\"badge {}\">{}</span>",
                    match mark.reach {
                        crate::visual::coverage::Reach::Covered => "passed",
                        crate::visual::coverage::Reach::Partly => "warning",
                        crate::visual::coverage::Reach::Not => "failed",
                    },
                    e(&mark.words)
                ),
            ]
        })
        .collect();
    table(
        out,
        "Rules",
        &[
            "Rule",
            "Selected",
            "Fired",
            "Not fired",
            "Unknown",
            "Coverage",
        ],
        &rules,
    );
    for output in statistics.outputs.iter().flatten() {
        let rows: Vec<Vec<String>> = output
            .values
            .iter()
            .map(|v| vec![json(&write_value(&v.value)), v.selected.to_string()])
            .collect();
        table(
            out,
            &format!("Values of the output {}", output.output),
            &["Value", "Selected"],
            &rows,
        );
    }
    out.push_str("</section>\n");
}

/// Write a diagram drawn within what is left of the bound, and count it;
/// or, when it would pass the bound, the note that says the diagrams from
/// it on are left out, and `false`.
fn draw(out: &mut String, drawn: crate::Result<Drawn>, left: &mut usize, bound: usize) -> bool {
    match drawn {
        Ok(drawn) => {
            *left = left.saturating_sub(drawn.elements);
            let _ = write!(out, "<div class=\"diagram\">\n{}</div>\n", drawn.html);
            true
        }
        Err(problem) if problem.code() != ErrorCode::LimitExceeded => {
            // Not the bound: the diagram cannot be drawn, and says why.
            let _ = writeln!(
                out,
                "<p class=\"note\">This diagram cannot be drawn: {}</p>",
                code(&error_text(&problem))
            );
            true
        }
        Err(_) => {
            let _ = writeln!(
                out,
                "<p class=\"note\">The diagrams from here on are left out: together they \
             have more than {bound} elements (max_diagram_size). Draw a part of the rules \
             with cleanrules draw, or raise the limit.</p>"
            );
            false
        }
    }
}

/// The diagrams, each drawn within what is left of `max_diagram_size`; the
/// first that would pass it, and those after it, are left out with a note.
fn rules_section(out: &mut String, report: &Report<'_>, limits: &Limits) {
    section(out, "rules", "Rules");
    let statistics = report.statistics();
    if statistics.is_some() {
        out.push_str(
            "<p class=\"note\">Rules and conditions are marked with their counts and coverage: \
             covered (solid border), partly covered (dashed) or not covered (dotted).</p>\n",
        );
    }
    let bound = limits.max_diagram_size;
    let mut left = bound;
    let within = |left: usize| {
        let mut bounded = *limits;
        bounded.max_diagram_size = left;
        bounded
    };
    if let Some(table) = report.table() {
        out.push_str("<h3>Decision table</h3>\n");
        let drawn = table_grid(table, statistics, &within(left));
        draw(out, drawn, &mut left, bound);
        out.push_str("</section>\n");
        return;
    }
    let ruleset = report.ruleset();
    out.push_str("<h3>Rule set</h3>\n");
    let drawn = ruleset_diagram(ruleset, &within(left));
    if draw(out, drawn, &mut left, bound) {
        for (i, rule) in ruleset.rules().iter().enumerate() {
            // Found by pointer: the statistics point into the bundle when
            // they are of its own cases (`Report::pointer_prefix`).
            let at = format!("{}/ruleset/rules/{i}", report.pointer_prefix());
            let rule_statistics = statistics.and_then(|s| s.rules.iter().find(|r| r.pointer == at));
            let _ = writeln!(out, "<h3>Rule {}</h3>", e(rule.name()));
            let drawn = rule_tree(rule, rule_statistics, &within(left));
            if !draw(out, drawn, &mut left, bound) {
                break;
            }
        }
    }
    out.push_str("</section>\n");
}
