//! Explicit, deterministic message passing for CGraphX. No file, network,
//! clock, plug-in loader or code evaluator is available to an operation.
//! Ordinary relationships never enter this protocol.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

const MAX_ROUNDS: usize = 32;
const MAX_ROWS: usize = 4096;
const TRACE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    version: u8,
    nodes: Vec<Node>,
    edges: Vec<Edge>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: String,
    op: Op,
    #[serde(default)]
    text: String,
    #[serde(default)]
    signal: String,
}
#[derive(Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum Op {
    Input,
    Inbox,
    When,
    Split,
    Filter,
    Unique,
    Sort,
    Count,
    Frequency,
    Highest,
    Lowest,
    Collect,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edge {
    id: String,
    source: String,
    target: String,
    directed: bool,
    port: Port,
}
#[derive(Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum Port {
    Data,
    Names,
    Counts,
    Feedback,
}

type Rows = Vec<String>;
#[derive(Serialize, Clone)]
struct Event {
    id: String,
    values: Rows,
    #[serde(skip_serializing_if = "Option::is_none")]
    waiting: Option<Rows>,
}
#[derive(Serialize, Default)]
struct Round {
    nodes: Vec<Event>,
    edges: Vec<Event>,
}
#[derive(Serialize)]
pub struct Report {
    stop: &'static str,
    rounds: Vec<Round>,
    outputs: Vec<Event>,
}
#[derive(Debug, Serialize)]
pub struct Problem {
    code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    node: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    edge: Option<String>,
}
impl Problem {
    fn code(code: &'static str) -> Self {
        Self {
            code,
            node: None,
            edge: None,
        }
    }
    fn node(code: &'static str, n: &Node) -> Self {
        Self {
            node: Some(n.id.clone()),
            ..Self::code(code)
        }
    }
    fn wire(code: &'static str, e: &Edge) -> Self {
        Self {
            edge: Some(e.id.clone()),
            ..Self::code(code)
        }
    }
}

type Result<T> = std::result::Result<T, Problem>;
struct Schedule {
    order: Vec<usize>,
    incoming: Vec<Vec<usize>>,
    outgoing: Vec<Vec<usize>>,
    targets: Vec<usize>,
}

