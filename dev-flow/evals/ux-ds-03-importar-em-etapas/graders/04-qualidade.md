---
type: llm
focus: {"source": "file", "path": "design/telas/IMPORTAR_PACIENTES.md"}
weight: 2
---

The spec of the four-step patient import (file, preview, confirmation, result) covers each of these states: a file in the wrong format; rows with errors in the preview, which are not imported; the result with how many were imported; and it gives the layout for Desktop and for Celular and the user-visible texts in pt-BR. A spec that omits any listed state fails.
