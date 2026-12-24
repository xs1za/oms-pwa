export type OpenApiDocument = {
  openapi?: string;
  info?: Record<string, unknown>;
  servers?: unknown[];
  security?: unknown[];
  paths?: Record<string, unknown>;
  components?: Record<string, Record<string, unknown>>;
};

export function isPerformerPath(path: string): boolean;
export function filterPerformerOpenApi(document: OpenApiDocument): OpenApiDocument & {
  paths: Record<string, unknown>;
  components: Record<string, Record<string, unknown>>;
};
