//! The diagrams of a report (`spec/presentation.md`, *Report diagrams*): a rule's
//! tree and a decision table's grid, drawn as `spec/visual.md` draws them in
//! HTML, with each rule and condition marked by the counts and the coverage
//! of a run's statistics, found by their pointers; and the dark palette of
//! the diagrams' classes.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::model::{self, Class, Diagram};
use super::render::{html_description, html_text, node_box, rule_table, style, tree_with, wrap};
use crate::ast::{Expr, Node};
use crate::cases::{ConditionStatistics, RuleStatistics, Statistics};
use crate::error::Result;
use crate::json::Limits;
use crate::logic::Truth;
use crate::rules::{Rule, RuleSet};
use crate::table::DecisionTable;

/// How much of its outcomes an item reached (`spec/presentation.md`, *Report
/// diagrams*).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Reach {
    /// Every outcome it can have.
    Covered,
    /// Some of them.
    Partly,
    /// None of them.
    Not,
}

impl Reach {
    /// The class of the element that shows it.
    pub(crate) fn class(self) -> &'static str {
        match self {
            Reach::Covered => "coverage_full",
            Reach::Partly => "coverage_partial",
            Reach::Not => "coverage_none",
        }
    }

    /// Its words.
    pub(crate) fn words(self) -> &'static str {
        match self {
            Reach::Covered => "covered",
            Reach::Partly => "partly covered",
            Reach::Not => "not covered",
        }
    }
}

/// What a rule or a condition is marked with: its reach, its counts and its
/// reach in words, with what it missed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CoverageMark {
    pub(crate) reach: Reach,
    pub(crate) counts: String,
    pub(crate) words: String,
}

/// The mark of two outcomes, each with its name, its count, and whether a
/// constant item can have it.
fn mark(outcomes: [(&str, usize, bool); 2], counts: String) -> CoverageMark {
    let needed: Vec<&(&str, usize, bool)> = outcomes.iter().filter(|o| o.2).collect();
    let missed: Vec<&str> = needed.iter().filter(|o| o.1 == 0).map(|o| o.0).collect();
    let reach = if missed.is_empty() {
        Reach::Covered
    } else if missed.len() < needed.len() {
        Reach::Partly
    } else {
        Reach::Not
    };
    let words = if missed.is_empty() {
        reach.words().to_owned()
    } else {
        format!("{}, missed: {}", reach.words(), missed.join(", "))
    };
    CoverageMark {
        reach,
        counts,
        words,
    }
}

/// The mark of a rule: fired, and not fired.
pub(crate) fn rule_mark(rule: &RuleStatistics) -> CoverageMark {
    let constant = rule.constant();
    mark(
        [
            (
                "fired",
                rule.fired,
                matches!(constant, None | Some(Truth::True)),
            ),
            (
                "not fired",
                rule.not_fired,
                matches!(constant, None | Some(Truth::False)),
            ),
        ],
        format!(
            "selected {}, fired {}, not fired {}, unknown {}",
            rule.selected, rule.fired, rule.not_fired, rule.unknown
        ),
    )
}

/// The mark of a condition: true, and false.
pub(crate) fn condition_mark(condition: &ConditionStatistics) -> CoverageMark {
    let constant = condition.constant();
    mark(
        [
            (
                "true",
                condition.true_count,
                matches!(constant, None | Some(Truth::True)),
            ),
            (
                "false",
                condition.false_count,
                matches!(constant, None | Some(Truth::False)),
            ),
        ],
        format!(
            "true {}, false {}, unknown {}",
            condition.true_count, condition.false_count, condition.unknown_count
        ),
    )
}

/// The style of the diagrams of `spec/visual.md`, which a report holds once.
pub(crate) fn diagram_style() -> String {
    style()
}

