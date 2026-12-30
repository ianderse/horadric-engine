# Tasks

## 1. Implementation and verification

- [x] 1.1 Implement candidate filtering and whole-loadout resource accounting.
- [x] 1.2 Document inventory inputs and expose them via MCP.
- [x] 1.3 Check duplicates, locks, empty inventories, competing recipes and CLI/MCP parity.

## Verification

28 tests passed on f47a440 including competing Ort recipes. Type checking and both bundles passed. CLI and MCP returned the same four inventory entries.
