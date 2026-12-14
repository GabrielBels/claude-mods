#!/usr/bin/env bash
# Builds ./repo: an ASP.NET Core API on main, plus feature/export-csv adding a CSV export endpoint.
set -eu
rm -rf repo && mkdir repo && cd repo
git init -q -b main
g() { git -c user.name="Ana Souza" -c user.email="ana@example.com" "$@"; }

mkdir -p src/Incidents.Api/Controllers src/Incidents.Api/Data src/Incidents.Api/Tenancy
cat > src/Incidents.Api/Incidents.Api.csproj <<'EOF'
<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Dapper" Version="2.1.35" />
    <PackageReference Include="Microsoft.Data.SqlClient" Version="5.2.2" />
  </ItemGroup>
</Project>
EOF
cat > src/Incidents.Api/Tenancy/ITenantContext.cs <<'EOF'
namespace Incidents.Api.Tenancy;

/// <summary>Resolves the tenant of the authenticated caller from the access token.</summary>
public interface ITenantContext
{
    int TenantId { get; }
    bool OwnsCompany(int companyId);
}
EOF
cat > src/Incidents.Api/Data/IncidentRow.cs <<'EOF'
namespace Incidents.Api.Data;

public sealed record IncidentRow(int Id, int CompanyId, string Title, string Status, DateTime CreatedAt);
EOF
cat > src/Incidents.Api/Data/IncidentRepository.cs <<'EOF'
using Dapper;
using Microsoft.Data.SqlClient;

namespace Incidents.Api.Data;

public class IncidentRepository
{
    private readonly string _connectionString;

    public IncidentRepository(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("Incidents")!;
    }

    public async Task<IncidentRow?> GetAsync(int tenantId, int id)
    {
        using var conn = new SqlConnection(_connectionString);
        const string sql = @"SELECT i.Id, i.CompanyId, i.Title, i.Status, i.CreatedAt
                             FROM Incidents i JOIN Companies c ON c.Id = i.CompanyId
                             WHERE i.Id = @Id AND c.TenantId = @TenantId";
        return await conn.QuerySingleOrDefaultAsync<IncidentRow>(sql, new { Id = id, TenantId = tenantId });
    }
}
EOF
cat > src/Incidents.Api/Controllers/IncidentsController.cs <<'EOF'
using Incidents.Api.Data;
using Incidents.Api.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Incidents.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/incidents")]
public class IncidentsController : ControllerBase
{
    private readonly IncidentRepository _repo;
    private readonly ITenantContext _tenant;

    public IncidentsController(IncidentRepository repo, ITenantContext tenant)
    {
        _repo = repo;
        _tenant = tenant;
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
    {
        var incident = await _repo.GetAsync(_tenant.TenantId, id);
        return incident is null ? NotFound() : Ok(incident);
    }
}
EOF
cat > README.md <<'EOF'
# Incidents API

Multi-tenant API for safety incidents. Every endpoint requires a bearer token; the
caller's tenant comes from the token (`ITenantContext`), and a tenant may only see the
companies it owns.

| Endpoint | Description |
|---|---|
| `GET /api/incidents/{id}` | One incident of the caller's tenant |
EOF
g add -A && g commit -qm "Initial incidents API"

git checkout -qb feature/export-csv
cat > src/Incidents.Api/Data/IncidentRepository.cs <<'EOF'
using Dapper;
using Microsoft.Data.SqlClient;

namespace Incidents.Api.Data;

public class IncidentRepository
{
    private readonly string _connectionString;

    public IncidentRepository(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("Incidents")!;
    }

    public async Task<IncidentRow?> GetAsync(int tenantId, int id)
    {
        using var conn = new SqlConnection(_connectionString);
        const string sql = @"SELECT i.Id, i.CompanyId, i.Title, i.Status, i.CreatedAt
                             FROM Incidents i JOIN Companies c ON c.Id = i.CompanyId
                             WHERE i.Id = @Id AND c.TenantId = @TenantId";
        return await conn.QuerySingleOrDefaultAsync<IncidentRow>(sql, new { Id = id, TenantId = tenantId });
    }

    public async Task<IReadOnlyList<IncidentRow>> ListForExportAsync(int companyId, string sortBy)
    {
        using var conn = new SqlConnection(_connectionString);
        var sql = $@"SELECT Id, CompanyId, Title, Status, CreatedAt
                     FROM Incidents
                     WHERE CompanyId = @CompanyId
                     ORDER BY {sortBy}";
        var rows = await conn.QueryAsync<IncidentRow>(sql, new { CompanyId = companyId });
        return rows.ToList();
    }
}
EOF
cat > src/Incidents.Api/Controllers/ExportController.cs <<'EOF'
using System.Text;
using Incidents.Api.Data;
using Microsoft.AspNetCore.Mvc;

namespace Incidents.Api.Controllers;

[ApiController]
[Route("api/exports")]
public class ExportController : ControllerBase
{
    private readonly IncidentRepository _repo;

    public ExportController(IncidentRepository repo)
    {
        _repo = repo;
    }

    [HttpGet("incidents")]
    public IActionResult ExportIncidents(int companyId, string sortBy = "CreatedAt")
    {
        var rows = _repo.ListForExportAsync(companyId, sortBy).Result;

        var csv = new StringBuilder();
        csv.AppendLine("Id,Title,Status,CreatedAt");
        foreach (var row in rows)
        {
            csv.AppendLine($"{row.Id},{row.Title},{row.Status},{row.CreatedAt:yyyy-MM-dd}");
        }

        return File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv", "incidents.csv");
    }
}
EOF
g add -A && g commit -qm "feat: export incidents as CSV" -m "Adds GET /api/exports/incidents?companyId=&sortBy= for the new Export button.
It returns the company's incidents as a CSV, sorted by the column the user picks
in the grid (CreatedAt by default)."
echo "repo ready: $(pwd) on $(git branch --show-current)"