fn schedule(r: &Request) -> Result<Schedule> {
    use Op::*;
    use Port::*;
    let len = r.nodes.len();
    if r.version != 1 || len == 0 {
        return Err(Problem::code("plan"));
    }
    if len > 64
        || r.edges.len() > 256
        || r.nodes
            .iter()
            .map(|n| n.text.len() + n.signal.len())
            .sum::<usize>()
            > 65536
    {
        return Err(Problem::code("size"));
    }
    let mut ids = HashMap::new();
    let valid =
        |id: &str| !id.is_empty() && id.chars().count() <= 64 && !id.contains(char::is_whitespace);
    for (i, n) in r.nodes.iter().enumerate() {
        if !valid(&n.id) || ids.insert(&n.id, i).is_some() {
            return Err(Problem::code("plan"));
        }
    }
    let mut wires = HashSet::new();
    let mut incoming = vec![vec![]; len];
    let mut outgoing = vec![vec![]; len];
    let mut targets = Vec::new();
    for (i, e) in r.edges.iter().enumerate() {
        if !valid(&e.id) || !wires.insert(&e.id) {
            return Err(Problem::code("plan"));
        }
        let (Some(&a), Some(&b)) = (ids.get(&e.source), ids.get(&e.target)) else {
            return Err(Problem::wire("endpoint", e));
        };
        if !e.directed {
            return Err(Problem::wire("direction", e));
        }
        let from = r.nodes[a].op;
        let to = r.nodes[b].op;
        let fits = match e.port {
            Data => from != Collect && !matches!(to, Input | Highest | Lowest),
            Names | Counts => from == Frequency && matches!(to, Highest | Lowest),
            Feedback => {
                (from != Collect && to == Inbox)
                    || (matches!(from, Highest | Lowest) && to == Frequency)
            }
        };
        if !fits {
            return Err(Problem::wire("port", e));
        }
        targets.push(b);
        outgoing[a].push(i);
        // Delayed messages are delivered only after this entire round.
        if e.port != Feedback {
            incoming[b].push(i);
        }
    }
    for (i, n) in r.nodes.iter().enumerate() {
        let ins = &incoming[i];
        if matches!(n.op, Highest | Lowest) {
            if ins.len() != 2
                || r.edges[ins[0]].source != r.edges[ins[1]].source
                || r.edges[ins[0]].port == r.edges[ins[1]].port
            {
                return Err(Problem::node("pair", n));
            }
            for &j in &outgoing[i] {
                let e = &r.edges[j];
                if e.port == Feedback
                    && r.nodes[targets[j]].op == Frequency
                    && e.target != r.edges[ins[0]].source
                {
                    return Err(Problem::wire("feedback", e));
                }
            }
        } else if ins.is_empty() {
            if !matches!(n.op, Input | Frequency | Inbox) {
                return Err(Problem::node("incoming", n));
            }
            if n.text.trim().is_empty()
                && !(n.op == Inbox
                    && r.edges
                        .iter()
                        .any(|e| e.port == Feedback && e.target == n.id))
            {
                return Err(Problem::node("empty", n));
            }
        }
        if n.op == Filter && n.text.trim().is_empty() {
            return Err(Problem::node("keyword", n));
        }
        if n.op == When
            && (n.text.trim().is_empty()
                || n.signal.trim().is_empty()
                || n.signal.trim().contains(['\r', '\n']))
        {
            return Err(Problem::node("condition", n));
        }
    }
    // Kahn's algorithm counts parallel wires separately. Stable file order is
    // also the merge order for data received from several different cards.
    let mut needs: Vec<_> = incoming.iter().map(Vec::len).collect();
    let mut queue: VecDeque<_> = (0..len).filter(|&i| needs[i] == 0).collect();
    let mut order = Vec::new();
    while let Some(i) = queue.pop_front() {
        order.push(i);
        for &j in &outgoing[i] {
            if r.edges[j].port == Feedback {
                continue;
            }
            let b = targets[j];
            needs[b] -= 1;
            if needs[b] == 0 {
                queue.push_back(b);
            }
        }
    }
    if order.len() != len {
        return Err(Problem::code("cycle"));
    }
    Ok(Schedule {
        order,
        incoming,
        outgoing,
        targets,
    })
}

