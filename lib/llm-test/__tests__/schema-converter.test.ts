import { describe, it, expect } from "vitest";
import { z } from "zod";
import { zodToJsonSchema, wrapWithCoT, relaxSchema } from "../schema-converter";

describe("zodToJsonSchema", () => {
  it("converts simple object schema", () => {
    const schema = z.object({ name: z.string(), age: z.number() });
    const json = zodToJsonSchema(schema);
    expect(json.type).toBe("object");
    expect((json.properties as Record<string, unknown>)["name"]).toEqual({ type: "string" });
    expect((json.properties as Record<string, unknown>)["age"]).toEqual({ type: "number" });
    expect(json.required).toEqual(["name", "age"]);
    expect(json.additionalProperties).toBe(false);
  });

  it("converts array with length constraints", () => {
    const schema = z.array(z.string()).length(5);
    const json = zodToJsonSchema(schema);
    expect(json.type).toBe("array");
    expect(json.items).toEqual({ type: "string" });
    expect(json.minItems).toBe(5);
    expect(json.maxItems).toBe(5);
  });

  it("converts enum schema", () => {
    const schema = z.enum(["dark", "light"]);
    const json = zodToJsonSchema(schema);
    expect(json.type).toBe("string");
    expect(json.enum).toEqual(["dark", "light"]);
  });

  it("converts optional to nullable type", () => {
    const schema = z.object({
      name: z.string(),
      badge: z.string().optional(),
    });
    const json = zodToJsonSchema(schema);
    const props = json.properties as Record<string, Record<string, unknown>>;
    expect(props["badge"].type).toEqual(["string", "null"]);
    // Optional fields still required (OpenAI structured outputs requirement)
    expect(json.required).toContain("badge");
  });

  it("converts boolean schema", () => {
    const schema = z.boolean();
    const json = zodToJsonSchema(schema);
    expect(json.type).toBe("boolean");
  });

  it("handles nested objects", () => {
    const schema = z.object({
      nested: z.object({
        value: z.number(),
      }),
    });
    const json = zodToJsonSchema(schema);
    const nested = (json.properties as Record<string, Record<string, unknown>>)["nested"];
    expect(nested.type).toBe("object");
    expect(nested.additionalProperties).toBe(false);
  });
});

describe("wrapWithCoT", () => {
  it("adds _reasoning as first property", () => {
    const schema = {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    };
    const wrapped = wrapWithCoT(schema);
    const propKeys = Object.keys(wrapped.properties as Record<string, unknown>);
    expect(propKeys[0]).toBe("_reasoning");
    expect((wrapped.required as string[])[0]).toBe("_reasoning");
  });

  it("does not modify non-object schemas", () => {
    const schema = { type: "array", items: { type: "string" } };
    const result = wrapWithCoT(schema);
    expect(result).not.toHaveProperty("_reasoning");
  });
});

describe("relaxSchema", () => {
  it("removes minItems and maxItems from arrays", () => {
    const schema = {
      type: "array",
      items: { type: "string" },
      minItems: 3,
      maxItems: 3,
    };
    const relaxed = relaxSchema(schema);
    expect(relaxed).not.toHaveProperty("minItems");
    expect(relaxed).not.toHaveProperty("maxItems");
    expect(relaxed.type).toBe("array");
  });

  it("removes enum restrictions", () => {
    const schema = {
      type: "object",
      properties: {
        status: { type: "string", enum: ["active", "inactive"] },
      },
      required: ["status"],
      additionalProperties: false,
    };
    const relaxed = relaxSchema(schema);
    const props = relaxed.properties as Record<string, Record<string, unknown>>;
    expect(props["status"]).not.toHaveProperty("enum");
    expect(props["status"].type).toBe("string");
  });

  it("recurses through nested structures", () => {
    const schema = {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: 5,
          items: {
            type: "object",
            properties: {
              variant: { type: "string", enum: ["a", "b"] },
            },
            required: ["variant"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    };
    const relaxed = relaxSchema(schema);
    const items = (relaxed.properties as Record<string, Record<string, unknown>>)["items"];
    expect(items).not.toHaveProperty("minItems");
    const innerProps = ((items.items as Record<string, unknown>).properties as Record<string, Record<string, unknown>>);
    expect(innerProps["variant"]).not.toHaveProperty("enum");
  });
});
