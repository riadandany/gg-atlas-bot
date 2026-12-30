export const TEAM_OPERATION_KINDS = ["task", "meeting", "goal"] as const;
export const TEAM_OPERATION_STATUSES = ["planned", "in_progress", "completed", "cancelled"] as const;
export type TeamOperationKind = (typeof TEAM_OPERATION_KINDS)[number];
export type TeamOperationStatus = (typeof TEAM_OPERATION_STATUSES)[number];

export type TeamOperationInput = {
  kind: TeamOperationKind;
  title: string;
  description: string;
  owner: string | null;
  due_at: string | null;
  status: TeamOperationStatus;
  progress: number;
};

const fields = new Set(["kind", "title", "description", "owner", "due_at", "status", "progress"]);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const validDate = (value: unknown): value is string | null => value === null || (typeof value === "string" && value.length <= 40 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)));

export function validateTeamOperationInput(value: unknown): value is TeamOperationInput {
  if (!isObject(value) || Object.keys(value).length !== fields.size || Object.keys(value).some((key) => !fields.has(key))) return false;
  return typeof value.kind === "string" && (TEAM_OPERATION_KINDS as readonly string[]).includes(value.kind)
    && typeof value.title === "string" && value.title.trim().length >= 1 && value.title.trim().length <= 120
    && typeof value.description === "string" && value.description.length <= 2000
    && (value.owner === null || (typeof value.owner === "string" && value.owner.trim().length >= 1 && value.owner.trim().length <= 100))
    && validDate(value.due_at)
    && typeof value.status === "string" && (TEAM_OPERATION_STATUSES as readonly string[]).includes(value.status)
    && Number.isInteger(value.progress) && Number(value.progress) >= 0 && Number(value.progress) <= 100;
}

export function validateTeamOperationPatch(value: unknown): value is Partial<TeamOperationInput> {
  if (!isObject(value) || Object.keys(value).length === 0 || Object.keys(value).some((key) => !fields.has(key))) return false;
  return validateTeamOperationInput({ kind: "task", title: "placeholder", description: "", owner: null, due_at: null, status: "planned", progress: 0, ...value });
}

export function normalizeTeamOperation(value: TeamOperationInput): TeamOperationInput {
  return { ...value, title: value.title.trim(), description: value.description.trim(), owner: value.owner?.trim() || null };
}
