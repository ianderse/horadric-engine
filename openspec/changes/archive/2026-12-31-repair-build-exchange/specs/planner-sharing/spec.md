# Spec Delta

## Purpose

Exchange complete reviewed builds between independent local planners without transferring ownership.

## ADDED Requirements

### Requirement: Public build round trip

The public format SHALL describe equipped items, selected companion gear and placed charms with portable identities. It MUST carry only fields shown in the disclosure preview and exclude private bindings, unplaced stock, local paths, import metadata, private names and prices at every depth.

#### Scenario: Two placed charms
- **WHEN** a player shares two separately rolled charms of one base plus a socketed companion item
- **THEN** another browser with an empty stash opens both placements and exact gear, reproduces supported values or sees specific omissions and gains no owned items

#### Scenario: Colliding local identifiers
- **WHEN** a recipient owns an unrelated copy with the sender’s private ID
- **THEN** the shared snapshot resolves independently and neither stash changes

#### Scenario: Large document
- **WHEN** the final encoded link exceeds 8 KiB
- **THEN** the complete sanitized file remains available up to 256 KiB and a larger document is rejected before export

### Requirement: Consent before retention

Opening a fragment, pasted code, link or file SHALL produce an ephemeral read-only local evaluation. Only explicit retention or forking MAY persist received data. A failed or dismissed preview MUST leave all existing records and history unchanged.

#### Scenario: Inspect then close
- **WHEN** a recipient opens supported content on a different loopback port and closes it
- **THEN** the receiver makes no request to the sender and reload shows neither a new draft nor a new collection entry

#### Scenario: Unsupported content
- **WHEN** a future version, malformed placement or oversized payload arrives
- **THEN** the preview explains the incompatibility before storing any content or rendering executable markup

#### Scenario: Changed tables
- **WHEN** the recipient evaluates a build from a different revision
- **THEN** the preview displays both revisions when known, unresolved inputs and locally computed results without trusting sender totals

### Requirement: Independent collection actions

Players SHALL explicitly retain, label, tag, filter, compare, fork and delete received snapshots. Forking MUST create an independent editable build and preserve pending edits.

#### Scenario: Retry
- **WHEN** a save fails or the user double-submits the same retention action
- **THEN** the preview remains recoverable and a successful retry leaves exactly one entry

#### Scenario: Fork conflict
- **WHEN** the active draft has an unresolved save conflict
- **THEN** forking cannot replace it or lose edits, and after recovery deleting the shared entry leaves a saved fork intact