/// The dark fill and stroke of each class of `spec/visual.md`, *Classes*,
/// for a report shown in a dark colour scheme.
fn dark(class: Class) -> (&'static str, &'static str) {
    match class {
        Class::Connective | Class::Field | Class::Rule | Class::RuleNotFired => {
            ("#2a2b2e", "#9aa0a6")
        }
        Class::Leaf | Class::RuleUnknown | Class::TruthUnknown => ("#303134", "#9aa0a6"),
        Class::RuleSelected => ("#1a2a44", "#8ab4f8"),
        Class::RuleFired => ("#2a2b2e", "#8ab4f8"),
        Class::TruthTrue => ("#0d3b1e", "#81c995"),
        Class::TruthFalse => ("#4a1512", "#f28b82"),
        Class::TruthDegree => ("#3d2e00", "#fdd663"),
        Class::Output => ("#2d1f45", "#c58af9"),
    }
}

/// The declarations, for a dark colour scheme, that give the classes of the
/// diagrams their dark fill and stroke: `!important`, since each element of
/// a class also carries its light colours in its `style` attribute.
pub(crate) fn dark_classes() -> String {
    let mut css = String::new();
    for class in Class::ALL {
        let (fill, stroke) = dark(class);
        let _ = writeln!(
            css,
            ".cleanrules .{}{{background:{fill}!important;border-color:{stroke}!important}}",
            class.name()
        );
    }
    css
}

/// A diagram drawn for a report: its HTML and its number of elements.
pub(crate) struct Drawn {
    pub(crate) html: String,
    pub(crate) elements: usize,
}

/// A rule set's diagram (`spec/visual.md`, *Rule sets*), its `div` only.
///
/// # Errors
///
/// `limit_exceeded` beyond `max_diagram_size` elements.
pub(crate) fn ruleset_diagram(ruleset: &RuleSet, limits: &Limits) -> Result<Drawn> {
    let diagram = model::ruleset(&crate::explain::summary(ruleset), limits)?;
    Ok(Drawn {
        elements: diagram.nodes.len() + diagram.edges.len(),
        html: wrap(&diagram, &rule_table(&diagram)),
    })
}

/// The pointers of a condition's tests, in depth-first pre-order, below
/// `at`: the order of the leaves of its diagram (`spec/visual.md`,
/// *Conditions*) and of its conditions' statistics (`spec/tests.md`,
/// *Conditions*).
fn test_pointers(when: &Node, at: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut stack = vec![(when, at.to_owned())];
    while let Some((node, at)) = stack.pop() {
        match node.expr() {
            Expr::And(operands) | Expr::Or(operands) => {
                for (k, operand) in operands.iter().enumerate().rev() {
                    stack.push((operand, format!("{at}/operands/{k}")));
                }
            }
            Expr::Not(operand) => stack.push((operand, format!("{at}/operand"))),
            _ => out.push(at),
        }
    }
    out
}

/// A node's box marked with its coverage: its lines, its counts and its
/// reach in words, with the class of its reach.
fn marked_box(diagram: &Diagram, i: usize, mark: &CoverageMark) -> String {
    let node = &diagram.nodes[i];
    let mut out = format!("<div class=\"node {}\">", mark.reach.class());
    for line in &node.lines {
        let _ = write!(out, "<div class=\"line\">{}</div>", html_text(line));
    }
    let _ = write!(
        out,
        "<div class=\"line counts\">{}</div><div class=\"line reach\">{}</div>",
        html_text(&mark.counts),
        html_text(&mark.words)
    );
    if let Some(description) = &node.description {
        let _ = write!(
            out,
            "<div class=\"description\">{}</div>",
            html_description(description)
        );
    }
    out.push_str("</div>");
    out
}