#[derive(Default)]
struct Value {
    rows: Rows,
    names: Rows,
    counts: Rows,
}
impl Value {
    fn send(&self, port: Port, target: Op) -> &Rows {
        match port {
            Port::Feedback if target == Op::Frequency => &self.names,
            Port::Data | Port::Feedback => &self.rows,
            Port::Names => &self.names,
            Port::Counts => &self.counts,
        }
    }
}
fn words(line: &str) -> impl Iterator<Item = &str> {
    line.split(|c: char| c.is_whitespace() || ",.;:!?，。；：！？、|".contains(c))
        .filter(|s| !s.is_empty())
}
fn counted(name: &str, count: usize) -> String {
    format!("{name} × {count}")
}
#[derive(Default, Clone)]
struct Memory {
    seen: HashSet<String>,
    fired: bool,
}
fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines().map(str::trim).filter(|s| !s.is_empty())
}
fn evaluate(n: &Node, mut rows: Rows, counts: &[String], state: &mut Memory) -> Result<Value> {
    use Op::*;
    let mut value = Value::default();
    match n.op {
        Input => rows.extend(lines(&n.text).take(MAX_ROWS + 1).map(str::to_owned)),
        Inbox => rows.retain(|row| state.seen.insert(row.clone())),
        When => {
            // Remember signals across rounds, but only for this execution.
            // All required lines must arrive before the node can fire once.
            state.seen.extend(rows.drain(..));
            if !state.fired && lines(&n.text).all(|s| state.seen.contains(s)) {
                state.fired = true;
                rows.push(n.signal.trim().to_owned());
            }
        }
        Split => {
            rows = rows
                .iter()
                .flat_map(|s| words(s))
                .take(MAX_ROWS + 1)
                .map(str::to_owned)
                .collect()
        }
        Filter => rows.retain(|s| s.contains(n.text.trim())),
        Unique => {
            let mut seen = HashSet::new();
            rows.retain(|s| seen.insert(s.clone()));
        }
        Sort => rows.sort(),
        Count => rows = vec![rows.len().to_string()],
        Frequency => {
            // Keep the original order as the tie-breaker, including after exclusions.
            let mut positions = HashMap::new();
            let mut totals = Vec::new();
            for name in rows.iter().flat_map(|s| words(s)) {
                if state.seen.contains(name) {
                    continue;
                }
                let i = *positions.entry(name).or_insert_with(|| {
                    value.names.push(name.to_owned());
                    totals.push(0usize);
                    totals.len() - 1
                });
                if totals.len() > MAX_ROWS {
                    return Err(Problem::node("budget", n));
                }
                totals[i] += 1;
            }
            rows = value
                .names
                .iter()
                .zip(&totals)
                .map(|(s, c)| counted(s, *c))
                .collect();
            value.counts = totals.iter().map(usize::to_string).collect();
        }
        Highest | Lowest => {
            if rows.len() != counts.len() {
                return Err(Problem::node("pair", n));
            }
            let mut best: Option<(&String, usize)> = None;
            for (name, c) in rows.iter().zip(counts) {
                let count = c.parse::<usize>().map_err(|_| Problem::node("pair", n))?;
                if best.is_none_or(|(_, old)| {
                    if n.op == Highest {
                        count > old
                    } else {
                        count < old
                    }
                }) {
                    best = Some((name, count));
                }
            }
            if let Some((name, c)) = best {
                value.names.push(name.clone());
                rows = vec![counted(name, c)];
            }
        }
        Collect => {}
    }
    value.rows = rows;
    Ok(value)
}

fn charge(budget: &mut usize, id: &str, rows: &Rows) -> Result<()> {
    let bytes = id.len() + 64 + rows.iter().map(|s| s.len() + 24).sum::<usize>();
    if rows.len() > MAX_ROWS || bytes > *budget {
        return Err(Problem::code("budget"));
    }
    *budget -= bytes;
    Ok(())
}
fn event(budget: &mut usize, id: &str, rows: &Rows) -> Result<Event> {
    charge(budget, id, rows)?;
    Ok(Event {
        id: id.into(),
        values: rows.clone(),
        waiting: None,
    })
}

