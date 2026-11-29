import type { PortableTable } from "@/types/portability";

export class ImportValidationError extends Error {}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const insertColumns: Record<PortableTable, readonly string[]> = {
  notes: ["id", "note_type", "title", "content_markdown", "editor_jsonb", "excerpt", "status", "captured_at", "last_opened_at", "current_version_no", "created_at", "updated_at", "deleted_at"],
  note_versions: ["id", "note_id", "version_no", "title", "content_markdown", "editor_jsonb", "save_source", "change_summary", "created_at"],
  knowledge: ["id", "title", "summary", "body_markdown", "category", "mastery_level", "status", "current_version_no", "last_reviewed_at", "next_review_at", "created_at", "updated_at", "deleted_at"],
  knowledge_versions: ["id", "knowledge_id", "version_no", "title", "summary", "body_markdown", "category", "mastery_level", "change_reason", "created_at"],
  projects: ["id", "name", "slug", "goal", "description", "tech_stack_jsonb", "status", "progress_percent", "start_date", "target_date", "repo_url", "last_activity_at", "created_at", "updated_at", "deleted_at"],
  tasks: ["id", "project_id", "title", "description", "task_kind", "status", "priority", "due_at", "completed_at", "created_at", "updated_at", "deleted_at"],
  experiments: ["id", "project_id", "title", "goal", "environment_markdown", "procedure_markdown", "result_markdown", "problem_markdown", "solution_markdown", "conclusion_markdown", "status", "started_at", "ended_at", "created_at", "updated_at", "deleted_at"],
  reflections: ["id", "title", "reflection_type", "current_version_no", "current_summary", "status", "started_at", "last_reflected_at", "created_at", "updated_at", "deleted_at"],
  reflection_versions: ["id", "reflection_id", "version_no", "initial_understanding", "trigger_event", "discovered_problem", "error_point", "error_cause", "revised_understanding", "current_limitations", "next_action", "evidence_markdown", "change_summary", "created_at"],
  topics: ["id", "name", "slug", "description", "color", "created_at", "updated_at"],
  tags: ["id", "name", "slug", "created_at", "updated_at"],
  timeline_events: ["id", "event_type", "entity_type", "entity_id", "actor_type", "actor_id", "title", "summary", "payload_jsonb", "occurred_at", "created_at"],
  learning_evidence: ["id", "knowledge_id", "reflection_id", "reflection_version_id", "project_id", "experiment_id", "note_id", "knowledge_version_id", "evidence_type", "title", "description", "source", "created_at"],
  knowledge_gaps: ["id", "knowledge_id", "topic_id", "project_id", "title", "description", "gap_type", "severity", "status", "confidence", "created_at", "resolved_at"],
  note_topics: ["note_id", "topic_id", "created_at"],
  knowledge_topics: ["knowledge_id", "topic_id", "created_at"],
  note_tags: ["note_id", "tag_id", "created_at"],
  knowledge_tags: ["knowledge_id", "tag_id", "created_at"],
  note_knowledge: ["note_id", "knowledge_id", "created_at"],
  note_projects: ["note_id", "project_id", "created_at"],
  note_tasks: ["note_id", "task_id", "created_at"],
  knowledge_projects: ["knowledge_id", "project_id", "created_at"],
  knowledge_tasks: ["knowledge_id", "task_id", "created_at"],
  knowledge_relations: ["knowledge_id", "related_knowledge_id", "relation_type", "weight", "created_at"],
  experiment_notes: ["experiment_id", "note_id", "created_at"],
  experiment_knowledge: ["experiment_id", "knowledge_id", "created_at"],
  reflection_topics: ["reflection_id", "topic_id", "created_at"],
  reflection_notes: ["reflection_id", "note_id", "created_at"],
  reflection_knowledge: ["reflection_id", "knowledge_id", "created_at"],
  reflection_projects: ["reflection_id", "project_id", "created_at"],
  reflection_tasks: ["reflection_id", "task_id", "created_at"],
};

// `timeline_events` records who was active (`actor_id`), not who created the
// row, so it is the only portable table without a `created_by` column. Sending
// one makes PostgREST reject the whole statement (PGRST204), which used to fail
// every JSON import on the last table of `importOrder`.
export const tablesWithoutCreatedBy: ReadonlySet<PortableTable> = new Set(["timeline_events"]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function prepareRows(table: PortableTable, rows: Array<Record<string, unknown>>, workspaceId: string, userId: string) {
  return rows.map((row) => {
    if (!isRecord(row)) throw new ImportValidationError("JSON 中包含无效记录。");
    const columns = insertColumns[table];
    const prepared: Record<string, unknown> = { workspace_id: workspaceId };
    if (!tablesWithoutCreatedBy.has(table)) prepared.created_by = userId;
    if (columns.includes("id")) {
      if (typeof row.id !== "string" || !uuidPattern.test(row.id)) throw new ImportValidationError("JSON 中包含无效记录 ID。");
    }
    for (const column of columns) {
      if (column in row) prepared[column] = row[column];
    }
    if (table === "timeline_events") {
      prepared.actor_id = prepared.actor_type === "user" ? userId : null;
    }
    return prepared;
  });
}
