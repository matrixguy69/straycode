---
id: pdf
name: PDF files with Python
does: join, split, rotate, read or create PDF files
words: pdf, pdfs
needs: python 3.10
files:
---
requirements.txt: pypdf (join, split, rotate, text), and reportlab only to create pages. Both free.
create $ python -m venv .venv
create $ .venv/Scripts/python.exe -m pip install -r requirements.txt
Join: w = PdfWriter(); w.append("a.pdf"); w.append("b.pdf"); w.write("out.pdf"). Part: w.append("a.pdf", pages=(0, 3)). Turn: page.rotate(90). Text: page.extract_text(). Smaller: page.compress_content_streams() on the writer's pages. Always write a new file.
A scanned page is a picture: extract_text is empty. Say so; reading it needs text recognition.
check $ .venv/Scripts/python.exe main.py
main.py ends by opening out.pdf with PdfReader and printing the page count.
check file out.pdf
if "FileNotDecrypted": it has a password. The person removes it in their own reader; never ask for it.
if "PdfReadError": the file is damaged.
if "PermissionError": out.pdf is open in a viewer.
if "No module named": run with .venv's python.
person: Put the PDFs into the project folder. Use only documents they are allowed to change.
