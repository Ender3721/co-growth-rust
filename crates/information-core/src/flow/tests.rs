use super::*;
use serde_json::{json, Value as Json};

fn node(id: &str, op: &str, text: &str) -> Json {
    json!({"id":id,"op":op,"text":text})
}

fn gate(id: &str, conditions: &str, signal: &str) -> Json {
    json!({"id":id,"op":"when","text":conditions,"signal":signal})
}

#[test]
fn explicit_collectors_do_not_export_disconnected_inputs() {
    let r = evaluate_json(
        json!([
            node("source", "input", "public"),
            node("other", "input", "extra"),
            node("c", "collect", ""),
            node("b", "collect", "")
        ]),
        json!([
            wire("one", "source", "c", "data"),
            wire("two", "source", "b", "data")
        ]),
    );
    assert_eq!(
        r["outputs"],
        json!([{"id":"c","values":["public"]},{"id":"b","values":["public"]}])
    );
}

#[test]
fn signals_arriving_in_different_rounds_fire_a_gate_once() {
    let nodes = json!([
        node("start", "inbox", "draft\ndraft"),
        gate("a", "draft", "sources"),
        gate("b", "draft", "charts"),
        gate("c", "sources\ncharts\ndraft", "ready"),
        node("out", "collect", "")
    ]);
    let edges = json!([
        wire("in-a", "start", "a", "data"),
        wire("a-back", "a", "start", "feedback"),
        wire("in-b", "start", "b", "data"),
        wire("b-back", "b", "start", "feedback"),
        wire("in-c", "start", "c", "data"),
        wire("c-back", "c", "start", "feedback"),
        wire("again", "c", "start", "feedback"),
        wire("result", "start", "out", "data")
    ]);
    let r = evaluate_json(nodes.clone(), edges.clone());
    assert_eq!(
        r["outputs"][0]["values"],
        json!(["draft", "sources", "charts", "ready"])
    );
    assert_eq!(r["rounds"].as_array().unwrap().len(), 3);
    assert_eq!(r["rounds"][0]["nodes"][3]["values"], json!([]));
    assert_eq!(
        r["rounds"][0]["nodes"][3]["waiting"],
        json!(["sources", "charts"])
    );
    assert_eq!(r["rounds"][1]["nodes"][3]["waiting"], json!([]));
    assert_eq!(r["rounds"][1]["nodes"][3]["values"], json!(["ready"]));
    assert_eq!(r["rounds"][2]["nodes"][3]["values"], json!([]));
    let mut partial = nodes.clone();
    partial[2]["text"] = json!("missing");
    assert_eq!(
        evaluate_json(partial, edges.clone())["outputs"][0]["values"],
        json!(["draft", "sources"])
    );
    let mut invalid = nodes;
    invalid[2]["signal"] = json!("  ");
    assert_eq!(evaluate_json(invalid, edges)["code"], "condition");
}

#[test]
fn feedback_is_delayed_even_if_a_receiver_is_scheduled_later() {
    for nodes in [
        json!([
            node("src", "input", "one"),
            node("q", "inbox", "two"),
            node("out", "collect", "")
        ]),
        json!([
            node("q", "inbox", "two"),
            node("src", "input", "one"),
            node("out", "collect", "")
        ]),
    ] {
        let edges = json!([
            wire("f", "src", "q", "feedback"),
            wire("same", "q", "q", "feedback"),
            wire("d", "q", "out", "data")
        ]);
        let r = evaluate_json(nodes, edges);
        assert_eq!(r["rounds"].as_array().unwrap().len(), 2);
        assert_eq!(r["outputs"][0]["values"], json!(["two", "one"]));
    }
}
fn wire(id: &str, a: &str, b: &str, port: &str) -> Json {
    json!({"id":id,"source":a,"target":b,"port":port,"directed":true})
}
fn evaluate_json(nodes: Json, edges: Json) -> Json {
    let request = serde_json::from_value(json!({"version":1,"nodes":nodes,"edges":edges})).unwrap();
    match run(request) {
        Ok(v) => json!(v),
        Err(e) => json!(e),
    }
}
fn plan(text: &str, op: &str) -> (Json, Json) {
    (
        json!([
            node("C", "collect", ""),
            node("B", op, ""),
            node("A", "frequency", text)
        ]),
        json!([
            wire("n", "A", "B", "names"),
            wire("f", "B", "A", "feedback"),
            wire("out", "B", "C", "data"),
            wire("c", "A", "B", "counts")
        ]),
    )
}

