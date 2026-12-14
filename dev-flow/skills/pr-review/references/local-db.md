# Reproducing against a local database

Read this when the reported problem depends on data (wrong IDs, empty trees, status combinations) and the repo documents a local database.

- Look for a client you can run: `sqlcmd` in WSL, or `sqlcmd.exe` through Windows interop. When connection details live in a secrets file the README references, read only the server and database names from it, and never echo credentials.
- Run **SELECT-only** queries. Never write, update or delete; anything that changes data belongs in an ad-hoc script the user runs.
- **No client available:** don't stall the review. Continue with the static analysis. If a query would really help, write a **single consolidated** diagnose script (one file, every check in it, labelled result sets) to the user's Downloads folder  and mention it in the report. Don't ask the user to run a series of small queries one at a time.
