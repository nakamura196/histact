"""build_network.py v0.3 — 架空の碑文データセットから人物ネットワーク図を作る（HistAct のデモ用の架空のスクリプト）.

Fictional companion of HistAct use case C. The repository URL recorded in HistAct
(https://example.org/fictional-epigraphy/network-analysis) does not exist.
The PNG committed next to this file was drawn by make-assets.cjs with the same
graph and the same measure (normalised betweenness centrality).

Usage: python build_network.py inscriptions.csv network.png
Requires: Python 3.12, networkx 3.3, matplotlib 3.9
"""
import csv
import sys

import matplotlib.pyplot as plt
import networkx as nx

SEED = 42
COMMUNITY_COLOR = {"Aquae Fictae": "#2563eb", "Vicus Imaginarius": "#d97706"}


def read_rows(path):
    with open(path, encoding="utf-8") as f:
        lines = [line for line in f if not line.startswith("#")]
    return list(csv.DictReader(lines))


def build_graph(rows):
    g = nx.Graph()
    for r in rows:
        for who, status in ((r["person_a"], r["status_a"]), (r["person_b"], r["status_b"])):
            g.add_node(who, status=status)
            g.nodes[who].setdefault("findspots", set()).add(r["findspot"])
        g.add_edge(r["person_a"], r["person_b"], relation=r["relation"], inscription=r["inscription_id"])
    return g


def main(src, out):
    g = build_graph(read_rows(src))
    centrality = nx.betweenness_centrality(g, normalized=True)
    pos = nx.spring_layout(g, seed=SEED)
    sizes = [200 + 3000 * centrality[n] for n in g]
    colors = [COMMUNITY_COLOR[sorted(g.nodes[n]["findspots"])[0]] for n in g]
    edge_colors = ["black" if g.nodes[n]["status"].startswith("libert") else "white" for n in g]
    plt.figure(figsize=(14, 8.6))
    nx.draw_networkx(g, pos, node_size=sizes, node_color=colors, edgecolors=edge_colors, font_size=8)
    plt.axis("off")
    plt.savefig(out, dpi=100)
    for name, value in sorted(centrality.items(), key=lambda kv: -kv[1])[:8]:
        print(f"{value:.3f}\t{name}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
