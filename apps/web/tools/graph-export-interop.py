"""Read graph-export-smoke.ts fixtures with independent file readers.

Set CG_EXPORT_FIXTURES to the same directory for both steps. NetworkX is
optional for local development and required when passing --networkx.
"""
import csv
import json
import os
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

folder = Path(os.environ["CG_EXPORT_FIXTURES"])
canvas = json.loads((folder / "sample.canvas").read_text("utf-8"))
nodes = {n["id"]: n for n in canvas["nodes"]}
assert len(nodes) == len(canvas["nodes"]) == 4
assert nodes["g1"]["type"] == "group" and nodes["g1"]["label"] == "组合"
assert nodes["n3"]["text"].startswith("孤立节点")
assert all(isinstance(n[k], int) for n in nodes.values() for k in ("x", "y", "width", "height"))
edges = canvas["edges"]
assert all(e["fromNode"] in nodes and e["toNode"] in nodes for e in edges)
assert [(e["fromNode"], e["toNode"]) for e in edges] == [("n1", "n2"), ("n1", "n2"), ("n2", "n1"), ("n2", "n2")]
assert [e["toEnd"] for e in edges] == ["arrow", "none", "arrow", "arrow"]
print("JSON Canvas: groups, layout, endpoints, parallel, opposite and self edges")

ns = {"g": "http://graphml.graphdrawing.org/xmlns"}
graph = ET.parse(folder / "sample.graphml").find("g:graph", ns)
assert graph.attrib["edgedefault"] == "directed"
assert len(graph.findall("g:node", ns)) == 3
assert [e.get("directed", "true") for e in graph.findall("g:edge", ns)] == ["true", "false", "true", "true"]
assert graph.find("g:node/g:data[@key='body']", ns).text == "body1\nLine & <img onerror=alert(1)>\\N"
if "--networkx" in sys.argv:
    import networkx as nx
    for name, directed in [("uniform", True), ("undirected", False)]:
        g = nx.read_graphml(folder / (name + ".graphml"))
        assert g.is_directed() == directed
        assert g.is_multigraph() and len(g) == 3 and g.number_of_edges() == 4
        assert g.nodes["n1"]["x"] == -250.8 and g.nodes["n2"]["height"] == 134
        assert g.nodes["n1"]["label"] == '=1+1, "甲" 🌱'
        assert list(nx.isolates(g)) == ["n3"] and nx.number_of_selfloops(g) == 1
        if directed:
            assert g["n1"]["n2"]["e2"]["originalDirected"] is False
            assert g["n1"]["n2"]["e1"]["originalDirected"] is True
    print("NetworkX: directed and undirected multigraphs, original direction and numeric layout")

diagram = ET.parse(folder / "sample.drawio")
cells = diagram.findall("diagram/mxGraphModel/root/mxCell")
assert len({cell.attrib["id"] for cell in cells}) == len(cells) == 10
links = [cell for cell in cells if cell.get("edge") == "1"]
assert len(links) == 4
assert links[0].get("value") == '条件 "a" & <b> 🌿'
assert "endArrow=none" in links[1].get("style")
assert len(links[-1].findall("mxGeometry/Array/mxPoint")) == 3
assert all(e.get("source") in nodes and e.get("target") in nodes for e in links)
print("Draw.io: uncompressed XML, editable cells, arrows and self-loop points")

def rows(name):
    path = folder / (name + ".csv")
    assert path.read_bytes().startswith(b"\xef\xbb\xbf")
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        table = list(csv.DictReader(stream, strict=True))
    assert all(None not in row and None not in row.values() for row in table)
    return table

all_rows, node_rows, edge_rows = rows("sample"), rows("nodes"), rows("edges")
assert (len(all_rows), len(node_rows), len(edge_rows)) == (8, 3, 4)
assert node_rows[0]["title"] == '\t=1+1, "甲" 🌱' and node_rows[1]["content"] == "body2\r\n🌳"
assert all_rows[3]["members"] == "n1 n2"
assert edge_rows[1]["label"] == "\t+1" and edge_rows[2]["label"] == "反馈\n第二行"
assert all(e[k] in {n["id"] for n in node_rows} for e in edge_rows for k in ("source", "target"))
print("CSV: combined and split tables, quoted newlines, escaping, formula guards and matching IDs")
