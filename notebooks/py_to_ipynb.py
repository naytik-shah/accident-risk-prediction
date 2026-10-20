"""Turn a percent-format script ("# %%" code cells, "# %% [markdown]" text cells) into a notebook.

Usage: python py_to_ipynb.py train_mmr_model.py train_mmr_model.ipynb
"""
import re
import sys

import nbformat


def convert(src, dst):
    text = open(src, encoding="utf-8").read()
    cells = []
    for block in re.split(r"^# %%", text, flags=re.M)[1:]:
        header, _, body = block.partition("\n")
        body = body.strip("\n")
        if "[markdown]" in header:
            md = "\n".join(re.sub(r"^# ?", "", line) for line in body.splitlines())
            cells.append(nbformat.v4.new_markdown_cell(md))
        elif body:
            cells.append(nbformat.v4.new_code_cell(body))
    nb = nbformat.v4.new_notebook(cells=cells, metadata={"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}})
    nbformat.write(nb, dst)


if __name__ == "__main__":
    convert(sys.argv[1], sys.argv[2])
