# Architecture

## Overview

{{One paragraph: what the system is, its shape (monolith, services, serverless), where it runs, and where business rules live.}}

## System Context

{{Users and external systems, and how each one talks to this system. A Mermaid C4Context or flowchart diagram is welcome.}}

## Components

{{Each deployable unit or major module: responsibility, path in the repository, and what it depends on.}}

## Data Model

{{Main entities and relationships, where data is stored, and who may read or write it. Link the schema or migrations folder instead of copying it.}}

## Integrations

{{Each external service: purpose, protocol, authentication method, failure handling, and where the client code lives.}}

## Deployment

{{Environments, how code reaches each one, who may deploy, and where configuration and secrets come from (names only, never values).}}

## Cross-Cutting Concerns

{{Only those that exist here: authentication and authorization, error handling, logging and monitoring, background jobs, caching, internationalization.}}
