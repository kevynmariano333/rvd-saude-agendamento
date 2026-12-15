import { describe, expect, it } from "vitest";
import { haVersaoNova } from "./versaoNova";

describe("versão nova", () => {
  it("avisa quando o servidor está numa versão diferente da tela", () => {
    expect(haVersaoNova("1930c9f", "a1b2c3d")).toBe(true);
  });

  it("não avisa quando as versões são iguais", () => {
    expect(haVersaoNova("1930c9f", "1930c9f")).toBe(false);
  });

  it("não avisa quando não dá para comparar", () => {
    expect(haVersaoNova("desenvolvimento", "a1b2c3d")).toBe(false);
    expect(haVersaoNova("1930c9f", null)).toBe(false);
    expect(haVersaoNova("", "a1b2c3d")).toBe(false);
  });
});
