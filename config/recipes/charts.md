---
id: charts
name: Charts from CSV with Python
does: read a table and draw charts as pictures
words: csv, chart, charts, plot, excel, pandas, matplotlib
needs: python 3.11
files:
---
requirements.txt: pandas and matplotlib, one per line (add openpyxl for .xlsx).
create $ python -m venv .venv
create $ .venv/Scripts/python.exe -m pip install -r requirements.txt
Look first: a short main.py that prints df.head(), df.dtypes and len(df). Do not guess column names. Excel in many countries writes ; and decimal commas: read_csv(path, sep=";", decimal=",").
Then draw: matplotlib.use("Agg") before pyplot, one question per chart, a title, axis names with units, plt.tight_layout(), plt.savefig("chart.png", dpi=150). Never change the person's table. Say how many rows were left out and why.
check $ .venv/Scripts/python.exe main.py
check file chart.png
Compare one number of the chart with the table by hand in print.
if "KeyError": the column is named otherwise; print df.columns.
if "UnicodeDecodeError": try encoding="cp1252".
if "Error tokenizing data": the separator is wrong.
if "could not convert string to float": set decimal and thousands, or pd.to_numeric(errors="coerce").
if "No module named": run with .venv's python.
person: Put the CSV file into the project folder. Its content goes to the model, so leave out private columns.
