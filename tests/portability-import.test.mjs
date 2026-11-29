import assert from "node:assert/strict";
import test from "node:test";

import { portableTables } from "../src/types/portability.ts";
import { ImportValidationError, prepareRows, tablesWithoutCreatedBy } from "../src/server/portability/prepare-rows.ts";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const rowId = "33333333-3333-4333-8333-333333333333";

test("regular rows are scoped to the workspace and its owner", () => {
  const [row] = prepareRows("notes", [{ id: rowId, title: "回答风格" }], workspaceId, userId);
  assert.equal(row.workspace_id, workspaceId);
  assert.equal(row.created_by, userId);
  assert.equal(row.id, rowId);
  assert.equal(row.title, "回答风格");
});

test("timeline_events rows are prepared without created_by", () => {
  const [row] = prepareRows("timeline_events", [{ id: rowId, actor_type: "user", title: "创建了笔记" }], workspaceId, userId);
  assert.equal("created_by" in row, false);
  assert.equal(row.workspace_id, workspaceId);
  assert.equal(row.actor_id, userId);
});

test("non-user timeline actors keep a null actor_id", () => {
  const [row] = prepareRows("timeline_events", [{ id: rowId, actor_type: "system" }], workspaceId, userId);
  assert.equal(row.actor_id, null);
  assert.equal("created_by" in row, false);
});

test("join-table rows still carry workspace and creator", () => {
  const [row] = prepareRows("note_topics", [{ note_id: rowId, topic_id: rowId }], workspaceId, userId);
  assert.equal(row.workspace_id, workspaceId);
  assert.equal(row.created_by, userId);
});

test("absent optional columns are not invented", () => {
  const [row] = prepareRows("notes", [{ id: rowId }], workspaceId, userId);
  assert.equal("title" in row, false);
  assert.equal("excerpt" in row, false);
});

test("only timeline_events is exempt from created_by", () => {
  assert.deepEqual([...tablesWithoutCreatedBy], ["timeline_events"]);
  const exempt = portableTables.filter((table) => tablesWithoutCreatedBy.has(table));
  assert.deepEqual(exempt, ["timeline_events"]);
  for (const table of portableTables) {
    if (table === "timeline_events") continue;
    const [row] = prepareRows(table, table === "tags" ? [{ id: rowId, name: "笔记" }] : [{ id: rowId }], workspaceId, userId);
    assert.equal(row.created_by, userId, `${table} must keep created_by`);
  }
});

test("malformed row ids are rejected before any insert", () => {
  assert.throws(() => prepareRows("notes", [{ id: "not-a-uuid" }], workspaceId, userId), ImportValidationError);
});

test("non-record rows are rejected before any insert", () => {
  assert.throws(() => prepareRows("notes", [null]), ImportValidationError);
  assert.throws(() => prepareRows("notes", ["nope"]), ImportValidationError);
});
