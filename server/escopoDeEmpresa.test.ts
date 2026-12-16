import { describe, expect, it } from "vitest";
import { empresasEscolhidas, siglasNoEscopo } from "./escopoDeEmpresa";

describe("empresasEscolhidas", () => {
  const admin = { role: "admin" as const };
  const rvd = { role: "operator" as const, empresasOperadas: "rvd" };
  const rvdELlt = { role: "operator" as const, empresasOperadas: "rvd,llt" };

  it("o administrador vê tudo e pode escolher qualquer empresa", () => {
    expect(empresasEscolhidas(admin)).toBeNull();
    expect(empresasEscolhidas(admin, "llt")).toEqual(["llt"]);
  });

  it("a escolha só estreita o acesso, nunca abre outra empresa", () => {
    expect(empresasEscolhidas(rvd, "llt")).toEqual(["rvd"]);
    expect(empresasEscolhidas(rvd, "amil")).toEqual(["rvd"]);
    expect(empresasEscolhidas(rvdELlt, "llt")).toEqual(["llt"]);
    expect(empresasEscolhidas(rvdELlt)).toEqual(["rvd", "llt"]);
  });

  it("uma escolha que não existe vale o acesso inteiro", () => {
    expect(empresasEscolhidas(rvd, "xyz")).toEqual(["rvd"]);
  });
});

describe("siglasNoEscopo", () => {
  it("lista as unidades de cada recorte", () => {
    expect(siglasNoEscopo(null)).toEqual(["HSH", "MSH", "RVD", "LLT"]);
    expect(siglasNoEscopo(["amil"])).toEqual(["HSH", "MSH"]);
    expect(siglasNoEscopo(["llt"])).toEqual(["LLT"]);
  });
});
