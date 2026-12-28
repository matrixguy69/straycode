---
id: github-pages
name: Put a plain website online with GitHub Pages
does: publish a page of HTML, CSS and JavaScript for free
words: hosting, publish, deploy, ghpages
needs: git
files:
beside: page
---
For plain files only, no server. index.html stands at the top; write links without a leading / ("style.css"), as the page lies in a subfolder. Everything in the repository is public: no keys, no private data, check before committing. .gitignore names .env.
create $ git init -b main
create $ git add -A
create $ git commit -m "First version"
check $ git log --oneline -1
check file index.html
Publishing is the person's own step: tell them the commands, do not run them. The address is then https://USER.github.io/REPO/ and can take some minutes.
if "Please tell me who you are": the person sets git config --global user.name and user.email.
if "nothing to commit": it is saved already.
if "404": Pages is not switched on yet, or index.html is not at the top.
if "already exists": choose another repository name.
person: With their own GitHub account (GitHub's age rules and terms apply) and GitHub CLI (winget id GitHub.cli), in a terminal: gh auth login, then gh repo create REPO --public --source . --push. Then on github.com: Settings, Pages, Deploy from a branch, main, / (root). Free accounts need a public repository. Without the CLI: create the repository on the website and upload the files.