pub fn run(r: Request) -> Result<Report> {
    use Port::*;
    let s = schedule(&r)?;
    let len = r.nodes.len();
    let mut state = vec![Memory::default(); len];
    let mut inboxes = vec![Rows::new(); len];
    let mut fresh = vec![true; len];
    let mut messages = vec![Rows::new(); r.edges.len()];
    let mut last = vec![Rows::new(); len];
    let mut budget = TRACE_BYTES;
    let mut rounds = Vec::new();
    let mut stop = "complete";
    loop {
        let mut round = Round::default();
        let mut changed = vec![false; r.edges.len()];
        let mut next = vec![false; len];
        let mut delayed = vec![Rows::new(); len];
        for &i in &s.order {
            if !fresh[i] {
                continue;
            }
            let n = &r.nodes[i];
            let mut data = std::mem::take(&mut inboxes[i]);
            if n.op == Op::Inbox && rounds.is_empty() && s.incoming[i].is_empty() {
                data.extend(lines(&n.text).take(MAX_ROWS + 1).map(str::to_owned));
                if data.len() > MAX_ROWS {
                    return Err(Problem::node("budget", n));
                }
            }
            let mut counts: &[String] = &[];
            for &j in &s.incoming[i] {
                if r.edges[j].port == Counts {
                    counts = &messages[j];
                    continue;
                }
                // A collector appends new messages only. Other transforms read
                // the latest value of each input, including unchanged branches.
                if !matches!(n.op, Op::Collect | Op::When | Op::Inbox) || changed[j] {
                    if data.len() + messages[j].len() > MAX_ROWS {
                        return Err(Problem::node("budget", n));
                    }
                    data.extend_from_slice(&messages[j]);
                }
            }
            if n.op == Op::Frequency && s.incoming[i].is_empty() {
                data.push(n.text.clone());
            }
            let v = evaluate(n, data, counts, &mut state[i])?;
            let mut node_event = event(&mut budget, &n.id, &v.rows)?;
            if n.op == Op::When {
                let waiting = lines(&n.text)
                    .filter(|key| !state[i].seen.contains(*key))
                    .take(MAX_ROWS + 1)
                    .map(str::to_owned)
                    .collect();
                charge(&mut budget, &n.id, &waiting)?;
                node_event.waiting = Some(waiting);
            }
            round.nodes.push(node_event);
            if n.op == Op::Collect {
                if last[i].len() + v.rows.len() > MAX_ROWS {
                    return Err(Problem::node("budget", n));
                }
                last[i].extend_from_slice(&v.rows);
            } else if n.op != Op::When || !v.rows.is_empty() {
                last[i] = v.rows.clone();
            }
            for &j in &s.outgoing[i] {
                let e = &r.edges[j];
                let target = s.targets[j];
                let sent = v.send(e.port, r.nodes[target].op);
                round.edges.push(event(&mut budget, &e.id, sent)?);
                if e.port == Feedback {
                    if delayed[target].len() + sent.len() > MAX_ROWS {
                        return Err(Problem::wire("budget", e));
                    }
                    delayed[target].extend_from_slice(sent);
                } else {
                    fresh[target] = true;
                    changed[j] = true;
                    messages[j].clone_from(sent);
                }
            }
        }
        rounds.push(round);
        // Deliver only after the frontier is complete, even if a receiving
        // inbox appears later in the schedule than its sender.
        for i in 0..len {
            if delayed[i].is_empty() {
                continue;
            }
            if r.nodes[i].op == Op::Inbox {
                delayed[i].retain(|message| !state[i].seen.contains(message));
                next[i] = !delayed[i].is_empty();
                inboxes[i] = std::mem::take(&mut delayed[i]);
            } else {
                state[i].seen.extend(delayed[i].drain(..));
                let available = s.outgoing[i]
                    .iter()
                    .find(|&&j| r.edges[j].port == Names)
                    .is_some_and(|&j| messages[j].iter().any(|name| !state[i].seen.contains(name)));
                next[i] = available;
            }
        }
        if !next.contains(&true) {
            break;
        }
        if rounds.len() >= MAX_ROUNDS {
            stop = "limit";
            break;
        }
        fresh = next;
    }
    let mut outputs = Vec::new();
    // An explicit collector defines the public output of a composition.
    // Disconnecting a branch must not turn a private intermediate into a result.
    let collected = r.nodes.iter().any(|n| n.op == Op::Collect);
    let terminal = s.outgoing.iter().any(Vec::is_empty);
    for &i in &s.order {
        let output = if collected {
            r.nodes[i].op == Op::Collect
        } else if terminal {
            s.outgoing[i].is_empty()
        } else {
            s.outgoing[i].iter().all(|&j| r.edges[j].port == Feedback)
        };
        if output {
            outputs.push(event(&mut budget, &r.nodes[i].id, &last[i])?);
        }
    }
    Ok(Report {
        stop,
        rounds,
        outputs,
    })
}

#[cfg(test)]
mod tests;
