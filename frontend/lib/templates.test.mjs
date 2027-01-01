import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("./templates.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleRef = { exports: {} };
new Function("module", "exports", code)(moduleRef, moduleRef.exports);
const { allTemplates, PRESET_TEMPLATES } = moduleRef.exports;

test("a database copy of a built-in design replaces only the visually identical preset", () => {
  const olivePreset = PRESET_TEMPLATES.find((template) => template.name === "Olive Vows");
  assert.ok(olivePreset);
  const savedOlive = { ...olivePreset, id: "saved-olive-42", event: "42", is_custom: true };

  const merged = allTemplates([savedOlive]);
  const oliveResults = merged.filter((template) => template.name === "Olive Vows");

  assert.equal(oliveResults.length, 1);
  assert.equal(oliveResults[0].id, "saved-olive-42");
  assert.equal(oliveResults[0].event, "42");
});

test("same-name designs with different appearance remain selectable", () => {
  const olivePreset = PRESET_TEMPLATES.find((template) => template.name === "Olive Vows");
  assert.ok(olivePreset);
  const customizedOlive = {
    ...olivePreset,
    id: "saved-custom-olive",
    event: "42",
    is_custom: true,
    accent_color: "#C99A2E",
  };

  const oliveResults = allTemplates([customizedOlive]).filter((template) => template.name === "Olive Vows");

  assert.equal(oliveResults.length, 2);
  assert.ok(oliveResults.some((template) => template.id === "saved-custom-olive"));
  assert.ok(oliveResults.some((template) => template.id === "preset-9"));
});

test("duplicate database rows retain the first saved ID without modifying source rows", () => {
  const olivePreset = PRESET_TEMPLATES.find((template) => template.name === "Olive Vows");
  assert.ok(olivePreset);
  const first = { ...olivePreset, id: "saved-olive-first", event: "42", is_custom: true };
  const second = { ...olivePreset, id: "saved-olive-second", event: "43", is_custom: true };
  const sourceRows = [first, second];

  const oliveResults = allTemplates(sourceRows).filter((template) => template.name === "Olive Vows");

  assert.equal(oliveResults.length, 1);
  assert.equal(oliveResults[0].id, "saved-olive-first");
  assert.deepEqual(sourceRows.map((template) => template.id), ["saved-olive-first", "saved-olive-second"]);
});
