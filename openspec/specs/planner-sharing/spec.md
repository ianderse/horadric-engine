# planner-sharing Specification

## Purpose

Players should be able to exchange builds without exposing private stash contents or requiring a hosted account.

## Requirements

### Requirement: Privacy preview

The planner SHALL show the shareable fields and exclusions before creating a link or file. Only reviewed build inputs and optional public labels may be included. Raw saves, character identifiers, private inventory, prices, local IDs, paths and import history MUST be excluded.

#### Scenario: Imported character
- **WHEN** the player shares a build created from an offline save and bound to a stash
- **THEN** the preview shows equipped copies and disclosed assumptions, omits private metadata and warns the recipient that ownership limits were removed

#### Scenario: Compact fallback
- **WHEN** the encoded link exceeds its documented size budget
- **THEN** the player receives a complete sanitized file option without truncation or silent upload

### Requirement: Portable read-only opening

Players SHALL be able to paste a link or code into a local planner on another port and inspect the build without automatic persistence. Decoding MUST be bounded and schema validated before rendering. Unsupported data MUST never overwrite existing drafts.

#### Scenario: Different origin
- **WHEN** a recipient running a different loopback port pastes the shared code
- **THEN** the receiving planner decodes locally and re-evaluates with its own tables, reporting revision mismatches

#### Scenario: Bad payload
- **WHEN** a malformed, oversized or future-version payload is opened
- **THEN** the planner explains the failure without executing content, fetching a remote URL or changing local records

### Requirement: Community collection

Players SHALL be able to review, label, filter and compare locally retained shared builds, fork an editable copy and remove a collection entry independently. Received content MUST remain separate from trusted built-in examples.

#### Scenario: Fork
- **WHEN** a player edits and saves a copy then deletes the shared entry
- **THEN** the edited build and other saved drafts survive

#### Scenario: No consent
- **WHEN** the player closes a received preview without saving
- **THEN** the active draft, history, collection and stash remain unchanged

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
