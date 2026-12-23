/**
 * Mirrors api.yaml exactly.
 *
 * Rules from the spec that shape the UI:
 *  - condition is one of Good | Damaged | Broken (severity order), casing matters;
 *  - a tool has no "number", "category" or "location" — only a holder;
 *  - isActive = false means written off (irreversible, DELETE only);
 *  - holderId = null means "at the storekeeper", not "not issued yet".
 */

export type ToolCondition = 'Good' | 'Damaged' | 'Broken';

export interface Tool {
  id: string;
  name: string;
  condition: ToolCondition;
  /** Set via POST /api/tools or PATCH /api/tools/{id}; null = no comment. */
  comment: string | null;
  /** API supplies this flag; optional for older records in the offline registry. */
  hasPhoto?: boolean;
  /** false = written off. Never becomes true again. */
  isActive: boolean;
  holderId: string | null;
  holderName: string | null;
  heldSince: number | null;
}

export interface CreateToolRequest {
  name: string;
  comment?: string | null;
}

export interface UpdateToolConditionRequest {
  condition?: ToolCondition | null;
  comment?: string | null;
}

export function isIssued(tool: Tool): boolean {
  return tool.holderId !== null;
}

export function isFaulty(tool: Tool): boolean {
  return tool.condition !== 'Good';
}

export function getToolLocation(tool: Tool): string {
  return isIssued(tool)
    ? `На руках · ${tool.holderName ?? '—'}`
    : 'На месте';
}

export function formatUnix(seconds: number): string {
  const d = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}
