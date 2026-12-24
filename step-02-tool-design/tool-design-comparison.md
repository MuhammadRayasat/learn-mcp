# Good vs. Bad Tool Design Comparison

| Aspect | Bad (`do_note` in `src/bad-tool-example.ts`) | Good (`create_note` / `delete_note` / `list_notes` / `get_note` in `src/index.ts`) |
| --- | --- | --- |
| **Tool Name** | Vague (`do_note`); does not match user intent or search keywords. | Action-specific (`list_notes`, `get_note`, `create_note`, `delete_note`) matching how users speak. |
| **Description** | One generic phrase (`"Work with notes."`). | Clear when-to-use guidance (e.g. telling the model to call `list_notes` first when it lacks an ID). |
| **Input Schema** | Loose `z.string().optional()` and `z.any().optional()`. | Tight Zod 4 constraints (`min`, `max`, `trim`, `NoteCategory` enum, `.describe()` on every field). |
| **Output** | Raw `JSON.stringify` text only. | Human-readable `content` text + typed `structuredContent` matching `outputSchema`. |
| **Annotations** | None; the host cannot tell reads from destructive deletes. | `readOnlyHint: true` on reads; `destructiveHint: true` on `delete_note` so hosts can prompt for confirmation. |
| **Errors** | Throws an opaque `Error("missing action")`. | Returns `isError: true` with a recoverable next step (e.g. *"Call list_notes to see available note IDs"*). |