#[test]
fn parallel_ports_reverse_feedback_ties_and_restart() {
    let (nodes, edges) = plan("甲，乙 甲。 丙 乙 甲 丙", "highest");
    let a = evaluate_json(nodes.clone(), edges.clone());
    assert_eq!(a["stop"], "complete");
    assert_eq!(a["rounds"].as_array().unwrap().len(), 3);
    assert_eq!(
        a["rounds"][0]["edges"][0],
        json!({"id":"n","values":["甲","乙","丙"]})
    );
    assert_eq!(
        a["rounds"][0]["edges"][1],
        json!({"id":"c","values":["3","2","2"]})
    );
    assert_eq!(
        a["rounds"][0]["edges"][2],
        json!({"id":"f","values":["甲"]})
    );
    assert_eq!(a["rounds"][1]["edges"][0]["values"], json!(["乙", "丙"]));
    assert_eq!(
        a["outputs"],
        json!([{"id":"C","values":["甲 × 3","乙 × 2","丙 × 2"]}])
    );
    assert_eq!(a, evaluate_json(nodes.clone(), edges.clone()));
    let mut once = edges.clone();
    once.as_array_mut().unwrap().remove(1);
    assert_eq!(
        evaluate_json(nodes, once)["outputs"][0]["values"],
        json!(["甲 × 3"])
    );
    let (nodes, edges) = plan("one two one three", "lowest");
    assert_eq!(
        evaluate_json(nodes, edges)["outputs"][0]["values"],
        json!(["two × 1", "three × 1", "one × 2"])
    );
}

#[test]
fn fanout_merge_and_duplicate_wires_do_not_deduplicate() {
    let nodes = json!([
        node("A", "input", "  b a \na c\n"),
        node("B", "split", ""),
        node("C", "filter", "a"),
        node("D", "collect", ""),
        node("E", "sort", ""),
        node("F", "unique", ""),
        node("G", "count", "")
    ]);
    let edges = json!([
        wire("1", "A", "B", "data"),
        wire("2", "B", "C", "data"),
        wire("3", "C", "D", "data"),
        wire("4", "C", "D", "data"),
        wire("5", "B", "E", "data"),
        wire("6", "E", "F", "data"),
        wire("7", "F", "G", "data"),
        wire("8", "G", "D", "data")
    ]);
    let r = evaluate_json(nodes, edges);
    assert_eq!(r["outputs"][0]["values"], json!(["a", "a", "a", "a", "3"]));
    assert_eq!(r["rounds"].as_array().unwrap().len(), 1);
}

#[test]
fn only_changed_branches_send_new_messages() {
    let (mut nodes, mut edges) = plan("a a b", "highest");
    nodes[2]["text"] = json!("");
    nodes
        .as_array_mut()
        .unwrap()
        .push(node("S", "input", "x x y"));
    edges
        .as_array_mut()
        .unwrap()
        .push(wire("src", "S", "A", "data"));
    edges
        .as_array_mut()
        .unwrap()
        .push(wire("direct", "S", "C", "data"));
    let r = evaluate_json(nodes, edges);
    assert_eq!(r["rounds"][1]["nodes"].as_array().unwrap().len(), 3);
    assert_eq!(
        r["outputs"][0]["values"],
        json!(["x × 2", "x x y", "y × 1"])
    );
}

#[test]
fn incomplete_or_ambiguous_wiring_is_actionable() {
    let (nodes, edges) = plan("test", "highest");
    for (index, key, value, code) in [
        (0, "port", json!("counts"), "pair"),
        (1, "directed", json!(false), "direction"),
        (0, "port", json!("data"), "port"),
        (1, "target", json!("none"), "endpoint"),
        (0, "id", json!("f"), "plan"),
    ] {
        let mut broken = edges.clone();
        broken[index][key] = value;
        assert_eq!(evaluate_json(nodes.clone(), broken)["code"], code);
    }
    let mut broken = edges.clone();
    broken.as_array_mut().unwrap().pop();
    assert_eq!(
        evaluate_json(nodes, broken),
        json!({"code":"pair","node":"B"})
    );
    let cycle = evaluate_json(
        json!([node("a", "sort", ""), node("b", "unique", "")]),
        json!([wire("1", "a", "b", "data"), wire("2", "b", "a", "data")]),
    );
    assert_eq!(cycle["code"], "cycle");
    let (nodes, edges) = plan("  ", "highest");
    assert_eq!(evaluate_json(nodes, edges)["code"], "empty");
    assert_eq!(
        evaluate_json(json!([node("a", "collect", "")]), json!([]))["code"],
        "incoming"
    );
}

#[test]
fn a_file_cannot_add_executable_code_or_unbounded_work() {
    for n in [
        node("a", "rust", ""),
        json!({"op":"input","id":"a","code":"untrusted"}),
    ] {
        assert!(
            serde_json::from_value::<Request>(json!({"version":1,"nodes":[n],"edges":[]})).is_err()
        );
    }
    let terms = (0..33).map(|n| n.to_string()).collect::<Vec<_>>();
    for (n, stop) in [(32, "complete"), (33, "limit")] {
        let (nodes, edges) = plan(&terms[..n].join(" "), "highest");
        let a = evaluate_json(nodes, edges);
        assert_eq!(a["stop"], stop);
        assert_eq!(a["rounds"].as_array().unwrap().len(), 32);
    }
    let (nodes, edges) = plan(&"a".repeat(65537), "highest");
    assert_eq!(evaluate_json(nodes, edges)["code"], "size");
    assert_eq!(
        evaluate_json(json!([node("a", "input", &"x\n".repeat(4097))]), json!([]))["code"],
        "budget"
    );
    let nodes = json!([
        node("a", "input", &"a".repeat(64000)),
        node("b", "collect", "")
    ]);
    let edges: Vec<_> = (0..40)
        .map(|i| wire(&i.to_string(), "a", "b", "data"))
        .collect();
    assert_eq!(evaluate_json(nodes, json!(edges))["code"], "budget");
}
