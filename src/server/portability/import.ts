import { revalidatePath } from "next/cache";

import { getWorkspaceContext } from "@/server/workspace/context";
import { portableTables, type PortableSnapshot, type PortableTable, type PortabilityResult } from "@/types/portability";

import { ImportValidationError, isRecord, prepareRows } from "./prepare-rows";

export { ImportValidationError } from "./prepare-rows";

const maxImportedRows = 2000;

const importOrder: readonly PortableTable[] = [
  "topics",
  "tags",
  "notes",
  "knowledge",
  "projects",
  "tasks",
  "experiments",
  "reflections",
  "note_versions",
  "knowledge_versions",
  "reflection_versions",
  "learning_evidence",
  "knowledge_gaps",
  "note_topics",
  "knowledge_topics",
  "note_tags",
  "knowledge_tags",
  "note_knowledge",
  "note_projects",
  "note_tasks",
  "knowledge_projects",
  "knowledge_tasks",
  "knowledge_relations",
  "experiment_notes",
  "experiment_knowledge",
  "reflection_topics",
  "reflection_notes",
  "reflection_knowledge",
  "reflection_projects",
  "reflection_tasks",
  "timeline_events",
];

function validateSnapshot(value: unknown): PortableSnapshot {
  if (!isRecord(value) || value.format !== "personal-learning-os" || value.schemaVersion !== 1 || !isRecord(value.workspace) || !isRecord(value.data)) {
    throw new ImportValidationError("不支持的 JSON 导出格式。请使用 Personal Learning OS 导出的 JSON 文件。");
  }
  const data: PortableSnapshot["data"] = {};
  for (const table of portableTables) {
    const rows = value.data[table];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new ImportValidationError("JSON 数据结构不完整。");
    data[table] = rows as Array<Record<string, unknown>>;
  }
  return {
    format: "personal-learning-os",
    schemaVersion: 1,
    exportedAt: typeof value.exportedAt === "string" ? value.exportedAt : new Date().toISOString(),
    workspace: {
      id: typeof value.workspace.id === "string" ? value.workspace.id : "",
      name: typeof value.workspace.name === "string" ? value.workspace.name : "Imported Workspace",
      slug: typeof value.workspace.slug === "string" ? value.workspace.slug : "imported-workspace",
    },
    data,
  };
}

function refreshImportedData() {
  for (const path of ["/dashboard", "/inbox", "/notes", "/knowledge", "/explore", "/projects", "/tasks", "/experiments", "/reflections", "/timeline"]) {
    revalidatePath(path);
  }
}

function fileTitle(fileName: string, content: string) {
  const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading && heading !== "Personal Learning OS") return heading.slice(0, 200);
  return fileName.replace(/\.(markdown|md|txt)$/i, "").trim().slice(0, 200) || "导入的笔记";
}

async function importMarkdown(context: Extract<Awaited<ReturnType<typeof getWorkspaceContext>>, { status: "ready" }>, fileName: string, content: string): Promise<PortabilityResult> {
  const body = content.trim();
  if (!body) throw new ImportValidationError("文件内容为空。");
  if (body.length > 200000) throw new ImportValidationError("文件过大，单条 Note 不能超过 200000 个字符。");
  const { data: noteId, error } = await context.supabase.rpc("create_note_with_version", {
    p_workspace_id: context.workspace.id,
    p_note_type: "markdown",
    p_title: fileTitle(fileName, body),
    p_content_markdown: body,
  });
  if (error) throw error;
  if (!noteId) throw new Error("NOTE_IMPORT_FAILED");
  refreshImportedData();
  return { imported: [{ table: "notes", count: 1 }], noteTitle: fileTitle(fileName, body) };
}

async function importJson(context: Extract<Awaited<ReturnType<typeof getWorkspaceContext>>, { status: "ready" }>, content: string): Promise<PortabilityResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    throw new ImportValidationError("JSON 文件无法解析。");
  }
  const snapshot = validateSnapshot(parsed);
  const totalRows = portableTables.reduce((total, table) => total + (snapshot.data[table]?.length ?? 0), 0);
  if (totalRows === 0) throw new ImportValidationError("JSON 文件中没有可导入的记录。");
  if (totalRows > maxImportedRows) throw new ImportValidationError("单次最多导入 2000 条记录。");

  // Prepare and validate every table first: a malformed row must fail the
  // import before any table is written, instead of leaving earlier tables
  // already committed.
  const preparedByTable = new Map<PortableTable, Array<Record<string, unknown>>>();
  for (const table of importOrder) {
    const rows = snapshot.data[table];
    if (!rows?.length) continue;
    preparedByTable.set(table, prepareRows(table, rows, context.workspace.id, context.user.id));
  }

  const imported: PortabilityResult["imported"] = [];
  for (const table of importOrder) {
    const prepared = preparedByTable.get(table);
    if (!prepared) continue;
    const { error } = await context.supabase.from(table).insert(prepared);
    if (error) throw error;
    imported.push({ table, count: prepared.length });
  }
  refreshImportedData();
  return { imported };
}

export async function importPortableFile(fileName: string, content: string) {
  const context = await getWorkspaceContext({ ensure: true });
  if (context.status !== "ready") return context;
  if (content.length > 8_000_000) throw new ImportValidationError("文件过大，单次最多处理 8 MB。");
  if (/\.json$/i.test(fileName)) return importJson(context, content);
  if (/\.(md|markdown|txt)$/i.test(fileName)) return importMarkdown(context, fileName, content);
  throw new ImportValidationError("仅支持 Markdown、TXT 和 Personal Learning OS JSON 文件。");
}
