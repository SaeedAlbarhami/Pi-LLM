# Pi-LLM: interactive demo

An interactive page for the study *What Limits LLM Inference on a Raspberry Pi? Bottlenecks on the Pi 4 and a Pre-Registered Transfer Test on the Pi 5*.

Live page: https://saeedalbarhami.github.io/Pi-LLM/

The page is static: one HTML file, two scripts and two stylesheets (the tour, and the team's slides after it), three data files, three figures from the paper, a screenshot of the llama.cpp repository and bundled fonts. Nothing is loaded from the network. To run it locally, from this folder:

```bash
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765/. Opening `index.html` directly does not draw the charts, because the page loads its data with `fetch`.

`data.json` is generated from the study's result tables, and `DATA_SOURCES.md` lists where each number comes from. Fonts: Fraunces and IBM Plex Sans, under the SIL Open Font License (`fonts/OFL.txt`).