/// A rule's tree (`spec/visual.md`, *Rules*), its `div` only, with the rule
/// and each test of its condition marked by `statistics` when given: the
/// rule by itself, and each test by the condition whose pointer is the
/// test's below the rule's (`<rule>/when…`).
///
/// # Errors
///
/// `limit_exceeded` beyond `max_diagram_size` elements.
pub(crate) fn rule_tree(
    rule: &Rule,
    statistics: Option<&RuleStatistics>,
    limits: &Limits,
) -> Result<Drawn> {
    let diagram = model::rule(rule, limits)?;
    let elements = diagram.nodes.len() + diagram.edges.len();
    let Some(statistics) = statistics else {
        return Ok(Drawn {
            html: wrap(&diagram, &tree_with(&diagram, &|i| node_box(&diagram, i))),
            elements,
        });
    };
    let conditions: BTreeMap<&str, &ConditionStatistics> = statistics
        .conditions
        .iter()
        .map(|c| (c.pointer.as_str(), c))
        .collect();
    // The leaves, in node order, are the tests in pre-order.
    let tests = test_pointers(rule.when(), &format!("{}/when", statistics.pointer));
    debug_assert_eq!(
        diagram
            .nodes
            .iter()
            .filter(|node| node.class == Class::Leaf)
            .count(),
        tests.len(),
        "a leaf per test, in pre-order"
    );
    let mut marks: Vec<Option<CoverageMark>> = vec![None; diagram.nodes.len()];
    marks[0] = Some(rule_mark(statistics));
    let leaves = diagram
        .nodes
        .iter()
        .enumerate()
        .filter(|(_, node)| node.class == Class::Leaf)
        .map(|(i, _)| i);
    for (i, pointer) in leaves.zip(&tests) {
        marks[i] = conditions.get(pointer.as_str()).map(|c| condition_mark(c));
    }
    let boxed = |i: usize| match &marks[i] {
        Some(mark) => marked_box(&diagram, i, mark),
        None => node_box(&diagram, i),
    };
    Ok(Drawn {
        html: wrap(&diagram, &tree_with(&diagram, &boxed)),
        elements,
    })
}

/// A decision table's grid (`spec/visual.md`, *Decision tables*), its `div`
/// only, with each row and each input cell marked by `statistics` when
/// given.
///
/// # Errors
///
/// `limit_exceeded` beyond `max_diagram_size` cells.
pub(crate) fn table_grid(
    table: &DecisionTable,
    statistics: Option<&Statistics>,
    limits: &Limits,
) -> Result<Drawn> {
    let html = match statistics {
        Some(statistics) => super::grid::coverage_grid(table, statistics, limits)?,
        None => super::grid::grid(table, None, limits)?,
    };
    Ok(Drawn {
        html,
        elements: super::grid::cell_count(table, statistics.is_some()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule_statistics(fired: usize, not_fired: usize) -> RuleStatistics {
        let rules = crate::text::parse("RULE a IF x > 1", &Limits::default())
            .unwrap()
            .into_ruleset()
            .unwrap();
        let files = [crate::cases::CaseFile::new(
            crate::cases::Cases::new([]).unwrap(),
        )];
        let run = crate::cases::Runner::new(&rules)
            .with_statistics(true)
            .run(&files);
        let mut rule = run.statistics.unwrap().rules.remove(0);
        rule.fired = fired;
        rule.not_fired = not_fired;
        rule
    }

    #[test]
    fn rules_are_marked_by_what_they_reached() {
        let words = |fired, not_fired| {
            let mark = rule_mark(&rule_statistics(fired, not_fired));
            (mark.reach, mark.words)
        };
        assert_eq!(words(1, 1), (Reach::Covered, "covered".to_owned()));
        assert_eq!(
            words(1, 0),
            (
                Reach::Partly,
                "partly covered, missed: not fired".to_owned()
            )
        );
        assert_eq!(
            words(0, 0),
            (
                Reach::Not,
                "not covered, missed: fired, not fired".to_owned()
            )
        );
    }

    #[test]
    fn tests_are_found_in_pre_order() {
        let node =
            crate::text::parse_node("a > 1 AND (NOT b = 2 OR c)", &Limits::default()).unwrap();
        assert_eq!(
            test_pointers(&node, "/r/when"),
            [
                "/r/when/operands/0",
                "/r/when/operands/1/operands/0/operand",
                "/r/when/operands/1/operands/1"
            ]
        );
    }
}
