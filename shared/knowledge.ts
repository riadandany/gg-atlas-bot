export type HelpArticle = {
  id: string;
  category: string;
  question: string;
  answer: string;
  sort_order: number;
  is_published: boolean;
  updated_at?: string | null;
};

export type HelpArticleInput = Pick<HelpArticle, "category" | "question" | "answer"> & {
  sort_order?: number;
  is_published?: boolean;
};

export function validateHelpArticleInput(value: unknown): value is HelpArticleInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const question = typeof input.question === "string" ? input.question.trim() : "";
  const answer = typeof input.answer === "string" ? input.answer.trim() : "";
  return category.length >= 1 && category.length <= 80
    && question.length >= 3 && question.length <= 200
    && answer.length >= 3 && answer.length <= 6000
    && (input.sort_order === undefined || (Number.isInteger(input.sort_order) && Number(input.sort_order) >= 0 && Number(input.sort_order) <= 100000))
    && (input.is_published === undefined || typeof input.is_published === "boolean");
}
