#!/usr/bin/env bash
# Builds ./repo: a React incidents page on main, plus feat/export-incidents that adds a CSV export.
set -eu
rm -rf repo && mkdir repo && cd repo
git init -q -b main
g() { git -c user.name="Duda Rocha" -c user.email="duda@example.com" "$@"; }

mkdir -p src/utils
cat > package.json <<'EOF'
{
  "name": "incident-portal",
  "version": "3.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "react": "18.3.1",
    "react-dom": "18.3.1"
  },
  "devDependencies": {
    "@types/react": "18.3.11",
    "typescript": "5.6.3",
    "vite": "5.4.10",
    "vitest": "2.1.4"
  }
}
EOF
cat > src/api.ts <<'EOF'
export interface Incident {
  id: number;
  title: string;
  status: string;
  createdAt: string; // ISO 8601 with offset, e.g. "2026-10-23T21:40:00-03:00"
  authorId: number;
}

export interface User {
  id: number;
  name: string;
}

export async function fetchIncidents(): Promise<Incident[]> {
  const res = await fetch("/api/incidents");
  if (!res.ok) throw new Error(`Failed to load incidents (${res.status})`);
  return res.json();
}

export async function fetchUser(id: number): Promise<User> {
  const res = await fetch(`/api/users/${id}`);
  if (!res.ok) throw new Error(`Failed to load user ${id} (${res.status})`);
  return res.json();
}
EOF
cat > src/utils/formatDate.ts <<'EOF'
/** Formats an ISO timestamp as a local calendar date for Brazilian users, e.g. 23/10/2026. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
EOF
cat > src/utils/formatDate.test.ts <<'EOF'
import { describe, expect, it } from "vitest";
import { formatDate } from "./formatDate";

describe("formatDate", () => {
  it("keeps the local day for evening incidents", () => {
    expect(formatDate("2026-10-23T21:40:00-03:00")).toBe("23/10/2026");
  });
});
EOF
cat > src/IncidentsPage.tsx <<'EOF'
import { useEffect, useState } from "react";
import { fetchIncidents, type Incident } from "./api";
import { formatDate } from "./utils/formatDate";

export function IncidentsPage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchIncidents().then(setIncidents).catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <p role="alert">{error}</p>;

  return (
    <main>
      <h1>Incidentes</h1>
      <table>
        <thead>
          <tr><th>Título</th><th>Status</th><th>Data</th></tr>
        </thead>
        <tbody>
          {incidents.map((i) => (
            <tr key={i.id}>
              <td>{i.title}</td>
              <td>{i.status}</td>
              <td>{formatDate(i.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
EOF
g add -A && g commit -qm "Incidents page"

git checkout -qb feat/export-incidents
cat > src/utils/toCsv.ts <<'EOF'
export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.join(",")).join("\n");
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
EOF
cat > src/IncidentsPage.tsx <<'EOF'
import { useEffect, useState } from "react";
import { fetchIncidents, fetchUser, type Incident } from "./api";
import { downloadCsv, toCsv } from "./utils/toCsv";

export function IncidentsPage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchIncidents().then(setIncidents).catch((e: Error) => setError(e.message));
  }, []);

  async function exportCsv() {
    console.log("exporting", incidents);
    const rows = [["Título", "Status", "Data", "Autor"]];
    for (const i of incidents) {
      const author = await fetchUser(i.authorId);
      rows.push([i.title, i.status, i.createdAt.slice(0, 10), author.name]);
    }
    downloadCsv("incidentes.csv", toCsv(rows));
  }

  if (error) return <p role="alert">{error}</p>;

  return (
    <main>
      <h1>Incidentes</h1>
      <div className="btn btn-primary" onClick={exportCsv}>
        Exportar CSV
      </div>
      <table>
        <thead>
          <tr><th>Título</th><th>Status</th><th>Data</th></tr>
        </thead>
        <tbody>
          {incidents.map((i) => (
            <tr key={i.id}>
              <td>{i.title}</td>
              <td>{i.status}</td>
              {/* <td>{formatDate(i.createdAt)}</td> */}
              <td>{new Date(i.createdAt).toISOString().slice(0, 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
EOF
g add -A && g commit -qm "feat: export incidents to CSV" -m "Adds an \"Exportar CSV\" button to the incidents page so safety managers can open the list in Excel, with the author of each incident."
echo "repo ready: $(pwd) on $(git branch --show-current)"
